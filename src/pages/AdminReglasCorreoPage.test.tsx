import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminReglasCorreoPage from './AdminReglasCorreoPage';

vi.mock('../api/client', () => ({
  apiFetch: vi.fn(),
}));
import { apiFetch } from '../api/client';

const { auth } = vi.hoisted(() => ({
  auth: { rol: undefined as 'admin' | 'directiva' | undefined },
}));

vi.mock('../store/auth', () => ({
  useAuthStore: (selector: (estado: unknown) => unknown) =>
    selector({ user: auth.rol ? { role: auth.rol } : null }),
}));

const REGLA = {
  id: 1,
  nombre: 'Internet Excom',
  activa: true,
  tipo: 'internet',
  remitente: 'excom',
  asunto: 'factura',
  modo: 'enlace',
  parser: 'excom-internet',
  prioridad: 20,
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.rol = undefined;
});

/** Última llamada registrada al cliente de la API. */
function ultimaLlamada() {
  const llamadas = vi.mocked(apiFetch).mock.calls;
  return llamadas[llamadas.length - 1]!;
}

it('lista reglas y permite desactivar una', async () => {
  (apiFetch as any).mockResolvedValueOnce([REGLA]);
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);
  expect(await screen.findByText('Internet Excom')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /desactivar/i }));
  expect(apiFetch).toHaveBeenCalledWith('/admin/reglas-correo/1', expect.objectContaining({ method: 'PUT' }));
  const llamada = ultimaLlamada();
  expect(JSON.parse(String(llamada[1]?.body))).toEqual({ activa: false });
});

it('al editar solo envía los campos modificados', async () => {
  (apiFetch as any).mockResolvedValueOnce([
    {
      ...REGLA,
      proveedor: 'excom',
      carpeta_imap: null,
      adjunto_patron: null,
      enlace_selector: 'a.enlace-factura',
      ultima_sincronizacion: null,
    },
  ]);
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);
  await screen.findByText('Internet Excom');

  await userEvent.click(screen.getByRole('button', { name: /editar/i }));
  const asunto = screen.getByLabelText(/asunto/i);
  await userEvent.clear(asunto);
  await userEvent.type(asunto, 'factura nueva');
  await userEvent.click(screen.getByRole('button', { name: /guardar/i }));

  await waitFor(() => {
    expect(apiFetch).toHaveBeenCalledWith(
      '/admin/reglas-correo/1',
      expect.objectContaining({ method: 'PUT' })
    );
  });
  const llamada = ultimaLlamada();
  expect(JSON.parse(String(llamada[1]?.body))).toEqual({ asunto: 'factura nueva' });
});

it('edita una línea de suministro y solo envía lo que cambia', async () => {
  (apiFetch as any)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      {
        id: 5,
        tipo: 'internet',
        referencia: '',
        nombre: 'Internet',
        carpeta_drive: 'Internet',
        color: '#4A5F7A',
      },
    ]);
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);

  await userEvent.click(await screen.findByRole('button', { name: /editar internet/i }));
  const color = screen.getByLabelText(/color/i);
  await userEvent.clear(color);
  await userEvent.type(color, '#112233');
  await userEvent.click(screen.getByRole('button', { name: /guardar/i }));

  await waitFor(() => {
    expect(apiFetch).toHaveBeenCalledWith(
      '/admin/lineas-suministro/5',
      expect.objectContaining({ method: 'PUT' })
    );
  });
  const llamada = ultimaLlamada();
  expect(JSON.parse(String(llamada[1]?.body))).toEqual({ color: '#112233' });
});

it('valida en cliente el modo enlace y las expresiones regulares', async () => {
  (apiFetch as any).mockResolvedValueOnce([]);
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);

  await userEvent.click(await screen.findByRole('button', { name: /nueva regla/i }));
  await userEvent.type(screen.getByLabelText(/nombre/i), 'Agua Canal');
  await userEvent.type(screen.getByLabelText(/proveedor/i), 'canal');
  await userEvent.type(screen.getByLabelText(/parser/i), 'canal-agua');
  const remitente = screen.getByLabelText(/remitente/i);
  await userEvent.type(remitente, '(');

  await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
  expect(await screen.findByText(/expresión regular válida/i)).toBeInTheDocument();

  await userEvent.clear(remitente);
  await userEvent.type(remitente, 'canal');
  await userEvent.selectOptions(screen.getByLabelText(/modo/i), 'enlace');
  await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
  expect(await screen.findByText(/selector de enlace es obligatorio/i)).toBeInTheDocument();

  expect(apiFetch).not.toHaveBeenCalledWith('/admin/reglas-correo', expect.objectContaining({ method: 'POST' }));
});

it('cierra el formulario con Escape', async () => {
  (apiFetch as any).mockResolvedValueOnce([{ ...REGLA, proveedor: 'excom' }]);
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);
  await screen.findByText('Internet Excom');

  await userEvent.click(screen.getByRole('button', { name: /editar/i }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();

  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('muestra el error de carga de reglas sin el estado vacío', async () => {
  (apiFetch as any)
    .mockRejectedValueOnce(new Error('sin conexión'))
    .mockResolvedValueOnce([]);
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);

  expect(await screen.findByText(/no se pudieron cargar las reglas/i)).toBeInTheDocument();
  expect(screen.queryByText(/no hay reglas definidas/i)).not.toBeInTheDocument();
});

it('muestra el error de carga de líneas en lugar del estado vacío', async () => {
  (apiFetch as any)
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error('sin conexión'));
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);

  expect(
    await screen.findByText(/no se pudieron cargar las líneas de suministro/i)
  ).toBeInTheDocument();
  expect(screen.queryByText('No hay líneas de suministro definidas.')).not.toBeInTheDocument();
});

it('deja la página en solo lectura para directiva', async () => {
  auth.rol = 'directiva';
  (apiFetch as any)
    .mockResolvedValueOnce([{ ...REGLA, proveedor: 'excom' }])
    .mockResolvedValueOnce([
      {
        id: 5,
        tipo: 'internet',
        referencia: '',
        nombre: 'Internet',
        carpeta_drive: 'Internet',
        color: '#4A5F7A',
      },
    ]);
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);
  await screen.findByText('Internet Excom');

  expect(screen.getByText(/solo lectura/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /nueva regla/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /desactivar/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /editar/i })).not.toBeInTheDocument();
  expect(apiFetch).not.toHaveBeenCalledWith(
    expect.stringContaining('/admin/reglas-correo/'),
    expect.objectContaining({ method: 'PUT' })
  );
});
