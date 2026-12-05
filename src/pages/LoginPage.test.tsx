import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const { loginMock, authState } = vi.hoisted(() => {
  const loginMock = vi.fn();
  const authState: {
    login: ReturnType<typeof vi.fn>;
    user: { id: number; role: string; email: string } | null;
  } = { login: loginMock, user: null };
  return { loginMock, authState };
});

vi.mock('../store/auth', () => ({
  useAuthStore: Object.assign(
    (selector: (state: typeof authState) => unknown) =>
      selector ? selector(authState) : authState,
    { getState: () => authState },
  ),
}));

import LoginPage from './LoginPage';

function renderPage(entry = '/login') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/docs" element={<div>docs-route</div>} />
        <Route path="/admin" element={<div>admin-route</div>} />
        <Route path="/dashboard" element={<div>dashboard-route</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const directiva = { id: 1, role: 'directiva', email: 'test@test.com' };

describe('LoginPage', () => {
  beforeEach(() => {
    authState.user = null;
    loginMock.mockReset();
  });

  it('renders login form', () => {
    renderPage();
    expect(screen.getByAltText('Edificio Elite')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('vecino@email.com')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('••••••••')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('renders welcome heading', () => {
    renderPage();
    expect(screen.getByText('Bienvenido')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña')).toBeInTheDocument();
  });

  it('follows next to the docs route after login', async () => {
    loginMock.mockImplementation(async () => {
      authState.user = directiva;
    });
    const next = encodeURIComponent('https://docs.edificioelite.com/infra/x');
    renderPage(`/login?next=${next}`);

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'test@test.com' },
    });
    fireEvent.change(screen.getByLabelText('Contraseña'), {
      target: { value: 'Password1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByText('docs-route')).toBeInTheDocument();
  });

  it('redirects an authenticated user straight to the docs route', async () => {
    authState.user = directiva;
    const next = encodeURIComponent('https://docs.edificioelite.com/');
    renderPage(`/login?next=${next}`);

    expect(await screen.findByText('docs-route')).toBeInTheDocument();
  });

  it('renders the emergency access link', () => {
    renderPage();
    const link = screen.getByRole('link', { name: 'Acceso de emergencia' });
    expect(link).toHaveAttribute('href', 'https://docs-offline.edificioelite.com');
  });
});
