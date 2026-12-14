import type { ContextoFactura, DatosFactura, ParserFactura } from '../tipos';
import { isoDMY, numeroES } from './formato';
import { extraerTextoPDFConOrigen } from './texto';

// Las facturas antiguas usan guiones (`01-08-2025`) y las nuevas barras
// (`01/08/2025`); se aceptan ambos separadores.
const FECHA = String.raw`\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}`;
const RE_PERIODO = new RegExp(
  String.raw`periodo(?:\s+de\s+facturaci[oó]n)?\s*:\s*(${FECHA})\s*[-–]\s*(${FECHA})`,
  'i',
);
// En la factura real (PDF solo-imagen) el periodo va en la línea del concepto:
// "cuota 01/11/2026 - 30/11/2026".
const RE_PERIODO_CUOTA = new RegExp(
  String.raw`cuota\s*(${FECHA})\s*[-–]\s*(${FECHA})`,
  'i',
);
// Tolera texto entre "importe total" y los dos puntos ("Importe total factura:"),
// pero exige el símbolo `€` para no confundirlo con bases imponibles o IVA.
const RE_IMPORTE = /importe\s+total(?:\s+[^\s:]+){0,3}\s*:\s*([\d.]+,\d{2})\s*€/i;
// En la factura real la fila "Total Factura" tiene varias columnas y el total es
// el último importe de la ventana siguiente.
const RE_TOTAL_FACTURA = /total\s+factura/i;
const RE_IMPORTE_EURO = /([\d.]+,\d{2})\s*€/g;
const VENTANA_TOTAL = 400;

export interface OpcionesParseExcom {
  /** El texto viene del OCR local (PDF solo-imagen). */
  ocr?: boolean;
}

/** Último importe en euros de la ventana que sigue a "Total Factura". */
function importeTotalFactura(texto: string): number | null {
  const etiqueta = RE_TOTAL_FACTURA.exec(texto);
  if (!etiqueta) return null;

  const inicio = etiqueta.index + etiqueta[0].length;
  const ventana = texto.slice(inicio, inicio + VENTANA_TOTAL);
  let importe: number | null = null;
  for (const coincidencia of ventana.matchAll(RE_IMPORTE_EURO)) {
    importe = numeroES(coincidencia[1]);
  }
  return importe;
}

/**
 * Parser determinista de las facturas de internet de Excom: busca el periodo
 * de facturación y el importe total en el texto ya extraído del PDF (o del OCR
 * local cuando el PDF es solo-imagen). Internet no tiene consumo, así que
 * `consumo` y `unidadConsumo` quedan a `null`.
 *
 * La confianza es `alta` solo si el texto viene del PDF y aparecen periodo e
 * importe; con OCR queda en `media` aunque aparezcan ambos (para revisión) y
 * en `baja` si falta alguno. `numeroFactura` y `referencia` quedan a `null`:
 * el OCR no los expone de forma fiable y no se inventan.
 */
export function parseTextoExcom(
  texto: string,
  _ctx: ContextoFactura,
  opts: OpcionesParseExcom = {},
): DatosFactura {
  const ocr = opts.ocr === true;
  const periodo = texto.match(RE_PERIODO) ?? texto.match(RE_PERIODO_CUOTA);
  const coincidenciaImporte = texto.match(RE_IMPORTE);
  const importeValor = coincidenciaImporte
    ? numeroES(coincidenciaImporte[1])
    : importeTotalFactura(texto);
  const completo = periodo !== null && importeValor !== null;

  const datos: Record<string, unknown> = {};
  if (ocr) datos.ocr = true;

  return {
    numeroFactura: null,
    referencia: null,
    periodoInicio: periodo ? isoDMY(periodo[1]) : null,
    periodoFin: periodo ? isoDMY(periodo[2]) : null,
    fechaEmision: null,
    importe: importeValor,
    consumo: null,
    unidadConsumo: null,
    datos,
    confianza: completo ? (ocr ? 'media' : 'alta') : 'baja',
  };
}

export const excomInternet: ParserFactura = {
  nombre: 'excom-internet',
  async parse(pdf, ctx) {
    const { texto, origen } = await extraerTextoPDFConOrigen(pdf);
    return parseTextoExcom(texto, ctx, { ocr: origen === 'ocr' });
  },
};
