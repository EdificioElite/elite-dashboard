import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { registrarAuditoria, diffCampos } from '../lib/auditoria';
import auditoriaRoutes from '../routes/auditoria';
import { signToken } from '../lib/jwt';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
vi.mock('../lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { query } from '../db';
import { logger } from '../lib/logger';

const mockQuery = query as ReturnType<typeof vi.fn>;
const mockError = logger.error as ReturnType<typeof vi.fn>;

function fakeReq(overrides: Record<string, unknown> = {}) {
  return {
    user: { userId: 7, email: 'admin@elite.com', role: 'admin' },
    ip: '192.168.20.10',
    ...overrides,
  } as any;
}

describe('registrarAuditoria', () => {
  beforeEach(() => vi.resetAllMocks());

  it('inserta actor, acción, entidad, detalles e IP', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await registrarAuditoria(fakeReq(), {
      action: 'vecino.actualizar',
      entityType: 'vecino',
      entityId: '1A',
      details: { changed: ['email'] },
    });

    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(String(sql)).toContain('INSERT INTO auditoria');
    expect(params).toEqual([
      7,
      'admin@elite.com',
      'admin',
      'vecino.actualizar',
      'vecino',
      '1A',
      JSON.stringify({ changed: ['email'] }),
      '192.168.20.10',
    ]);
  });

  it('no lanza ni tumba la acción si la inserción falla', async () => {
    mockQuery.mockRejectedValueOnce(new Error('db down'));

    await expect(
      registrarAuditoria(fakeReq(), {
        action: 'usuario.borrar',
        entityType: 'usuario',
        entityId: 3,
      }),
    ).resolves.toBeUndefined();

    expect(mockError).toHaveBeenCalled();
  });

  it('no inserta si no hay usuario autenticado', async () => {
    await registrarAuditoria(fakeReq({ user: undefined }), {
      action: 'usuario.actualizar',
      entityType: 'usuario',
      entityId: 1,
    });
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('diffCampos', () => {
  it('devuelve solo los campos que cambian', () => {
    const before = { email: 'a@a.com', role: 'usuario', vecino_piso: '1A' };
    const after = { email: 'b@b.com', role: 'usuario', vecino_piso: '1A' };

    expect(diffCampos(before, after, ['email', 'role', 'vecino_piso'])).toEqual({
      before: { email: 'a@a.com' },
      after: { email: 'b@b.com' },
      changed: ['email'],
    });
  });

  it('trata null y undefined como el mismo valor nulo', () => {
    expect(diffCampos({ email: null }, { email: undefined }, ['email'])).toEqual({
      before: {},
      after: {},
      changed: [],
    });
  });
});

function apiApp() {
  const a = express();
  a.use(express.json());
  a.use('/api', auditoriaRoutes);
  return a;
}

const adminToken = () => signToken({ userId: 1, vecinoPiso: '1A', email: 'admin@elite.com', role: 'admin' });
const directivaToken = () => signToken({ userId: 2, vecinoPiso: '2A', email: 'directiva@elite.com', role: 'directiva' });
const usuarioToken = () => signToken({ userId: 3, vecinoPiso: '3A', email: 'usuario@elite.com', role: 'usuario' });

describe('GET /api/admin/auditoria', () => {
  beforeEach(() => vi.resetAllMocks());

  it('rechaza sin token y con rol usuario', async () => {
    expect((await request(apiApp()).get('/api/admin/auditoria')).status).toBe(401);
    expect(
      (await request(apiApp()).get('/api/admin/auditoria').set('Authorization', `Bearer ${usuarioToken()}`)).status,
    ).toBe(403);
  });

  it('devuelve la página y aplica los filtros', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({
        rows: [{
          id: 1,
          created_at: '2026-12-13T00:30:00.000Z',
          actor_user_id: 1,
          actor_email: 'admin@elite.com',
          actor_role: 'admin',
          action: 'usuario.actualizar',
          entity_type: 'usuario',
          entity_id: '2',
          details: { changed: ['role'] },
          ip: '192.168.20.10',
        }],
      });

    const res = await request(apiApp())
      .get('/api/admin/auditoria?limit=10&offset=10&action=usuario.actualizar&entity_type=usuario&actor=admin&desde=2026-12-01T00:00:00Z&hasta=2026-12-13T00:00:00Z')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.entries).toHaveLength(1);
    expect(res.body.entries[0].action).toBe('usuario.actualizar');
    expect(mockQuery.mock.calls[0][0]).toContain('WHERE');
    expect(mockQuery.mock.calls[0][1]).toEqual([
      'usuario.actualizar',
      'usuario',
      '%admin%',
      '2026-12-01T00:00:00.000Z',
      '2026-12-13T00:00:00.000Z',
    ]);
  });

  it('permite el rol directiva', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(apiApp())
      .get('/api/admin/auditoria')
      .set('Authorization', `Bearer ${directivaToken()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ total: 0, limit: 50, offset: 0, entries: [] });
  });

  it('rechaza fechas inválidas, límites y offsets fuera de rango', async () => {
    const casos = [
      '/api/admin/auditoria?desde=no-es-fecha',
      '/api/admin/auditoria?hasta=no-es-fecha',
      '/api/admin/auditoria?limit=0',
      '/api/admin/auditoria?limit=201',
      '/api/admin/auditoria?offset=-1',
      '/api/admin/auditoria?offset=1e21',
      '/api/admin/auditoria?entity_type=otro',
      '/api/admin/auditoria?desde=2026-12-13T00:00:00Z&hasta=2026-12-12T00:00:00Z',
    ];
    for (const ruta of casos) {
      const res = await request(apiApp()).get(ruta).set('Authorization', `Bearer ${adminToken()}`);
      expect(res.status).toBe(400);
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
