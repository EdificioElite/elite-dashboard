import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ElectricidadPage from './ElectricidadPage';

vi.mock('../api/client', () => ({
  apiFetch: vi.fn(),
  downloadFacturaSuministroPDF: vi.fn(),
}));
import { apiFetch, downloadFacturaSuministroPDF } from '../api/client';

beforeEach(() => {
  vi.clearAllMocks();
});

it('muestra el bloque de facturas con las cuatro líneas', async () => {
  (apiFetch as any).mockImplementation((url: string) => {
    if (url.startsWith('/electricidad')) return Promise.resolve({ lineas: [] });
    if (url.startsWith('/facturas-suministros/resumen')) {
      return Promise.resolve([{ mes: '2026-10', linea: 'Aerotermia', importe: 412.35, consumo: 3120 }]);
    }
    return Promise.resolve([
      { id: '1', linea: 'Aerotermia', periodo_inicio: '2026-10-01', periodo_fin: '2026-10-31', importe: 412.35, consumo: 3120, unidad_consumo: 'kWh', tiene_pdf: true },
    ]);
  });
  render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
  expect(await screen.findByText('Facturas')).toBeInTheDocument();
  expect(await screen.findByText('Aerotermia')).toBeInTheDocument();
  expect(await screen.findByText(/412,35/)).toBeInTheDocument();

  // Tarjetas: la ventana de 12 meses (un único mes en el fixture) y el coste
  // medio (412,35 € / 3.120 kWh ≈ 0,132 €/kWh). El importe de las tarjetas se
  // parte en dos tamaños, así que se comprueba el texto completo de la tarjeta.
  const tarjetaTotal = screen.getByText('Total 12 meses').closest('article');
  expect(tarjetaTotal).not.toBeNull();
  expect(tarjetaTotal).toHaveTextContent('412,35 €');

  const tarjetaCoste = screen.getByText('Coste medio').closest('article');
  expect(tarjetaCoste).not.toBeNull();
  expect(tarjetaCoste).toHaveTextContent('0,132 €/kWh');

  // Las dos gráficas comparten la ventana de 12 meses de las tarjetas.
  expect(screen.getByText('Importe mensual')).toBeInTheDocument();
  expect(screen.getByText('Consumo mensual')).toBeInTheDocument();
});

it('descarga la factura con el helper autenticado', async () => {
  (apiFetch as any).mockImplementation((url: string) => {
    if (url.startsWith('/electricidad')) return Promise.resolve({ lineas: [] });
    if (url.startsWith('/facturas-suministros/resumen')) {
      return Promise.resolve([{ mes: '2026-10', linea_id: 1, importe: 412.35, consumo: 3120 }]);
    }
    return Promise.resolve([
      { id: 'a1', linea_id: 1, linea_nombre: 'Aerotermia', periodo_inicio: '2026-10-01', periodo_fin: '2026-10-31', importe: 412.35, consumo: 3120, unidad_consumo: 'kWh', tiene_pdf: true },
    ]);
  });
  render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);

  const boton = await screen.findByRole('button', { name: /descargar factura/i });
  await userEvent.click(boton);
  expect(downloadFacturaSuministroPDF).toHaveBeenCalledWith('a1');

  expect(apiFetch).toHaveBeenCalledWith('/facturas-suministros?tipo=electricidad');
  expect(apiFetch).toHaveBeenCalledWith('/facturas-suministros/resumen?tipo=electricidad');
});

it('muestra un estado vacío discreto si no hay facturas eléctricas', async () => {
  (apiFetch as any).mockImplementation((url: string) => {
    if (url.startsWith('/electricidad')) return Promise.resolve({ lineas: [] });
    return Promise.resolve([]);
  });
  render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);

  expect(await screen.findByText('Todavía no hay facturas eléctricas.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /descargar factura/i })).not.toBeInTheDocument();
});
