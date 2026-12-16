import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { useAuthStore } from '../store/auth';
import EstadoPage from '../pages/EstadoPage';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));

const resumenFacturacion = (over: any = {}) => ({
  totalFacturas: 10,
  pendientes: 11,
  bloqueados: 22,
  calculados: 33,
  emitidos: 44,
  errores: 55,
  reemisionesPendientes: 0,
  emailsPendientes: 1,
  emailsError: 0,
  envioEmailActivo: true,
  ...over,
});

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
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.setState({ user: null, loading: false });
  });

  const tarea = {
    nombre: 'datadis-consumo',
    expresion: '0 6 * * *',
    ultimaEjecucion: '2026-12-13T05:00:00.000Z',
    ultimoIntento: '2026-12-13T05:00:00.000Z',
    duracionMs: 1500,
    ultimoOutcome: 'success' as const,
    enCurso: false,
    ultimoError: null,
  };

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

  it('permite a un admin ejecutar una tarea', async () => {
    useAuthStore.setState({
      user: { id: 1, vecino_piso: '1A', email: 'admin@elite.com', role: 'admin', ultima_conexion: null, ultima_consulta_ha: null },
      loading: false,
    });
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).includes('/ejecutar')) return Promise.resolve({ status: 'encolada' } as any);
      return Promise.resolve(foto({ tareas: [tarea] }) as any);
    });

    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('datadis-consumo')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Ejecutar' }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      '/admin/tareas/datadis-consumo/ejecutar',
      { method: 'POST' },
    ));
  });

  it('no muestra el botón de ejecutar a directiva', async () => {
    useAuthStore.setState({
      user: { id: 2, vecino_piso: '2A', email: 'directiva@elite.com', role: 'directiva', ultima_conexion: null, ultima_consulta_ha: null },
      loading: false,
    });
    vi.mocked(apiFetch).mockResolvedValue(foto({ tareas: [tarea] }) as any);

    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('datadis-consumo')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Ejecutar' })).not.toBeInTheDocument();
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

  it('abre el log al hacer click en el chip de error', async () => {
    const tareaError = {
      ...tarea,
      ultimoOutcome: 'error' as const,
      ultimoError: 'timeout',
    };
    const ejecucion = {
      id: 42,
      tarea: 'datadis-consumo',
      inicio: '2026-12-15T05:00:00.000Z',
      fin: '2026-12-15T05:01:01.753Z',
      duracionMs: 61753,
      outcome: 'error' as const,
      error: { mensaje: 'timeout', tipo: 'TimeoutError', stack: 'TimeoutError: timeout', detalle: null },
      log: [{ ts: '2026-12-15T05:00:00.100Z', nivel: 'info' as const, mensaje: 'Tarea iniciada', contexto: {} }],
    };
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).includes('/ejecuciones/ultima')) return Promise.resolve(ejecucion as any);
      return Promise.resolve(foto({ tareas: [tareaError] }) as any);
    });

    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    const boton = await screen.findByRole('button', { name: /ver log de la última ejecución fallida de datadis-consumo/i });
    await userEvent.click(boton);

    const dialog = await screen.findByRole('dialog', { name: 'datadis-consumo' });
    expect(dialog).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/admin/tareas/datadis-consumo/ejecuciones/ultima');
    expect(await screen.findByText('Tarea iniciada')).toBeInTheDocument();
  });

  it('no hace clicable el chip OK', async () => {
    vi.mocked(apiFetch).mockResolvedValue(foto({ tareas: [tarea] }));
    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('datadis-consumo')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /ver log/i })).not.toBeInTheDocument();
    const fila = screen.getByText('datadis-consumo').closest('tr')!;
    const ok = within(fila).getByText('OK');
    expect(ok.tagName).not.toBe('BUTTON');
  });

  it('muestra la sección de facturación con contadores, envío de correos y enlace', async () => {
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).includes('/admin/facturacion/resumen')) {
        return Promise.resolve(resumenFacturacion() as any);
      }
      return Promise.resolve(foto() as any);
    });

    render(<MemoryRouter><EstadoPage /></MemoryRouter>);

    const seccion = await screen.findByRole('region', { name: /facturación aerotermia/i });
    await waitFor(() => expect(within(seccion).getByText('44')).toBeInTheDocument());

    expect(within(seccion).getByText('Pendientes')).toBeInTheDocument();
    expect(within(seccion).getByText('11')).toBeInTheDocument();
    expect(within(seccion).getByText('Calculados')).toBeInTheDocument();
    expect(within(seccion).getByText('33')).toBeInTheDocument();
    expect(within(seccion).getByText('Emitidos')).toBeInTheDocument();
    expect(within(seccion).getByText('Bloqueados')).toBeInTheDocument();
    expect(within(seccion).getByText('22')).toBeInTheDocument();
    expect(within(seccion).getByText('Errores')).toBeInTheDocument();
    expect(within(seccion).getByText('55')).toBeInTheDocument();
    const indicadorActivo = within(seccion).getByText(/envío de correos activado/i);
    expect(indicadorActivo).toBeInTheDocument();
    expect(indicadorActivo.style.background).toBe('var(--sage)');

    const enlace = within(seccion).getByRole('link', { name: /ver facturación/i });
    expect(enlace).toHaveAttribute('href', '/admin/facturacion');
  });

  it('muestra el indicador de envío de correos desactivado', async () => {
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).includes('/admin/facturacion/resumen')) {
        return Promise.resolve(resumenFacturacion({ envioEmailActivo: false }) as any);
      }
      return Promise.resolve(foto() as any);
    });

    render(<MemoryRouter><EstadoPage /></MemoryRouter>);

    const seccion = await screen.findByRole('region', { name: /facturación aerotermia/i });
    const indicador = await waitFor(() =>
      within(seccion).getByText(/envío de correos desactivado/i),
    );
    expect(indicador.style.background).toBe('var(--calor)');
  });

  it('sigue funcionando si falla el resumen de facturación', async () => {
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (String(url).includes('/admin/facturacion/resumen')) {
        return Promise.reject(new Error('Resumen no disponible'));
      }
      return Promise.resolve(foto() as any);
    });

    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('heading', { name: /estado del sistema/i })).toBeInTheDocument());

    const seccion = screen.getByRole('region', { name: /facturación aerotermia/i });
    await waitFor(() => expect(within(seccion).getByRole('alert')).toHaveTextContent('Resumen no disponible'));
    expect(screen.getByText('Con lectura reciente')).toBeInTheDocument();
    expect(screen.getByText('1A')).toBeInTheDocument();
  });
});
