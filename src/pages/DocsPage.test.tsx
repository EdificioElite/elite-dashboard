import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DocsPage from './DocsPage';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));
vi.mock('../components/Header', () => ({
  default: () => <header data-testid="dashboard-header" />,
}));

import { apiFetch } from '../api/client';

const apiFetchMock = apiFetch as unknown as ReturnType<typeof vi.fn>;

function renderAt(search = '') {
  render(
    <MemoryRouter initialEntries={[`/docs${search}`]}>
      <Routes>
        <Route path="/docs" element={<DocsPage />} />
        <Route path="/inicio" element={<div>Inicio</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('DocsPage', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('shows the docs in an iframe after exchanging the session for a token', async () => {
    apiFetchMock.mockResolvedValue({ token: 'abc' });

    renderAt('?next=%2Finfra%2Fx');

    const frame = await screen.findByTitle('Documentación');
    expect(frame).toHaveAttribute(
      'src',
      'https://docs.edificioelite.com/_auth?t=abc&next=%2Finfra%2Fx',
    );
  });

  it('falls back to the root for an unsafe next', async () => {
    apiFetchMock.mockResolvedValue({ token: 'abc' });

    renderAt('?next=%2F%2Fevil.com');

    const frame = await screen.findByTitle('Documentación');
    expect(frame).toHaveAttribute(
      'src',
      'https://docs.edificioelite.com/_auth?t=abc&next=%2F',
    );
  });

  it('uses the dashboard header instead of its own bar', async () => {
    apiFetchMock.mockResolvedValue({ token: 'abc' });

    renderAt('');

    expect(screen.getByTestId('dashboard-header')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Volver al dashboard' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Abrir fuera' }),
    ).not.toBeInTheDocument();
  });

  it('shows an error when the token request fails', async () => {
    apiFetchMock.mockRejectedValue(new Error('boom'));

    renderAt('');

    expect(
      await screen.findByText(/No se pudo abrir la documentación/),
    ).toBeInTheDocument();
  });
});
