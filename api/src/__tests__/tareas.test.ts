import { describe, it, expect, vi } from 'vitest';
import { registrarTareas } from '../lib/tareas';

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
});
