import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { signToken } from '../lib/jwt';

const scheduler = vi.hoisted(() => ({
  tarea: { nombre: 'datadis-consumo', expresion: '0 6 * * *', handler: vi.fn() },
}));

vi.mock('../lib/scheduler', () => ({
  planificador: {
    tareas: () => [scheduler.tarea],
    estado: () => [],
  },
}));
vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));

import estadoRoutes from '../routes/estado';
import { query } from '../db';

const mockQuery = query as ReturnType<typeof vi.fn>;

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api', estadoRoutes);
  return a;
}

const admin = () => signToken({ userId: 1, vecinoPiso: '1A', email: 'admin@elite.com', role: 'admin' });
const directiva = () => signToken({ userId: 2, vecinoPiso: '2A', email: 'directiva@elite.com', role: 'directiva' });
const usuario = () => signToken({ userId: 3, vecinoPiso: '3A', email: 'usuario@elite.com', role: 'usuario' });

const ejecucionRow = {
  id: 9,
  tarea: 'datadis-consumo',
  inicio: new Date('2026-12-15T05:00:00Z'),
  fin: new Date('2026-12-15T05:01:00Z'),
  duracion_ms: 60000,
  outcome: 'error',
  error_mensaje: 'timeout',
  error_detalle: { tipo: 'TimeoutError', stack: 'TimeoutError: timeout', detalle: { resumen: { cups: 0 } } },
  log: [{ ts: '2026-12-15T05:00:01.000Z', nivel: 'info', mensaje: 'Tarea iniciada', contexto: {} }],
};

describe('GET /api/admin/tareas/:nombre/ejecuciones/ultima', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rechaza sin token y a usuario', async () => {
    const url = '/api/admin/tareas/datadis-consumo/ejecuciones/ultima';
    expect((await request(app()).get(url)).status).toBe(401);
    expect((await request(app()).get(url).set('Authorization', `Bearer ${usuario()}`)).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('permite a directiva y admin', async () => {
    mockQuery.mockResolvedValue({ rows: [ejecucionRow] });
    const url = '/api/admin/tareas/datadis-consumo/ejecuciones/ultima';
    expect((await request(app()).get(url).set('Authorization', `Bearer ${directiva()}`)).status).toBe(200);
    expect((await request(app()).get(url).set('Authorization', `Bearer ${admin()}`)).status).toBe(200);
  });

  it('devuelve 404 si la tarea no existe', async () => {
    const res = await request(app())
      .get('/api/admin/tareas/no-existe/ejecuciones/ultima')
      .set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Tarea no encontrada' });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('devuelve 404 si no hay ejecuciones', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app())
      .get('/api/admin/tareas/datadis-consumo/ejecuciones/ultima')
      .set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No hay ejecuciones registradas para esta tarea' });
  });

  it('devuelve la última ejecución con error y log', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [ejecucionRow] });
    const res = await request(app())
      .get('/api/admin/tareas/datadis-consumo/ejecuciones/ultima')
      .set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: 9,
      tarea: 'datadis-consumo',
      duracionMs: 60000,
      outcome: 'error',
      error: {
        mensaje: 'timeout',
        tipo: 'TimeoutError',
        stack: 'TimeoutError: timeout',
        detalle: { resumen: { cups: 0 } },
      },
      log: [{ ts: '2026-12-15T05:00:01.000Z', nivel: 'info', mensaje: 'Tarea iniciada', contexto: {} }],
    });
  });

  it('devuelve 500 sin filtrar el error si falla la base', async () => {
    mockQuery.mockRejectedValueOnce(new Error('db down'));
    const res = await request(app())
      .get('/api/admin/tareas/datadis-consumo/ejecuciones/ultima')
      .set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
  });
});
