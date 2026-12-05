import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DocsRedirectPage from './DocsRedirectPage';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));

import { apiFetch } from '../api/client';

const apiFetchMock = apiFetch as unknown as ReturnType<typeof vi.fn>;

const replace = vi.fn();
const originalLocation = window.location;

function renderAt(search: string) {
  render(
    <MemoryRouter initialEntries={[`/docs${search}`]}>
      <DocsRedirectPage />
    </MemoryRouter>,
  );
}

describe('DocsRedirectPage', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...originalLocation, replace },
    });
    apiFetchMock.mockReset();
    replace.mockReset();
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it('exchanges the session for a docs token and redirects', async () => {
    apiFetchMock.mockResolvedValue({ token: 'abc' });

    renderAt('?next=%2Finfra%2Fx');

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        'https://docs.edificioelite.com/_auth?t=abc&next=%2Finfra%2Fx',
      ),
    );
  });

  it('falls back to the root for an unsafe next', async () => {
    apiFetchMock.mockResolvedValue({ token: 'abc' });

    renderAt('?next=%2F%2Fevil.com');

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        'https://docs.edificioelite.com/_auth?t=abc&next=%2F',
      ),
    );
  });

  it('shows an error when the token request fails', async () => {
    apiFetchMock.mockRejectedValue(new Error('boom'));

    renderAt('');

    expect(
      await screen.findByText(/No se pudo abrir la documentación/),
    ).toBeInTheDocument();
  });
});
