import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../db', () => ({
  pool: { end: vi.fn() },
  query: vi.fn(),
}));

vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../lib/scheduler', () => ({
  conLockDeTarea: vi.fn(),
}));

vi.mock('../lib/facturacion/servicio', () => ({
  procesarFacturacionAerotermia: vi.fn(),
}));

import { pool } from '../db';
import { conLockDeTarea } from '../lib/scheduler';
import { procesarFacturacionAerotermia } from '../lib/facturacion/servicio';
import { main } from '../scripts/facturacionGenerar';

const RESUMEN_OK = {
  facturasFacturables: 1,
  periodosCreados: 1,
  periodosExistentes: 0,
  incidencias: 0,
  periodosEmitidos: 1,
  erroresEmision: 0,
  erroresCalculo: 0,
  ok: true,
};

const mockConLock = vi.mocked(conLockDeTarea);
const mockProcesar = vi.mocked(procesarFacturacionAerotermia);
const mockEnd = vi.mocked(pool.end);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('script facturacionGenerar', () => {
  it('si el lock está ocupado imprime un mensaje claro, sale con error y no ejecuta el servicio', async () => {
    mockConLock.mockResolvedValue({ ejecutada: false });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const codigo = await main();

    expect(codigo).not.toBe(0);
    expect(mockConLock).toHaveBeenCalledWith('facturacion-aerotermia', expect.any(Function));
    expect(mockProcesar).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringMatching(/ejecución|lock/i));
    expect(mockEnd).toHaveBeenCalledTimes(1);
  });

  it('ejecuta el orquestador bajo el lock de facturacion-aerotermia y devuelve 0 si termina bien', async () => {
    mockConLock.mockImplementation(async (_nombre, fn) => ({
      ejecutada: true,
      resultado: await fn(),
    }));
    mockProcesar.mockResolvedValue(RESUMEN_OK as any);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const codigo = await main();

    expect(codigo).toBe(0);
    expect(mockProcesar).toHaveBeenCalledTimes(1);
    expect(mockConLock).toHaveBeenCalledWith('facturacion-aerotermia', expect.any(Function));
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Facturación aerotermia'));
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Periodos creados: 1'));
    expect(mockEnd).toHaveBeenCalledTimes(1);
  });

  it('devuelve código distinto de 0 y registra el error si el orquestador falla', async () => {
    mockConLock.mockImplementation(async (_nombre, fn) => ({
      ejecutada: true,
      resultado: await fn(),
    }));
    mockProcesar.mockRejectedValue(new Error('incidencias=1'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const codigo = await main();

    expect(codigo).not.toBe(0);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('incidencias=1'));
    expect(mockEnd).toHaveBeenCalledTimes(1);
  });
});
