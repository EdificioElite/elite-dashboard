import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import InternetPage from './InternetPage';

vi.mock('../api/client', () => ({
  apiFetch: vi.fn(),
  downloadFacturaSuministroPDF: vi.fn(),
}));

// La gráfica se sustituye por un espía para comprobar qué datos recibe: es más
// robusto que leer las barras SVG que pinta recharts en jsdom.
const chart = vi.hoisted(() => ({ datos: [] as Array<{ mes: string }> }));
vi.mock('../components/FacturasSuministroChart', () => ({
  default: (props: { data: Array<{ mes: string }> }) => {
    chart.datos = props.data;
    return props.data.length === 0 ? (
      <p>No hay datos mensuales disponibles</p>
    ) : (
      <div data-testid="grafica-facturas" />
    );
  },
}));

import { apiFetch, downloadFacturaSuministroPDF } from '../api/client';

beforeEach(() => {
  vi.clearAllMocks();
  chart.datos = [];
});

it('muestra la última factura y descarga con el helper autenticado', async () => {
  (apiFetch as any)
    .mockResolvedValueOnce([{ id: '1', periodo_inicio: '2026-12-01', periodo_fin: '2026-12-31', importe: 59.9, tiene_pdf: true }])
    .mockResolvedValueOnce([{ mes: '2026-12', importe: 59.9 }]);
  render(<MemoryRouter><InternetPage /></MemoryRouter>);
  expect(await screen.findByText('Internet')).toBeInTheDocument();
  expect(await screen.findByText(/59,90/)).toBeInTheDocument();
  await userEvent.click(await screen.findByRole('button', { name: /descargar/i }));
  expect(downloadFacturaSuministroPDF).toHaveBeenCalledWith('1');
  expect(apiFetch).toHaveBeenCalledWith('/facturas-suministros?tipo=internet');
  expect(apiFetch).toHaveBeenCalledWith('/facturas-suministros/resumen?tipo=internet');
});

it('la gráfica recibe la misma ventana de 12 meses que las tarjetas', async () => {
  const resumen = Array.from({ length: 14 }, (_, i) => {
    const anio = 2025 + Math.floor(i / 12);
    const mes = (i % 12) + 1;
    return { mes: `${anio}-${String(mes).padStart(2, '0')}`, importe: 10 };
  });

  (apiFetch as any).mockResolvedValueOnce([]).mockResolvedValueOnce(resumen);
  render(<MemoryRouter><InternetPage /></MemoryRouter>);

  await waitFor(() => expect(chart.datos).toHaveLength(12));
  // El resumen trae 14 meses; tarjetas y gráfica deben ver los mismos 12.
  expect(chart.datos[0].mes).toBe('2025-03');
  expect(chart.datos[chart.datos.length - 1]?.mes).toBe('2026-02');
  expect(await screen.findByText('12 meses con factura')).toBeInTheDocument();
});

it('muestra los estados vacíos cuando no hay facturas', async () => {
  (apiFetch as any).mockResolvedValue([]);
  render(<MemoryRouter><InternetPage /></MemoryRouter>);

  expect(await screen.findByText('No hay facturas disponibles')).toBeInTheDocument();
  expect(screen.getByText('No hay datos mensuales disponibles')).toBeInTheDocument();
  expect(screen.getAllByText('Sin facturas').length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: /descargar/i })).not.toBeInTheDocument();
  expect(apiFetch).toHaveBeenCalledWith('/facturas-suministros?tipo=internet');
  expect(apiFetch).toHaveBeenCalledWith('/facturas-suministros/resumen?tipo=internet');
});
