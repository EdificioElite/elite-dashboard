import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ejecutarFacturasEnHijo, rutaScriptFacturas } from '../lib/facturasChild';
import { ejecutarConCaptura } from '../lib/capturaLog';
import { facturasEmailsTotal, register } from '../lib/metrics';

class HijoFalso extends EventEmitter {
  kill = vi.fn(() => true);
  stdout?: PassThrough;
  stderr?: PassThrough;
}

function lanzar(
  hijo: HijoFalso,
  extra: {
    timeoutMs?: number;
    aplicarMetricas?: (snapshot: unknown) => void;
    salidaStdout?: { write(chunk: string): unknown };
    salidaStderr?: { write(chunk: string): unknown };
  } = {},
) {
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
  register.resetMetrics();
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

  it('lanza el script compilado con node, redirige stdout/stderr y abre canal IPC', () => {
    const hijo = new HijoFalso();
    const { promesa, spawnFn } = lanzar(hijo);

    expect(spawnFn).toHaveBeenCalledWith(
      process.execPath,
      ['/app/dist/scripts/facturasSync.js'],
      expect.objectContaining({ stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }),
    );

    hijo.emit('close', 0, null);
    return promesa;
  });

  it('reenvía y captura las líneas de stdout/stderr partidas entre chunks', async () => {
    const hijo = new HijoFalso();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    hijo.stdout = stdout;
    hijo.stderr = stderr;
    const salidaStdout = { write: vi.fn() };
    const salidaStderr = { write: vi.fn() };

    const captura = await ejecutarConCaptura(async (cap) => {
      const { promesa } = lanzar(hijo, { salidaStdout, salidaStderr });
      const finStdout = new Promise((r) => stdout.on('end', r));
      const finStderr = new Promise((r) => stderr.on('end', r));

      stdout.write('{"level":30,"time":1797335200116,"msg":"hola"}\n{"level":30,"time":1797335200117,"msg":"mit');
      stdout.write('ad final"}\n');
      stdout.end();
      stderr.write('{"level":50,"time":1797335200118,"msg":"fallo"}\n');
      stderr.end();
      await Promise.all([finStdout, finStderr]);
      hijo.emit('close', 0, null);
      await promesa;
      return cap;
    });

    expect(salidaStdout.write).toHaveBeenCalled();
    expect(salidaStderr.write).toHaveBeenCalled();
    const mensajes = captura.entradas.map((e) => e.mensaje);
    expect(mensajes).toEqual(['hola', 'mitad final', 'fallo']);
    expect(captura.entradas[2].nivel).toBe('error');
  });

  it('aplica las métricas recibidas por IPC y resuelve igual al cerrar con 0', async () => {
    const hijo = new HijoFalso();
    const aplicarMetricas = vi.fn();
    const { promesa } = lanzar(hijo, { aplicarMetricas });

    hijo.emit('message', [
      { name: 'dashboard_facturas_emails_total', labels: { resultado: 'procesado' }, value: 2 },
    ]);
    hijo.emit('close', 0, null);

    await expect(promesa).resolves.toBeUndefined();
    expect(aplicarMetricas).toHaveBeenCalledWith([
      { name: 'dashboard_facturas_emails_total', labels: { resultado: 'procesado' }, value: 2 },
    ]);
  });

  it('aplica por defecto las métricas en los contadores del padre', async () => {
    const hijo = new HijoFalso();
    const { promesa } = lanzar(hijo);

    hijo.emit('message', [
      { name: 'dashboard_facturas_emails_total', labels: { resultado: 'procesado' }, value: 3 },
    ]);
    hijo.emit('close', 0, null);

    await expect(promesa).resolves.toBeUndefined();
    const emails = (await facturasEmailsTotal.get()).values;
    expect(emails.find((v) => v.labels.resultado === 'procesado')?.value).toBe(3);
  });

  it('ignora mensajes inválidos y callbacks que fallan sin alterar el resultado', async () => {
    const hijo = new HijoFalso();
    const aplicarMetricas = vi.fn(() => {
      throw new Error('boom');
    });
    const { promesa } = lanzar(hijo, { aplicarMetricas });

    hijo.emit('message', 'mensaje inválido');
    hijo.emit('message', null);
    hijo.emit('close', 0, null);

    await expect(promesa).resolves.toBeUndefined();
    expect(aplicarMetricas).toHaveBeenCalledTimes(2);
  });

  it('sigue rechazando si el hijo termina con error tras enviar métricas', async () => {
    const hijo = new HijoFalso();
    const aplicarMetricas = vi.fn();
    const { promesa } = lanzar(hijo, { aplicarMetricas });

    hijo.emit('message', []);
    hijo.emit('close', 1, null);

    await expect(promesa).rejects.toThrow(/código 1/);
    expect(aplicarMetricas).toHaveBeenCalledWith([]);
  });
});

describe('rutaScriptFacturas', () => {
  it('apunta al script compilado de facturasSync', () => {
    expect(rutaScriptFacturas()).toMatch(/scripts[\\/]facturasSync\.js$/);
  });
});
