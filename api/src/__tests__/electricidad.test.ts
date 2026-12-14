import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import electricidadRoutes from '../routes/electricidad';
import { signToken } from '../lib/jwt';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
import { query } from '../db';
const mockQuery = query as ReturnType<typeof vi.fn>;

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/api', electricidadRoutes);
  return a;
};
const token = (role: 'usuario' | 'admin' = 'usuario') =>
  signToken({ userId: 1, vecinoPiso: '1A', email: 'a@a.com', role });

describe('GET /api/electricidad', () => {
  beforeEach(() => vi.resetAllMocks());

  it('rechaza sin token', async () => {
    expect((await request(app()).get('/api/electricidad/resumen')).status).toBe(401);
  });

  it('devuelve resumen con último día, mes y método', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultimo: '2026-12-11' }] })
      .mockResolvedValueOnce({ rows: [
        { cups: 'ES0022000001333432EV1P', fecha: '2026-12-11', kwh: 226.4, estimadas: 0 },
        { cups: 'ES0022000001333432EV1P', fecha: '2026-12-10', kwh: 231.8, estimadas: 0 },
        { cups: 'ES0022000001333429EZ1P', fecha: '2026-12-11', kwh: 10, estimadas: 3 },
        { cups: 'ES999', fecha: '2026-12-11', kwh: 5, estimadas: 0 },
      ]})
      .mockResolvedValueOnce({ rows: [{ cups: 'ES0022000001333432EV1P', mes: 3120.5, mes_anterior: 2980.1 }] });

    const res = await request(app()).get('/api/electricidad/resumen').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body.ultimoDato).toBe('2026-12-11');
    const aerotermia = res.body.lineas.find((l: any) => l.nombre === 'Aerotermia');
    expect(aerotermia).toMatchObject({ kwhUltimoDia: 226.4, kwhDiaAnterior: 231.8, metodo: 'Real', horasEstimadas: 0 });
    expect(aerotermia.ultimoDia).toBe('2026-12-11');
    expect(res.body.lineas).toHaveLength(5);
    expect(res.body.lineas.find((l: any) => l.nombre === 'Socorro').kwhUltimoDia).toBeNull();
    expect(res.body.lineas.find((l: any) => l.nombre === 'Garaje')).toMatchObject({
      metodo: 'Estimada', horasEstimadas: 3,
    });
    expect(res.body.lineas.find((l: any) => l.cups === 'ES999').nombre).toBe('CUPS S999');
  });

  it('devuelve las cuatro líneas vacías si no hay datos', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ultimo: null }] }).mockResolvedValue({ rows: [] });
    const res = await request(app()).get('/api/electricidad/resumen').set('Authorization', `Bearer ${token()}`);
    expect(res.body.ultimoDato).toBeNull();
    expect(res.body.lineas).toHaveLength(4);
    expect(res.body.lineas[0].kwhUltimoDia).toBeNull();
  });

  it('rellena con null los días sin dato y valida el rango', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultimo: '2026-12-11' }] })
      .mockResolvedValueOnce({ rows: [{ cups: 'ES0022000001333432EV1P', fecha: '2026-12-11', kwh: 226.4 }] });

    const ok = await request(app()).get('/api/electricidad/series?rango=30d').set('Authorization', `Bearer ${token()}`);
    expect(ok.status).toBe(200);
    expect(ok.body.agregacion).toBe('dia');
    const datos = ok.body.lineas.find((l: any) => l.nombre === 'Aerotermia').datos;
    expect(datos).toHaveLength(30);
    expect(datos[0].kwh).toBeNull();
    expect(datos[29]).toEqual({ fecha: '2026-12-11', kwh: 226.4 });

    const malo = await request(app()).get('/api/electricidad/series?rango=7d').set('Authorization', `Bearer ${token()}`);
    expect(malo.status).toBe(400);
  });

  it('acepta un rango libre de fechas y agrega por día', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [
      { cups: 'ES0022000001333432EV1P', fecha: '2026-11-15', kwh: 2 },
    ]});

    const res = await request(app())
      .get('/api/electricidad/series?desde=2026-11-01&hasta=2026-11-30')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ desde: '2026-11-01', hasta: '2026-11-30', agregacion: 'dia' });
    const datos = res.body.lineas.find((l: any) => l.nombre === 'Aerotermia').datos;
    expect(datos).toHaveLength(30);
    expect(datos[0].kwh).toBeNull();
    expect(datos[14]).toEqual({ fecha: '2026-11-15', kwh: 2 });
  });

  it('agrega por mes un rango libre largo', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [
      { cups: 'ES0022000001333432EV1P', fecha: '2026-12', kwh: 100 },
    ]});

    const res = await request(app())
      .get('/api/electricidad/series?desde=2026-01-01&hasta=2026-12-11')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body.agregacion).toBe('mes');
    const datos = res.body.lineas.find((l: any) => l.nombre === 'Aerotermia').datos;
    expect(datos).toHaveLength(12);
    expect(datos[11]).toEqual({ fecha: '2026-12', kwh: 100 });
  });

  it('rechaza rangos incompletos, inválidos o claves heredadas', async () => {
    const auth = { Authorization: `Bearer ${token()}` };
    expect((await request(app()).get('/api/electricidad/series?desde=2026-11-01').set(auth)).status).toBe(400);
    expect((await request(app()).get('/api/electricidad/series?desde=2026-13-01&hasta=2026-12-11').set(auth)).status).toBe(400);
    expect((await request(app()).get('/api/electricidad/series?desde=2026-12-11&hasta=2026-11-01').set(auth)).status).toBe(400);
    expect((await request(app()).get('/api/electricidad/series?rango=toString').set(auth)).status).toBe(400);
  });

  it('agrega por hora los rangos cortos y acepta agregacion explícita', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [
      { cups: 'ES0022000001333432EV1P', fecha: '2026-12-10', hora: 14, kwh: 2.5 },
    ] });

    const res = await request(app())
      .get('/api/electricidad/series?desde=2026-12-10&hasta=2026-12-11')
      .set('Authorization', `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(res.body.agregacion).toBe('hora');
    const datos = res.body.lineas.find((l: any) => l.nombre === 'Aerotermia').datos;
    expect(datos).toHaveLength(48);
    expect(datos.find((d: any) => d.fecha === '2026-12-10T14:00')).toEqual({
      fecha: '2026-12-10T14:00',
      kwh: 2.5,
    });

    mockQuery.mockResolvedValueOnce({ rows: [] });
    const forzada = await request(app())
      .get('/api/electricidad/series?desde=2026-12-10&hasta=2026-12-11&agregacion=dia')
      .set('Authorization', `Bearer ${token()}`);
    expect(forzada.status).toBe(200);
    expect(forzada.body.agregacion).toBe('dia');
    expect(forzada.body.lineas[0].datos).toHaveLength(2);
  });

  it('rechaza agregaciones no válidas y hora en rangos demasiado largos', async () => {
    const auth = { Authorization: `Bearer ${token()}` };
    expect((await request(app()).get('/api/electricidad/series?desde=2026-12-10&hasta=2026-12-11&agregacion=minuto').set(auth)).status).toBe(400);
    expect((await request(app()).get('/api/electricidad/series?desde=2026-12-01&hasta=2026-12-10&agregacion=hora').set(auth)).status).toBe(400);
  });

  it('agrega 12 meses para 365d', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultimo: '2026-12-11' }] })
      .mockResolvedValueOnce({ rows: [{ cups: 'ES0022000001333432EV1P', fecha: '2026-12', kwh: 3120.5 }] });
    const res = await request(app()).get('/api/electricidad/series?rango=365d').set('Authorization', `Bearer ${token()}`);
    expect(res.body.agregacion).toBe('mes');
    const aerotermia = res.body.lineas.find((l: any) => l.nombre === 'Aerotermia');
    expect(aerotermia.datos).toHaveLength(12);
    expect(aerotermia.datos[11]).toEqual({ fecha: '2026-12', kwh: 3120.5 });
  });
});
