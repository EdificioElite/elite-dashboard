import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import estadoRoutes from '../routes/estado';
import { signToken } from '../lib/jwt';
import { fusionarUltimasEjecuciones } from '../lib/estadoTareas';
import type { EstadoTarea } from '../lib/scheduler';
import type { ResumenEjecucion } from '../lib/tareasEjecuciones';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
import { query } from '../db';
const mockQuery = query as ReturnType<typeof vi.fn>;

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api', estadoRoutes);
  return a;
}
const admin = () => signToken({ userId: 1, vecinoPiso: '1A', email: 'a@a.com', role: 'admin' });
const usuario = () => signToken({ userId: 2, vecinoPiso: '2A', email: 'u@u.com', role: 'usuario' });

describe('GET /api/admin/estado', () => {
  beforeEach(() => vi.resetAllMocks());

  it('rechaza sin token y con rol usuario', async () => {
    expect((await request(app()).get('/api/admin/estado')).status).toBe(401);
    expect((await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${usuario()}`)).status).toBe(403);
  });

  it('devuelve una foto vacía si no hay contadores', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(200);
    expect(res.body.ultimaIngesta).toBeNull();
    expect(res.body.ingestaParada).toBe(true);
    expect(res.body.resumen).toEqual({ esperados: 0, conLectura: 0, faltantes: 0, desactualizados: 0, resets: 0 });
    expect(res.body.contadores).toEqual([]);
  });

  it('clasifica faltante, desactualizado, reset y ok', async () => {
    const now = Date.now();
    const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: new Date(now) }] })
      .mockResolvedValueOnce({ rows: [
        // 1A: reset de calor (100 < 200 entre las dos últimas)
        { piso: '1A', device_identification: 'A', serial_number: '1', created: iso(60_000), desfase_min: 0, energy_wh_inst_value_0_0_0: 100, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 10, volume_m3_inst_value_0_0_0: 5, volume_m3_inst_value_0_1_0: 1 },
        { piso: '1A', device_identification: 'A', serial_number: '1', created: iso(300_000), desfase_min: 0, energy_wh_inst_value_0_0_0: 200, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 10, volume_m3_inst_value_0_0_0: 5, volume_m3_inst_value_0_1_0: 1 },
        // 1B: lectura de hace 20 min → faltante
        { piso: '1B', device_identification: 'B', serial_number: '2', created: iso(20 * 60_000), desfase_min: 0, energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1, volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1 },
        // 1C: reloj 180 min por detrás → desactualizado
        { piso: '1C', device_identification: 'C', serial_number: '3', created: iso(60_000), desfase_min: 180, reloj_contador: '2026-12-12T20:20:00', energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1, volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1 },
        // 1D: al día
        { piso: '1D', device_identification: 'D', serial_number: '4', created: iso(60_000), desfase_min: 0, energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1, volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1 },
      ]})
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(200);
    expect(res.body.resumen).toEqual({ esperados: 4, conLectura: 3, faltantes: 1, desactualizados: 1, resets: 1 });
    const porPiso = Object.fromEntries(res.body.contadores.map((c: any) => [c.piso, c]));
    expect(porPiso['1A'].estados).toContain('reset');
    expect(porPiso['1A'].resets).toEqual([{ campo: 'calor' }]);
    expect(porPiso['1B'].estados).toEqual(['faltante']);
    expect(porPiso['1C'].estados).toEqual(['desactualizado']);
    expect(porPiso['1C'].desfaseRelojMin).toBe(180);
    expect(porPiso['1C'].relojContador).toBe('2026-12-12T20:20:00');
    expect(porPiso['1D'].estados).toEqual([]);
    expect(porPiso['1D'].desfaseRelojMin).toBe(0);
    expect(res.body.contadores[res.body.contadores.length - 1].piso).toBe('1D');
    expect(res.body.version).toBe('dev');
    expect(res.body.umbrales).toEqual({ faltanteMin: 15, desactualizadoMin: 120, paradaMin: 30 });
    expect(res.body.tareas).toEqual([]);
    expect(res.body.scheduler).toEqual({ enabled: true, timezone: 'Europe/Madrid' });
    expect(String(mockQuery.mock.calls[1][0])).toContain("AT TIME ZONE 'Europe/Madrid'");
  });

  it('usa los minutos crudos antes de redondear el desfase de reloj', async () => {
    const now = Date.now();
    const fila = {
      piso: '1A', device_identification: 'A', serial_number: '1',
      created: new Date(now).toISOString(), desfase_min: 119.6,
      energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1,
      volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1,
    };
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: new Date(now) }] })
      .mockResolvedValueOnce({ rows: [fila] })
      .mockResolvedValueOnce({ rows: [] });
    const primero = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(primero.body.contadores[0].desfaseRelojMin).toBe(120);
    expect(primero.body.contadores[0].estados).toEqual([]);

    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: new Date(now) }] })
      .mockResolvedValueOnce({ rows: [{ ...fila, desfase_min: 120 }] })
      .mockResolvedValueOnce({ rows: [] });
    const segundo = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(segundo.body.contadores[0].estados).toEqual(['desactualizado']);
  });

  it('marca faltante a un vecino sin ninguna lectura', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: new Date() }] })
      .mockResolvedValueOnce({ rows: [
        { piso: '1A', device_identification: 'A', serial_number: '1', created: null, desfase_min: null, energy_wh_inst_value_0_0_0: null, energy_manufacturer_specific_02_wh_inst_value_0_0_0: null, volume_m3_inst_value_0_0_0: null, volume_m3_inst_value_0_1_0: null },
      ]})
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(res.body.resumen).toEqual({ esperados: 1, conLectura: 0, faltantes: 1, desactualizados: 0, resets: 0 });
    expect(res.body.contadores[0].ultimaLectura).toBeNull();
    expect(res.body.contadores[0].estados).toEqual(['faltante']);
  });

  it('devuelve 500 sin filtrar el error si la base falla', async () => {
    mockQuery.mockRejectedValueOnce(new Error('db down'));
    const res = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
  });

  it('marca ingestaParada cuando la última ingesta tiene más de 30 min', async () => {
    const old = new Date(Date.now() - 40 * 60_000);
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: old }] })
      .mockResolvedValueOnce({ rows: [
        { piso: '1A', device_identification: 'A', serial_number: '1', created: old, desfase_min: 0, energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1, volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1 },
      ]})
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(res.body.ingestaParada).toBe(true);
  });
});

describe('fusionarUltimasEjecuciones', () => {
  const base = (over: Partial<EstadoTarea> = {}): EstadoTarea => ({
    nombre: 'datadis-consumo',
    expresion: '0 6 * * *',
    ultimaEjecucion: null,
    ultimoIntento: null,
    duracionMs: null,
    ultimoOutcome: null,
    enCurso: false,
    ultimoError: null,
    ...over,
  });

  const resumen = (over: Partial<ResumenEjecucion> = {}): ResumenEjecucion => ({
    tarea: 'datadis-consumo',
    inicio: '2026-12-15T05:00:00.000Z',
    fin: '2026-12-15T05:01:00.000Z',
    duracionMs: 60000,
    outcome: 'error',
    error: { mensaje: 'timeout', tipo: 'TimeoutError', stack: 'x', detalle: null },
    ...over,
  });

  it('rellena la última ejecución persistida y conserva enCurso', () => {
    const tareas = [base({ enCurso: true })];
    fusionarUltimasEjecuciones(tareas, [resumen()]);
    expect(tareas[0]).toMatchObject({
      ultimaEjecucion: '2026-12-15T05:01:00.000Z',
      ultimoIntento: '2026-12-15T05:01:00.000Z',
      duracionMs: 60000,
      ultimoOutcome: 'error',
      ultimoError: 'timeout',
      enCurso: true,
    });
  });

  it('no sobrescribe una ejecución en memoria más reciente', () => {
    const tareas = [base({
      ultimoIntento: '2026-12-15T05:02:00.000Z',
      ultimaEjecucion: '2026-12-15T05:02:00.000Z',
      ultimoOutcome: 'success',
      ultimoError: null,
    })];
    fusionarUltimasEjecuciones(tareas, [resumen()]);
    expect(tareas[0]).toMatchObject({
      ultimaEjecucion: '2026-12-15T05:02:00.000Z',
      ultimoOutcome: 'success',
      ultimoError: null,
    });
  });
});
