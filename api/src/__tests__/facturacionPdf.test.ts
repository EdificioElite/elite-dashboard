import { describe, it, expect } from 'vitest';
import pdf from 'pdf-parse/lib/pdf-parse.js';
import { generarPdfRecibo } from '../lib/facturacion/pdf';
import { CAMPOS_PLANTILLA } from '../lib/facturacion/plantillaRecibo';
import type {
  ParametrosFacturacion,
  PeriodoCalculado,
  ReciboCalculado,
} from '../lib/facturacion/tipos';

const parametros: ParametrosFacturacion = {
  lineaSuministroId: 1,
  porcentajeFijo: 0.3,
  porcentajeVariable: 0.7,
  kwhM3Acs: 46.5,
  importeM3Acs: 2,
  desplazamientoDiasPeriodo: 1,
  maxDesfaseLecturaMinutos: 720,
  maxIntentosEmail: 3,
  envioEmailActivo: false,
};

const recibo: ReciboCalculado = {
  idFactura: 'FACT-2026-0001-6D',
  piso: '6D',
  nombre: 'María Peña Núñez',
  email: 'maria.pena@example.com',
  enviarEmail: true,
  coeficienteVivienda: 0.0263,
  porcentajeCoeficienteVivienda: 2.63,
  deviceIdentifications: ['CONT-0001'],
  devicePositionIni: '6D',
  devicePositionFin: '6D',
  // 01/04/2026 22:00 UTC = 02/04/2026 00:00 en Europe/Madrid (CEST)
  lecturaInicio: new Date('2026-04-01T22:00:00.000Z'),
  // 01/05/2026 22:00 UTC = 02/05/2026 00:00 en Europe/Madrid (CEST)
  lecturaFin: new Date('2026-05-01T22:00:00.000Z'),
  kwhCalorInicial: 5000,
  kwhCalorFinal: 6000,
  kwhFrioInicial: 1000,
  kwhFrioFinal: 1500,
  m3AcsInicial: 10.123,
  m3AcsFinal: 14.6,
  kwhCalor: 1000,
  kwhFrio: 500,
  m3Acs: 4.477,
  kwhAcs: 208,
  importeFijo: 11.51,
  importeVariableCalor: 95.39,
  importeVariableFrio: 47.69,
  importeVariableAcs: 19.85,
  importeAcs: 8.96,
  importeTotal: 183.4,
};

const periodo: PeriodoCalculado = {
  numeroFactura: 'FACT-2026-0001',
  periodoInicio: '2026-04-01',
  periodoFin: '2026-05-01',
  fechaInicio: '2026-04-02',
  fechaFin: '2026-05-02',
  importeFacturaElectrica: 1458.59,
  importeTotalFijo: 437.58,
  importeTotalVariable: 1021.02,
  importeKwh: 0.095386,
  kwhTotalCalor: 8000,
  kwhTotalFrio: 1000,
  kwhTotalAcs: 1704,
  kwhTotalViviendas: 10704,
  m3TotalAcs: 36.645,
  parametros,
  recibos: [recibo],
};

function plano(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim();
}

async function extraerTexto(buffer: Buffer): Promise<string> {
  const resultado = await pdf(new Uint8Array(buffer));
  return resultado.text;
}

describe('generarPdfRecibo', () => {
  it('genera un PDF válido con cabecera, datos, conceptos, total y explicación', async () => {
    const buffer = await generarPdfRecibo(periodo, recibo);

    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    const texto = await extraerTexto(buffer);
    const textoPlano = plano(texto);

    // Cabecera y datos del emisor/titular
    expect(textoPlano).toContain('Recibo Aerotermia');
    expect(textoPlano).toContain('C.P. Edificio Élite');
    expect(textoPlano).toContain('Calle Pío del Río Hortega 46');
    expect(textoPlano).toContain('28052, Madrid (España)');
    expect(textoPlano).toContain('cpedificioelite@gmail.com');
    expect(textoPlano).toContain('https://edificioelite.com');
    expect(textoPlano).toContain('Nº de Recibo.: FACT-2026-0001-6D');
    expect(textoPlano).toMatch(/Fecha de emisión: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
    expect(textoPlano).toContain('Fecha de inicio: 02/04/2026');
    expect(textoPlano).toContain('Fecha de fin: 02/05/2026');
    expect(textoPlano).toContain('María Peña Núñez');
    expect(textoPlano).toContain('6D');
    expect(textoPlano).toContain('maria.pena@example.com');
    expect(textoPlano).toContain('Coeficiente: 2,63 %');
    expect(textoPlano).toContain('Contador: CONT-0001');

    // Tabla de conceptos con formato europeo
    expect(textoPlano).toContain('Descripción');
    expect(textoPlano).toContain('Cantidad');
    expect(textoPlano).toContain('Precio Unitario');
    expect(textoPlano).toContain('Importe');
    expect(textoPlano).toContain('Término Fijo');
    expect(textoPlano).toContain('2,63 %');
    expect(textoPlano).toContain('437,58 €');
    expect(textoPlano).toContain('11,51 €');
    expect(textoPlano).toContain('Término Variable:');
    expect(textoPlano).toContain('Calefacción');
    expect(textoPlano).toContain('1.000 kWh');
    expect(textoPlano).toContain('0,095386 €');
    expect(textoPlano).toContain('95,39 €');
    expect(textoPlano).toContain('Refrigeración');
    expect(textoPlano).toContain('500 kWh');
    expect(textoPlano).toContain('47,69 €');
    expect(textoPlano).toContain('ACS');
    expect(textoPlano).toContain('4,477 x 46,5 = 208 kWh');
    expect(textoPlano).toContain('19,85 €');
    expect(textoPlano).toContain('Agua Caliente (ACS)');
    expect(textoPlano).toContain('4,477 m³');
    expect(textoPlano).toContain('2,00 €');
    expect(textoPlano).toContain('8,96 €');
    expect(textoPlano).toContain('Total: 183,40 €');

    // Bloque de explicación, importes generales y lecturas
    expect(textoPlano).toContain('¿Cómo se ha calculado?');
    expect(textoPlano).toContain('Importes y Lecturas Generales:');
    expect(textoPlano).toContain('Factura Eléctrica Aerotermia: FACT-2026-0001');
    expect(textoPlano).toContain('Importe Eléctrico Aerotermia: 1.458,59 €');
    expect(textoPlano).toContain('Importe Fijo (30%): 437,58 €');
    expect(textoPlano).toContain('Importe Variable (70%): 1.021,02 €');
    expect(textoPlano).toContain('kWh totales: 10.704 kWh');
    expect(textoPlano).toContain('Tus lecturas:');
    expect(textoPlano).toContain('Inicial');
    expect(textoPlano).toContain('Final');
    expect(textoPlano).toContain('Fecha y Hora');
    expect(textoPlano).toContain('02/04/2026 00:00');
    expect(textoPlano).toContain('02/05/2026 00:00');
    expect(textoPlano).toContain('m³ ACS');
    expect(textoPlano).toContain('10,123 m³');
    expect(textoPlano).toContain('14,6 m³');
    expect(textoPlano).toContain('kWh Frío');
    expect(textoPlano).toContain('1.000 kWh');
    expect(textoPlano).toContain('1.500 kWh');
    expect(textoPlano).toContain('kWh Calor');
    expect(textoPlano).toContain('5.000 kWh');
    expect(textoPlano).toContain('6.000 kWh');
    expect(textoPlano).toContain('Explicación:');
    expect(textoPlano).toContain('El Término Fijo se obtiene multiplicando tu coeficiente individual por el 30%');
    expect(textoPlano).toContain('El Término Variable corresponde al 70% restante');
    expect(textoPlano).toContain('× 46,5');
    expect(textoPlano).toContain('46,5 kWh/m³');
    expect(textoPlano).toContain('2,00 €/m³');
    expect(textoPlano).toContain('Canal de Isabel II');

    // No deben quedar marcadores literales de la plantilla
    expect(texto).not.toContain('_nombre_');
    expect(texto).not.toMatch(/_importe_[a-z_]+_/);
    expect(texto).not.toMatch(/_[a-záéíóúñ]+_/i);
  });

  it('define los 35 campos de la plantilla de Google Docs', () => {
    expect(CAMPOS_PLANTILLA).toHaveLength(35);
    expect(new Set(CAMPOS_PLANTILLA).size).toBe(35);
  });

  it('muestra varios contadores y no imprime null/undefined si faltan datos opcionales', async () => {
    const reciboIncompleto: ReciboCalculado = {
      ...recibo,
      nombre: null,
      email: null,
      deviceIdentifications: ['CONT-0001', 'CONT-0002'],
      importeTotal: 0,
    };

    const buffer = await generarPdfRecibo(periodo, reciboIncompleto);
    const textoPlano = plano(await extraerTexto(buffer));

    expect(textoPlano).toContain('Contador: CONT-0001, CONT-0002');
    expect(textoPlano).toContain('Total: 0,00 €');
    expect(textoPlano).not.toContain('null');
    expect(textoPlano).not.toContain('undefined');
  });
});
