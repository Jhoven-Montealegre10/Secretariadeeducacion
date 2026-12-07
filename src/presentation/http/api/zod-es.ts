/**
 * Mensajes de validación en español claro para todos los esquemas Zod (formularios del panel, sitio y API).
 *  - Los mensajes propios de un esquema ({ error: '…' }) tienen prioridad y no se tocan.
 *  - Lo que no se traduce aquí cae en la traducción oficial de Zod al español (nunca en inglés).
 *  - Nunca se repite el valor recibido: solo el límite o el formato esperado.
 */
import { z } from 'zod';

type Issue = z.core.$ZodRawIssue;

const plural = (n: number | bigint, uno: string, varios: string) => `${n} ${Number(n) === 1 ? uno : varios}`;

const FORMATS: Record<string, string> = {
  email: 'Ingrese un correo electrónico válido.',
  url: 'Ingrese una dirección web (URL) válida.',
  datetime: 'Ingrese una fecha y hora válidas.',
  date: 'Ingrese una fecha válida (AAAA-MM-DD).',
  time: 'Ingrese una hora válida.',
  uuid: 'El identificador no es válido.',
  regex: 'El formato no es válido.',
};

const TYPES: Record<string, string> = {
  string: 'Debe ser un texto.',
  number: 'Debe ser un número.',
  int: 'Debe ser un número entero.',
  boolean: 'Debe ser verdadero o falso.',
  array: 'Debe ser una lista.',
  object: 'El formato de los datos no es válido.',
  date: 'Ingrese una fecha válida.',
};

export function mensajeEnEspanol(issue: Issue): string | undefined {
  switch (issue.code) {
    case 'invalid_type':
      if (issue.input === undefined || issue.input === null) return 'Este campo es obligatorio.';
      // Campos numéricos que llegan como texto (coerce): un valor vacío o no numérico se convierte en NaN.
      if (typeof issue.input === 'number' && Number.isNaN(issue.input)) return 'Ingrese un número válido.';
      return TYPES[issue.expected] ?? 'El tipo de dato no es válido.';
    case 'too_small': {
      const min = issue.minimum;
      if (issue.origin === 'string') return Number(min) <= 1 ? 'Este campo es obligatorio.' : `Debe tener al menos ${plural(min, 'carácter', 'caracteres')}.`;
      if (issue.origin === 'array' || issue.origin === 'set') return `Seleccione al menos ${plural(min, 'elemento', 'elementos')}.`;
      if (issue.origin === 'number' || issue.origin === 'int' || issue.origin === 'bigint')
        return issue.inclusive === false ? `Debe ser mayor que ${min}.` : `Debe ser mayor o igual a ${min}.`;
      return undefined;
    }
    case 'too_big': {
      const max = issue.maximum;
      if (issue.origin === 'string') return `Debe tener como máximo ${plural(max, 'carácter', 'caracteres')}.`;
      if (issue.origin === 'array' || issue.origin === 'set') return `Seleccione como máximo ${plural(max, 'elemento', 'elementos')}.`;
      if (issue.origin === 'number' || issue.origin === 'int' || issue.origin === 'bigint')
        return issue.inclusive === false ? `Debe ser menor que ${max}.` : `Debe ser menor o igual a ${max}.`;
      return undefined;
    }
    case 'invalid_format':
      return FORMATS[issue.format] ?? 'El formato no es válido.';
    case 'invalid_value':
      return 'Seleccione una opción válida.';
    case 'unrecognized_keys':
      return `${issue.keys.length === 1 ? 'Campo no permitido' : 'Campos no permitidos'}: ${issue.keys.join(', ')}.`;
    case 'not_multiple_of':
      return `Debe ser múltiplo de ${issue.divisor}.`;
    case 'invalid_union':
      return 'El valor no es válido.';
    default:
      return undefined;
  }
}

z.config(z.locales.es());
z.config({ customError: mensajeEnEspanol });
