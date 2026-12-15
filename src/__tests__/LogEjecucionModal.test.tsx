import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiFetch } from '../api/client';
import LogEjecucionModal from '../components/LogEjecucionModal';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));

const ejecucion = {
  id: 42,
  tarea: 'datadis-consumo',
  inicio: '2026-12-15T05:00:00.000Z',
  fin: '2026-12-15T05:01:01.753Z',
  duracionMs: 61753,
  outcome: 'error' as const,
  error: {
    mensaje: 'timeout',
    tipo: 'TimeoutError',
    stack: 'TimeoutError: timeout',
    detalle: { resumen: { cups: 0 } },
  },
  log: [
    { ts: '2026-12-15T05:00:00.100Z', nivel: 'info' as const, mensaje: 'Tarea iniciada', contexto: { job: 'datadis-consumo' } },
    { ts: '2026-12-15T05:01:01.000Z', nivel: 'error' as const, mensaje: 'Tarea fallida', contexto: {} },
  ],
};

describe('LogEjecucionModal', () => {
  beforeEach(() => vi.resetAllMocks());

  it('muestra el error, el stack y el log de la ejecución', async () => {
    vi.mocked(apiFetch).mockResolvedValue(ejecucion);
    render(<LogEjecucionModal tarea="datadis-consumo" onClose={vi.fn()} />);

    const dialog = await screen.findByRole('dialog', { name: 'datadis-consumo' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(apiFetch).toHaveBeenCalledWith('/admin/tareas/datadis-consumo/ejecuciones/ultima');
    expect(await screen.findByText('timeout')).toBeInTheDocument();
    expect(screen.getByText('TimeoutError: timeout')).toBeInTheDocument();
    expect(screen.getByText('Tarea iniciada')).toBeInTheDocument();
    expect(screen.getByText('Tarea fallida')).toBeInTheDocument();
    expect(screen.getByText(/61\.8 s/)).toBeInTheDocument();
  });

  it('muestra el estado de carga', () => {
    vi.mocked(apiFetch).mockImplementation(() => new Promise(() => {}));
    render(<LogEjecucionModal tarea="datadis-consumo" onClose={vi.fn()} />);
    expect(screen.getByText('Cargando log...')).toBeInTheDocument();
  });

  it('muestra el estado vacío si no hay ejecuciones guardadas', async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error('No hay ejecuciones registradas para esta tarea'));
    render(<LogEjecucionModal tarea="datadis-consumo" onClose={vi.fn()} />);
    expect(await screen.findByText('No hay log guardado para esta tarea.')).toBeInTheDocument();
  });

  it('muestra el error de petición y permite reintentar', async () => {
    vi.mocked(apiFetch)
      .mockRejectedValueOnce(new Error('fallo de red'))
      .mockResolvedValueOnce(ejecucion);
    render(<LogEjecucionModal tarea="datadis-consumo" onClose={vi.fn()} />);

    expect(await screen.findByText('fallo de red')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Tarea iniciada')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it('se cierra con el botón, con Escape y con click en el backdrop', async () => {
    vi.mocked(apiFetch).mockResolvedValue(ejecucion);
    const onClose = vi.fn();
    const { container, unmount } = render(<LogEjecucionModal tarea="datadis-consumo" onClose={onClose} />);
    await screen.findByText('Tarea iniciada');

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(container.querySelector('.modal-backdrop')!);
    expect(onClose).toHaveBeenCalledTimes(3);
    unmount();
  });
});
