/**
 * Límites de peticiones por IP (ventana fija). Frenan fuerza bruta, spam y abuso.
 *  - Antes de todo actúa el límite de borde contra ráfagas (edge-limiter.ts).
 *  - Límites generales (todas las rutas, API): en Redis si está configurado (compartidos), si no en memoria.
 *  - Límites sensibles (login, MFA, recuperación, cargas, PQRSD): en PostgreSQL, compartidos
 *    entre instancias, con la IP reducida a un HMAC (no se guarda la IP).
 * El bloqueo por cuenta (5 intentos → 15 min) es independiente y también vive en la BD.
 * En login y MFA un intento correcto se devuelve al contador (refund): el límite por IP cuenta solo los FALLOS, para no
 * bloquear a todo un equipo que comparte una IP pública (NAT de la oficina o red móvil) cuando inicia sesión a la vez.
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { TooManyRequestsError } from '../../../domain/errors';
import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { Db } from '../../../infrastructure/database/db.service';
import { clientId } from '../../../infrastructure/rate-limit/rate-store';
import { RateStoreService } from '../../../infrastructure/rate-limit/rate-store.service';
import { CryptoService } from '../../../infrastructure/security/crypto.service';
import type { RateBucket } from '../route-spec';

interface Limit {
  windowMs: number;
  limit: number;
  message: string;
  shared: boolean;
}

const MIN = 60_000;
export const LIMITS: Readonly<Record<RateBucket | 'general' | 'api', Limit>> = {
  general: { windowMs: 15 * MIN, limit: 900, message: 'Ha realizado demasiadas solicitudes. Intente de nuevo en unos minutos.', shared: false },
  api: { windowMs: 15 * MIN, limit: 600, message: 'Demasiadas solicitudes a la API. Intente de nuevo en unos minutos.', shared: false },
  // Solo fallos (los correctos se devuelven). Contra la fuerza bruta sobre UNA cuenta actúa además el bloqueo por cuenta.
  login: { windowMs: 15 * MIN, limit: 20, message: 'Demasiados intentos fallidos de inicio de sesión desde su red. Espere 15 minutos.', shared: true },
  mfa: { windowMs: 15 * MIN, limit: 20, message: 'Demasiados intentos de verificación fallidos desde su red. Espere 15 minutos.', shared: true },
  recovery: { windowMs: 60 * MIN, limit: 5, message: 'Demasiadas solicitudes de recuperación. Intente en una hora.', shared: true },
  upload: { windowMs: 60 * MIN, limit: 60, message: 'Demasiadas cargas de archivos en la última hora.', shared: true },
  pqrsd: { windowMs: 60 * MIN, limit: 5, message: 'Ha enviado demasiadas solicitudes en la última hora. Intente más tarde.', shared: true },
  consulta: { windowMs: 15 * MIN, limit: 20, message: 'Demasiadas consultas. Intente de nuevo en unos minutos.', shared: true },
};

export interface RateResult {
  limit: number;
  remaining: number;
  resetSeconds: number;
}

@Injectable()
export class RateLimiter {
  private readonly logger = new Logger('RateLimiter');
  private hitsSincePurge = 0;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly store: RateStoreService,
  ) {}

  private limitFor(bucket: keyof typeof LIMITS): number {
    // En pruebas se puede bajar el límite para verificar el bloqueo (TEST_RATE_LIMIT).
    if (!this.config.isTest) return LIMITS[bucket].limit;
    const env = LIMITS[bucket].shared ? process.env.TEST_RATE_LIMIT : process.env.TEST_RATE_LIMIT_GENERAL;
    return Number(env ?? 10_000);
  }

  private key(bucket: keyof typeof LIMITS, ip: string): string {
    return `${bucket}:${this.crypto.statsHash('rate-limit', clientId(ip)).slice(0, 24)}`;
  }

  /**
   * Devuelve un intento al contador compartido (p. ej. tras un inicio de sesión correcto), para que el límite cuente solo
   * los fallos. Si la BD no responde no se devuelve nada: el error siempre favorece al límite, nunca al atacante.
   */
  async refund(bucket: 'login' | 'mfa', ip: string | null): Promise<void> {
    try {
      await this.db.run('UPDATE limites_tasa SET conteo = GREATEST(conteo - 1, 0) WHERE clave = $1 AND reinicia_en > now()', [this.key(bucket, ip ?? '')]);
    } catch (err) {
      this.logger.warn(`No se pudo descontar el intento correcto (${(err as Error).message}).`);
    }
  }

  /** Registra un intento; lanza 429 si se supera el límite. */
  async hit(bucket: keyof typeof LIMITS, ip: string): Promise<RateResult> {
    const def = LIMITS[bucket];
    const limit = this.limitFor(bucket);
    const key = this.key(bucket, ip);
    let count: number;
    let reset: number;
    if (def.shared) {
      try {
        const row = await this.db.one<{ conteo: number; segundos: number }>(
          `INSERT INTO limites_tasa (clave, conteo, reinicia_en) VALUES ($1, 1, now() + $2 * interval '1 millisecond')
           ON CONFLICT (clave) DO UPDATE SET
             conteo = CASE WHEN limites_tasa.reinicia_en <= now() THEN 1 ELSE limites_tasa.conteo + 1 END,
             reinicia_en = CASE WHEN limites_tasa.reinicia_en <= now() THEN EXCLUDED.reinicia_en ELSE limites_tasa.reinicia_en END
           RETURNING conteo, CEIL(EXTRACT(EPOCH FROM (reinicia_en - now())))::int AS segundos`,
          [key, def.windowMs],
        );
        count = row?.conteo ?? 1;
        reset = Date.now() + (row?.segundos ?? 0) * 1000;
        if (++this.hitsSincePurge >= 200) {
          this.hitsSincePurge = 0;
          void this.db.run('DELETE FROM limites_tasa WHERE reinicia_en < now()').catch(() => undefined);
        }
      } catch (err) {
        // Si la BD no responde, se aplica el límite en memoria (falla cerrada para no quedar sin protección).
        this.logger.warn(`Límite compartido no disponible (${(err as Error).message}); se usa el de memoria.`);
        ({ count, reset } = await this.storeHit(key, def.windowMs, limit));
      }
    } else {
      ({ count, reset } = await this.storeHit(key, def.windowMs, limit));
    }
    const result = { limit, remaining: Math.max(0, limit - count), resetSeconds: Math.max(0, Math.ceil((reset - Date.now()) / 1000)) };
    if (count > limit) throw Object.assign(new TooManyRequestsError(def.message), { rate: result });
    return result;
  }

  private async storeHit(key: string, windowMs: number, limit: number): Promise<{ count: number; reset: number }> {
    const d = await this.store.consume(key, { windowMs, limit, blockMs: 0 });
    return { count: d.count, reset: Date.now() + d.resetMs };
  }
}
