import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { getParser } from '../lib/facturas/parsers';
import { parseTextoIberdrola } from '../lib/facturas/parsers/iberdrola';
import { canalAgua } from '../lib/facturas/parsers/canal';
import { extraerTextoPDF } from '../lib/facturas/parsers/texto';
import type { ContextoFactura } from '../lib/facturas/tipos';

const ctx = {
  regla: { parser: 'iberdrola-electricidad' },
  linea: { nombre: 'Aerotermia', referencia: '898418392' },
  email: {
    messageId: '<a@b>',
    fecha: new Date('2026-11-02'),
    asunto: 'Factura',
    remitente: 'facturas@iberdrola.es',
  },
  nombreArchivo: 'factura.pdf',
} as unknown as ContextoFactura;

const texto = `
  Factura de electricidad
  Número de factura: FE-2026-10-123
  Número de contrato: 898418392
  Periodo de facturación: 01/10/2026 - 31/10/2026
  Días facturados: 31
  Consumo: 3.120 kWh
  Importe total: 412,35 €
`;

describe('parser Iberdrola electricidad', () => {
  it('extrae los campos de Iberdrola', () => {
    expect(parseTextoIberdrola(texto, ctx)).toMatchObject({
      numeroFactura: 'FE-2026-10-123',
      referencia: '898418392',
      periodoInicio: '2026-10-01',
      periodoFin: '2026-10-31',
      importe: 412.35,
      consumo: 3120,
      unidadConsumo: 'kWh',
      confianza: 'alta',
    });
  });

  it('marca revisar si falta el importe', () => {
    expect(parseTextoIberdrola('Número de contrato: 898418392', ctx)).toMatchObject({
      importe: null,
      confianza: 'baja',
    });
  });

  it('marca revisar si falta el periodo', () => {
    expect(parseTextoIberdrola('Importe total: 412,35 €', ctx)).toMatchObject({
      periodoInicio: null,
      periodoFin: null,
      importe: 412.35,
      confianza: 'baja',
    });
  });

  it('acepta texto entre "importe total" y los dos puntos', () => {
    expect(parseTextoIberdrola('Importe total factura: 412,35 €', ctx)).toMatchObject({
      importe: 412.35,
    });
  });

  it('lee el total de la sección "Evolución de consumo" de la plantilla 2026', () => {
    const plantilla2026 = `
      Nº FACTURA: FE-2026-06-123
      PERIODO DE FACTURACIÓN: 01/06/2026 - 30/06/2026
      INFORMACIÓN SOBRE CONSUMO
      EVOLUCIÓN DE CONSUMO (kWh)
      12.525 kWh 103,56 € 74,34 €
      Consumo total de esta factura.
      TOTAL IMPORTE FACTURA1.744,77 €
    `;
    expect(parseTextoIberdrola(plantilla2026, ctx)).toMatchObject({
      consumo: 12525,
      unidadConsumo: 'kWh',
      confianza: 'alta',
    });
  });

  it('suma los kWh de P1…P6 cuando no hay total explícito', () => {
    const porPeriodos = `
      Nº FACTURA: FE-2026-05-123
      PERIODO DE FACTURACIÓN: 01/05/2026 - 31/05/2026
      P1 489,75 kWh x 0,10222 €/kWh 50,06 €
      P5 349,75 kWh x 0,095284 €/kWh 33,33 €
      P6 1.230,27 kWh x 0,106738 €/kWh 131,30 €
      TOTAL IMPORTE FACTURA214,88 €
    `;
    expect(parseTextoIberdrola(porPeriodos, ctx)).toMatchObject({
      consumo: 2069.77,
      unidadConsumo: 'kWh',
      confianza: 'alta',
    });
  });

  it('lee el consumo con decimales sin dejarlo a null', () => {
    const conDecimales = `
      Nº FACTURA: FE-2026-10-123
      Periodo de facturación: 01/10/2026 - 31/10/2026
      Consumo: 3.120,5 kWh
      Importe total: 412,35 €
    `;
    expect(parseTextoIberdrola(conDecimales, ctx)).toMatchObject({
      consumo: 3120.5,
      unidadConsumo: 'kWh',
      confianza: 'alta',
    });
  });

  it('registra los parsers de eléctrica y agua', () => {
    expect(getParser('iberdrola-electricidad')?.nombre).toBe('iberdrola-electricidad');
    expect(getParser('canal-agua')?.nombre).toBe('canal-agua');
  });
});

// Etiquetas y formato reales de Iberdrola (factura anonimizada): todo el texto
// llega en una sola línea, sin espacio entre la etiqueta y el valor.
const textoIberdrolaReal = `
  FACTURA DE ELECTRICIDAD
  Nº DE CONTRATO: 123456789
  PERIODO DE FACTURACIÓN: 01/10/2026 - 31/10/2026
  Nº FACTURA: 99999999999999999
  DIAS FACTURADOS: 31
  FECHA DE EMISIÓN: 3 de noviembre de 2026
  RESUMEN DE FACTURA
  IMPORTE TOTAL1.233,06 €
  IVA21 % s/1.233,06 €258,94 €
  TOTAL IMPORTE FACTURA1.492,00 €
  Energía consumida5.432 kWh x 0,227 €/kWh1.233,06 €
  Potencia contratada (kW):10 / 10 / 10 / 10 / 10 / 10
`;

describe('parser Iberdrola con etiquetas reales', () => {
  it('extrae número, contrato, periodo, total con IVA, consumo y fecha de emisión', () => {
    expect(parseTextoIberdrola(textoIberdrolaReal, ctx)).toMatchObject({
      numeroFactura: '99999999999999999',
      referencia: '123456789',
      periodoInicio: '2026-10-01',
      periodoFin: '2026-10-31',
      fechaEmision: '2026-11-03',
      importe: 1492,
      consumo: 5432,
      unidadConsumo: 'kWh',
      confianza: 'alta',
      datos: {
        importeSinIva: 1233.06,
        ivaPorcentaje: 21,
        ivaImporte: 258.94,
        diasFacturados: 31,
        potencia: [10, 10, 10, 10, 10, 10],
      },
    });
  });

  it('acepta las variantes de la etiqueta del número de factura', () => {
    for (const etiqueta of ['Nº FACTURA', 'N.º FACTURA', 'Nº DE FACTURA']) {
      const texto = `${etiqueta}: FE-2026-10-123`;
      expect(parseTextoIberdrola(texto, ctx).numeroFactura).toBe('FE-2026-10-123');
    }
  });

  it('usa IMPORTE TOTAL como importe si falta el total con IVA', () => {
    const sinTotal = `
      PERIODO DE FACTURACIÓN: 01/10/2026 - 31/10/2026
      Nº FACTURA: FE-2026-10-123
      IMPORTE TOTAL1.233,06 €
    `;
    expect(parseTextoIberdrola(sinTotal, ctx)).toMatchObject({
      importe: 1233.06,
      datos: { importeSinIva: 1233.06 },
    });
  });

  it('marca revisar si hay periodo e importe pero falta el número de factura', () => {
    const sinNumero = `
      PERIODO DE FACTURACIÓN: 01/10/2026 - 31/10/2026
      TOTAL IMPORTE FACTURA1.492,00 €
    `;
    expect(parseTextoIberdrola(sinNumero, ctx)).toMatchObject({
      numeroFactura: null,
      importe: 1492,
      confianza: 'baja',
    });
  });
});

describe('parser Iberdrola sobre PDF anonimizado', () => {
  it('extrae los campos del PDF con el mismo diseño que la factura real', async () => {
    const pdf = readFileSync(
      join(process.cwd(), 'src', '__tests__', 'fixtures', 'factura-iberdrola-anonimizada.pdf')
    );
    const texto = await extraerTextoPDF(pdf);
    expect(parseTextoIberdrola(texto, ctx)).toMatchObject({
      numeroFactura: '99999999999999999',
      referencia: '123456789',
      periodoInicio: '2026-10-01',
      periodoFin: '2026-10-31',
      fechaEmision: '2026-11-03',
      importe: 1492,
      consumo: 5432,
      unidadConsumo: 'kWh',
      confianza: 'alta',
      datos: {
        importeSinIva: 1233.06,
        ivaPorcentaje: 21,
        ivaImporte: 258.94,
        diasFacturados: 31,
        potencia: [10, 10, 10, 10, 10, 10],
      },
    });
  });
});

describe('esqueleto de Canal agua', () => {
  it('devuelve confianza baja y no inventa datos', async () => {
    const datos = await canalAgua.parse(Buffer.from('%PDF-1.4'), ctx);
    expect(datos).toMatchObject({
      importe: null,
      consumo: null,
      unidadConsumo: null,
      confianza: 'baja',
      datos: { pendiente: 'formato sin validar' },
    });
  });
});
