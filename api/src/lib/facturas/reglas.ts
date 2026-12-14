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
