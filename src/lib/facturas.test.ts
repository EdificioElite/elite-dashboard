import { describe, it, expect } from 'vitest';
import { agruparResumenPorMes, claveMes } from './facturas';

describe('agruparResumenPorMes', () => {
  it('suma importes y consumos de varias líneas del mismo mes', () => {
    const resumen = [
      { mes: '2026-10', importe: '400.25', consumo: '3120' },
      { mes: '2026-10', importe: 95.5, consumo: 10 },
      { mes: '2026-09', importe: 100, consumo: null },
    ];

    expect(agruparResumenPorMes(resumen)).toEqual([
      { mes: '2026-09', importe: 100, consumo: 0 },
      { mes: '2026-10', importe: 495.75, consumo: 3130 },
    ]);
  });

  it('acepta meses ISO y descarta los importes nulos', () => {
    expect(
      agruparResumenPorMes([
        { mes: '2026-12-01T00:00:00.000Z', importe: 10 },
        { mes: '2026-12', importe: null },
      ])
    ).toEqual([{ mes: '2026-12', importe: 10, consumo: 0 }]);
  });

  it('devuelve una lista vacía sin filas válidas', () => {
    expect(agruparResumenPorMes([])).toEqual([]);
  });
});

describe('claveMes', () => {
  it('normaliza a YYYY-MM y rechaza valores no válidos', () => {
    expect(claveMes('2026-12')).toBe('2026-12');
    expect(claveMes('2026-12-01T00:00:00.000Z')).toBe('2026-12');
    expect(claveMes('')).toBeNull();
    expect(claveMes(null)).toBeNull();
  });
});
