import type { ContextoFactura, DatosFactura, ParserFactura } from '../tipos';
import { isoDMY, numeroES } from './formato';
import { extraerTextoPDF } from './texto';

// "Nº FACTURA:", "N.º FACTURA:", "Nº DE FACTURA:" y el antiguo
// "Número de factura:". El texto de `pdf-parse` llega en una sola línea, así
// que ninguna expresión puede depender de saltos de línea. El OCR de un PDF
// corto puede leer el ordinal como `N*` (por eso se admite `*`).
const RE_NUM_FACTURA =
  /(?:n\s*[.º°*]{0,2}\s*(?:de\s+)?|n[úu]mero\s+(?:de\s+)?)factura\s*:\s*([a-z0-9-]+)/i;
// "Nº DE CONTRATO:" con el fallback a cualquier "contrato:".
const RE_CONTRATO_NUM = /n\s*[.º°*]{0,2}\s*(?:de\s+)?contrato\s*:\s*(\d+)/i;
const RE_CONTRATO = /contrato\s*:\s*(\d+)/i;
const RE_PERIODO =
  /periodo(?:\s+de\s+facturaci[oó]n)?\s*:\s*(\d{2}\/\d{2}\/\d{4})\s*[-–]\s*(\d{2}\/\d{2}\/\d{4})/i;
// La factura real rotula "Energía consumida7.459 kWh" (sin dos puntos ni
// espacio); se admite también el antiguo "Consumo: 3.120 kWh".
const RE_CONSUMO_ENERGIA = /energ[ií]a\s+consumida\s*:?\s*([\d.]+(?:,\d+)?)\s*kwh/i;
const RE_CONSUMO = /consumo\s*:\s*([\d.]+(?:,\d+)?)\s*kwh/i;
// Plantilla nueva (2026): no trae "Energía consumida", sino una gráfica
// "Evolución de consumo" con el total de la factura y dos importes al lado
// (`12.525 kWh 103,56 € 74,34 €`). En el texto extraído esa línea puede quedar
// antes de la propia cabecera, así que se busca por su forma, no por posición.
const RE_CONSUMO_GRAFICA =
  /\b([\d.]+(?:,\d+)?)\s*kwh\s+[\d.]+,\d{2}\s*€\s+[\d.]+,\d{2}\s*€/i;
// Desglose de energía por periodos tarifarios: "P1 3.898 kWh x 0,216573 €/kWh".
// Se usa como último recurso, sumando los periodos presentes.
const RE_CONSUMO_PERIODO = /\bp[1-6]\s+([\d.]+(?:,\d+)?)\s*kwh\s*x/gi;
// "TOTAL IMPORTE FACTURA1.744,77 €" es el total con IVA (sin dos puntos ni
// espacio en la factura real).
const RE_IMPORTE_TOTAL = /total\s+importe\s+factura\s*:?\s*([\d.]+,\d{2})\s*€/i;
// Formato antiguo "Importe total factura: 412,35 €" (y "Importe total: ...").
const RE_IMPORTE_LEGACY =
  /importe\s+total(?:\s+[^\s:]+){0,3}\s*:?\s*([\d.]+,\d{2})\s*€/i;
// "IMPORTE TOTAL1.441,96 €" es la base imponible (pre-IVA). No puede
// confundirse con "TOTAL IMPORTE FACTURA" porque el orden de las palabras
// cambia.
const RE_IMPORTE_SIN_IVA = /importe\s+total\s*:?\s*([\d.]+,\d{2})\s*€/i;
const RE_IVA_PORCENTAJE = /iva\s*([\d.,]+)\s*%/i;
// "IVA21 % s/1.441,96 €302,81 €": tras la base (`s/`) va el importe del IVA.
const RE_IVA_IMPORTE = /iva\s*[\d.,]+\s*%\s*s\/\s*[\d.]+,\d{2}\s*€\s*([\d.]+,\d{2})\s*€/i;
const RE_DIAS_FACTURADOS = /d[ií]as\s+facturados\s*:\s*(\d+)/i;
const RE_POTENCIA = /potencia\s+contratada\s*\(kw\)\s*:\s*([\d.,\s/]+)/i;
const RE_FECHA_EMISION =
  /fecha\s+de\s+emisi[oó]n\s*:\s*(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})/i;

const MESES: Record<string, string> = {
  enero: '01',
  febrero: '02',
  marzo: '03',
  abril: '04',
  mayo: '05',
  junio: '06',
  julio: '07',
  agosto: '08',
  septiembre: '09',
  setiembre: '09',
  octubre: '10',
  noviembre: '11',
  diciembre: '12',
};

/** Convierte "3 de noviembre de 2026" en `2026-11-03`. */
function fechaEmisionISO(dia: string, mes: string, anio: string): string | null {
  const numeroMes = MESES[mes.toLowerCase()];
  if (!numeroMes) return null;
  return `${anio}-${numeroMes}-${dia.padStart(2, '0')}`;
}

/**
 * Suma los kWh de los periodos tarifarios (`P1`…`P6`) del bloque de energía.
 * Devuelve `null` si no encuentra ninguno. Redondea a 3 decimales, el mismo
 * límite de `facturas_suministro.consumo`.
 */
function consumoPorPeriodos(texto: string): number | null {
  let total = 0;
  let encontrado = false;
  for (const coincidencia of texto.matchAll(RE_CONSUMO_PERIODO)) {
    const valor = numeroES(coincidencia[1]);
    if (Number.isFinite(valor)) {
      total += valor;
      encontrado = true;
    }
  }
  return encontrado ? Math.round(total * 1000) / 1000 : null;
}

/**
 * Parser determinista de las facturas de electricidad de Iberdrola: busca el
 * número de factura, el contrato, el periodo, el consumo, el importe total
 * (con IVA), la fecha de emisión y los desgloses legibles en el texto ya
 * extraído del PDF.
 *
 * Devuelve las fechas tal y como están impresas en la factura. El pipeline de
 * n8n sumaba un día al periodo; aquí no se replica ese desplazamiento.
 *
 * La confianza es `alta` solo si aparecen periodo, importe y número de factura;
 * si falta cualquiera de los tres, queda en `baja` para revisión humana.
 */
export function parseTextoIberdrola(texto: string, _ctx: ContextoFactura): DatosFactura {
  const numeroFactura = texto.match(RE_NUM_FACTURA);
  const contrato = texto.match(RE_CONTRATO_NUM) ?? texto.match(RE_CONTRATO);
  const periodo = texto.match(RE_PERIODO);
  const consumoExplicito = texto.match(RE_CONSUMO_ENERGIA) ?? texto.match(RE_CONSUMO);
  const consumoGrafica = texto.match(RE_CONSUMO_GRAFICA);
  const importeConIva = texto.match(RE_IMPORTE_TOTAL);
  const importeLegacy = texto.match(RE_IMPORTE_LEGACY);
  const importeSinIva = texto.match(RE_IMPORTE_SIN_IVA);
  const importe = importeConIva ?? importeLegacy ?? importeSinIva;
  const fechaEmision = texto.match(RE_FECHA_EMISION);

  // Orden: etiqueta explícita (formatos antiguos), total de la gráfica
  // (plantilla 2026) y, si falta, suma de P1…P6.
  const consumoNumerico = consumoExplicito
    ? numeroES(consumoExplicito[1])
    : consumoGrafica
      ? numeroES(consumoGrafica[1])
      : consumoPorPeriodos(texto);
  const consumo =
    consumoNumerico !== null && Number.isFinite(consumoNumerico) ? consumoNumerico : null;

  const datos: Record<string, unknown> = {};
  if (importeSinIva) datos.importeSinIva = numeroES(importeSinIva[1]);
  const ivaPorcentaje = texto.match(RE_IVA_PORCENTAJE);
  if (ivaPorcentaje) datos.ivaPorcentaje = numeroES(ivaPorcentaje[1]);
  const ivaImporte = texto.match(RE_IVA_IMPORTE);
  if (ivaImporte) datos.ivaImporte = numeroES(ivaImporte[1]);
  const diasFacturados = texto.match(RE_DIAS_FACTURADOS);
  if (diasFacturados) datos.diasFacturados = Number(diasFacturados[1]);
  const potencia = texto.match(RE_POTENCIA);
  if (potencia) {
    const valores = potencia[1]
      .split('/')
      .map((valor) => valor.trim())
      .filter((valor) => /^[\d.,]+$/.test(valor))
      .map(numeroES)
      .filter((valor) => Number.isFinite(valor));
    if (valores.length > 0) datos.potencia = valores;
  }

  return {
    numeroFactura: numeroFactura ? numeroFactura[1] : null,
    referencia: contrato ? contrato[1] : null,
    periodoInicio: periodo ? isoDMY(periodo[1]) : null,
    periodoFin: periodo ? isoDMY(periodo[2]) : null,
    fechaEmision: fechaEmision
      ? fechaEmisionISO(fechaEmision[1], fechaEmision[2], fechaEmision[3])
      : null,
    importe: importe ? numeroES(importe[1]) : null,
    consumo,
    unidadConsumo: consumo !== null ? 'kWh' : null,
    datos,
    confianza: periodo && importe && numeroFactura ? 'alta' : 'baja',
  };
}

export const iberdrolaElectricidad: ParserFactura = {
  nombre: 'iberdrola-electricidad',
  async parse(pdf, ctx) {
    return parseTextoIberdrola(await extraerTextoPDF(pdf), ctx);
  },
};
