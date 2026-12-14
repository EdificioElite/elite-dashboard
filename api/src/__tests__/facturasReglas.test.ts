import { describe, it, expect } from 'vitest';
import {
  coincideRegla,
  elegirRegla,
  resolverLinea,
  resolverLineaDesdeDatos,
} from '../lib/facturas/reglas';
import type { LineaSuministro, ReglaCorreo } from '../lib/facturas/tipos';

const regla = (over: Partial<ReglaCorreo> = {}): ReglaCorreo => ({
  id: 1, nombre: 'Iberdrola', activa: true, tipo: 'electricidad',
  proveedor: 'iberdrola', remitente: 'iberdrola', asunto: 'factura',
  carpetaImap: null, modo: 'adjunto', adjuntoPatron: '\\.pdf$',
  enlaceSelector: null, parser: 'iberdrola-electricidad', prioridad: 10,
  ultimaSincronizacion: null, ...over,
});

const linea = (over: Partial<LineaSuministro> = {}): LineaSuministro => ({
  id: 1, tipo: 'electricidad', referencia: '898418392', nombre: 'Aerotermia',
  carpetaDrive: 'Electricidad/Aerotermia', color: '#A6754B', activa: true, ...over,
});

describe('coincideRegla', () => {
  it('casa remitente y asunto sin distinguir mayúsculas', () => {
    expect(coincideRegla(regla(), { remitente: 'Facturas@Iberdrola.es', asunto: 'Tu FACTURA de luz' })).toBe(true);
  });

  it('ignora los campos nulos', () => {
    expect(coincideRegla(regla({ remitente: null }), { remitente: 'x', asunto: 'factura' })).toBe(true);
  });

  it('no casa si el asunto no coincide', () => {
    expect(coincideRegla(regla(), { remitente: 'iberdrola', asunto: 'bienvenido' })).toBe(false);
  });
});

describe('elegirRegla', () => {
  it('elige la de menor prioridad entre las que casan', () => {
    const a = regla({ id: 1, nombre: 'A', prioridad: 20 });
    const b = regla({ id: 2, nombre: 'B', prioridad: 10 });
    expect(elegirRegla([a, b], { remitente: 'iberdrola', asunto: 'factura' })?.id).toBe(2);
  });

  it('devuelve null si ninguna casa', () => {
    expect(elegirRegla([regla()], { remitente: 'otro', asunto: 'factura' })).toBeNull();
  });
});

describe('resolverLinea', () => {
  it('resuelve por tipo y referencia', () => {
    expect(resolverLinea([linea()], 'electricidad', '898418392')?.nombre).toBe('Aerotermia');
  });

  it('devuelve null si no hay referencia y hay varias líneas del tipo', () => {
    expect(resolverLinea([linea(), linea({ id: 2, referencia: '898417788', nombre: 'Garaje' })], 'electricidad', null)).toBeNull();
    expect(resolverLinea([linea()], 'electricidad', '000')).toBeNull();
  });

  it('resuelve la única línea del tipo si no hay referencia', () => {
    expect(resolverLinea([linea({ tipo: 'internet', referencia: '', nombre: 'Internet' })], 'internet', null)?.nombre).toBe('Internet');
  });

  it('resuelve por contrato cuando la referencia es el CUPS', () => {
    expect(
      resolverLineaDesdeDatos([linea()], 'electricidad', {
        referencia: 'ES 0022 0000 0133 3432 EV',
        datos: { contrato: '898418392' },
      })?.nombre,
    ).toBe('Aerotermia');
  });

  it('no resuelve por el único candidato si la referencia no casa', () => {
    expect(
      resolverLineaDesdeDatos([linea()], 'electricidad', {
        referencia: 'ES 0000',
        datos: { contrato: '000' },
      }),
    ).toBeNull();
  });
});
