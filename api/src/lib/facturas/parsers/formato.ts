/**
 * Helpers de formato compartidos por los parsers de facturas.
 */

/** Convierte `DD/MM/YYYY` (o `DD-MM-YYYY`) a ISO (`YYYY-MM-DD`). */
export function isoDMY(dmy: string): string {
  const [d, m, y] = dmy.split(/[/.-]/);
  return `${y}-${m}-${d}`;
}

/** Convierte un importe en formato español (`1.234,56`) a número (`1234.56`). */
export function numeroES(es: string): number {
  return Number(es.replace(/\./g, '').replace(',', '.'));
}
