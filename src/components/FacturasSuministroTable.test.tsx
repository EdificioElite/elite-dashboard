import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import FacturasSuministroTable, { fmtPeriodoFactura } from './FacturasSuministroTable';

describe('fmtPeriodoFactura', () => {
  it('muestra un solo día cuando inicio y fin coinciden', () => {
    const fecha = fmtPeriodoFactura('2025-11-03', '2025-11-03');
    expect(fecha).not.toContain('—');
    expect(fecha).toMatch(/3.*2025/);
  });

  it('muestra el rango cuando el periodo es de varios días', () => {
    expect(fmtPeriodoFactura('2026-10-01', '2026-10-31')).toContain('—');
  });

  it('marca las facturas especiales', () => {
    render(
      <FacturasSuministroTable
        facturas={[
          {
            id: 'especial',
            linea_nombre: 'Aerotermia',
            periodo_inicio: '2025-11-03',
            periodo_fin: '2025-11-03',
            importe: 10.94,
            consumo: null,
            unidad_consumo: null,
            tiene_pdf: true,
            clase_factura: 'especial',
          },
        ]}
        onDescargar={() => {}}
        mostrarLinea
      />,
    );

    expect(screen.getByText('Especial')).toBeInTheDocument();
  });
});
