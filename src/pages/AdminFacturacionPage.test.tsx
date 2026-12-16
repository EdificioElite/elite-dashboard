import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminFacturacionPage from './AdminFacturacionPage';

vi.mock('../api/client', () => ({
  apiFetch: vi.fn(),
}));
import { apiFetch } from '../api/client';

const { auth } = vi.hoisted(() => ({
  auth: { rol: undefined as 'admin' | 'directiva' | 'usuario' | undefined },
}));

vi.mock('../store/auth', () => ({
  useAuthStore: (selector: (estado: unknown) => unknown) =>
    selector({ user: auth.rol ? { role: auth.rol } : null }),
}));

const CONFIG = {
  lineaSuministroId: 5,
  porcentajeFijo: 0.4,
  porcentajeVariable: 0.6,
  kwhM3Acs: 10.5,
  importeM3Acs: 2.75,
  desplazamientoDiasPeriodo: 0,
  maxDesfaseLecturaMinutos: 1440,
  maxIntentosEmail: 3,
  envioEmailActivo: false,
  linea: { id: 5, tipo: 'electricidad', referencia: 'ES001', nombre: 'Aerotermia' },
};

const PERIODO_BASE = {
  facturaSuministroId: 'fs-1',
  numeroFactura: 'EL-2026-001',
  periodoInicio: '2026-01-01',
  periodoFin: '2026-01-31',
  importe: 1234.56,
  estado: 'pendiente',
  periodoId: null,
  fechaInicio: null,
  fechaFin: null,
  importeFacturaElectrica: null,
  importeTotalFijo: null,
  importeTotalVariable: null,
  kwhTotalCalor: null,
  kwhTotalFrio: null,
  kwhTotalAcs: null,
  kwhTotalViviendas: null,
  m3TotalAcs: null,
  importeKwh: null,
  numeroRecibos: 0,
  incidenciaCodigo: null,
  incidenciaDetalle: null,
  errorUltimo: null,
  adminEmailEstado: 'no_aplica',
  adminEmailIntentos: 0,
  adminEmailError: null,
  recibosEmailError: 0,
  recibosEmailPendiente: 0,
  reemisionPendiente: false,
  reemisionError: null,
  reemisiones: 0,
  driveFolderId: null,
  driveExcelFileId: null,
  enviado_por_n8n: false,
};

function mockApi(opciones: {
  config?: unknown;
  periodos?: unknown;
  configError?: string;
  periodosError?: string;
}) {
  (apiFetch as any).mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/admin/facturacion/config' && init?.method === 'PUT') {
      return Promise.resolve(JSON.parse(String(init.body)));
    }
    if (url === '/admin/facturacion/config') {
      if (opciones.configError) return Promise.reject(new Error(opciones.configError));
      return Promise.resolve(opciones.config ?? CONFIG);
    }
    if (url.startsWith('/admin/facturacion/periodos')) {
      if (opciones.periodosError) return Promise.reject(new Error(opciones.periodosError));
      return Promise.resolve(opciones.periodos ?? []);
    }
    return Promise.reject(new Error(`URL no esperada: ${url}`));
  });
}

function ultimaLlamadaPut() {
  const llamadas = vi.mocked(apiFetch).mock.calls;
  const puts = llamadas.filter(
    ([url, init]) => url === '/admin/facturacion/config' && init?.method === 'PUT',
  );
  return puts[puts.length - 1];
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.rol = 'admin';
});

it('lista periodos con todos los estados, incidencia y error de correo', async () => {
  mockApi({
    periodos: [
      { ...PERIODO_BASE, facturaSuministroId: 'p', numeroFactura: 'F-PEND', estado: 'pendiente' },
      {
        ...PERIODO_BASE,
        facturaSuministroId: 'b',
        numeroFactura: 'F-BLOQ',
        estado: 'pendiente',
        incidenciaCodigo: 'lecturas_incompletas',
        incidenciaDetalle: 'Falta lectura final del 2B',
      },
      { ...PERIODO_BASE, facturaSuministroId: 'c', numeroFactura: 'F-CALC', estado: 'calculado' },
      {
        ...PERIODO_BASE,
        facturaSuministroId: 'e',
        numeroFactura: 'F-EMIT',
        estado: 'emitido',
        numeroRecibos: 42,
        adminEmailEstado: 'error',
        adminEmailError: 'SMTP caído',
        enviado_por_n8n: true,
      },
      {
        ...PERIODO_BASE,
        facturaSuministroId: 'x',
        numeroFactura: 'F-ERR',
        estado: 'error',
        errorUltimo: 'Drive no disponible',
      },
    ],
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);

  expect(await screen.findByText('F-PEND')).toBeInTheDocument();
  expect(screen.getByText('F-BLOQ')).toBeInTheDocument();
  expect(screen.getByText('F-CALC')).toBeInTheDocument();
  expect(screen.getByText('F-EMIT')).toBeInTheDocument();
  expect(screen.getByText('F-ERR')).toBeInTheDocument();

  expect(screen.getAllByText('Pendiente').length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText('Calculado')).toBeInTheDocument();
  expect(screen.getByText('Emitido')).toBeInTheDocument();
  expect(screen.getByText('Error')).toBeInTheDocument();
  expect(screen.getByText(/lecturas_incompletas/)).toBeInTheDocument();
  expect(screen.getByText(/Falta lectura final del 2B/)).toBeInTheDocument();
  expect(screen.getByText(/Drive no disponible/)).toBeInTheDocument();
  expect(screen.getByText(/SMTP caído/)).toBeInTheDocument();
  expect(screen.getByText(/enviado por n8n/i)).toBeInTheDocument();
});

it('valida en cliente y guarda la configuración como admin', async () => {
  mockApi({});
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  const fijo = await screen.findByLabelText(/porcentaje fijo/i);

  // Porcentaje fuera de rango: no llama a la API.
  await userEvent.clear(fijo);
  await userEvent.type(fijo, '2');
  await userEvent.click(screen.getByRole('button', { name: /guardar configuración/i }));
  expect(
    await screen.findByText(/porcentaje fijo debe estar entre 0 y 1/i),
  ).toBeInTheDocument();
  expect(ultimaLlamadaPut()).toBeUndefined();

  // Porcentajes que no suman 1.
  await userEvent.clear(fijo);
  await userEvent.type(fijo, '0.5');
  await userEvent.click(screen.getByRole('button', { name: /guardar configuración/i }));
  expect(await screen.findByText(/deben sumar 1/i)).toBeInTheDocument();
  expect(ultimaLlamadaPut()).toBeUndefined();

  // Configuración válida.
  await userEvent.clear(fijo);
  await userEvent.type(fijo, '0.25');
  const variable = screen.getByLabelText(/porcentaje variable/i);
  await userEvent.clear(variable);
  await userEvent.type(variable, '0.75');
  await userEvent.click(screen.getByRole('button', { name: /guardar configuración/i }));

  await waitFor(() => expect(ultimaLlamadaPut()).toBeDefined());
  const llamada = ultimaLlamadaPut()!;
  expect(JSON.parse(String(llamada[1]?.body))).toEqual({
    lineaSuministroId: 5,
    porcentajeFijo: 0.25,
    porcentajeVariable: 0.75,
    kwhM3Acs: 10.5,
    importeM3Acs: 2.75,
    desplazamientoDiasPeriodo: 0,
    maxDesfaseLecturaMinutos: 1440,
    maxIntentosEmail: 3,
    envioEmailActivo: false,
  });
  expect(await screen.findByText(/configuración guardada/i)).toBeInTheDocument();
});

it('muestra el correo como desactivado y pendiente de la fase 3 sin toggle editable', async () => {
  mockApi({});
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByLabelText(/porcentaje fijo/i);

  expect(screen.getByText(/desactivado/i)).toBeInTheDocument();
  expect(screen.getByText(/fase 3/i)).toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
});

it('deja la página en solo lectura para directiva', async () => {
  auth.rol = 'directiva';
  mockApi({ periodos: [{ ...PERIODO_BASE, numeroFactura: 'F-1', estado: 'emitido' }] });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-1');

  expect(screen.getByText(/solo lectura/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/porcentaje fijo/i)).toBeDisabled();
  expect(screen.queryByRole('button', { name: /guardar configuración/i })).not.toBeInTheDocument();
  expect(
    vi.mocked(apiFetch).mock.calls.some(([, init]) => init?.method === 'PUT'),
  ).toBe(false);
});

it('muestra el error de la API al guardar la configuración', async () => {
  (apiFetch as any).mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/admin/facturacion/config' && init?.method === 'PUT') {
      return Promise.reject(new Error('La línea de suministro no existe'));
    }
    if (url === '/admin/facturacion/config') return Promise.resolve(CONFIG);
    if (url.startsWith('/admin/facturacion/periodos')) return Promise.resolve([]);
    return Promise.reject(new Error(`URL no esperada: ${url}`));
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByLabelText(/porcentaje fijo/i);
  await userEvent.click(screen.getByRole('button', { name: /guardar configuración/i }));
  expect(
    await screen.findByText(/la línea de suministro no existe/i),
  ).toBeInTheDocument();
});

it('muestra el estado vacío de periodos', async () => {
  mockApi({ periodos: [] });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  expect(await screen.findByText(/no hay periodos/i)).toBeInTheDocument();
});

it('muestra los errores de la API', async () => {
  mockApi({
    configError: 'Error interno del servidor',
    periodosError: 'sin conexión',
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);

  expect(
    await screen.findByText(/no se pudo cargar la configuración/i),
  ).toBeInTheDocument();
  expect(await screen.findByText(/no se pudieron cargar los periodos/i)).toBeInTheDocument();
  expect(screen.getByText(/sin conexión/i)).toBeInTheDocument();
});
