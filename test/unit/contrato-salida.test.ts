/** El contrato de salida de la API se valida en todos los entornos, también en producción. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../src/config/configuration';
import { ApiInterceptor } from '../../src/presentation/http/api/api.interceptor';
import type { RouteSpec } from '../../src/presentation/http/route-spec';

const spec: RouteSpec = {
  auth: 'public',
  kind: 'api',
  method: 'get',
  path: '/api/v1/usuarios/:id',
  response: { description: 'Usuario', schema: z.strictObject({ data: z.strictObject({ id: z.number(), nombre: z.string() }) }) },
};
const res = { headersSent: false, status: () => res } as unknown as Response;

function finish(isProd: boolean, result: unknown): unknown {
  const interceptor = new ApiInterceptor({} as Reflector, { isProd } as AppConfig);
  return (interceptor as unknown as { finish(s: RouteSpec, r: Response, x: unknown): unknown }).finish(spec, res, result);
}

describe('Contrato de salida de la API', () => {
  for (const isProd of [false, true]) {
    const entorno = isProd ? 'producción' : 'desarrollo y pruebas';
    test(`en ${entorno}, un campo no documentado (p. ej. un hash) impide enviar la respuesta`, () => {
      const secreto = '$argon2id$v=19$m=65536,t=3,p=4$valor-sensible';
      assert.throws(
        () => finish(isProd, { data: { id: 1, nombre: 'Ana', passwordHash: secreto } }),
        (err: Error) => {
          assert.match(err.message, /fuera de contrato en GET \/api\/v1\/usuarios\/:id/);
          assert.match(err.message, /passwordHash/, 'el registro indica el campo afectado');
          assert.doesNotMatch(err.message, /argon2|valor-sensible/, 'el registro nunca incluye el valor');
          return true;
        },
      );
    });

    test(`en ${entorno}, una respuesta conforme se envía en el sobre { data }`, () => {
      assert.deepEqual(finish(isProd, { data: { id: 1, nombre: 'Ana' } }), { data: { id: 1, nombre: 'Ana' } });
    });
  }
});
