import type { ContextoFactura, DatosFactura, ParserFactura } from '../tipos';
import { isoDMY, numeroES } from './formato';
import { extraerTextoPDF } from './texto';

const RE_NUM_FACTURA = /n[úu]mero\s+de\s+factura\s*:\s*([A-Z0-9-]+)/i;
const RE_CONTRATO = /(?:n[úu]mero\s+de\s+)?contrato\s*:\s*(\d+)/i;
const RE_PERIODO =
  /periodo(?:\s+de\s+facturaci[oó]n)?\s*:\s*(\d{2}\/\d{2}\/\d{4})\s*[-–]\s*(\d{2}\/\d{2}\/\d{4})/i;
const RE_CONSUMO = /consumo\s*:\s*([\d.]+)\s*kwh/i;
const RE_IMPORTE = /importe\s+total\s*:\s*([\d.]+,\d{2})\s*€/i;

/**
 * Parser determinista de las facturas de electricidad de Iberdrola: busca el
 * número de factura, el contrato, el periodo, el consumo y el importe total en
 * el texto ya extraído del PDF.
 *
 * Devuelve las fechas tal y como están impresas en la factura. El pipeline de
 * n8n sumaba un día al periodo; aquí no se replica ese desplazamiento: si se
 * confirma con una factura real, se añadirá `desplazamientoDias` con su test.
 *
 * La confianza es `alta` solo si aparecen periodo e importe.
 */
export function parseTextoIberdrola(texto: string, _ctx: ContextoFactura): DatosFactura {
  const numeroFactura = texto.match(RE_NUM_FACTURA);
  const contrato = texto.match(RE_CONTRATO);
  const periodo = texto.match(RE_PERIODO);
  const consumo = texto.match(RE_CONSUMO);
  const importe = texto.match(RE_IMPORTE);

  return {
    numeroFactura: numeroFactura ? numeroFactura[1] : null,
    referencia: contrato ? contrato[1] : null,
    periodoInicio: periodo ? isoDMY(periodo[1]) : null,
    periodoFin: periodo ? isoDMY(periodo[2]) : null,
    fechaEmision: null,
    importe: importe ? numeroES(importe[1]) : null,
    consumo: consumo ? numeroES(consumo[1]) : null,
    unidadConsumo: consumo ? 'kWh' : null,
    datos: {},
    confianza: periodo && importe ? 'alta' : 'baja',
  };
}

export const iberdrolaElectricidad: ParserFactura = {
  nombre: 'iberdrola-electricidad',
  async parse(pdf, ctx) {
    return parseTextoIberdrola(await extraerTextoPDF(pdf), ctx);
  },
};
