import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { signToken } from '../lib/jwt';

const scheduler = vi.hoisted(() => ({
  tarea: { nombre: 'datadis-consumo', expresion: '0 6 * * *', handler: vi.fn() },
  ejecutar: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../lib/scheduler', () => ({
  planificador: {
    tareas: () => [scheduler.tarea],
    ejecutar: scheduler.ejecutar,
    estado: () => [],
  },
}));
vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
vi.mock('../middleware/rateLimit', () => ({
  rateLimit: () => (_req: any, _res: any, next: any) => next(),
}));

import estadoRoutes from '../routes/estado';
import { query } from '../db';
const mockQuery = query as ReturnType<typeof vi.fn>;

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/api', estadoRoutes);
  return a;
};

const admin = () => signToken({ userId: 1, vecinoPiso: '1A', email: 'admin@elite.com', role: 'admin' });
const directiva = () => signToken({ userId: 2, vecinoPiso: '2A', email: 'directiva@elite.com', role: 'directiva' });

describe('POST /api/admin/tareas/:nombre/ejecutar', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lanza la tarea como admin y la audita', async () => {
    const res = await request(app())
      .post('/api/admin/tareas/datadis-consumo/ejecutar')
      .set('Authorization', `Bearer ${admin()}`);

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ status: 'encolada', nombre: 'datadis-consumo' });
    expect(scheduler.ejecutar).toHaveBeenCalledWith(scheduler.tarea);
    const audit = mockQuery.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO auditoria'));
    expect(audit).toBeTruthy();
    expect(audit![1]).toEqual(expect.arrayContaining(['tarea.ejecutar', 'tarea', 'datadis-consumo']));
  });

  it('rechaza a directiva y sin token', async () => {
    expect((await request(app())
      .post('/api/admin/tareas/datadis-consumo/ejecutar')
      .set('Authorization', `Bearer ${directiva()}`)).status).toBe(403);
    expect((await request(app()).post('/api/admin/tareas/datadis-consumo/ejecutar')).status).toBe(401);
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 404 si la tarea no existe', async () => {
    const res = await request(app())
      .post('/api/admin/tareas/no-existe/ejecutar')
      .set('Authorization', `Bearer ${admin()}`);

    expect(res.status).toBe(404);
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });
});
