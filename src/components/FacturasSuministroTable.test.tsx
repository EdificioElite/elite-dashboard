import { describe, it, expect } from 'vitest';
import { fmtPeriodoFactura } from './FacturasSuministroTable';

describe('fmtPeriodoFactura', () => {
  it('muestra un solo día cuando inicio y fin coinciden', () => {
    const fecha = fmtPeriodoFactura('2025-11-03', '2025-11-03');
    expect(fecha).not.toContain('—');
    expect(fecha).toMatch(/3.*2025/);
  });

  it('muestra el rango cuando el periodo es de varios días', () => {
    expect(fmtPeriodoFactura('2026-10-01', '2026-10-31')).toContain('—');
  });
});
