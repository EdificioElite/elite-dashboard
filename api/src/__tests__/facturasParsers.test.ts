import { describe, it, expect } from 'vitest';
import { getParser } from '../lib/facturas/parsers';
import { parseTextoExcom } from '../lib/facturas/parsers/excom';
import type { ContextoFactura } from '../lib/facturas/tipos';

const ctx = {
  regla: { parser: 'excom-internet' },
  linea: { nombre: 'Internet' },
  email: { messageId: '<a@b>', fecha: new Date('2026-12-02'), asunto: 'Factura', remitente: 'facturas@excom.es' },
  nombreArchivo: 'factura.pdf',
} as unknown as ContextoFactura;

describe('parser Excom', () => {
  it('extrae periodo e importe del texto', () => {
    const texto = `
      Factura de internet
      Periodo de facturación: 01/12/2026 - 31/12/2026
      Importe total: 59,90 €
    `;
    expect(parseTextoExcom(texto, ctx)).toMatchObject({
      periodoInicio: '2026-12-01',
      periodoFin: '2026-12-31',
      importe: 59.9,
      unidadConsumo: null,
      confianza: 'alta',
    });
  });

  it('marca revisar si falta el importe', () => {
    const texto = 'Periodo de facturación: 01/12/2026 - 31/12/2026';
    expect(parseTextoExcom(texto, ctx)).toMatchObject({ importe: null, confianza: 'baja' });
  });

  it('registra el parser por nombre', () => {
    expect(getParser('excom-internet')?.nombre).toBe('excom-internet');
    expect(getParser('no-existe')).toBeNull();
  });
});
