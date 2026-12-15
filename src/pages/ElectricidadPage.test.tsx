import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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
  const tarjetaTotal = screen.getByText('Total del periodo').closest('article');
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

it('filtra Datadis y facturas con la barra única de periodo y línea', async () => {
  const calls: string[] = [];
  const lineasResumen = [
    { cups: 'aero', nombre: 'Aerotermia', color: '#A6754B', ultimoDia: '2026-12-11', kwhUltimoDia: 10, kwhDiaAnterior: 9, kwhMes: 300, kwhMesAnterior: 280, metodo: 'Real', horasEstimadas: 0 },
    { cups: 'garaje', nombre: 'Garaje', color: '#5D7A4A', ultimoDia: '2026-12-11', kwhUltimoDia: 2, kwhDiaAnterior: 2, kwhMes: 50, kwhMesAnterior: 45, metodo: 'Real', horasEstimadas: 0 },
    { cups: 'alumbrado', nombre: 'Alumbrado', color: '#C9A87C', ultimoDia: '2026-12-11', kwhUltimoDia: 4, kwhDiaAnterior: 4, kwhMes: 80, kwhMesAnterior: 70, metodo: 'Real', horasEstimadas: 0 },
    { cups: 'socorro', nombre: 'Socorro', color: '#4A5F7A', ultimoDia: null, kwhUltimoDia: null, kwhDiaAnterior: null, kwhMes: null, kwhMesAnterior: null, metodo: null, horasEstimadas: 0 },
  ];
  const series = {
    desde: '2025-12-01',
    hasta: '2026-12-11',
    agregacion: 'mes',
    lineas: lineasResumen.map((l) => ({ cups: l.cups, nombre: l.nombre, color: l.color, datos: [{ fecha: '2026-12', kwh: 10 }] })),
  };
  const facturas = [
    { id: 'f1', linea_id: 1, linea_nombre: 'Aerotermia', linea_color: '#A6754B', periodo_inicio: '2026-10-01', periodo_fin: '2026-10-31', importe: 100, consumo: 1000, unidad_consumo: 'kWh', tiene_pdf: true },
    { id: 'f2', linea_id: 2, linea_nombre: 'Garaje', linea_color: '#5D7A4A', periodo_inicio: '2026-10-01', periodo_fin: '2026-10-31', importe: 50, consumo: 500, unidad_consumo: 'kWh', tiene_pdf: true },
  ];

  (apiFetch as any).mockImplementation((url: string) => {
    calls.push(url);
    if (url.startsWith('/electricidad/resumen')) return Promise.resolve({ ultimoDato: '2026-12-11', generadoEn: '', lineas: lineasResumen });
    if (url.startsWith('/electricidad/series')) return Promise.resolve(series);
    if (url.startsWith('/facturas-suministros/resumen')) {
      return Promise.resolve([
        { mes: '2026-10', linea_id: 1, importe: 100, consumo: 1000 },
        { mes: '2026-10', linea_id: 2, importe: 50, consumo: 500 },
      ]);
    }
    return Promise.resolve(facturas);
  });

  render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
  expect(await screen.findByRole('tab', { selected: true })).toHaveTextContent('1 año');
  expect(await screen.findByText('Aerotermia · mensual')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Todas' })).toHaveAttribute('aria-pressed', 'true');

  await userEvent.click(screen.getByRole('button', { name: 'Garaje' }));
  expect(screen.getByRole('button', { name: 'Garaje' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('heading', { name: 'Aerotermia' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Garaje' })).toBeInTheDocument();
  expect(screen.queryByText('Aerotermia · mensual')).not.toBeInTheDocument();
  expect(screen.getByText('Garaje · mensual')).toBeInTheDocument();
  expect(screen.getByText('Facturas · Garaje')).toBeInTheDocument();

  expect(screen.queryByRole('tab', { name: '24h' })).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Todo' })).not.toBeInTheDocument();
  expect(calls.some((url) => url.includes('rango=all'))).toBe(false);

  // Con una línea seleccionada, 7 días pide granularidad horaria; con Todas, diaria.
  const ultimaSerie = () => {
    const series = calls.filter((url) => url.startsWith('/electricidad/series'));
    return series[series.length - 1] ?? '';
  };
  await userEvent.click(screen.getByRole('tab', { name: '7 dias' }));
  await waitFor(() => expect(ultimaSerie()).toContain('agregacion=hora'));

  await userEvent.click(screen.getByRole('button', { name: 'Todas' }));
  await waitFor(() => expect(ultimaSerie()).not.toContain('agregacion=hora'));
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
