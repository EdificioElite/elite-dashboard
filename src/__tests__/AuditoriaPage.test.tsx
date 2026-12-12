import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiFetch } from '../api/client';
import AuditoriaPage from '../pages/AuditoriaPage';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));

const entradas = [
  {
    id: 2,
    created_at: '2026-12-13T00:30:00.000Z',
    actor_user_id: 1,
    actor_email: 'admin@elite.com',
    actor_role: 'admin',
    action: 'usuario.actualizar',
    entity_type: 'usuario',
    entity_id: '2',
    details: { changed: ['role'] },
    ip: '192.168.20.10',
  },
  {
    id: 1,
    created_at: '2026-12-13T00:20:00.000Z',
    actor_user_id: 1,
    actor_email: 'directiva@elite.com',
    actor_role: 'directiva',
    action: 'junta.borrar',
    entity_type: 'junta',
    entity_id: '7',
    details: { before: { tipo: 'vecinal_ordinaria' } },
    ip: '192.168.20.10',
  },
];

const respuesta = (over: Record<string, unknown> = {}) => ({
  total: entradas.length,
  limit: 50,
  offset: 0,
  entries: entradas,
  ...over,
});

describe('AuditoriaPage', () => {
  beforeEach(() => vi.resetAllMocks());

  it('pinta la tabla y traduce las acciones', async () => {
    vi.mocked(apiFetch).mockResolvedValue(respuesta());
    render(<MemoryRouter><AuditoriaPage /></MemoryRouter>);

    await waitFor(() => expect(screen.getByRole('heading', { name: /auditoría/i })).toBeInTheDocument());
    expect(screen.getByText('admin@elite.com')).toBeInTheDocument();
    expect(screen.getAllByText('Usuario actualizado').length).toBeGreaterThan(1);
    expect(screen.getAllByText('Acta eliminada').length).toBeGreaterThan(1);
    expect(screen.getByText(/usuario · 2/i)).toBeInTheDocument();
  });

  it('muestra el estado vacío', async () => {
    vi.mocked(apiFetch).mockResolvedValue(respuesta({ total: 0, entries: [] }));
    render(<MemoryRouter><AuditoriaPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/no hay registros de auditoría/i)).toBeInTheDocument());
  });

  it('muestra el error sin filas antiguas ni estado vacío', async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new Error('fallo de red'));
    render(<MemoryRouter><AuditoriaPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/no se pudo cargar la auditoría/i)).toBeInTheDocument());
    expect(screen.getByText('fallo de red')).toBeInTheDocument();
    expect(screen.queryByText(/no hay registros de auditoría/i)).not.toBeInTheDocument();
  });

  it('vuelve a pedir al filtrar por actor', async () => {
    vi.mocked(apiFetch).mockResolvedValue(respuesta({ total: 0, entries: [] }));
    render(<MemoryRouter><AuditoriaPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByPlaceholderText(/actor/i)).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText(/actor/i), { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('button', { name: /filtrar/i }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining('actor=admin')),
    );
  });
});
