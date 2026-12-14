import type { LineaSuministro, ReglaCorreo, TipoSuministro } from './tipos';

function casa(patron: string | null, valor: string): boolean {
  if (patron === null || patron === '') return true;
  return new RegExp(patron, 'i').test(valor);
}

export function coincideRegla(
  regla: ReglaCorreo,
  correo: { remitente: string; asunto: string },
): boolean {
  return casa(regla.remitente, correo.remitente) && casa(regla.asunto, correo.asunto);
}

export function elegirRegla(
  reglas: ReglaCorreo[],
  correo: { remitente: string; asunto: string },
): ReglaCorreo | null {
  return [...reglas]
    .filter((r) => r.activa && coincideRegla(r, correo))
    .sort((a, b) => a.prioridad - b.prioridad || a.id - b.id)[0] ?? null;
}

export function resolverLinea(
  lineas: LineaSuministro[],
  tipo: TipoSuministro,
  referencia: string | null,
): LineaSuministro | null {
  const candidatas = lineas.filter((l) => l.activa && l.tipo === tipo);
  if (referencia) return candidatas.find((l) => l.referencia === referencia) ?? null;
  return candidatas.length === 1 ? candidatas[0] : null;
}

/**
 * Resuelve la línea probando primero `referencia` y después los
 * identificadores que el parser o Gemini pueden haber dejado en `datos`
 * (`contrato`, `cups`). Así una factura cuyo `referencia` es el CUPS no se
 * queda sin línea si el contrato viene en `datos.contrato`.
 */
export function resolverLineaDesdeDatos(
  lineas: LineaSuministro[],
  tipo: TipoSuministro,
  datos: { referencia: string | null; datos?: Record<string, unknown> | null },
): LineaSuministro | null {
  const candidatas = [datos.referencia, datos.datos?.contrato, datos.datos?.cups]
    .filter((valor): valor is string => typeof valor === 'string' && valor.trim() !== '')
    .map((valor) => valor.trim());

  if (candidatas.length === 0) return resolverLinea(lineas, tipo, null);
  for (const referencia of candidatas) {
    const linea = resolverLinea(lineas, tipo, referencia);
    if (linea) return linea;
  }
  return null;
}
