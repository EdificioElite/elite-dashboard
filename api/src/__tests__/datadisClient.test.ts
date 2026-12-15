import { describe, it, expect, vi } from 'vitest';
import { login, getSupplies, getConsumption } from '../lib/datadisClient';

vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const deps = (fetchImpl: typeof fetch, sleep = vi.fn().mockResolvedValue(undefined)) => ({
  baseUrl: 'https://datadis.test',
  user: 'usuario',
  password: 'secreto',
  timeoutMs: 1000,
  fetchImpl,
  sleep,
});

describe('cliente Datadis', () => {
  it('hace login con formulario y User-Agent de navegador', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('token-123', { status: 200 }));
    await login(deps(fetchImpl as unknown as typeof fetch));
    const [url, init] = fetchImpl.mock.calls[0] as [string, any];
    expect(url).toBe('https://datadis.test/nikola-auth/tokens/login');
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toContain('application/x-www-form-urlencoded');
    expect(init.headers['User-Agent']).toContain('Mozilla');
    expect(String(init.body)).toContain('username=usuario');
  });

  it('pide los suministros con Bearer y User-Agent', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ cups: 'ES1', distributorCode: '5' }]), { status: 200 }),
    );
    const supplies = await getSupplies('token-123', deps(fetchImpl as unknown as typeof fetch));
    const [url, init] = fetchImpl.mock.calls[0] as [string, any];
    expect(url).toBe('https://datadis.test/api-private/api/get-supplies');
    expect(init.headers.Authorization).toBe('Bearer token-123');
    expect(init.headers['User-Agent']).toContain('Mozilla');
    expect(supplies).toEqual([{ cups: 'ES1', distributorCode: '5' }]);
  });

  it('pide consumo con los parámetros de Datadis', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }));
    await getConsumption('token-123', 'ES1', '2026/11', '2026/12', deps(fetchImpl as unknown as typeof fetch));
    const [url] = fetchImpl.mock.calls[0] as [string, any];
    expect(url).toContain('cups=ES1');
    expect(url).toContain('startDate=2026%2F11');
    expect(url).toContain('endDate=2026%2F12');
    expect(url).toContain('measurementType=0');
    expect(url).toContain('pointType=4');
  });

  it('reintenta un 5xx y no reintenta un 4xx', async () => {
    const ok = new Response('[]', { status: 200 });
    const fetch5 = vi.fn()
      .mockResolvedValueOnce(new Response('boom', { status: 503 }))
      .mockResolvedValueOnce(ok);
    await getSupplies('t', deps(fetch5 as unknown as typeof fetch));
    expect(fetch5).toHaveBeenCalledTimes(2);

    const fetch4 = vi.fn().mockResolvedValue(new Response('no', { status: 400 }));
    await expect(getSupplies('t', deps(fetch4 as unknown as typeof fetch))).rejects.toThrow(/400/);
    expect(fetch4).toHaveBeenCalledTimes(1);
  });

  it('login reintenta timeout hasta 3 intentos con backoff 5 s y 15 s', async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(new Response('token', { status: 200 }));
    const sleep = vi.fn().mockResolvedValue(undefined);
    await expect(login(deps(fetchImpl as unknown as typeof fetch, sleep))).resolves.toBe('token');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[5000], [15000]]);
  });

  it('login deja de reintentar tras 3 intentos fallidos', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('timeout'));
    const sleep = vi.fn().mockResolvedValue(undefined);
    await expect(login(deps(fetchImpl as unknown as typeof fetch, sleep))).rejects.toThrow('timeout');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[5000], [15000]]);
  });

  it('suministros reintenta 5xx hasta 3 intentos', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response('boom', { status: 503 }))
      .mockResolvedValueOnce(new Response('boom', { status: 502 }))
      .mockResolvedValueOnce(new Response('[]', { status: 200 }));
    const sleep = vi.fn().mockResolvedValue(undefined);
    await expect(getSupplies('t', deps(fetchImpl as unknown as typeof fetch, sleep))).resolves.toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[5000], [15000]]);
  });

  it('no reintenta 429 en suministros', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('no', { status: 429 }));
    const sleep = vi.fn().mockResolvedValue(undefined);
    await expect(getSupplies('t', deps(fetchImpl as unknown as typeof fetch, sleep))).rejects.toThrow(/429/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('consumo no reintenta 429, 5xx ni timeout', async () => {
    for (const respuesta of [
      () => Promise.resolve(new Response('no', { status: 429 })),
      () => Promise.resolve(new Response('boom', { status: 503 })),
      () => Promise.reject(new Error('timeout')),
    ]) {
      const fetchImpl = vi.fn().mockImplementation(respuesta);
      const sleep = vi.fn().mockResolvedValue(undefined);
      await expect(
        getConsumption('t', 'ES1', '2026/11', '2026/12', deps(fetchImpl as unknown as typeof fetch, sleep)),
      ).rejects.toThrow();
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    }
  });
});
