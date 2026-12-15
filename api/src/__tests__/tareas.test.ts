import { describe, it, expect, vi } from 'vitest';
import { registrarTareas } from '../lib/tareas';
import { crearPlanificador } from '../lib/scheduler';
import { ejecutarFacturasEnHijo } from '../lib/facturasChild';
import { sincronizarConsumoElectrico } from '../lib/datadis';

vi.mock('../lib/facturasChild', () => ({
  ejecutarFacturasEnHijo: vi.fn(async () => undefined),
}));
vi.mock('../lib/datadis', () => ({
  sincronizarConsumoElectrico: vi.fn(async () => undefined),
}));

const planificador = () => ({ registrarTarea: vi.fn() }) as any;

describe('registrarTareas', () => {
  it('registra datadis-consumo a las 06:00 con credenciales', () => {
    const p = planificador();
    registrarTareas(p, {
      schedulerEnabled: true,
      datadisUser: 'u',
      datadisPassword: 'p',
      handlerDatadis: vi.fn(),
      imapUser: '',
      imapPass: '',
    });
    expect(p.registrarTarea).toHaveBeenCalledWith(expect.objectContaining({
      nombre: 'datadis-consumo', expresion: '0 6 * * *',
    }));
  });

  it('no registra sin credenciales o con el planificador apagado', () => {
    const p = planificador();
    registrarTareas(p, {
      schedulerEnabled: true,
      datadisUser: '',
      datadisPassword: 'p',
      imapUser: '',
      imapPass: 'p',
    });
    registrarTareas(p, {
      schedulerEnabled: false,
      datadisUser: 'u',
      datadisPassword: 'p',
      imapUser: 'u',
      imapPass: 'p',
    });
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
      imapUser: '',
      imapPass: '',
    });
    expect(p.estado().map((t) => t.nombre)).toContain('datadis-consumo');
  });

  it('registra facturas-email cada hora al minuto 5 con credenciales IMAP', () => {
    const p = planificador();
    registrarTareas(p, {
      schedulerEnabled: true, imapUser: 'u', imapPass: 'p',
      facturasEmailEnabled: true, handlerFacturas: vi.fn(),
    });
    expect(p.registrarTarea).toHaveBeenCalledWith(expect.objectContaining({
      nombre: 'facturas-email', expresion: '5 * * * *',
    }));
  });

  it('no registra facturas-email sin activación explícita', () => {
    const p = planificador();
    registrarTareas(p, {
      schedulerEnabled: true, imapUser: 'u', imapPass: 'p', handlerFacturas: vi.fn(),
    });
    expect(p.registrarTarea).not.toHaveBeenCalled();
  });

  it('registra datadis y facturas de forma independiente', () => {
    const p = planificador();
    registrarTareas(p, {
      schedulerEnabled: true,
      datadisUser: 'u', datadisPassword: 'p', handlerDatadis: vi.fn(),
      imapUser: '', imapPass: '', handlerFacturas: vi.fn(),
    });
    expect(p.registrarTarea).toHaveBeenCalledTimes(1);
    expect(p.registrarTarea).toHaveBeenCalledWith(expect.objectContaining({ nombre: 'datadis-consumo' }));
  });

  it('registra facturas-email aunque falten las credenciales de Datadis', () => {
    const p = planificador();
    registrarTareas(p, {
      schedulerEnabled: true,
      imapUser: 'u', imapPass: 'p', facturasEmailEnabled: true, handlerFacturas: vi.fn(),
    });
    expect(p.registrarTarea).toHaveBeenCalledTimes(1);
    expect(p.registrarTarea).toHaveBeenCalledWith(expect.objectContaining({
      nombre: 'facturas-email', expresion: '5 * * * *',
    }));
  });

  it('deja facturas-email visible en estado() con su cron', () => {
    const p = crearPlanificador({
      pool: { connect: vi.fn() } as any,
      cron: { schedule: vi.fn(), validate: vi.fn(() => true) } as any,
    });
    registrarTareas(p, {
      schedulerEnabled: true,
      imapUser: 'u',
      imapPass: 'p',
      facturasEmailEnabled: true,
      handlerFacturas: vi.fn(),
    });
    expect(p.estado()).toEqual([
      expect.objectContaining({ nombre: 'facturas-email', expresion: '5 * * * *' }),
    ]);
  });

  it('ejecuta la ingesta en un proceso hijo por defecto', async () => {
    vi.mocked(ejecutarFacturasEnHijo).mockClear();
    const p = planificador();
    registrarTareas(p, {
      schedulerEnabled: true,
      imapUser: 'u',
      imapPass: 'p',
      facturasEmailEnabled: true,
    });

    const tarea = p.registrarTarea.mock.calls[0][0];
    expect(tarea.handler).toBe(ejecutarFacturasEnHijo);

    await tarea.handler();
    expect(ejecutarFacturasEnHijo).toHaveBeenCalledTimes(1);
  });

  it('el handler por defecto de datadis-consumo ejecuta la sincronización con guard', async () => {
    vi.mocked(sincronizarConsumoElectrico).mockClear();
    const p = planificador();
    registrarTareas(p, {
      schedulerEnabled: true,
      datadisUser: 'u',
      datadisPassword: 'p',
      imapUser: '',
      imapPass: '',
    });
    const tarea = p.registrarTarea.mock.calls[0][0];
    await tarea.handler();
    expect(sincronizarConsumoElectrico).toHaveBeenCalledTimes(1);
  });
});
