import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiFetch } from '../api/client';
import EstadoPage from '../pages/EstadoPage';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));

const foto = (over: any = {}) => ({
  generadoEn: new Date().toISOString(),
  version: '1.24.0',
  ultimaIngesta: new Date().toISOString(),
  ingestaParada: false,
  umbrales: { faltanteMin: 15, desactualizadoMin: 120, paradaMin: 30 },
  resumen: { esperados: 2, conLectura: 1, faltantes: 1, desactualizados: 0, resets: 1 },
  contadores: [
    { piso: '1A', device_identification: 'A', serial_number: '1', ultimaLectura: new Date().toISOString(), desfaseRelojMin: 2, relojContador: '2026-12-12T23:41:00', estados: ['reset'], resets: [{ campo: 'calor' }] },
    { piso: '1B', device_identification: 'B', serial_number: '2', ultimaLectura: null, desfaseRelojMin: null, relojContador: null, estados: ['faltante'], resets: [] },
    { piso: '1C', device_identification: 'C', serial_number: '3', ultimaLectura: new Date().toISOString(), desfaseRelojMin: 5, relojContador: '2026-12-12T23:40:00', estados: [], resets: [] },
  ],
  tareas: [],
  scheduler: { enabled: true, timezone: 'Europe/Madrid' },
  ...over,
});

describe('EstadoPage', () => {
  beforeEach(() => vi.resetAllMocks());

  it('pinta resumen, tabla y chips', async () => {
    vi.mocked(apiFetch).mockResolvedValue(foto());
    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('heading', { name: /estado del sistema/i })).toBeInTheDocument());
    expect(screen.getByText('Con lectura reciente')).toBeInTheDocument();
    expect(screen.getByText('1A')).toBeInTheDocument();
    expect(screen.getByText('Reset')).toBeInTheDocument();
    expect(screen.getByText('Faltante')).toBeInTheDocument();
    expect(screen.getByText('+2 min')).toBeInTheDocument();
    expect(screen.getByText('12/12/2026, 23:41')).toBeInTheDocument();
    expect(screen.getByText('12/12/2026, 23:40')).toBeInTheDocument();
    expect(screen.getByText(/hora local de Madrid/i)).toBeInTheDocument();
    expect(screen.getByText('No hay tareas programadas todavía.')).toBeInTheDocument();
    const ok = screen.getByText('OK');
    expect(ok.className).toContain('text-cream');
    const verde = screen.getByText('+5 min');
    expect(verde.style.color).toBe('var(--sage)');
  });

  it('muestra las tareas programadas y su última ejecución', async () => {
    vi.mocked(apiFetch).mockResolvedValue(foto({
      tareas: [{
        nombre: 'datadis-consumo',
        expresion: '0 6 * * *',
        ultimaEjecucion: '2026-12-13T05:00:00.000Z',
        ultimoIntento: '2026-12-13T05:00:00.000Z',
        duracionMs: 1500,
        ultimoOutcome: 'success',
        enCurso: false,
        ultimoError: null,
      }],
    }));
    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('datadis-consumo')).toBeInTheDocument());

    const tabla = screen.getByRole('table', { name: /tareas programadas/i });
    expect(within(tabla).getByText('0 6 * * *')).toBeInTheDocument();
    expect(within(tabla).getByText('1.5 s')).toBeInTheDocument();
    expect(within(tabla).getByText('OK')).toBeInTheDocument();
  });

  it('muestra el aviso si la ingesta está parada', async () => {
    vi.mocked(apiFetch).mockResolvedValue(foto({ ingestaParada: true }));
    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/ingesta parada/i)).toBeInTheDocument());
  });

  it('muestra el estado vacío', async () => {
    vi.mocked(apiFetch).mockResolvedValue(foto({ resumen: { esperados: 0, conLectura: 0, faltantes: 0, desactualizados: 0, resets: 0 }, contadores: [] }));
    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/no hay contadores esperados/i)).toBeInTheDocument());
  });
});
