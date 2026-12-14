import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { apiFetch } from '../api/client';
import ElectricidadPage from '../pages/ElectricidadPage';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));

const resumen = {
  generadoEn: '2026-12-13T12:00:00.000Z',
  ultimoDato: '2026-12-11',
  lineas: [
    { cups: 'ES1', nombre: 'Socorro', color: '#4A5F7A', ultimoDia: '2026-12-11', kwhUltimoDia: 2, kwhDiaAnterior: 1, kwhMes: 20, kwhMesAnterior: 18, metodo: 'Real', horasEstimadas: 0 },
    { cups: 'ES2', nombre: 'Aerotermia', color: '#A6754B', ultimoDia: '2026-12-11', kwhUltimoDia: null, kwhDiaAnterior: null, kwhMes: null, kwhMesAnterior: null, metodo: 'Estimada', horasEstimadas: 3 },
  ],
};
const series = {
  desde: '2026-11-12', hasta: '2026-12-11', agregacion: 'dia',
  lineas: [
    { cups: 'ES1', nombre: 'Socorro', color: '#4A5F7A', datos: Array.from({ length: 30 }, (_, i) => ({ fecha: `2026-11-${String(i + 1).padStart(2, '0')}`, kwh: i === 29 ? 2 : null })) },
  ],
};

describe('ElectricidadPage', () => {
  beforeEach(() => vi.resetAllMocks());

  it('pinta tarjetas, badge y huecos', async () => {
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).startsWith('/facturas-suministros')) return Promise.resolve([]);
      return Promise.resolve(String(url).includes('resumen') ? resumen : series);
    });
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Socorro' })).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: /electricidad/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Aerotermia' })).toBeInTheDocument();
    expect(screen.getByText('Estimada')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('recarga la serie al cambiar de periodo', async () => {
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).startsWith('/facturas-suministros')) return Promise.resolve([]);
      return Promise.resolve(String(url).includes('resumen') ? resumen : series);
    });
    const seriesCalls = () => vi.mocked(apiFetch).mock.calls
      .filter(([url]) => String(url).includes('/electricidad/series')).length;

    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Socorro' })).toBeInTheDocument());
    await waitFor(() => expect(seriesCalls()).toBe(1));
    await userEvent.click(screen.getByRole('tab', { name: '3 meses' }));
    await waitFor(() => expect(seriesCalls()).toBe(2));
  });

  it('muestra el estado vacío si no hay datos', async () => {
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).startsWith('/facturas-suministros')) return Promise.resolve([]);
      return Promise.resolve(String(url).includes('resumen')
        ? { generadoEn: '2026-12-13T12:00:00.000Z', ultimoDato: null, lineas: [] }
        : { ...series, desde: null, hasta: null, lineas: [] });
    });
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Todavía no hay datos de consumo eléctrico.')).toBeInTheDocument());
  });

  it('permite elegir fechas libres y recarga con ese rango', async () => {
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).startsWith('/facturas-suministros')) return Promise.resolve([]);
      return Promise.resolve(String(url).includes('resumen') ? resumen : series);
    });
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Socorro' })).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: /—/ }));
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-11-01T00:00' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-11-30T00:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/electricidad/series?desde=2026-11-01&hasta=2026-11-30'));
  });

  it('ignora la respuesta antigua al cambiar de periodo', async () => {
    let resolve3m: (value: any) => void = () => {};
    let resolve1a: (value: any) => void = () => {};
    const p3m = new Promise((resolve) => { resolve3m = resolve; });
    const p1a = new Promise((resolve) => { resolve1a = resolve; });
    let calls = 0;

    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).startsWith('/facturas-suministros')) return Promise.resolve([]);
      if (String(url).includes('resumen')) return Promise.resolve(resumen);
      calls += 1;
      if (calls === 1) return Promise.resolve(series);
      if (calls === 2) return p3m as any;
      if (calls === 3) return p1a as any;
      return Promise.resolve(series);
    });

    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Socorro' })).toBeInTheDocument());
    await userEvent.click(screen.getByRole('tab', { name: '3 meses' }));
    await userEvent.click(screen.getByRole('tab', { name: '1 año' }));

    resolve1a({ ...series, agregacion: 'mes', lineas: [{ ...series.lineas[0], datos: [{ fecha: '2026-12', kwh: 5 }] }] });
    resolve3m({ ...series, agregacion: 'dia', lineas: [{ ...series.lineas[0], datos: [{ fecha: '2026-12-11', kwh: 1 }] }] });

    await waitFor(() => expect(screen.getByText(/mensual/)).toBeInTheDocument());
    expect(screen.queryByText(/diaria/)).not.toBeInTheDocument();
  });

  it('muestra error y permite reintentar', async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error('boom'));
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/no se pudo cargar/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /reintentar/i })).toBeInTheDocument();
  });
});
