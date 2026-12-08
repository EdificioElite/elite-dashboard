import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Header from './Header';
import { useAuthStore } from '../store/auth';

vi.mock('../store/auth', () => ({
  useAuthStore: vi.fn(),
}));

const mockStore = vi.mocked(useAuthStore);

function renderHeader(initialRoute = '/inicio') {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <Header />
    </MemoryRouter>
  );
}

describe('Header', () => {
  beforeEach(() => {
    mockStore.mockReturnValue({
      user: { vecino_piso: '1A', email: 'vecino@test.com', role: 'usuario' },
      logout: vi.fn(),
    });
  });

  it('does not render nav links in header (moved to sidebar)', () => {
    renderHeader();
    expect(screen.queryByText('Inicio')).not.toBeInTheDocument();
    expect(screen.queryByText('Aerotermia')).not.toBeInTheDocument();
    expect(screen.queryByText('Juntas')).not.toBeInTheDocument();
    expect(screen.queryByText('Contactos')).not.toBeInTheDocument();
  });

  it('renders logo', () => {
    renderHeader();
    expect(screen.getByAltText('Edificio Elite')).toBeInTheDocument();
  });

  it('renders hamburger menu button', () => {
    renderHeader();
    expect(screen.getByLabelText('Abrir menú')).toBeInTheDocument();
  });

  it('renders user initials avatar button', () => {
    renderHeader();
    expect(screen.getByLabelText('Menú de usuario, vecino@test.com')).toBeInTheDocument();
    expect(screen.getByText('1A')).toBeInTheDocument();
  });

  it('opens user dropdown on avatar click', async () => {
    const { default: userEvent } = await import('@testing-library/user-event');
    const user = userEvent.setup();
    renderHeader();
    await user.click(screen.getByLabelText('Menú de usuario, vecino@test.com'));
    expect(screen.getByText('Cambiar contraseña')).toBeInTheDocument();
    expect(screen.getByText('Salir')).toBeInTheDocument();
  });

  it('does not show admin nav when user is not admin', () => {
    renderHeader();
    expect(screen.queryByText('Vecinos')).not.toBeInTheDocument();
    expect(screen.queryByText('Usuarios')).not.toBeInTheDocument();
  });

  it('does not show admin nav in header when user is admin', () => {
    mockStore.mockReturnValue({
      user: { vecino_piso: '1A', email: 'admin@test.com', role: 'admin' },
      logout: vi.fn(),
    });
    renderHeader();
    expect(screen.queryByText('Vecinos')).not.toBeInTheDocument();
  });

  it('renders section boxes with tone colors in mobile drawer', async () => {
    mockStore.mockReturnValue({
      user: { vecino_piso: '1A', email: 'admin@test.com', role: 'admin' },
      logout: vi.fn(),
    });
    const { default: userEvent } = await import('@testing-library/user-event');
    const user = userEvent.setup();
    renderHeader();
    await user.click(screen.getByLabelText('Abrir menú'));
    expect(screen.getByText('Edificio').className).toContain('text-accent-dark');
    expect(screen.getByText('Admin').className).toContain('text-accent-2');
  });

  async function openUserMenu() {
    const { default: userEvent } = await import('@testing-library/user-event');
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(/Menú de usuario/));
  }

  it('offers the documentation to admin from the user menu', async () => {
    mockStore.mockReturnValue({
      user: { vecino_piso: '1A', email: 'admin@test.com', role: 'admin' },
      logout: vi.fn(),
    });
    renderHeader();
    await openUserMenu();
    expect(screen.getByRole('menuitem', { name: 'Documentación' })).toHaveAttribute(
      'href',
      '/docs',
    );
  });

  it('offers the documentation to directiva from the user menu', async () => {
    mockStore.mockReturnValue({
      user: { vecino_piso: '1A', email: 'directiva@test.com', role: 'directiva' },
      logout: vi.fn(),
    });
    renderHeader();
    await openUserMenu();
    expect(screen.getByRole('menuitem', { name: 'Documentación' })).toHaveAttribute(
      'href',
      '/docs',
    );
  });

  it('does not offer the documentation to vecinos', async () => {
    renderHeader();
    await openUserMenu();
    expect(
      screen.queryByRole('menuitem', { name: 'Documentación' }),
    ).not.toBeInTheDocument();
  });

  it('does not link to the emergency documentation', async () => {
    mockStore.mockReturnValue({
      user: { vecino_piso: '1A', email: 'admin@test.com', role: 'admin' },
      logout: vi.fn(),
    });
    renderHeader();
    await openUserMenu();
    expect(screen.queryByText(/emergencia/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: /emergencia/i }),
    ).not.toBeInTheDocument();
  });
});
