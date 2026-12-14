import { EventEmitter } from 'node:events';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ejecutarFacturasEnHijo, rutaScriptFacturas } from '../lib/facturasChild';

class HijoFalso extends EventEmitter {
  kill = vi.fn(() => true);
}

function lanzar(hijo: HijoFalso, extra: { timeoutMs?: number } = {}) {
  const spawnFn = vi.fn(() => hijo) as unknown as typeof import('node:child_process').spawn;
  const promesa = ejecutarFacturasEnHijo({
    spawnFn,
    scriptPath: '/app/dist/scripts/facturasSync.js',
    ...extra,
  });
  return { promesa, spawnFn };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('ejecutarFacturasEnHijo', () => {
  it('resuelve cuando el hijo termina con código 0', async () => {
    const hijo = new HijoFalso();
    const { promesa } = lanzar(hijo);

    hijo.emit('close', 0, null);

    await expect(promesa).resolves.toBeUndefined();
  });

  it('rechaza cuando el hijo termina con código distinto de 0', async () => {
    const hijo = new HijoFalso();
    const { promesa } = lanzar(hijo);

    hijo.emit('close', 1, null);

    await expect(promesa).rejects.toThrow(/código 1/);
  });

  it('rechaza e incluye la señal cuando el hijo muere por un fallo nativo', async () => {
    const hijo = new HijoFalso();
    const { promesa } = lanzar(hijo);

    hijo.emit('close', null, 'SIGSEGV');

    await expect(promesa).rejects.toThrow(/SIGSEGV/);
  });

  it('rechaza si el proceso no se puede lanzar', async () => {
    const hijo = new HijoFalso();
    const { promesa } = lanzar(hijo);

    hijo.emit('error', new Error('spawn ENOENT'));

    await expect(promesa).rejects.toThrow('spawn ENOENT');
  });

  it('mata al hijo y rechaza al superar el tiempo máximo', async () => {
    vi.useFakeTimers();
    const hijo = new HijoFalso();
    const { promesa } = lanzar(hijo, { timeoutMs: 5000 });
    const rechazo = expect(promesa).rejects.toThrow(/tiempo máximo de 5000 ms/);

    await vi.advanceTimersByTimeAsync(4999);
    expect(hijo.kill).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await rechazo;
    expect(hijo.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('lanza el script compilado con node y hereda stdout/stderr', () => {
    const hijo = new HijoFalso();
    const { promesa, spawnFn } = lanzar(hijo);

    expect(spawnFn).toHaveBeenCalledWith(
      process.execPath,
      ['/app/dist/scripts/facturasSync.js'],
      expect.objectContaining({ stdio: ['ignore', 'inherit', 'inherit'] }),
    );

    hijo.emit('close', 0, null);
    return promesa;
  });
});

describe('rutaScriptFacturas', () => {
  it('apunta al script compilado de facturasSync', () => {
    expect(rutaScriptFacturas()).toMatch(/scripts[\\/]facturasSync\.js$/);
  });
});
