import { describe, it, expect } from 'vitest';
import { getParser } from '../lib/facturas/parsers';
import { parseTextoIberdrola } from '../lib/facturas/parsers/iberdrola';
import { canalAgua } from '../lib/facturas/parsers/canal';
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

  it('lee el consumo con decimales sin dejarlo a null', () => {
    const conDecimales = `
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
