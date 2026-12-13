import { describe, it, expect } from 'vitest';
import type { AddressInfo } from 'node:net';
import { generarFilas, crearServidor } from '../scripts/mockDatadis';
import { LINEAS } from '../lib/datadis';

describe('mock Datadis', () => {
  it('genera 24 horas por día y usa 24:00', () => {
    const filas = generarFilas(LINEAS[0].cups, '2026/11', '2026/11');
    expect(filas).toHaveLength(30 * 24);
    expect(filas[0].time).toBe('01:00');
    expect(filas[23].time).toBe('24:00');
  });

  it('marca Estimada la hora 03:00 de los días múltiplos de 7', () => {
    const filas = generarFilas(LINEAS[0].cups, '2026/11', '2026/11');
    const estimada = filas.find((f) => f.date === '2026/11/07' && f.time === '03:00');
    expect(estimada?.obtainMethod).toBe('Estimada');
  });

  it('sirve /health y los tres endpoints', async () => {
    const server = crearServidor();
    await new Promise<void>((r) => server.listen(0, r));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(`${base}/nikola-auth/tokens/login`, { method: 'POST' })).status).toBe(200);
    const supplies = await (await fetch(`${base}/api-private/api/get-supplies`)).json();
    expect(supplies).toHaveLength(4);
    const consumo = await (await fetch(`${base}/api-private/api/get-consumption-data?cups=${LINEAS[0].cups}&startDate=2026/11&endDate=2026/11`)).json();
    expect(consumo).toHaveLength(30 * 24);
    await new Promise<void>((r) => server.close(() => r()));
  });
});
