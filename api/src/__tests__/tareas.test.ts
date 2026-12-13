import { describe, it, expect, vi } from 'vitest';
import { registrarTareas } from '../lib/tareas';
import { crearPlanificador } from '../lib/scheduler';

const planificador = () => ({ registrarTarea: vi.fn() }) as any;

describe('registrarTareas', () => {
  it('registra datadis-consumo a las 06:00 con credenciales', () => {
    const p = planificador();
    registrarTareas(p, { schedulerEnabled: true, datadisUser: 'u', datadisPassword: 'p', handlerDatadis: vi.fn() });
    expect(p.registrarTarea).toHaveBeenCalledWith(expect.objectContaining({
      nombre: 'datadis-consumo', expresion: '0 6 * * *',
    }));
  });

  it('no registra sin credenciales o con el planificador apagado', () => {
    const p = planificador();
    registrarTareas(p, { schedulerEnabled: true, datadisUser: '', datadisPassword: 'p' });
    registrarTareas(p, { schedulerEnabled: false, datadisUser: 'u', datadisPassword: 'p' });
    expect(p.registrarTarea).not.toHaveBeenCalled();
  });

  it('deja la tarea visible en estado()', () => {
    const p = crearPlanificador({
      pool: { connect: vi.fn() } as any,
      cron: { schedule: vi.fn(), validate: vi.fn(() => true) } as any,
    });
    registrarTareas(p, {
      schedulerEnabled: true,
      datadisUser: 'u',
      datadisPassword: 'p',
      handlerDatadis: vi.fn(),
    });
    expect(p.estado().map((t) => t.nombre)).toContain('datadis-consumo');
  });
});
