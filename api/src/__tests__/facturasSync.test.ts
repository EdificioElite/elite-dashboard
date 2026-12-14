import { describe, it, expect, vi } from 'vitest';
import {
  ejecutarFacturasSync,
  enviarContadoresFacturas,
} from '../scripts/facturasSync';
import type { ContadorFacturasSnapshot } from '../lib/metrics';
import type { ResultadoIngesta } from '../lib/facturas/ingesta';

const SNAPSHOT: ContadorFacturasSnapshot[] = [
  { name: 'dashboard_facturas_emails_total', labels: { resultado: 'procesado' }, value: 2 },
];

const RESULTADO: ResultadoIngesta = { reglas: 1, correos: 2, facturas: 1, errores: 0 };

describe('enviarContadoresFacturas', () => {
  it('envía el snapshot y espera al callback antes de resolver', async () => {
    const orden: string[] = [];
    let completarEnvio: ((error: Error | null) => void) | undefined;
    const enviar = vi.fn((mensaje: unknown, callback: (error: Error | null) => void) => {
      orden.push('enviar');
      expect(mensaje).toEqual(SNAPSHOT);
      completarEnvio = callback;
      return true;
    });

    const promesa = enviarContadoresFacturas(async () => SNAPSHOT, enviar).then(() => {
      orden.push('resuelto');
    });

    await Promise.resolve();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(orden).toEqual(['enviar']);

    completarEnvio?.(null);
    await promesa;
    expect(orden).toEqual(['enviar', 'resuelto']);
  });

  it('no hace nada si no hay canal IPC', async () => {
    const exportar = vi.fn(async () => SNAPSHOT);
    await expect(enviarContadoresFacturas(exportar, null)).resolves.toBeUndefined();
    expect(exportar).not.toHaveBeenCalled();
  });

  it('no falla si exportar lanza un error', async () => {
    const enviar = vi.fn(() => true);
    const exportar = vi.fn(async () => {
      throw new Error('fallo exportando');
    });

    await expect(enviarContadoresFacturas(exportar, enviar)).resolves.toBeUndefined();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('no falla si process.send lanza o devuelve error por callback', async () => {
    const enviarQueLanza = vi.fn(() => {
      throw new Error('EPIPE');
    });
    await expect(
      enviarContadoresFacturas(async () => SNAPSHOT, enviarQueLanza),
    ).resolves.toBeUndefined();

    const enviarConError = vi.fn((_mensaje: unknown, callback: (error: Error | null) => void) => {
      callback(new Error('canal cerrado'));
      return true;
    });
    await expect(
      enviarContadoresFacturas(async () => SNAPSHOT, enviarConError),
    ).resolves.toBeUndefined();

    const enviarNoDisponible = vi.fn(() => false);
    await expect(
      enviarContadoresFacturas(async () => SNAPSHOT, enviarNoDisponible),
    ).resolves.toBeUndefined();
  });
});

describe('ejecutarFacturasSync', () => {
  it('ingesta, repara consumos y después envía las métricas', async () => {
    const orden: string[] = [];
    const ingestar = vi.fn(async () => {
      orden.push('ingestar');
      return RESULTADO;
    });
    const repararConsumos = vi.fn(async () => {
      orden.push('reparar');
      return { pendientes: 1, reparadas: 1, revisadas: 0, errores: 0 };
    });
    const enviarMetricas = vi.fn(async () => {
      orden.push('enviar');
    });

    await ejecutarFacturasSync({ ingestar, repararConsumos, enviarMetricas });

    expect(orden).toEqual(['ingestar', 'reparar', 'enviar']);
    expect(ingestar).toHaveBeenCalledTimes(1);
    expect(repararConsumos).toHaveBeenCalledTimes(1);
    expect(enviarMetricas).toHaveBeenCalledTimes(1);
  });

  it('si falla la reparación, la tarea sigue y envía métricas', async () => {
    const repararConsumos = vi.fn(async () => {
      throw new Error('Drive caído');
    });
    const enviarMetricas = vi.fn(async () => undefined);

    await expect(
      ejecutarFacturasSync({
        ingestar: async () => RESULTADO,
        repararConsumos,
        enviarMetricas,
      }),
    ).resolves.toBeUndefined();
    expect(enviarMetricas).toHaveBeenCalledTimes(1);
  });

  it('propaga el error de ingesta sin reparar ni enviar métricas', async () => {
    const ingestar = vi.fn(async () => {
      throw new Error('IMAP caído');
    });
    const repararConsumos = vi.fn(async () => ({
      pendientes: 0,
      reparadas: 0,
      revisadas: 0,
      errores: 0,
    }));
    const enviarMetricas = vi.fn(async () => undefined);

    await expect(
      ejecutarFacturasSync({ ingestar, repararConsumos, enviarMetricas }),
    ).rejects.toThrow('IMAP caído');
    expect(repararConsumos).not.toHaveBeenCalled();
    expect(enviarMetricas).not.toHaveBeenCalled();
  });
});
