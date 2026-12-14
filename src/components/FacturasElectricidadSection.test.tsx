import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import FacturasElectricidadSection from './FacturasElectricidadSection';

vi.mock('../api/client', () => ({
  downloadFacturaSuministroPDF: vi.fn(),
}));

const facturas = [
  {
    id: 'aero-oct',
    linea_id: 1,
    linea_nombre: 'Aerotermia',
    linea_color: '#A6754B',
    periodo_inicio: '2026-10-01',
    periodo_fin: '2026-10-31',
    importe: 100,
    consumo: 1000,
    unidad_consumo: 'kWh' as const,
    tiene_pdf: true,
  },
  {
    id: 'garaje-oct',
    linea_id: 2,
    linea_nombre: 'Garaje',
    linea_color: '#5D7A4A',
    periodo_inicio: '2026-10-01',
    periodo_fin: '2026-10-31',
    importe: 50,
    consumo: 500,
    unidad_consumo: 'kWh' as const,
    tiene_pdf: true,
  },
  {
    id: 'aero-mar',
    linea_id: 1,
    linea_nombre: 'Aerotermia',
    linea_color: '#A6754B',
    periodo_inicio: '2026-03-01',
    periodo_fin: '2026-03-31',
    importe: 30,
    consumo: 300,
    unidad_consumo: 'kWh' as const,
    tiene_pdf: true,
  },
];

const resumen = [
  { mes: '2026-10', linea_id: 1, importe: 100, consumo: 1000 },
  { mes: '2026-10', linea_id: 2, importe: 50, consumo: 500 },
  { mes: '2026-03', linea_id: 1, importe: 30, consumo: 300 },
];

describe('FacturasElectricidadSection', () => {
  it('muestra todo si no hay filtros', () => {
    render(<FacturasElectricidadSection facturas={facturas} resumen={resumen} />);

    const tabla = screen.getByRole('table');
    expect(within(tabla).getAllByText('Aerotermia')).not.toHaveLength(0);
    expect(within(tabla).getByText('Garaje')).toBeInTheDocument();
    expect(screen.getByText('Total del periodo').closest('article')).toHaveTextContent('180,00 €');
  });

  it('filtra por línea la tabla, las tarjetas y oculta la columna de línea', () => {
    render(
      <FacturasElectricidadSection
        facturas={facturas}
        resumen={resumen}
        lineaSeleccionada="Garaje"
      />,
    );

    const tabla = screen.getByRole('table');
    expect(within(tabla).getAllByRole('row')).toHaveLength(2);
    expect(within(tabla).getByText(/50,00 €/)).toBeInTheDocument();
    expect(within(tabla).queryByRole('columnheader', { name: 'Línea' })).not.toBeInTheDocument();
    expect(screen.getByText('Facturas · Garaje')).toBeInTheDocument();
    expect(screen.getByText('Total del periodo').closest('article')).toHaveTextContent('50,00 €');
  });

  it('filtra por rango de fechas y muestra el total del periodo', () => {
    render(
      <FacturasElectricidadSection
        facturas={facturas}
        resumen={resumen}
        desde="2026-03-01"
        hasta="2026-03-31"
      />,
    );

    const tabla = screen.getByRole('table');
    expect(within(tabla).getByText(/1 mar 2026/)).toBeInTheDocument();
    expect(within(tabla).queryByText(/1 oct 2026/)).not.toBeInTheDocument();
    expect(screen.getByText('Total del periodo').closest('article')).toHaveTextContent('30,00 €');
  });

  it('muestra un estado vacío cuando los filtros no dejan facturas', () => {
    render(
      <FacturasElectricidadSection
        facturas={facturas}
        resumen={resumen}
        lineaSeleccionada="Garaje"
        desde="2026-03-01"
        hasta="2026-03-31"
      />,
    );

    expect(screen.getAllByText('No hay facturas para los filtros seleccionados')).not.toHaveLength(0);
  });
});
