/**
 * Arnés de pruebas de integración contra PostgreSQL REAL (nunca SQLite ni datos reales):
 *  - cada archivo de prueba crea su propia base temporal `semibague_test_<aleatorio>` con el
 *    script de aprovisionamiento versionado (roles de mínimo privilegio), aplica las migraciones
 *    con la cuenta de migraciones y ejecuta la aplicación con la cuenta limitada semibague_app;
 *  - al terminar, la base se elimina (DROP DATABASE … WITH (FORCE)) y las carpetas temporales se borran.
 * Requiere TEST_PG_ADMIN_URL (superusuario de un servidor de PRUEBAS) y psql en el PATH.
 */
import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Client } from 'pg';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { CLOCK, type Clock } from '../../src/application/clock';
import { loadConfig, type AppConfig } from '../../src/config/configuration';
import { dataSourceOptions } from '../../src/infrastructure/database/data-source';
import { Db } from '../../src/infrastructure/database/db.service';
import { Mailer } from '../../src/infrastructure/mail/mailer.service';
import { RoleRepository, UserRepository } from '../../src/infrastructure/repositories/identity.repositories';
import { CryptoService } from '../../src/infrastructure/security/crypto.service';
import { PasswordHasher } from '../../src/infrastructure/security/password-hasher.service';
import { TotpService } from '../../src/infrastructure/security/totp.service';
import type { PgSessionStore } from '../../src/infrastructure/session/pg-session.store';
import { configureApp } from '../../src/presentation/http/app.setup';

export const PASSWORD = 'cometa verde sobre el nevado del tolima';
// Contraseñas de los roles semibague_app y semibague_migrator, que son GLOBALES del servidor de PostgreSQL:
//  - Con TEST_DB_APP_PASSWORD y TEST_DB_MIGRATOR_PASSWORD la suite usa esas contraseñas y NUNCA las cambia
//    (sirve para un servidor que también aloja la base de desarrollo).
//  - Sin ellas se generan aleatorias y se reasignan a los roles, lo que solo se permite en un servidor EXCLUSIVO de
//    pruebas: si aloja otras bases (p. ej. la de desarrollo), la suite se detiene en lugar de dejarlas sin acceso.
const FIXED_ROLE_PASSWORDS = Boolean(process.env.TEST_DB_APP_PASSWORD && process.env.TEST_DB_MIGRATOR_PASSWORD);
const APP_PASSWORD = (FIXED_ROLE_PASSWORDS && process.env.TEST_DB_APP_PASSWORD) || crypto.randomBytes(18).toString('base64url');
const MIGRATOR_PASSWORD = (FIXED_ROLE_PASSWORDS && process.env.TEST_DB_MIGRATOR_PASSWORD) || crypto.randomBytes(18).toString('base64url');
const TEST_DB_PATTERN = /^semibague_test_[0-9a-f]+$/;

/**
 * Ruta absoluta de psql: PSQL_PATH, o el primero que exista en directorios fijos de instalación
 * (no se busca en el PATH, que podría contener carpetas modificables).
 */
export function psqlPath(): string {
  if (process.env.PSQL_PATH) {
    if (!path.isAbsolute(process.env.PSQL_PATH)) throw new Error('PSQL_PATH debe ser una ruta absoluta.');
    return process.env.PSQL_PATH;
  }
  const exe = process.platform === 'win32' ? 'psql.exe' : 'psql';
  const versioned = (base: string, tail: string[]) =>
    fs.existsSync(base)
      ? fs
          .readdirSync(base)
          .filter((v) => /^\d+$/.test(v))
          .sort((a, b) => Number(b) - Number(a))
          .map((v) => path.join(base, v, ...tail))
      : [];
  const candidates = [
    '/usr/bin',
    '/usr/local/bin',
    '/opt/homebrew/bin',
    ...versioned('/usr/lib/postgresql', ['bin']),
    ...versioned('C:\\Program Files\\PostgreSQL', ['bin']),
  ].map((d) => path.join(d, exe));
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found) throw new Error('No se encontró psql. Instale el cliente de PostgreSQL o defina PSQL_PATH con su ruta absoluta.');
  return found;
}
const ROOT = path.resolve(__dirname, '..', '..', '..');

/** Reloj controlable: permite simular expiraciones sin esperar. */
export class TestClock implements Clock {
  offset = 0;
  now(): number {
    return Date.now() + this.offset;
  }
}

export type Agent = ReturnType<typeof request.agent> & { csrf?: string };

export interface TestUser {
  id: number;
  email: string;
  password: string;
  secret: string;
}

export interface Harness {
  app: NestExpressApplication;
  config: AppConfig;
  db: Db;
  clock: TestClock;
  mailer: Mailer;
  totp: TotpService;
  dbName: string;
  adminUrl: string;
  get<T>(type: new (...args: never[]) => T): T;
  agent(): Agent;
  createUser(opts: { email: string; nombre?: string; rol?: string; password?: string; mfa?: boolean }): Promise<TestUser>;
  login(user: TestUser): Promise<Agent>;
  csrf(agent: Agent): Promise<string>;
  call(agent: Agent, method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, body?: unknown): request.Test;
  restart(): Promise<void>;
  close(): Promise<void>;
}

function adminUrl(): string {
  const url = process.env.TEST_PG_ADMIN_URL;
  if (!url) throw new Error('Defina TEST_PG_ADMIN_URL (superusuario de un PostgreSQL de PRUEBAS) para las pruebas de integración.');
  return url;
}

/**
 * Deja los roles listos para esta corrida sin romper otras aplicaciones del mismo servidor (ver FIXED_ROLE_PASSWORDS).
 */
async function prepareRolePasswords(admin: string, dbName: string): Promise<void> {
  const u = new URL(admin);
  if (FIXED_ROLE_PASSWORDS) {
    for (const [user, password] of [
      ['semibague_app', APP_PASSWORD],
      ['semibague_migrator', MIGRATOR_PASSWORD],
    ]) {
      const c = new Client({ host: u.hostname, port: Number(u.port || 5432), database: dbName, user, password });
      try {
        await c.connect();
      } catch (err) {
        throw new Error(
          `TEST_DB_${user === 'semibague_app' ? 'APP' : 'MIGRATOR'}_PASSWORD no permite iniciar sesión como ${user} ` +
            `(${(err as Error).message}). La suite no cambia contraseñas existentes: use la contraseña actual del rol.`,
          { cause: err },
        );
      } finally {
        await c.end().catch(() => undefined);
      }
    }
    return;
  }
  const c = new Client({ connectionString: admin });
  await c.connect();
  try {
    const others = await c.query<{ datname: string }>("SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' ORDER BY datname");
    const shared = others.rows.map((r) => r.datname).filter((n) => !TEST_DB_PATTERN.test(n));
    if (shared.length) {
      throw new Error(
        `El servidor de TEST_PG_ADMIN_URL no es exclusivo de pruebas (aloja: ${shared.join(', ')}). Cambiar las ` +
          'contraseñas de semibague_app y semibague_migrator dejaría esas bases sin acceso. Use un PostgreSQL ' +
          'exclusivo de pruebas, o defina TEST_DB_APP_PASSWORD y TEST_DB_MIGRATOR_PASSWORD con las contraseñas actuales.',
      );
    }
    await c.query(`ALTER ROLE semibague_app PASSWORD ${c.escapeLiteral(APP_PASSWORD)}`);
    await c.query(`ALTER ROLE semibague_migrator PASSWORD ${c.escapeLiteral(MIGRATOR_PASSWORD)}`);
  } finally {
    await c.end();
  }
}

/** Crea una base temporal aislada con roles y migraciones. Devuelve su nombre. */
export async function provisionDatabase(): Promise<{ dbName: string; env: NodeJS.ProcessEnv }> {
  const admin = adminUrl();
  const dbName = `semibague_test_${crypto.randomBytes(5).toString('hex')}`;
  const u = new URL(admin);
  // El script solo crea los roles si no existen (con las contraseñas de esta corrida); nunca cambia los existentes.
  execFileSync(
    psqlPath(),
    [
      admin,
      '-q',
      '-v',
      `app_password=${APP_PASSWORD}`,
      '-v',
      `migrator_password=${MIGRATOR_PASSWORD}`,
      '-v',
      `db_name=${dbName}`,
      '-f',
      path.join(ROOT, 'scripts/postgres/01-crear-roles-y-base.sql'),
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  await prepareRolePasswords(admin, dbName);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sem-test-'));
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    DB_HOST: u.hostname,
    DB_PORT: u.port || '5432',
    DB_NAME: dbName,
    DB_USER: 'semibague_app',
    DB_PASSWORD: APP_PASSWORD,
    DB_MIGRATION_USER: 'semibague_migrator',
    DB_MIGRATION_PASSWORD: MIGRATOR_PASSWORD,
    DB_SSL: 'disable',
    STORAGE_DIR: tmp,
    MEDIA_DIR: path.join(tmp, 'media'),
    UPLOADS_DIR: path.join(tmp, 'uploads'),
    DATA_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'),
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    PUBLIC_CACHE_TTL_SECONDS: '60',
    TEST_RATE_LIMIT: process.env.TEST_RATE_LIMIT ?? '10000',
  };
  const ds = new DataSource(dataSourceOptions(loadConfig(env), { forMigrations: true }));
  await ds.initialize();
  await ds.runMigrations({ transaction: 'each' });
  await ds.destroy();
  return { dbName, env };
}

export async function dropDatabase(dbName: string): Promise<void> {
  if (!TEST_DB_PATTERN.test(dbName)) throw new Error('Solo se eliminan bases de prueba');
  const c = new Client({ connectionString: adminUrl() });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await c.end();
}

export async function createHarness(extraEnv: NodeJS.ProcessEnv = {}): Promise<Harness> {
  const { dbName, env } = await provisionDatabase();
  const config = loadConfig({ ...env, ...extraEnv });
  const clock = new TestClock();
  let app!: NestExpressApplication;
  let store!: PgSessionStore;

  async function start(): Promise<void> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false, logger: ['error'] });
    store = await configureApp(app);
  }
  await start();

  const h: Harness = {
    get app() {
      return app;
    },
    config,
    get db() {
      return app.get(Db);
    },
    clock,
    get mailer() {
      return app.get(Mailer);
    },
    get totp() {
      return app.get(TotpService);
    },
    dbName,
    adminUrl: adminUrl(),
    get: <T>(type: new (...args: never[]) => T) => app.get(type),
    agent: () => request.agent(app.getHttpServer()),

    async createUser({ email, nombre = 'Usuario de Prueba', rol = 'editor', password = PASSWORD, mfa = true }) {
      const role = await app.get(RoleRepository).findBySlug(rol);
      if (!role) throw new Error(`Rol ${rol} inexistente`);
      const users = app.get(UserRepository);
      const id = await users.create({ email, nombre, passwordHash: await app.get(PasswordHasher).hash(password), rolId: role.id });
      const secret = app.get(TotpService).createSecret();
      if (mfa) await users.setMfa(id, { secretoEnc: app.get(CryptoService).encrypt(secret), activo: true });
      return { id, email, password, secret };
    },

    async csrf(agent) {
      const res = await agent.get('/api/v1/auth/csrf');
      return (res.body as { data: { csrfToken: string } }).data.csrfToken;
    },

    async login(user) {
      const agent = h.agent();
      let token = await h.csrf(agent);
      const r1 = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', token).send({ email: user.email, password: user.password });
      if (r1.status !== 200) throw new Error(`login ${r1.status}: ${JSON.stringify(r1.body)}`);
      token = r1.body.data.csrfToken;
      // Permite reutilizar el mismo intervalo de 30 s en pruebas (en producción el código no se reutiliza).
      await h.db.run('UPDATE usuarios SET mfa_ultimo_paso = 0 WHERE id = $1', [user.id]);
      const r2 = await agent
        .post('/api/v1/auth/mfa/verificar')
        .set('X-CSRF-Token', token)
        .send({ codigo: h.totp.generate(user.secret, clock.now()) });
      if (r2.status !== 200) throw new Error(`mfa ${r2.status}: ${JSON.stringify(r2.body)}`);
      agent.csrf = r2.body.data.csrfToken;
      return agent;
    },

    call(agent, method, url, body) {
      const req = agent[method](url).set('Accept', 'application/json');
      if (method !== 'get') req.set('X-CSRF-Token', agent.csrf ?? 'sin-token');
      return body === undefined ? req : req.send(body as object);
    },

    /** Reinicia la aplicación (mismo almacenamiento y base): prueba la persistencia tras un reinicio. */
    async restart() {
      store.close();
      await app.close();
      await start();
    },

    async close() {
      store.close();
      await app.close();
      await dropDatabase(dbName);
      fs.rmSync(config.mediaDir.replace(/\/media$/, ''), { recursive: true, force: true });
    },
  };
  return h;
}

/** Imagen PNG real generada con sharp (con metadatos EXIF para comprobar que se eliminan). */
export async function pngBuffer({ width = 40, height = 30, exif = false } = {}): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  let img = sharp({ create: { width, height, channels: 3, background: '#3366cc' } }).png();
  if (exif) img = img.withExif({ IFD0: { Copyright: 'GPS-SECRETO-DE-PRUEBA' } });
  return img.toBuffer();
}

export async function jpegBuffer({ exif = false } = {}): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  let img = sharp({ create: { width: 60, height: 40, channels: 3, background: '#004884' } }).jpeg();
  if (exif) img = img.withExif({ IFD0: { Copyright: 'GPS-SECRETO-DE-PRUEBA' } });
  return img.toBuffer();
}
