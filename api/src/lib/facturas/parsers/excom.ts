import type { ContextoFactura, DatosFactura, ParserFactura } from '../tipos';
import { isoDMY, numeroES } from './formato';
import { extraerTextoPDF } from './texto';

const RE_PERIODO =
  /periodo(?:\s+de\s+facturaci[oó]n)?\s*:\s*(\d{2}\/\d{2}\/\d{4})\s*[-–]\s*(\d{2}\/\d{2}\/\d{4})/i;
// Tolera texto entre "importe total" y los dos puntos ("Importe total factura:"),
// pero exige el símbolo `€` para no confundirlo con bases imponibles o IVA.
const RE_IMPORTE = /importe\s+total(?:\s+[^\s:]+){0,3}\s*:\s*([\d.]+,\d{2})\s*€/i;

/**
 * Parser determinista de las facturas de internet de Excom: busca el periodo
 * de facturación y el importe total en el texto ya extraído del PDF.
 * Internet no tiene consumo, así que `consumo` y `unidadConsumo` quedan a
 * `null`. La confianza es `alta` solo si aparecen periodo e importe.
 */
export function parseTextoExcom(texto: string, _ctx: ContextoFactura): DatosFactura {
  const periodo = texto.match(RE_PERIODO);
  const importe = texto.match(RE_IMPORTE);
  return {
    numeroFactura: null,
    referencia: null,
    periodoInicio: periodo ? isoDMY(periodo[1]) : null,
    periodoFin: periodo ? isoDMY(periodo[2]) : null,
    fechaEmision: null,
    importe: importe ? numeroES(importe[1]) : null,
    consumo: null,
    unidadConsumo: null,
    datos: {},
    confianza: periodo && importe ? 'alta' : 'baja',
  };
}

export const excomInternet: ParserFactura = {
  nombre: 'excom-internet',
  async parse(pdf, ctx) {
    return parseTextoExcom(await extraerTextoPDF(pdf), ctx);
  },
};
