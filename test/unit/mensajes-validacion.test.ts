/** Los mensajes de validación que ve el usuario están en español claro, sin texto técnico en inglés. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { z } from 'zod';
import { zodDetails } from '../../src/presentation/http/api/api.interceptor';
import { UserCreate } from '../../src/presentation/http/api/schemas/admin.schemas';

const ENGLISH = /too small|too big|expected|invalid input|unrecognized|received|characters|string|number/i;

function mensajes(schema: z.ZodType, input: unknown): Record<string, string> {
  const r = schema.safeParse(input);
  if (r.success) return assert.fail('la validación debía fallar');
  return Object.fromEntries(zodDetails(r.error).map((d) => [d.campo, d.mensaje]));
}

describe('Mensajes de validación en español', () => {
  test('formulario de usuario del panel: longitud mínima, correo, campo obligatorio y campo no permitido', () => {
    const m = mensajes(UserCreate, { email: 'no-es-correo', nombre: 'Al', extra: 1 });
    assert.equal(m.nombre, 'Debe tener al menos 3 caracteres.');
    assert.equal(m.email, 'Ingrese un correo electrónico válido.');
    assert.equal(m.rolId, 'Ingrese un número válido.', 'identificador numérico ausente o no numérico');
    assert.equal(mensajes(UserCreate, { nombre: 'Ana María', rolId: 2 }).email, 'Este campo es obligatorio.');
    assert.equal(m.body, 'Campo no permitido: extra.');
    for (const texto of Object.values(m)) assert.doesNotMatch(texto, ENGLISH, texto);
  });

  test('números, listas, opciones y formatos', () => {
    const s = z.strictObject({
      edad: z.number().int().positive().max(120),
      cantidad: z.number().int(),
      etiquetas: z.array(z.string()).min(1).max(2),
      estado: z.enum(['borrador', 'publicado']),
      web: z.url(),
      fecha: z.iso.date(),
      corto: z.string().max(3),
    });
    const m = mensajes(s, { edad: 0, cantidad: 1.5, etiquetas: ['a', 'b', 'c'], estado: 'otro', web: 'no', fecha: 'ayer', corto: 'largo' });
    assert.equal(m.edad, 'Debe ser mayor que 0.');
    assert.equal(m.cantidad, 'Debe ser un número entero.');
    assert.equal(m.etiquetas, 'Seleccione como máximo 2 elementos.');
    assert.equal(m.estado, 'Seleccione una opción válida.');
    assert.equal(m.web, 'Ingrese una dirección web (URL) válida.');
    assert.equal(m.fecha, 'Ingrese una fecha válida (AAAA-MM-DD).');
    assert.equal(m.corto, 'Debe tener como máximo 3 caracteres.');
    assert.equal(mensajes(z.number().max(10), 11).body, 'Debe ser menor o igual a 10.');
    assert.equal(mensajes(z.string(), 5).body, 'Debe ser un texto.');
    for (const texto of Object.values(m)) assert.doesNotMatch(texto, ENGLISH, texto);
  });

  test('el mensaje nunca repite el valor recibido', () => {
    const m = mensajes(z.strictObject({ correo: z.email() }), { correo: 'dato-sensible-123' });
    assert.doesNotMatch(m.correo, /dato-sensible-123/);
  });

  test('un mensaje propio del esquema tiene prioridad sobre la traducción general', () => {
    const s = z.strictObject({ slug: z.string().regex(/^[a-z-]+$/, { error: 'Solo minúsculas y guiones.' }) });
    assert.equal(mensajes(s, { slug: 'ABC' }).slug, 'Solo minúsculas y guiones.');
  });
});
