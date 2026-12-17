import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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
  reemisionError?: string;
  reintentoError?: string;
}) {
  (apiFetch as any).mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/admin/facturacion/config' && init?.method === 'PUT') {
      return Promise.resolve(JSON.parse(String(init.body)));
    }
    if (url === '/admin/facturacion/config') {
      if (opciones.configError) return Promise.reject(new Error(opciones.configError));
      return Promise.resolve(opciones.config ?? CONFIG);
    }
    if (url.endsWith('/reintentar-envios') && init?.method === 'POST') {
      if (opciones.reintentoError) return Promise.reject(new Error(opciones.reintentoError));
      return Promise.resolve({ status: 'encolada', mensaje: 'Reintento encolado.' });
    }
    if (url.endsWith('/reemitir') && init?.method === 'POST') {
      if (opciones.reemisionError) return Promise.reject(new Error(opciones.reemisionError));
      return Promise.resolve({ status: 'encolada', mensaje: 'Reemisión encolada.' });
    }
    if (url.startsWith('/admin/facturacion/periodos')) {
      if (opciones.periodosError) return Promise.reject(new Error(opciones.periodosError));
      return Promise.resolve(opciones.periodos ?? []);
    }
    return Promise.reject(new Error(`URL no esperada: ${url}`));
  });
}

function llamadasApi() {
  return vi.mocked(apiFetch).mock.calls;
}

function ultimaLlamadaPost(sufijo: string) {
  const posts = llamadasApi().filter(
    ([url, init]) => String(url).endsWith(sufijo) && init?.method === 'POST',
  );
  return posts[posts.length - 1];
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

it('muestra el interruptor de correo editable y lo guarda activado como admin', async () => {
  mockApi({});
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByLabelText(/porcentaje fijo/i);

  const toggle = screen.getByLabelText(/envío de correos/i);
  expect(toggle).not.toBeDisabled();
  expect(toggle).not.toBeChecked();
  expect(screen.getByText('Desactivado')).toBeInTheDocument();
  expect(screen.getByText(/envío de correos desactivado/i)).toBeInTheDocument();

  await userEvent.click(toggle);
  expect(toggle).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: /guardar configuración/i }));

  await waitFor(() => expect(ultimaLlamadaPut()).toBeDefined());
  expect(JSON.parse(String(ultimaLlamadaPut()![1]?.body))).toMatchObject({
    envioEmailActivo: true,
  });
  expect(await screen.findByText('Activado')).toBeInTheDocument();
  expect(screen.getByText(/envío de correos activado/i)).toBeInTheDocument();
});

it('muestra el aviso de envío activado cuando la configuración lo tiene activo', async () => {
  mockApi({ config: { ...CONFIG, envioEmailActivo: true } });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByLabelText(/porcentaje fijo/i);

  expect(screen.getByText('Activado')).toBeInTheDocument();
  expect(screen.getByText(/envío de correos activado/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/envío de correos/i)).toBeChecked();
});

it('deja la página en solo lectura para directiva sin acciones de escritura', async () => {
  auth.rol = 'directiva';
  mockApi({
    periodos: [
      {
        ...PERIODO_BASE,
        facturaSuministroId: 'p-1',
        numeroFactura: 'F-1',
        estado: 'emitido',
        periodoId: '11111111-2222-4333-8444-555555555555',
        adminEmailEstado: 'error',
        recibosEmailError: 1,
      },
    ],
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-1');

  expect(screen.getByText(/solo lectura/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/porcentaje fijo/i)).toBeDisabled();
  expect(screen.getByLabelText(/envío de correos/i)).toBeDisabled();
  expect(screen.queryByRole('button', { name: /guardar configuración/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /reemitir/i })).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /reintentar envíos fallidos/i }),
  ).not.toBeInTheDocument();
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

const PERIODO_EMITIDO = {
  ...PERIODO_BASE,
  facturaSuministroId: 'emit-1',
  numeroFactura: 'F-EMITIDO',
  estado: 'emitido',
  periodoId: '11111111-2222-4333-8444-555555555555',
  numeroRecibos: 12,
};

it('abre el modal de reemisión, envía motivo y reenvío y refresca la lista', async () => {
  mockApi({ periodos: [PERIODO_EMITIDO] });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-EMITIDO');

  await userEvent.click(screen.getByRole('button', { name: /^reemitir/i }));

  const dialogo = await screen.findByRole('dialog');
  expect(dialogo).toHaveAccessibleName(/reemitir/i);
  const checkbox = screen.getByLabelText(/reenviar correos corregidos/i);
  expect(checkbox).not.toBeChecked();
  expect(
    screen.queryByText(/este periodo lo envió n8n/i),
  ).not.toBeInTheDocument();

  await userEvent.type(screen.getByLabelText(/motivo/i), 'Error en el importe');
  await userEvent.click(checkbox);
  await userEvent.click(
    within(dialogo).getByRole('button', { name: /confirmar reemisión/i }),
  );

  await waitFor(() => expect(ultimaLlamadaPost('/reemitir')).toBeDefined());
  const llamada = ultimaLlamadaPost('/reemitir')!;
  expect(llamada[0]).toBe(
    '/admin/facturacion/periodos/11111111-2222-4333-8444-555555555555/reemitir',
  );
  expect(JSON.parse(String(llamada[1]?.body))).toEqual({
    motivo: 'Error en el importe',
    reenviar_email: true,
  });

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(await screen.findByText(/reemisión encolada/i)).toBeInTheDocument();

  const getsPeriodos = llamadasApi().filter(
    ([url, init]) =>
      url === '/admin/facturacion/periodos' && (!init || init.method === undefined),
  );
  expect(getsPeriodos.length).toBeGreaterThanOrEqual(2);
});

it('advierte de que no se enviarán correos al reenviar con envío desactivado', async () => {
  mockApi({
    config: { ...CONFIG, envioEmailActivo: false },
    periodos: [PERIODO_EMITIDO],
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-EMITIDO');

  await userEvent.click(screen.getByRole('button', { name: /^reemitir/i }));
  const dialogo = await screen.findByRole('dialog');
  const checkbox = within(dialogo).getByLabelText(/reenviar correos corregidos/i);
  expect(
    within(dialogo).queryByText(/los recibos quedarán como omitidos/i),
  ).not.toBeInTheDocument();

  await userEvent.click(checkbox);
  expect(
    within(dialogo).getByText(
      /envío de correos desactivado: no se enviarán correos; los recibos quedarán como omitidos/i,
    ),
  ).toBeInTheDocument();
});

it('no advierte de envío desactivado si el envío de correos está activo', async () => {
  mockApi({
    config: { ...CONFIG, envioEmailActivo: true },
    periodos: [PERIODO_EMITIDO],
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-EMITIDO');

  await userEvent.click(screen.getByRole('button', { name: /^reemitir/i }));
  const dialogo = await screen.findByRole('dialog');
  await userEvent.click(
    within(dialogo).getByLabelText(/reenviar correos corregidos/i),
  );
  expect(
    within(dialogo).queryByText(/los recibos quedarán como omitidos/i),
  ).not.toBeInTheDocument();
});

it('muestra el aviso de n8n al marcar reenvío en un periodo enviado por n8n', async () => {
  mockApi({
    periodos: [{ ...PERIODO_EMITIDO, enviado_por_n8n: true }],
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-EMITIDO');

  await userEvent.click(screen.getByRole('button', { name: /^reemitir/i }));
  const checkbox = await screen.findByLabelText(/reenviar correos corregidos/i);
  expect(
    screen.queryByText(/este periodo lo envió n8n; se mandará un recibo corregido/i),
  ).not.toBeInTheDocument();

  await userEvent.click(checkbox);
  expect(
    screen.getByText(/este periodo lo envió n8n; se mandará un recibo corregido/i),
  ).toBeInTheDocument();
});

it('cierra el modal de reemisión sin llamar a la API con Cancelar', async () => {
  mockApi({ periodos: [PERIODO_EMITIDO] });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-EMITIDO');

  await userEvent.click(screen.getByRole('button', { name: /^reemitir/i }));
  await userEvent.click(await screen.findByRole('button', { name: /cancelar/i }));

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(ultimaLlamadaPost('/reemitir')).toBeUndefined();
});

it('muestra el error de la API al reemitir y mantiene el modal abierto', async () => {
  mockApi({
    periodos: [PERIODO_EMITIDO],
    reemisionError: 'Ya hay una reemisión pendiente para este periodo',
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-EMITIDO');

  await userEvent.click(screen.getByRole('button', { name: /^reemitir/i }));
  await userEvent.click(
    await screen.findByRole('button', { name: /confirmar reemisión/i }),
  );

  expect(
    await screen.findByText(/ya hay una reemisión pendiente para este periodo/i),
  ).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('reintenta los envíos fallidos y refresca la lista', async () => {
  mockApi({
    periodos: [
      {
        ...PERIODO_EMITIDO,
        facturaSuministroId: 'err-1',
        adminEmailEstado: 'error',
        adminEmailError: 'SMTP caído',
        recibosEmailError: 2,
      },
    ],
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-EMITIDO');

  await userEvent.click(
    screen.getByRole('button', { name: /reintentar envíos fallidos/i }),
  );

  await waitFor(() => expect(ultimaLlamadaPost('/reintentar-envios')).toBeDefined());
  expect(ultimaLlamadaPost('/reintentar-envios')![0]).toBe(
    '/admin/facturacion/periodos/11111111-2222-4333-8444-555555555555/reintentar-envios',
  );
  expect(await screen.findByText(/reintento encolado/i)).toBeInTheDocument();

  const getsPeriodos = llamadasApi().filter(
    ([url, init]) =>
      url === '/admin/facturacion/periodos' && (!init || init.method === undefined),
  );
  expect(getsPeriodos.length).toBeGreaterThanOrEqual(2);
});

it('muestra el error de la API al reintentar envíos', async () => {
  mockApi({
    periodos: [
      {
        ...PERIODO_EMITIDO,
        adminEmailEstado: 'error',
        recibosEmailError: 1,
      },
    ],
    reintentoError: 'El envío de correos está desactivado en la configuración',
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-EMITIDO');

  await userEvent.click(
    screen.getByRole('button', { name: /reintentar envíos fallidos/i }),
  );

  expect(
    await screen.findByText(/el envío de correos está desactivado en la configuración/i),
  ).toBeInTheDocument();
});

it('muestra el motivo enviado por n8n como información neutral sin estilo de error', async () => {
  mockApi({
    periodos: [
      {
        ...PERIODO_BASE,
        facturaSuministroId: 'n8n-1',
        numeroFactura: 'F-N8N',
        estado: 'emitido',
        periodoId: '11111111-2222-4333-8444-555555555555',
        adminEmailEstado: 'omitido',
        adminEmailError: 'enviado por n8n',
        enviado_por_n8n: false,
      },
      {
        ...PERIODO_BASE,
        facturaSuministroId: 'err-smtp',
        numeroFactura: 'F-SMTP',
        estado: 'emitido',
        periodoId: '22222222-3333-4444-8555-666666666666',
        adminEmailEstado: 'error',
        adminEmailError: 'SMTP caído',
      },
    ],
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-N8N');

  const neutral = screen.getByTestId('admin-email-motivo-neutral');
  expect(neutral).toHaveTextContent('enviado por n8n');
  expect(neutral.className).not.toMatch(/error|accent-2|rise/i);
  expect(neutral.style.color).not.toBe('rgb(163, 64, 42)');
  expect(neutral.closest('[role="alert"]')).toBeNull();

  const errorSmtp = screen.getByText('SMTP caído');
  expect(errorSmtp.style.color).toBe('rgb(163, 64, 42)');
});

it('muestra los estados de reemisión pendiente y error y oculta Reemitir si está pendiente', async () => {
  mockApi({
    periodos: [
      {
        ...PERIODO_EMITIDO,
        facturaSuministroId: 'pend-1',
        numeroFactura: 'F-PEND-REEM',
        reemisionPendiente: true,
      },
      {
        ...PERIODO_EMITIDO,
        facturaSuministroId: 'err-1',
        numeroFactura: 'F-ERR-REEM',
        reemisionError: 'Drive no disponible',
      },
    ],
  });
  render(<MemoryRouter><AdminFacturacionPage /></MemoryRouter>);
  await screen.findByText('F-PEND-REEM');

  expect(screen.getByText(/reemisión pendiente/i)).toBeInTheDocument();
  expect(screen.getByText(/error de reemisión: drive no disponible/i)).toBeInTheDocument();
  // Solo el periodo con error (no pendiente) ofrece el botón Reemitir.
  expect(screen.getAllByRole('button', { name: /^reemitir/i })).toHaveLength(1);
});
