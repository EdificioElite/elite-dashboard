import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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
  rango: '30d', desde: '2026-11-12', hasta: '2026-12-11', agregacion: 'dia',
  lineas: [
    { cups: 'ES1', nombre: 'Socorro', color: '#4A5F7A', datos: Array.from({ length: 30 }, (_, i) => ({ fecha: `2026-11-${String(i + 1).padStart(2, '0')}`, kwh: i === 29 ? 2 : null })) },
  ],
};

describe('ElectricidadPage', () => {
  beforeEach(() => vi.resetAllMocks());

  it('pinta tarjetas, badge y huecos', async () => {
    vi.mocked(apiFetch).mockImplementation((url) =>
      Promise.resolve(String(url).includes('resumen') ? resumen : series));
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Socorro')).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: /electricidad/i })).toBeInTheDocument();
    expect(screen.getByText('Aerotermia')).toBeInTheDocument();
    expect(screen.getByText('Estimada')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('recarga la serie al cambiar de rango', async () => {
    vi.mocked(apiFetch).mockImplementation((url) =>
      Promise.resolve(String(url).includes('resumen') ? resumen : series));
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Socorro')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /90 días/i }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/electricidad/series?rango=90d'));
  });

  it('muestra el estado vacío si no hay datos', async () => {
    vi.mocked(apiFetch).mockImplementation((url) =>
      Promise.resolve(String(url).includes('resumen')
        ? { generadoEn: '2026-12-13T12:00:00.000Z', ultimoDato: null, lineas: [] }
        : { ...series, desde: null, hasta: null, lineas: [] }));
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Todavía no hay datos de consumo eléctrico.')).toBeInTheDocument());
  });

  it('ignora la respuesta antigua al cambiar de rango', async () => {
    let resolve90: (value: any) => void = () => {};
    let resolve365: (value: any) => void = () => {};
    const p90 = new Promise((resolve) => { resolve90 = resolve; });
    const p365 = new Promise((resolve) => { resolve365 = resolve; });

    vi.mocked(apiFetch).mockImplementation((url) => {
      const u = String(url);
      if (u.includes('resumen')) return Promise.resolve(resumen);
      if (u.includes('90d')) return p90 as any;
      if (u.includes('365d')) return p365 as any;
      return Promise.resolve(series);
    });

    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Socorro')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /90 días/i }));
    await userEvent.click(screen.getByRole('button', { name: /12 meses/i }));

    resolve365({ ...series, rango: '365d', agregacion: 'mes', lineas: [{ ...series.lineas[0], datos: [{ fecha: '2026-12', kwh: 5 }] }] });
    resolve90({ ...series, rango: '90d', agregacion: 'dia', lineas: [{ ...series.lineas[0], datos: [{ fecha: '2026-12-11', kwh: 1 }] }] });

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
