import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Sidebar from './Sidebar';
import { useAuthStore } from '../store/auth';

vi.mock('../store/auth', () => ({ useAuthStore: vi.fn() }));

const mockStore = vi.mocked(useAuthStore);

function renderSidebar(role: 'usuario' | 'directiva' | 'admin') {
  const state = {
    user: { vecino_piso: '1A', email: 'persona@test.com', role },
  };
  // Sidebar lee el estado con un selector: `useAuthStore((s) => s.user)`.
  (mockStore as unknown as ReturnType<typeof vi.fn>).mockImplementation((selector: (s: unknown) => unknown) =>
    selector(state),
  );
  return render(
    <MemoryRouter initialEntries={['/inicio']}>
      <Sidebar />
    </MemoryRouter>,
  );
}

describe('Sidebar', () => {
  it('offers the documentation to directiva', () => {
    renderSidebar('directiva');
    expect(screen.getByRole('link', { name: 'Documentación' })).toHaveAttribute(
      'href',
      '/docs',
    );
  });

  it('offers the documentation to admin', () => {
    renderSidebar('admin');
    expect(screen.getByRole('link', { name: 'Documentación' })).toHaveAttribute(
      'href',
      '/docs',
    );
  });

  it('offers billing to directiva and admin', () => {
    const { unmount } = renderSidebar('directiva');
    expect(screen.getByRole('button', { name: 'Facturación' })).toBeInTheDocument();
    unmount();
    renderSidebar('admin');
    expect(screen.getByRole('button', { name: 'Facturación' })).toBeInTheDocument();
  });

  it('does not offer billing to vecinos', () => {
    renderSidebar('usuario');
    expect(
      screen.queryByRole('button', { name: 'Facturación' }),
    ).not.toBeInTheDocument();
  });

  it('does not offer the documentation to vecinos', () => {
    renderSidebar('usuario');
    expect(
      screen.queryByRole('link', { name: 'Documentación' }),
    ).not.toBeInTheDocument();
  });
});
