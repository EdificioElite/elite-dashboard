import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Readable } from 'stream';
import request from 'supertest';
import express from 'express';
import facturasRoutes from '../routes/facturasSuministros';
import { signToken } from '../lib/jwt';

vi.mock('../db', () => ({ query: vi.fn() }));
vi.mock('../lib/googleDrive', () => ({ getPDFStream: vi.fn() }));
import { query } from '../db';
import { getPDFStream } from '../lib/googleDrive';
import { facturasSuministrosDescargasTotal } from '../lib/metrics';
const mockQuery = query as ReturnType<typeof vi.fn>;
const app = () => { const a = express(); a.use(express.json()); a.use('/api', facturasRoutes); return a; };
const token = signToken({ userId: 1, vecinoPiso: '1A', email: 'a@a.com', role: 'usuario' });

it('rechaza sin token', async () => {
  expect((await request(app()).get('/api/facturas-suministros')).status).toBe(401);
});

it('lista con filtro por tipo', async () => {
  mockQuery.mockResolvedValueOnce({
    rows: [
      {
        id: '1',
        tipo: 'internet',
        periodo_inicio: '2026-12-01',
        periodo_fin: '2026-12-31',
        fecha_emision: '2026-12-01',
        importe: 59.9,
        tiene_pdf: true,
      },
    ],
  });
  const res = await request(app()).get('/api/facturas-suministros?tipo=internet').set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  expect(res.body[0]).toMatchObject({
    tipo: 'internet',
    periodo_inicio: '2026-12-01',
    periodo_fin: '2026-12-31',
    fecha_emision: '2026-12-01',
    importe: 59.9,
  });
  const sql = String(mockQuery.mock.calls[0][0]);
  expect(sql).toContain('tipo = $1');
  expect(sql).toContain('f.periodo_inicio::text');
  expect(sql).toContain('f.periodo_fin::text');
  expect(sql).toContain('f.fecha_emision::text');
});

it('devuelve 404 al descargar una factura sin PDF', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [{ drive_file_id: null, nombre_archivo: null }] });
  const res = await request(app()).get('/api/facturas-suministros/1/descargar').set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(404);
});

// --- Cobertura añadida: resumen, detalle, filtros y descarga correcta ---

const mockGetPDFStream = getPDFStream as ReturnType<typeof vi.fn>;

async function descargas() {
  const { values } = await facturasSuministrosDescargasTotal.get();
  return values.reduce((total, entry) => total + entry.value, 0);
}

beforeEach(() => {
  mockQuery.mockReset();
  mockGetPDFStream.mockReset();
});

it('el resumen no se interpreta como un id y agrupa por mes', async () => {
  mockQuery.mockResolvedValueOnce({
    rows: [{ mes: '2026-11', linea_id: 1, importe: 59.9, consumo: 12 }],
  });
  const res = await request(app())
    .get('/api/facturas-suministros/resumen?tipo=internet')
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  expect(res.body[0]).toMatchObject({ mes: '2026-11', linea_id: 1, importe: 59.9 });
  const sql = String(mockQuery.mock.calls[0][0]);
  expect(sql).toContain("to_char(date_trunc('month', periodo_inicio), 'YYYY-MM') AS mes");
  expect(sql).toContain('WHERE tipo = $1');
});

it('el resumen exige el parámetro tipo', async () => {
  const res = await request(app())
    .get('/api/facturas-suministros/resumen')
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(400);
  expect(mockQuery).not.toHaveBeenCalled();
});

it('devuelve 404 en el detalle de una factura inexistente', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [] });
  const res = await request(app())
    .get('/api/facturas-suministros/7c9e6679-7425-40de-944b-e07fc1f90ae7')
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(404);
});

it('el detalle devuelve las fechas como texto y los datos del parser', async () => {
  mockQuery.mockResolvedValueOnce({
    rows: [
      {
        id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
        periodo_inicio: '2026-12-01',
        periodo_fin: '2026-12-31',
        fecha_emision: '2026-12-01',
        datos: { seed: true },
      },
    ],
  });
  const res = await request(app())
    .get('/api/facturas-suministros/7c9e6679-7425-40de-944b-e07fc1f90ae7')
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({
    periodo_inicio: '2026-12-01',
    periodo_fin: '2026-12-31',
    fecha_emision: '2026-12-01',
    datos: { seed: true },
  });
  const sql = String(mockQuery.mock.calls[0][0]);
  expect(sql).toContain('f.periodo_inicio::text');
  expect(sql).toContain('f.periodo_fin::text');
  expect(sql).toContain('f.fecha_emision::text');
});

it('devuelve 404 con un id que no es uuid sin consultar la base', async () => {
  const res = await request(app())
    .get('/api/facturas-suministros/no-es-un-uuid')
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(404);
  expect(mockQuery).not.toHaveBeenCalled();
});

it('aplica todos los filtros opcionales', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [] });
  const res = await request(app())
    .get('/api/facturas-suministros?tipo=electricidad&linea=2&desde=2026-01-01&hasta=2026-12-31&estado=procesada')
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  const [sql, params] = mockQuery.mock.calls[0];
  expect(sql).toContain('f.tipo = $1');
  expect(sql).toContain('f.linea_id = $2');
  expect(sql).toContain('f.periodo_inicio >= $3');
  expect(sql).toContain('f.periodo_inicio <= $4');
  expect(sql).toContain('f.estado = $5');
  expect(params).toEqual(['electricidad', 2, '2026-01-01', '2026-12-31', 'procesada']);
});

it('rechaza un tipo o un estado desconocidos sin consultar la base', async () => {
  const tipo = await request(app())
    .get('/api/facturas-suministros?tipo=gas')
    .set('Authorization', `Bearer ${token}`);
  expect(tipo.status).toBe(400);

  const estado = await request(app())
    .get('/api/facturas-suministros?estado=perdida')
    .set('Authorization', `Bearer ${token}`);
  expect(estado.status).toBe(400);

  const resumen = await request(app())
    .get('/api/facturas-suministros/resumen?tipo=gas')
    .set('Authorization', `Bearer ${token}`);
  expect(resumen.status).toBe(400);

  expect(mockQuery).not.toHaveBeenCalled();
});

it('no tumba el proceso si el stream de Drive falla a mitad de la descarga', async () => {
  mockQuery.mockResolvedValueOnce({
    rows: [{ drive_file_id: 'drive-1', nombre_archivo: 'factura.pdf' }],
  });
  const roto = new Readable({
    read() {
      this.destroy(new Error('drive cortado'));
    },
  });
  mockGetPDFStream.mockResolvedValueOnce(roto);

  // Sin el listener de `error`, el evento sin tratar tumbaría el proceso.
  const peticion = request(app())
    .get('/api/facturas-suministros/7c9e6679-7425-40de-944b-e07fc1f90ae7/descargar')
    .set('Authorization', `Bearer ${token}`)
    .then(
      (res) => res.status,
      () => 0,
    );

  await expect(peticion).resolves.toBeGreaterThanOrEqual(0);
  expect(roto.listenerCount('error')).toBeGreaterThan(0);
});

it('descarga el PDF con su nombre y cuenta la descarga', async () => {
  mockQuery.mockResolvedValueOnce({
    rows: [{ drive_file_id: 'drive-1', nombre_archivo: 'factura internet.pdf' }],
  });
  mockGetPDFStream.mockResolvedValueOnce(Readable.from(Buffer.from('%PDF-1.4')));

  const antes = await descargas();
  const res = await request(app())
    .get('/api/facturas-suministros/7c9e6679-7425-40de-944b-e07fc1f90ae7/descargar')
    .set('Authorization', `Bearer ${token}`);

  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toContain('application/pdf');
  expect(res.headers['content-disposition']).toBe(
    'attachment; filename="factura internet.pdf"'
  );
  expect(mockGetPDFStream).toHaveBeenCalledWith('drive-1');
  expect(await descargas()).toBe(antes + 1);
});

it('la descarga sin PDF de una factura real devuelve 404', async () => {
  mockQuery.mockResolvedValueOnce({
    rows: [{ drive_file_id: null, nombre_archivo: null }],
  });
  const res = await request(app())
    .get('/api/facturas-suministros/7c9e6679-7425-40de-944b-e07fc1f90ae7/descargar')
    .set('Authorization', `Bearer ${token}`);

  expect(res.status).toBe(404);
  expect(mockQuery).toHaveBeenCalledTimes(1);
  expect(mockGetPDFStream).not.toHaveBeenCalled();
});

it('la descarga con un id que no es uuid devuelve 404 sin consultar la base', async () => {
  const res = await request(app())
    .get('/api/facturas-suministros/1/descargar')
    .set('Authorization', `Bearer ${token}`);

  expect(res.status).toBe(404);
  expect(mockQuery).not.toHaveBeenCalled();
  expect(mockGetPDFStream).not.toHaveBeenCalled();
});

it('si Drive falla responde JSON 500, no un PDF, y no cuenta la descarga', async () => {
  mockQuery.mockResolvedValueOnce({
    rows: [{ drive_file_id: 'drive-roto', nombre_archivo: 'factura.pdf' }],
  });
  mockGetPDFStream.mockRejectedValueOnce(new Error('drive caído'));

  const antes = await descargas();
  const res = await request(app())
    .get('/api/facturas-suministros/7c9e6679-7425-40de-944b-e07fc1f90ae7/descargar')
    .set('Authorization', `Bearer ${token}`);

  expect(res.status).toBe(500);
  expect(res.headers['content-type']).toContain('application/json');
  expect(res.headers['content-disposition']).toBeUndefined();
  expect(res.body).toEqual({ error: 'Error al descargar el archivo' });
  expect(await descargas()).toBe(antes);
});
