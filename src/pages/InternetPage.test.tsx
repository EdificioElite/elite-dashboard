import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import InternetPage from './InternetPage';

vi.mock('../api/client', () => ({
  apiFetch: vi.fn(),
  downloadFacturaSuministroPDF: vi.fn(),
}));
import { apiFetch, downloadFacturaSuministroPDF } from '../api/client';

beforeEach(() => {
  vi.clearAllMocks();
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
