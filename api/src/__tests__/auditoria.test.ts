import { describe, it, expect, vi, beforeEach } from 'vitest';
import { registrarAuditoria, diffCampos } from '../lib/auditoria';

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
