import { aNumero } from './format';

export interface FacturaFechas {
  fecha_factura_inicio?: string | null;
  fecha_factura_fin?: string | null;
  periodo?: string | null;
}

export function facturaEnRango(
  f: FacturaFechas,
  desde: string,
  hasta: string
): boolean {
  const desdeT = new Date(desde).getTime();
  const hastaT = new Date(hasta).getTime();

  const enRango = (fecha?: string | null): boolean => {
    if (!fecha) return false;
    const t = new Date(fecha).getTime();
    return !Number.isNaN(t) && t >= desdeT && t <= hastaT;
  };

  return (
    enRango(f.fecha_factura_inicio ?? f.periodo) ||
    enRango(f.fecha_factura_fin)
  );
}

export interface ResumenMesAgregado {
  /** Mes en formato `YYYY-MM`. */
  mes: string;
  importe: number;
  consumo: number;
}

export interface ResumenMesFila {
  mes: string;
  importe: number | string | null;
  consumo?: number | string | null;
}

/** Clave `YYYY-MM` de un mes que puede llegar como `2026-12` o ISO completo. */
export function claveMes(mes: string | null | undefined): string | null {
  if (!mes) return null;
  const clave = String(mes).slice(0, 7);
  return /^\d{4}-\d{2}$/.test(clave) ? clave : null;
}

/**
 * Agrupa el resumen de facturas de suministros por mes.
 *
 * `GET /facturas-suministros/resumen` agrupa por `(mes, linea_id)`, así que
 * Electricidad devuelve varias filas por mes (una por línea). Para pintar una
 * barra por mes hay que sumar importes y consumos de todas las líneas.
 */
export function agruparResumenPorMes(filas: ResumenMesFila[]): ResumenMesAgregado[] {
  const porMes = new Map<string, ResumenMesAgregado>();

  for (const fila of filas) {
    const mes = claveMes(fila.mes);
    if (!mes) continue;
    const importe = aNumero(fila.importe);
    if (importe === null) continue;

    const actual = porMes.get(mes) ?? { mes, importe: 0, consumo: 0 };
    actual.importe += importe;
    actual.consumo += aNumero(fila.consumo) ?? 0;
    porMes.set(mes, actual);
  }

  return [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes));
}
