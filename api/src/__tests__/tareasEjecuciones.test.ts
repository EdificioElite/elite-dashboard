import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
import { query } from '../db';
import {
  guardarEjecucion, obtenerUltimaEjecucion, obtenerUltimasPorTarea, serializarError,
  RETENCION_EJECUCIONES,
} from '../lib/tareasEjecuciones';

const mockQuery = query as ReturnType<typeof vi.fn>;

describe('tareasEjecuciones', () => {
  beforeEach(() => vi.clearAllMocks());

  it('inserta la ejecución y poda a las 20 más recientes de esa tarea', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 7 }] }).mockResolvedValueOnce({ rows: [] });
    const id = await guardarEjecucion({
      tarea: 'datadis-consumo',
      inicio: '2026-12-15T05:00:00.000Z',
      fin: '2026-12-15T05:00:02.000Z',
      duracionMs: 2000,
      outcome: 'error',
      errorMensaje: 'Datadis 429',
      errorDetalle: { tipo: 'Error', stack: 'Error: Datadis 429', detalle: { cups: 4 } },
      log: [{ ts: '2026-12-15T05:00:00.100Z', nivel: 'warn', mensaje: 'aviso', contexto: {} }],
    });
    expect(id).toBe(7);
    expect(String(mockQuery.mock.calls[0][0])).toContain('INSERT INTO tareas_ejecuciones');
    expect(String(mockQuery.mock.calls[1][0])).toContain('DELETE FROM tareas_ejecuciones');
    expect(mockQuery.mock.calls[1][1]).toEqual(expect.arrayContaining(['datadis-consumo', RETENCION_EJECUCIONES]));
  });

  it('lee la última ejecución y reconstruye error y log', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 9,
        tarea: 'datadis-consumo',
        inicio: new Date('2026-12-15T05:00:00Z'),
        fin: new Date('2026-12-15T05:01:00Z'),
        duracion_ms: 60000,
        outcome: 'error',
        error_mensaje: 'timeout',
        error_detalle: { tipo: 'TimeoutError', stack: 'TimeoutError: timeout', detalle: { resumen: { cups: 0 } } },
        log: [{ ts: '2026-12-15T05:00:01.000Z', nivel: 'info', mensaje: 'Tarea iniciada', contexto: {} }],
      }],
    });
    const e = await obtenerUltimaEjecucion('datadis-consumo');
    expect(e).toMatchObject({ id: 9, duracionMs: 60000, outcome: 'error' });
    expect(e?.error).toEqual({
      mensaje: 'timeout',
      tipo: 'TimeoutError',
      stack: 'TimeoutError: timeout',
      detalle: { resumen: { cups: 0 } },
    });
    expect(e?.log[0].mensaje).toBe('Tarea iniciada');
    expect(String(mockQuery.mock.calls[0][0])).toContain('ORDER BY inicio DESC');
  });

  it('devuelve null si no hay ejecución', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await obtenerUltimaEjecucion('datadis-consumo')).toBeNull();
  });

  it('obtiene la última por tarea con DISTINCT ON', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        tarea: 'datadis-consumo',
        inicio: new Date('2026-12-15T05:00:00Z'),
        fin: new Date('2026-12-15T05:00:02Z'),
        duracion_ms: 2000,
        outcome: 'error',
        error_mensaje: 'boom',
        error_detalle: null,
      }],
    });
    const r = await obtenerUltimasPorTarea();
    expect(r).toEqual([{
      tarea: 'datadis-consumo',
      inicio: '2026-12-15T05:00:00.000Z',
      fin: '2026-12-15T05:00:02.000Z',
      duracionMs: 2000,
      outcome: 'error',
      error: { mensaje: 'boom', tipo: null, stack: null, detalle: null },
    }]);
    expect(String(mockQuery.mock.calls[0][0])).toContain('DISTINCT ON (tarea)');
  });

  it('serializa errores con propiedades propias, circulares y no-Error', () => {
    const err = Object.assign(new Error('Datadis: 4 CUPS con error'), {
      name: 'ErrorSincronizacionDatadis',
      resumen: { errores: [{ cups: 'ES1', mensaje: 'Datadis 429' }] },
    });
    const s = serializarError(err);
    expect(s.mensaje).toBe('Datadis: 4 CUPS con error');
    expect(s.detalle.tipo).toBe('ErrorSincronizacionDatadis');
    expect(s.detalle.stack).toContain('ErrorSincronizacionDatadis');
    expect(s.detalle.detalle).toEqual({ resumen: { errores: [{ cups: 'ES1', mensaje: 'Datadis 429' }] } });

    const circular: Record<string, unknown> = { a: 1 };
    circular.self = circular;
    const errCircular = Object.assign(new Error('circular'), { extra: circular });
    expect(() => serializarError(errCircular)).not.toThrow();
    expect(serializarError('texto')).toMatchObject({ mensaje: 'texto', detalle: { tipo: 'Error', stack: null } });
  });
});
