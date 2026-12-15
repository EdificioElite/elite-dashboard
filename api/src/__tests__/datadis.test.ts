import { describe, it, expect, vi } from 'vitest';
import {
  LINEAS, lineaDe, normalizarFila, calcularVentana,
  sincronizarConsumoElectrico, ErrorSincronizacionDatadis,
} from '../lib/datadis';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { logger } from '../lib/logger';

function queryDatadis(opts: { max: string | null; ultima: Date | null }) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const queryImpl = vi.fn(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    if (sql.includes('MAX(fecha)')) return { rows: [{ max: opts.max }] };
    if (sql.includes('SELECT ultima_consulta_at')) {
      return { rows: opts.ultima ? [{ ultima_consulta_at: opts.ultima }] : [] };
    }
    return { rows: [] };
  });
  return { queryImpl, calls };
}

function fetchDatadisOk() {
  return vi.fn(async (url: string) => {
    if (url.includes('login')) return new Response('tok', { status: 200 });
    if (url.includes('get-supplies')) {
      return new Response(
        JSON.stringify(LINEAS.map((l) => ({ cups: l.cups, distributorCode: '5' }))),
        { status: 200 },
      );
    }
    const cups = new URL(url).searchParams.get('cups');
    return new Response(
      JSON.stringify([{ cups, date: '2026/12/11', time: '01:00', consumptionKWh: 1, obtainMethod: 'Real', surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0 }]),
      { status: 200 },
    );
  });
}

describe('normalizarFila', () => {
  it('convierte 24:00 en la hora 24 del mismo día', () => {
    const fila = normalizarFila({
      cups: 'ES1', date: '2026/12/10', time: '24:00',
      consumptionKWh: 2.5, obtainMethod: 'Real',
      surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0,
    });
    expect(fila).toMatchObject({ cups: 'ES1', fecha: '2026-12-10', hora: 24, consumptionKwh: 2.5 });
  });

  it('rechaza una hora fuera de 1..24', () => {
    expect(() => normalizarFila({
      cups: 'ES1', date: '2026/12/10', time: '25:00',
      consumptionKWh: 1, obtainMethod: 'Real',
      surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0,
    })).toThrow();
  });
});

describe('calcularVentana', () => {
  const ahora = new Date('2026-12-13T05:00:00Z');
  it('empieza en el mes de MAX(fecha)', () => {
    expect(calcularVentana({ ahora, maxFecha: '2026-12-10', maxMeses: 12 }))
      .toEqual({ desde: '2026/12', hasta: '2026/12' });
  });
  it('sin datos carga 12 meses', () => {
    expect(calcularVentana({ ahora, maxFecha: null, maxMeses: 12 }))
      .toEqual({ desde: '2026/01', hasta: '2026/12' });
  });
  it('recorta a 12 meses y respeta desde manual', () => {
    expect(calcularVentana({ ahora, maxFecha: '2024-01-01', maxMeses: 12 }))
      .toEqual({ desde: '2026/01', hasta: '2026/12' });
    expect(calcularVentana({ ahora, maxFecha: '2026-01-01', desde: '2025/06', maxMeses: 12 }))
      .toEqual({ desde: '2025/06', hasta: '2026/12' });
  });
});

describe('sincronizarConsumoElectrico', () => {
  it('recorre get-supplies, normaliza y hace upsert', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('login')) return new Response('tok', { status: 200 });
      if (url.includes('get-supplies')) {
        return new Response(JSON.stringify(LINEAS.map((l) => ({ cups: l.cups, distributorCode: '5' }))), { status: 200 });
      }
      const cups = new URL(url).searchParams.get('cups');
      return new Response(JSON.stringify([{ cups, date: '2026/12/11', time: '01:00', consumptionKWh: 1, obtainMethod: 'Real', surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0 }]), { status: 200 });
    });
    const queryImpl = vi.fn()
      .mockResolvedValueOnce({ rows: [{ max: '2026-12-10' }] })
      .mockResolvedValue({ rows: [] });

    const resumen = await sincronizarConsumoElectrico({ ahora: new Date('2026-12-13T05:00:00Z'), fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any });

    expect(resumen).toMatchObject({ cups: 4, filas: 4, desde: '2026/12', hasta: '2026/12', errores: [] });
    expect(queryImpl.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO consumos_electricos'))).toBe(true);
  });

  it('guarda los CUPS buenos y lanza si uno falla', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('get-supplies')) {
        return new Response(JSON.stringify(LINEAS.map((l) => ({ cups: l.cups, distributorCode: '5' }))), { status: 200 });
      }
      if (url.includes('cups=' + LINEAS[0].cups)) return new Response('no', { status: 400 });
      if (url.includes('get-consumption-data')) return new Response('[]', { status: 200 });
      return new Response('tok', { status: 200 });
    });
    const queryImpl = vi.fn().mockResolvedValueOnce({ rows: [{ max: '2026-12-10' }] }).mockResolvedValue({ rows: [] });
    await expect(sincronizarConsumoElectrico({ ahora: new Date('2026-12-13T05:00:00Z'), fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any }))
      .rejects.toBeInstanceOf(ErrorSincronizacionDatadis);
  });

  it('usa un nombre de respaldo para un CUPS desconocido', () => {
    expect(lineaDe('ES999')).toEqual({ cups: 'ES999', nombre: 'CUPS S999', color: '#8A7A66' });
  });

  it('no falla si falta un CUPS del mapa', async () => {
    const presentes = LINEAS.slice(0, 3);
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('login')) return new Response('tok', { status: 200 });
      if (url.includes('get-supplies')) {
        return new Response(JSON.stringify(presentes.map((l) => ({ cups: l.cups, distributorCode: '5' }))), { status: 200 });
      }
      const cups = new URL(url).searchParams.get('cups');
      return new Response(JSON.stringify([{ cups, date: '2026/12/11', time: '01:00', consumptionKWh: 1, obtainMethod: 'Real', surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0 }]), { status: 200 });
    });
    const queryImpl = vi.fn().mockResolvedValueOnce({ rows: [{ max: '2026-12-10' }] }).mockResolvedValue({ rows: [] });
    const resumen = await sincronizarConsumoElectrico({ ahora: new Date('2026-12-13T05:00:00Z'), fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any });
    expect(resumen).toMatchObject({ cups: 3, filas: 3, errores: [] });
  });

  it('avisa y guarda un CUPS desconocido', async () => {
    const extra = 'ES999';
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('login')) return new Response('tok', { status: 200 });
      if (url.includes('get-supplies')) {
        return new Response(JSON.stringify([
          { cups: LINEAS[0].cups, distributorCode: '5' },
          { cups: extra, distributorCode: '5' },
        ]), { status: 200 });
      }
      const cups = new URL(url).searchParams.get('cups');
      return new Response(JSON.stringify([{ cups, date: '2026/12/11', time: '01:00', consumptionKWh: 1, obtainMethod: 'Real', surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0 }]), { status: 200 });
    });
    const queryImpl = vi.fn().mockResolvedValueOnce({ rows: [{ max: '2026-12-10' }] }).mockResolvedValue({ rows: [] });

    const resumen = await sincronizarConsumoElectrico({ ahora: new Date('2026-12-13T05:00:00Z'), fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any });

    expect(resumen.cups).toBe(2);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ cups: extra }),
      expect.stringContaining('desconocido'),
    );
  });

  it('omite si la última consulta fue hace menos de 60 h', async () => {
    const ahora = new Date('2026-12-15T05:00:00Z');
    const { queryImpl, calls } = queryDatadis({
      max: '2026-12-10',
      ultima: new Date(ahora.getTime() - 59 * 60 * 60 * 1000),
    });
    const fetchImpl = fetchDatadisOk();
    const resumen = await sincronizarConsumoElectrico({
      ahora, fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any,
    });
    expect(resumen).toMatchObject({ cups: 0, filas: 0, errores: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(calls.some((c) => /INSERT INTO datadis_control/i.test(c.sql))).toBe(false);
    expect(logger.info).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('omitida'),
    );
  });

  it('ejecuta justo en el umbral de 60 h y actualiza el guard', async () => {
    const ahora = new Date('2026-12-15T05:00:00Z');
    const { queryImpl, calls } = queryDatadis({
      max: '2026-12-10',
      ultima: new Date(ahora.getTime() - 60 * 60 * 60 * 1000),
    });
    const fetchImpl = fetchDatadisOk();
    const resumen = await sincronizarConsumoElectrico({
      ahora, fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any,
    });
    expect(resumen.cups).toBe(4);
    expect(calls.some((c) => /INSERT INTO datadis_control/i.test(c.sql))).toBe(true);
  });

  it('omite un milisegundo antes del umbral de 60 h', async () => {
    const ahora = new Date('2026-12-15T05:00:00Z');
    const { queryImpl } = queryDatadis({
      max: '2026-12-10',
      ultima: new Date(ahora.getTime() - (60 * 60 * 60 * 1000 - 1)),
    });
    const fetchImpl = fetchDatadisOk();
    const resumen = await sincronizarConsumoElectrico({
      ahora, fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any,
    });
    expect(resumen.cups).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('no actualiza el guard si falla login', async () => {
    const { queryImpl, calls } = queryDatadis({ max: '2026-12-10', ultima: null });
    const fetchImpl = vi.fn().mockRejectedValue(new Error('timeout'));
    await expect(sincronizarConsumoElectrico({
      ahora: new Date('2026-12-15T05:00:00Z'),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      queryImpl: queryImpl as any,
      sleep: vi.fn().mockResolvedValue(undefined),
    })).rejects.toThrow();
    expect(calls.some((c) => /INSERT INTO datadis_control/i.test(c.sql))).toBe(false);
  });

  it('no actualiza el guard si no hay suministros', async () => {
    const { queryImpl, calls } = queryDatadis({ max: '2026-12-10', ultima: null });
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('login')) return new Response('tok', { status: 200 });
      return new Response('[]', { status: 200 });
    });
    const resumen = await sincronizarConsumoElectrico({
      ahora: new Date('2026-12-15T05:00:00Z'),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      queryImpl: queryImpl as any,
    });
    expect(resumen.cups).toBe(0);
    expect(calls.some((c) => /INSERT INTO datadis_control/i.test(c.sql))).toBe(false);
  });

  it('guarda el guard antes de la primera consulta de consumo aunque un CUPS falle', async () => {
    const ahora = new Date('2026-12-15T05:00:00Z');
    const { queryImpl, calls } = queryDatadis({ max: '2026-12-10', ultima: null });
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('login')) return new Response('tok', { status: 200 });
      if (url.includes('get-supplies')) {
        return new Response(
          JSON.stringify(LINEAS.map((l) => ({ cups: l.cups, distributorCode: '5' }))),
          { status: 200 },
        );
      }
      if (url.includes('cups=' + LINEAS[0].cups)) return new Response('no', { status: 400 });
      return new Response('[]', { status: 200 });
    });
    await expect(sincronizarConsumoElectrico({
      ahora, fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any,
    })).rejects.toBeInstanceOf(ErrorSincronizacionDatadis);
    const guardCall = calls.find((c) => /INSERT INTO datadis_control/i.test(c.sql));
    expect(guardCall?.params?.[0]).toBe(ahora.toISOString());
  });
});
