import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FacturasElectricidadSection from './FacturasElectricidadSection';

vi.mock('../api/client', () => ({
  downloadFacturaSuministroPDF: vi.fn(),
}));

const facturas = [
  {
    id: 'aero',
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
    id: 'garaje',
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
];

const resumen = [
  { mes: '2026-10', linea_id: 1, importe: 100, consumo: 1000 },
  { mes: '2026-10', linea_id: 2, importe: 50, consumo: 500 },
];

describe('FacturasElectricidadSection', () => {
  it('muestra las líneas y filtra tabla, tarjetas y gráficas', async () => {
    render(<FacturasElectricidadSection facturas={facturas} resumen={resumen} />);

    expect(screen.getByRole('button', { name: 'Todas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aerotermia' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Garaje' })).toBeInTheDocument();

    const tarjetaTotal = screen.getByText('Total 12 meses').closest('article');
    expect(tarjetaTotal).toHaveTextContent('150,00 €');

    await userEvent.click(screen.getByRole('button', { name: 'Garaje' }));

    const tabla = screen.getByRole('table');
    expect(within(tabla).getByText('Garaje')).toBeInTheDocument();
    expect(within(tabla).queryByText('Aerotermia')).not.toBeInTheDocument();
    expect(screen.getByText('Total 12 meses').closest('article')).toHaveTextContent('50,00 €');
    expect(screen.getByRole('button', { name: 'Garaje' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Todas' }));

    expect(within(screen.getByRole('table')).getByText('Aerotermia')).toBeInTheDocument();
    expect(screen.getByText('Total 12 meses').closest('article')).toHaveTextContent('150,00 €');
  });
});
