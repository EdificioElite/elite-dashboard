import { describe, it, expect, vi } from 'vitest';
import { crearPlanificador } from '../lib/scheduler';
import { logger } from '../lib/logger';

const fakeCron = {
  schedule: vi.fn(() => ({ stop: vi.fn() })),
  validate: vi.fn(() => true),
};

function fakePool() {
  return {
    connect: vi.fn().mockImplementation(async () => ({
      query: vi.fn((sql: string) => {
        if (String(sql).includes('pg_try_advisory_lock')) {
          return Promise.resolve({ rows: [{ locked: true }] });
        }
        return Promise.resolve({ rows: [] });
      }),
      release: vi.fn(),
    })),
  };
}

describe('planificador captura de logs', () => {
  it('guarda los logs del handler sin mezclar los de otra tarea concurrente', async () => {
    const guardar = vi.fn().mockResolvedValue(1);
    const p = crearPlanificador({
      pool: fakePool() as any,
      cron: fakeCron as any,
      guardarEjecucion: guardar,
    });

    await Promise.all([
      p.ejecutar({
        nombre: 'datadis-consumo',
        expresion: '* * * * *',
        handler: async () => {
          logger.info('paso A');
          await new Promise((r) => setTimeout(r, 10));
          logger.warn('paso A2');
        },
      }),
      p.ejecutar({
        nombre: 'facturas-email',
        expresion: '* * * * *',
        handler: async () => {
          logger.info('paso B');
        },
      }),
    ]);

    const a = guardar.mock.calls.find((c) => c[0].tarea === 'datadis-consumo')?.[0];
    const b = guardar.mock.calls.find((c) => c[0].tarea === 'facturas-email')?.[0];
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();

    const mensajesA = a.log.map((e: { mensaje: string }) => e.mensaje);
    const mensajesB = b.log.map((e: { mensaje: string }) => e.mensaje);
    expect(mensajesA).toEqual(expect.arrayContaining(['Tarea iniciada', 'paso A', 'paso A2', 'Tarea completada']));
    expect(mensajesB).toEqual(expect.arrayContaining(['Tarea iniciada', 'paso B', 'Tarea completada']));
    expect(mensajesA).not.toContain('paso B');
    expect(mensajesB).not.toContain('paso A');
    expect(mensajesB).not.toContain('paso A2');
  });
});
