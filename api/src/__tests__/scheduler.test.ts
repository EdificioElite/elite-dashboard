import { describe, it, expect, vi, beforeEach } from 'vitest';

const metric = vi.hoisted(() => ({
  inc: vi.fn(),
  last: vi.fn(),
  duracion: vi.fn(),
  enCurso: vi.fn(),
}));

vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../lib/metrics', () => ({
  tareasEjecucionesTotal: { inc: metric.inc },
  tareasUltimaEjecucionTimestamp: { set: metric.last },
  tareasDuracionSegundos: { set: metric.duracion },
  tareasEnCurso: { set: metric.enCurso },
}));

import { crearPlanificador, conLockDeTarea } from '../lib/scheduler';
import { logger } from '../lib/logger';

const fakeCron = {
  schedule: vi.fn(() => ({ stop: vi.fn() })),
  validate: vi.fn((expresion: string) => expresion !== 'bad'),
};

function fakePool(locked: boolean) {
  const client = {
    query: vi.fn((sql: string, _params?: unknown[]) => {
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

const guardarEjecucion = vi.fn();
const crear = (deps: Record<string, unknown>) =>
  crearPlanificador({ guardarEjecucion, ...deps } as any);

describe('crearPlanificador', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    guardarEjecucion.mockReset();
    guardarEjecucion.mockResolvedValue(1);
  });

  it('ejecuta bajo lock, cuenta success y libera al terminar', async () => {
    const { pool, client } = fakePool(true);
    const p = crear({ pool: pool as any, cron: fakeCron as any, timezone: 'Europe/Madrid' });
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
    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'success' });
    expect(metric.last).toHaveBeenCalled();
    expect(metric.duracion).toHaveBeenCalled();
    expect(metric.enCurso).toHaveBeenNthCalledWith(1, { job: 'prueba' }, 1);
    expect(metric.enCurso).toHaveBeenNthCalledWith(2, { job: 'prueba' }, 0);

    const estado = p.estado()[0];
    expect(estado).toMatchObject({
      nombre: 'prueba',
      expresion: '* * * * *',
      ultimoOutcome: 'success',
      enCurso: false,
      ultimoError: null,
    });
    expect(estado.ultimaEjecucion).not.toBeNull();
    expect(estado.duracionMs).toBeGreaterThanOrEqual(0);
  });

  it('omite la tarea si otra ejecución tiene el lock y no toca la última ejecución', async () => {
    const { pool, client } = fakePool(false);
    const p = crear({ pool: pool as any, cron: fakeCron as any });
    const t = tarea();

    await p.ejecutar(t);

    expect(t.handler).not.toHaveBeenCalled();
    expect(client.query).not.toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      expect.anything(),
    );
    expect(client.release).toHaveBeenCalled();
    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'skipped' });
    expect(metric.last).not.toHaveBeenCalled();
    expect(metric.enCurso).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();

    const estado = p.estado()[0];
    expect(estado).toMatchObject({
      ultimoOutcome: 'skipped',
      ultimaEjecucion: null,
      enCurso: false,
    });
    expect(estado.ultimoIntento).not.toBeNull();
    expect(guardarEjecucion).not.toHaveBeenCalled();
  });

  it('persiste la ejecución correcta con inicio, fin, duración y log', async () => {
    const { pool } = fakePool(true);
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await p.ejecutar(tarea());

    expect(guardarEjecucion).toHaveBeenCalledTimes(1);
    expect(guardarEjecucion).toHaveBeenCalledWith(expect.objectContaining({
      tarea: 'prueba',
      outcome: 'success',
      errorMensaje: null,
      errorDetalle: null,
      log: expect.any(Array),
    }));
    const datos = guardarEjecucion.mock.calls[0][0];
    expect(typeof datos.inicio).toBe('string');
    expect(typeof datos.fin).toBe('string');
    expect(datos.duracionMs).toBeGreaterThanOrEqual(0);
  });

  it('libera el lock y cuenta error si el handler falla', async () => {
    const { pool, client } = fakePool(true);
    const p = crear({ pool: pool as any, cron: fakeCron as any });
    const handler = vi.fn().mockRejectedValue(new Error('boom'));

    await p.ejecutar(tarea(handler));

    expect(handler).toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      ['dashboard-tareas', 'prueba'],
    );
    expect(client.release).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'error' });
    expect(metric.last).toHaveBeenCalled();
    expect(metric.enCurso).toHaveBeenNthCalledWith(1, { job: 'prueba' }, 1);
    expect(metric.enCurso).toHaveBeenNthCalledWith(2, { job: 'prueba' }, 0);

    const estado = p.estado()[0];
    expect(estado).toMatchObject({
      ultimoOutcome: 'error',
      enCurso: false,
      ultimoError: 'boom',
    });
    expect(estado.ultimaEjecucion).not.toBeNull();
    expect(guardarEjecucion).toHaveBeenCalledWith(expect.objectContaining({
      tarea: 'prueba',
      outcome: 'error',
      errorMensaje: 'boom',
      errorDetalle: expect.objectContaining({ tipo: 'Error' }),
    }));
    expect(guardarEjecucion.mock.calls.at(-1)![0].errorDetalle.stack).toContain('boom');
  });

  it('persiste las propiedades propias del error en el detalle', async () => {
    const { pool } = fakePool(true);
    const err = Object.assign(new Error('Datadis: 4 CUPS con error'), {
      name: 'ErrorSincronizacionDatadis',
      resumen: { errores: [{ cups: 'ES1', mensaje: 'Datadis 429' }] },
    });
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await p.ejecutar(tarea(vi.fn().mockRejectedValue(err)));

    const datos = guardarEjecucion.mock.calls[0][0];
    expect(datos.errorMensaje).toBe('Datadis: 4 CUPS con error');
    expect(datos.errorDetalle).toMatchObject({
      tipo: 'ErrorSincronizacionDatadis',
      detalle: { resumen: { errores: [{ cups: 'ES1', mensaje: 'Datadis 429' }] } },
    });
    expect(datos.errorDetalle.stack).toContain('ErrorSincronizacionDatadis');
  });

  it('no cambia el outcome si falla guardar la ejecución', async () => {
    const { pool } = fakePool(true);
    guardarEjecucion.mockRejectedValueOnce(new Error('insert failed'));
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await p.ejecutar(tarea());

    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'success' });
    expect(p.estado()[0]).toMatchObject({ ultimoOutcome: 'success', enCurso: false });
    expect(logger.warn).toHaveBeenCalledWith(
      { err: expect.any(Error), job: 'prueba' },
      'No se pudo guardar la ejecución de la tarea',
    );
  });

  it('no cambia el outcome error si falla guardar una ejecución fallida', async () => {
    const { pool } = fakePool(true);
    guardarEjecucion.mockRejectedValueOnce(new Error('insert failed'));
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await p.ejecutar(tarea(vi.fn().mockRejectedValue(new Error('boom'))));

    expect(metric.inc).toHaveBeenCalledTimes(1);
    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'error' });
    expect(p.estado()[0]).toMatchObject({ ultimoOutcome: 'error', ultimoError: 'boom', enCurso: false });
    expect(logger.warn).toHaveBeenCalledWith(
      { err: expect.any(Error), job: 'prueba' },
      'No se pudo guardar la ejecución de la tarea',
    );
  });

  it('libera el lock y la conexión antes de guardar la ejecución', async () => {
    const { pool, client } = fakePool(true);
    const orden: string[] = [];
    const queryBase = client.query;
    client.query = vi.fn((sql: string, params?: unknown[]) => {
      if (String(sql).includes('pg_advisory_unlock')) orden.push('unlock');
      return queryBase(sql, params as any);
    });
    client.release = vi.fn(() => {
      orden.push('release');
    });
    guardarEjecucion.mockImplementation(async () => {
      orden.push('guardar');
      return 1;
    });
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await p.ejecutar(tarea());

    expect(orden).toEqual(['unlock', 'release', 'guardar']);
  });

  it('persiste una sola vez un error con getter que explota', async () => {
    const { pool } = fakePool(true);
    const err = new Error('base');
    Object.defineProperty(err, 'explota', {
      enumerable: true,
      get() {
        throw new Error('getter');
      },
    });
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await expect(p.ejecutar(tarea(vi.fn().mockRejectedValue(err)))).resolves.toBeUndefined();

    expect(metric.inc).toHaveBeenCalledTimes(1);
    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'error' });
    expect(guardarEjecucion).toHaveBeenCalledTimes(1);
    expect(guardarEjecucion.mock.calls[0][0]).toMatchObject({
      outcome: 'error',
      errorMensaje: 'base',
    });
    expect(p.estado()[0]).toMatchObject({ ultimoOutcome: 'error', ultimoError: 'base' });
  });

  it('cuenta error si no se puede obtener conexión', async () => {
    const pool = { connect: vi.fn().mockRejectedValue(new Error('db down')) };
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await p.ejecutar(tarea());

    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'error' });
    expect(metric.last).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();

    const estado = p.estado()[0];
    expect(estado).toMatchObject({
      ultimoOutcome: 'error',
      ultimaEjecucion: null,
      enCurso: false,
      ultimoError: 'db down',
    });
    expect(guardarEjecucion).toHaveBeenCalledWith(expect.objectContaining({
      tarea: 'prueba',
      outcome: 'error',
      errorMensaje: 'db down',
    }));
  });

  it('cuenta error y libera si falla la consulta del lock', async () => {
    const client = {
      query: vi.fn().mockRejectedValueOnce(new Error('lock query failed')),
      release: vi.fn(),
    };
    const pool = { connect: vi.fn().mockResolvedValue(client) };
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await p.ejecutar(tarea());

    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'error' });
    expect(client.release).toHaveBeenCalled();
  });

  it('destruye la conexión si falla el unlock', async () => {
    const client = {
      query: vi.fn()
        .mockResolvedValueOnce({ rows: [{ locked: true }] })
        .mockRejectedValueOnce(new Error('unlock failed')),
      release: vi.fn(),
    };
    const pool = { connect: vi.fn().mockResolvedValue(client) };
    const p = crear({ pool: pool as any, cron: fakeCron as any });

    await p.ejecutar(tarea());

    expect(client.release).toHaveBeenCalledWith(expect.any(Error));
    expect(logger.error).toHaveBeenCalled();
    expect(metric.inc).toHaveBeenCalledWith({ job: 'prueba', outcome: 'success' });
  });

  it('rechaza nombres duplicados, expresiones inválidas y registro tras iniciar', () => {
    const p = crear({ pool: fakePool(true).pool as any, cron: fakeCron as any });
    p.registrarTarea(tarea());

    expect(() => p.registrarTarea(tarea())).toThrow();
    expect(() => p.registrarTarea({ ...tarea(), nombre: 'otra', expresion: 'bad' })).toThrow();

    p.iniciar();
    expect(() => p.registrarTarea({ ...tarea(), nombre: 'tarde' })).toThrow();
  });

  it('arranca con cero tareas sin programar nada', () => {
    const p = crear({ pool: fakePool(true).pool as any, cron: fakeCron as any });
    p.iniciar();
    expect(fakeCron.schedule).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith({ tareas: 0, timezone: 'Europe/Madrid' }, 'Planificador iniciado');
  });

  it('programa con la zona y detiene todas las tareas', () => {
    const stops = [vi.fn(), vi.fn()];
    const cron = { ...fakeCron, schedule: vi.fn(() => ({ stop: stops.shift()! })) };
    const p = crear({ pool: fakePool(true).pool as any, cron: cron as any, timezone: 'Europe/Madrid' });
    p.registrarTarea(tarea());
    p.registrarTarea({ ...tarea(), nombre: 'otra' });

    p.iniciar();
    expect(cron.schedule).toHaveBeenCalledWith('* * * * *', expect.any(Function), { timezone: 'Europe/Madrid' });

    p.detener();
    expect(stops).toHaveLength(0);
  });

  it('rechaza una zona horaria inválida', () => {
    expect(() => crear({ pool: fakePool(true).pool as any, cron: fakeCron as any, timezone: 'No/Existe' })).toThrow();
  });
});

function fakePoolConLocks() {
  const locks = new Set<string>();
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      const texto = String(sql);
      const clave = `${params?.[0]}:${params?.[1]}`;
      if (texto.includes('pg_try_advisory_lock')) {
        if (locks.has(clave)) return { rows: [{ locked: false }] };
        locks.add(clave);
        return { rows: [{ locked: true }] };
      }
      if (texto.includes('pg_advisory_unlock')) {
        locks.delete(clave);
        return { rows: [{ pg_advisory_unlock: true }] };
      }
      return { rows: [] };
    }),
    release: vi.fn(),
  };
  return { pool: { connect: vi.fn(async () => client) }, client, locks };
}

describe('conLockDeTarea', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    guardarEjecucion.mockReset();
    guardarEjecucion.mockResolvedValue(1);
  });

  it('devuelve ejecutada=false si el lock está ocupado y no ejecuta fn', async () => {
    const { pool, client } = fakePool(false);
    const fn = vi.fn(async () => 'valor');

    const resultado = await conLockDeTarea('prueba', fn, { pool: pool as any });

    expect(resultado).toEqual({ ejecutada: false });
    expect(fn).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_try_advisory_lock'),
      ['dashboard-tareas', 'prueba'],
    );
    expect(client.query).not.toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      expect.anything(),
    );
    expect(client.release).toHaveBeenCalledWith();
  });

  it('ejecuta fn bajo lock, libera y devuelve el resultado', async () => {
    const { pool, client } = fakePool(true);
    const fn = vi.fn(async () => 42);

    const resultado = await conLockDeTarea('prueba', fn, { pool: pool as any });

    expect(resultado).toEqual({ ejecutada: true, resultado: 42 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      ['dashboard-tareas', 'prueba'],
    );
    expect(client.release).toHaveBeenCalledWith();
  });

  it('libera el lock aunque fn falle y propaga el error', async () => {
    const { pool, client } = fakePool(true);
    const fn = vi.fn(async () => {
      throw new Error('fallo');
    });

    await expect(conLockDeTarea('prueba', fn, { pool: pool as any })).rejects.toThrow('fallo');
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      ['dashboard-tareas', 'prueba'],
    );
    expect(client.release).toHaveBeenCalledWith();
  });

  it('destruye la conexión si falla el unlock y conserva el resultado', async () => {
    const client = {
      query: vi.fn()
        .mockResolvedValueOnce({ rows: [{ locked: true }] })
        .mockRejectedValueOnce(new Error('unlock failed')),
      release: vi.fn(),
    };
    const pool = { connect: vi.fn().mockResolvedValue(client) };

    const resultado = await conLockDeTarea('prueba', async () => 'ok', { pool: pool as any });

    expect(resultado).toEqual({ ejecutada: true, resultado: 'ok' });
    expect(client.release).toHaveBeenCalledWith(expect.any(Error));
    expect(logger.error).toHaveBeenCalled();
  });

  it('exclusión mutua: conLockDeTarea queda bloqueado mientras planificador.ejecutar tiene el lock', async () => {
    const { pool } = fakePoolConLocks();
    const p = crear({ pool: pool as any, cron: fakeCron as any });
    let liberar!: () => void;
    const handler = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          liberar = resolve;
        }),
    );
    const ejecucion = p.ejecutar({ nombre: 'misma', expresion: '* * * * *', handler });
    await vi.waitFor(() => expect(handler).toHaveBeenCalled());

    const fn = vi.fn(async () => 'no debería');
    const segundo = await conLockDeTarea('misma', fn, { pool: pool as any });

    expect(segundo).toEqual({ ejecutada: false });
    expect(fn).not.toHaveBeenCalled();

    liberar();
    await ejecucion;
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('exclusión mutua: planificador.ejecutar queda skipped mientras conLockDeTarea tiene el lock', async () => {
    const { pool } = fakePoolConLocks();
    const p = crear({ pool: pool as any, cron: fakeCron as any });
    let liberar!: () => void;
    const dentro = conLockDeTarea(
      'misma',
      () =>
        new Promise<string>((resolve) => {
          liberar = () => resolve('ok');
        }),
      { pool: pool as any },
    );
    await vi.waitFor(() => expect(liberar).toBeTypeOf('function'));

    const handler = vi.fn(async () => undefined);
    await p.ejecutar({ nombre: 'misma', expresion: '* * * * *', handler });

    expect(handler).not.toHaveBeenCalled();
    expect(metric.inc).toHaveBeenCalledWith({ job: 'misma', outcome: 'skipped' });
    expect(p.estado()[0]).toMatchObject({ ultimoOutcome: 'skipped' });

    liberar();
    await expect(dentro).resolves.toEqual({ ejecutada: true, resultado: 'ok' });
  });
});
