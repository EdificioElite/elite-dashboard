import { describe, it, expect, vi, beforeEach } from 'vitest';
import { crearPlanificador } from '../lib/scheduler';

vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { logger } from '../lib/logger';

const fakeCron = {
  schedule: vi.fn(() => ({ stop: vi.fn() })),
  validate: vi.fn((expresion: string) => expresion !== 'bad'),
};

function fakePool(locked: boolean) {
  const client = {
    query: vi.fn((sql: string) => {
      if (String(sql).includes('pg_try_advisory_lock')) {
        return Promise.resolve({ rows: [{ locked }] });
      }
      return Promise.resolve({ rows: [] });
    }),
    release: vi.fn(),
  };
  return {
    pool: { connect: vi.fn().mockResolvedValue(client) },
    client,
  };
}

const tarea = (handler = vi.fn().mockResolvedValue(undefined)) => ({
  nombre: 'prueba',
  expresion: '* * * * *',
  handler,
});

describe('crearPlanificador', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ejecuta bajo lock y libera al terminar', async () => {
    const { pool, client } = fakePool(true);
    const p = crearPlanificador({ pool: pool as any, cron: fakeCron as any, timezone: 'Europe/Madrid' });
    const t = tarea();

    await p.ejecutar(t);

    expect(t.handler).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_try_advisory_lock'),
      ['dashboard-tareas', 'prueba'],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      ['dashboard-tareas', 'prueba'],
    );
    expect(client.release).toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalled();
  });

  it('omite la tarea si otra ejecución tiene el lock', async () => {
    const { pool, client } = fakePool(false);
    const p = crearPlanificador({ pool: pool as any, cron: fakeCron as any });
    const t = tarea();

    await p.ejecutar(t);

    expect(t.handler).not.toHaveBeenCalled();
    expect(client.query).not.toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      expect.anything(),
    );
    expect(client.release).toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('libera el lock aunque el handler falle', async () => {
    const { pool, client } = fakePool(true);
    const p = crearPlanificador({ pool: pool as any, cron: fakeCron as any });
    const handler = vi.fn().mockRejectedValue(new Error('boom'));

    await p.ejecutar(tarea(handler));

    expect(handler).toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      ['dashboard-tareas', 'prueba'],
    );
    expect(client.release).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it('rechaza nombres duplicados y expresiones inválidas', () => {
    const p = crearPlanificador({ pool: fakePool(true).pool as any, cron: fakeCron as any });
    p.registrarTarea(tarea());

    expect(() => p.registrarTarea(tarea())).toThrow();
    expect(() => p.registrarTarea({ ...tarea(), nombre: 'otra', expresion: 'bad' })).toThrow();
  });

  it('programa con la zona y detiene las tareas', () => {
    const stop = vi.fn();
    const cron = { ...fakeCron, schedule: vi.fn(() => ({ stop })) };
    const p = crearPlanificador({ pool: fakePool(true).pool as any, cron: cron as any, timezone: 'Europe/Madrid' });
    p.registrarTarea(tarea());

    p.iniciar();
    expect(cron.schedule).toHaveBeenCalledWith('* * * * *', expect.any(Function), { timezone: 'Europe/Madrid' });

    p.detener();
    expect(stop).toHaveBeenCalled();
  });
});
