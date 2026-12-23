import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Readable } from 'stream';
import request from 'supertest';
import express from 'express';
import facturasRoutes from '../routes/facturas';
import adminAerotermiaRoutes from '../routes/adminAerotermia';
import adminRoutes from '../routes/admin';
import { signToken } from '../lib/jwt';
import { config } from '../config';

process.env.JWT_SECRET = 'test-secret-key';

vi.mock('../db', () => ({
  query: vi.fn(),
  pool: {},
}));

vi.mock('../lib/googleDrive', () => ({
  getPDFStream: vi.fn(),
  uploadPDF: vi.fn(),
  deleteFile: vi.fn(),
  renameFile: vi.fn(),
}));

import { query } from '../db';
import { getPDFStream } from '../lib/googleDrive';

const mockQuery = query as ReturnType<typeof vi.fn>;
const mockGetPDFStream = getPDFStream as ReturnType<typeof vi.fn>;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', facturasRoutes);
  app.use('/api', adminAerotermiaRoutes);
  app.use('/api', adminRoutes);
  return app;
}

function userToken(role: 'usuario' | 'directiva' | 'admin' = 'usuario', piso = '1A') {
  return signToken({ userId: 1, vecinoPiso: piso, email: 'test@test.com', role });
}

const facturaApiFixture = {
  id_factura: '1A-2026-01',
  periodo: '2026-01-01',
  importe_total: 80.5,
  importe_fijo: 20.1,
  kwh_calor: 100.5,
  kwh_frio: 30.25,
  kwh_acs: 46.5,
  m3_acs: 1.0,
  importe_calor: 40.25,
  importe_frio: 12.1,
  importe_variable_acs: 18.65,
  importe_acs: 18.65,
  fecha_factura_inicio: '2026-01-01',
  fecha_factura_fin: '2026-01-31',
  tiene_pdf: true,
};

const facturaApiConNulos = {
  ...facturaApiFixture,
  id_factura: '1A-2026-02',
  periodo: '2026-02-01',
  importe_total: null,
  importe_fijo: null,
  kwh_calor: null,
  kwh_frio: null,
  kwh_acs: null,
  m3_acs: null,
  importe_calor: null,
  importe_frio: null,
  importe_variable_acs: null,
  importe_acs: null,
  fecha_factura_inicio: '2026-02-01',
  fecha_factura_fin: '2026-02-28',
  tiene_pdf: false,
};

const CAMPOS_HOME_ASSISTANT = [
  'importe_total',
  'importe_fijo',
  'kwh_calor',
  'kwh_frio',
  'kwh_acs',
  'm3_acs',
  'importe_calor',
  'importe_frio',
  'importe_variable_acs',
  'importe_acs',
  'fecha_factura_inicio',
  'fecha_factura_fin',
  'id_factura',
] as const;

function tiposDeFila(fila: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.keys(fila)
      .sort()
      .map((clave) => [clave, fila[clave] === null ? 'null' : typeof fila[clave]]),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  config.facturacionFuenteRecibos = 'legacy';
});

afterEach(() => {
  config.facturacionFuenteRecibos = 'legacy';
});

describe('Contrato GET /api/facturas (legacy vs nueva)', () => {
  it('devuelve el mismo conjunto de claves y tipos que legacy en modo nueva', async () => {
    const app = createApp();

    config.facturacionFuenteRecibos = 'legacy';
    mockQuery.mockResolvedValueOnce({ rows: [{ ...facturaApiFixture }] });
    const legacy = await request(app)
      .get('/api/facturas')
      .set('Authorization', `Bearer ${userToken()}`);
    expect(legacy.status).toBe(200);

    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({ rows: [{ ...facturaApiFixture }] });
    const nueva = await request(app)
      .get('/api/facturas')
      .set('Authorization', `Bearer ${userToken()}`);
    expect(nueva.status).toBe(200);

    expect(nueva.body).toEqual(legacy.body);
    expect(Object.keys(nueva.body[0]).sort()).toEqual(
      Object.keys(legacy.body[0]).sort(),
    );
    expect(tiposDeFila(nueva.body[0])).toEqual(tiposDeFila(legacy.body[0]));

    for (const campo of CAMPOS_HOME_ASSISTANT) {
      expect(nueva.body[0]).toHaveProperty(campo);
      expect(legacy.body[0]).toHaveProperty(campo);
    }
    for (const campo of [
      'importe_total',
      'importe_fijo',
      'kwh_calor',
      'kwh_frio',
      'kwh_acs',
      'm3_acs',
      'importe_calor',
      'importe_frio',
      'importe_variable_acs',
      'importe_acs',
    ]) {
      expect(typeof nueva.body[0][campo]).toBe('number');
    }
    expect(typeof nueva.body[0].tiene_pdf).toBe('boolean');
    expect(typeof nueva.body[0].id_factura).toBe('string');

    const sqlNueva = String(mockQuery.mock.calls[1][0]);
    expect(sqlNueva).toContain('FROM facturacion_recibos');
    expect(sqlNueva).toContain('JOIN facturacion_periodos');
    expect(sqlNueva).toContain('r.piso = $1');
    expect(sqlNueva).toContain("p.estado = 'emitido'");
  });

  it('mantiene null como null y false en ambos modos', async () => {
    const app = createApp();

    config.facturacionFuenteRecibos = 'legacy';
    mockQuery.mockResolvedValueOnce({ rows: [{ ...facturaApiConNulos }] });
    const legacy = await request(app)
      .get('/api/facturas')
      .set('Authorization', `Bearer ${userToken()}`);
    expect(legacy.status).toBe(200);

    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({ rows: [{ ...facturaApiConNulos }] });
    const nueva = await request(app)
      .get('/api/facturas')
      .set('Authorization', `Bearer ${userToken()}`);
    expect(nueva.status).toBe(200);

    expect(nueva.body).toEqual(legacy.body);
    expect(tiposDeFila(nueva.body[0])).toEqual(tiposDeFila(legacy.body[0]));
    expect(nueva.body[0].importe_total).toBeNull();
    expect(nueva.body[0].tiene_pdf).toBe(false);
  });

  it('filtra por el piso del usuario y permite ?piso a admin/directiva', async () => {
    const app = createApp();
    config.facturacionFuenteRecibos = 'nueva';

    mockQuery.mockResolvedValueOnce({ rows: [] });
    const usuario = await request(app)
      .get('/api/facturas?piso=2B')
      .set('Authorization', `Bearer ${userToken('usuario', '1A')}`);
    expect(usuario.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]).toEqual(['1A']);

    mockQuery.mockResolvedValueOnce({ rows: [] });
    const admin = await request(app)
      .get('/api/facturas?piso=2B')
      .set('Authorization', `Bearer ${userToken('admin', '1A')}`);
    expect(admin.status).toBe(200);
    expect(mockQuery.mock.calls[1][1]).toEqual(['2B']);

    mockQuery.mockResolvedValueOnce({ rows: [] });
    const directiva = await request(app)
      .get('/api/facturas?piso=3C')
      .set('Authorization', `Bearer ${userToken('directiva', '1A')}`);
    expect(directiva.status).toBe(200);
    expect(mockQuery.mock.calls[2][1]).toEqual(['3C']);
  });

  it('serializa fechas de periodo igual que legacy en invierno y verano (Madrid)', async () => {
    const app = createApp();
    const inviernoInicio = new Date('2025-12-31T23:00:00.000Z');
    const inviernoFin = new Date('2026-01-31T23:00:00.000Z');
    const veranoInicio = new Date('2026-03-31T22:00:00.000Z');
    const veranoFin = new Date('2026-04-30T22:00:00.000Z');
    const filaInvierno = {
      ...facturaApiFixture,
      id_factura: '1A-2025-12',
      periodo: inviernoInicio,
      fecha_factura_inicio: inviernoInicio,
      fecha_factura_fin: inviernoFin,
    };
    const filaVerano = {
      ...facturaApiFixture,
      id_factura: '1A-2026-04',
      periodo: veranoInicio,
      fecha_factura_inicio: veranoInicio,
      fecha_factura_fin: veranoFin,
    };

    config.facturacionFuenteRecibos = 'legacy';
    mockQuery.mockResolvedValueOnce({ rows: [filaInvierno, filaVerano] });
    const legacy = await request(app)
      .get('/api/facturas')
      .set('Authorization', `Bearer ${userToken()}`);
    expect(legacy.status).toBe(200);
    expect(legacy.body[0].fecha_factura_inicio).toBe('2025-12-31T23:00:00.000Z');
    expect(legacy.body[0].fecha_factura_fin).toBe('2026-01-31T23:00:00.000Z');
    expect(legacy.body[1].fecha_factura_inicio).toBe('2026-03-31T22:00:00.000Z');
    expect(legacy.body[1].fecha_factura_fin).toBe('2026-04-30T22:00:00.000Z');

    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({ rows: [filaInvierno, filaVerano] });
    const nueva = await request(app)
      .get('/api/facturas')
      .set('Authorization', `Bearer ${userToken()}`);
    expect(nueva.status).toBe(200);

    expect(nueva.body).toEqual(legacy.body);
    expect(nueva.body[0].periodo).toBe('2025-12-31T23:00:00.000Z');
    expect(nueva.body[0].fecha_factura_inicio).toBe('2025-12-31T23:00:00.000Z');
    expect(nueva.body[0].fecha_factura_fin).toBe('2026-01-31T23:00:00.000Z');
    expect(nueva.body[1].periodo).toBe('2026-03-31T22:00:00.000Z');
    expect(nueva.body[1].fecha_factura_inicio).toBe('2026-03-31T22:00:00.000Z');
    expect(nueva.body[1].fecha_factura_fin).toBe('2026-04-30T22:00:00.000Z');

    const sql = String(mockQuery.mock.calls[1][0]);
    expect(sql).toContain("AT TIME ZONE 'Europe/Madrid'");
    expect(sql).toContain('p.fecha_inicio::timestamp');
    expect(sql).toContain('p.fecha_fin::timestamp');
  });

  it('mantiene la consulta legacy intacta cuando la fuente es legacy', async () => {
    const app = createApp();
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/facturas')
      .set('Authorization', `Bearer ${userToken()}`);

    expect(res.status).toBe(200);
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM facturas f');
    expect(sql).toContain('f.importe_vivienda_total AS importe_total');
    expect(sql).toContain('WHERE f.piso = $1');
    expect(sql).not.toContain('facturacion_recibos');
    expect(mockQuery.mock.calls[0][1]).toEqual(['1A']);
  });
});

describe('Descarga de facturas (legacy vs nueva)', () => {
  it('en modo nueva devuelve 404 si el piso es ajeno', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({
      rows: [{ piso: '2A', drive_file_id: 'drive-123' }],
    });
    const res = await request(createApp())
      .get('/api/facturas/2A-2026-01/descargar')
      .set('Authorization', `Bearer ${userToken('usuario', '1A')}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Factura no encontrada');
  });

  it('en modo nueva devuelve 404 si la factura no tiene PDF', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({
      rows: [{ piso: '1A', drive_file_id: null }],
    });
    const res = await request(createApp())
      .get('/api/facturas/1A-2026-01/descargar')
      .set('Authorization', `Bearer ${userToken('usuario', '1A')}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Esta factura no tiene archivo adjunto');
  });

  it('en modo nueva permite descargar la factura del propio piso', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({
      rows: [{ piso: '1A', drive_file_id: 'drive-123' }],
    });
    mockGetPDFStream.mockResolvedValueOnce(Readable.from(['fake-pdf-content']));
    const res = await request(createApp())
      .get('/api/facturas/1A-2026-01/descargar')
      .set('Authorization', `Bearer ${userToken('usuario', '1A')}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(mockGetPDFStream).toHaveBeenCalledWith('drive-123');
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM facturacion_recibos');
    expect(sql).toContain('JOIN facturacion_periodos');
    expect(sql).toContain("p.estado = 'emitido'");
  });

  it('en modo nueva permite a admin descargar con ?piso de otro piso', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({
      rows: [{ piso: '2B', drive_file_id: 'drive-456' }],
    });
    mockGetPDFStream.mockResolvedValueOnce(Readable.from(['fake-pdf-content']));
    const res = await request(createApp())
      .get('/api/facturas/2B-2026-01/descargar?piso=2B')
      .set('Authorization', `Bearer ${userToken('admin', '1A')}`);
    expect(res.status).toBe(200);
    expect(mockGetPDFStream).toHaveBeenCalledWith('drive-456');
  });

  it('mantiene la descarga legacy intacta', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ piso: '1A', drive_file_id: 'drive-legacy' }],
    });
    mockGetPDFStream.mockResolvedValueOnce(Readable.from(['fake-pdf-content']));
    const res = await request(createApp())
      .get('/api/facturas/1A-2026-01/descargar')
      .set('Authorization', `Bearer ${userToken('usuario', '1A')}`);
    expect(res.status).toBe(200);
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM facturas');
    expect(sql).not.toContain('facturacion_recibos');
    expect(mockGetPDFStream).toHaveBeenCalledWith('drive-legacy');
  });

  it('la descarga admin en modo nueva lee de facturacion_recibos', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({
      rows: [{ piso: '2A', drive_file_id: 'drive-admin' }],
    });
    mockGetPDFStream.mockResolvedValueOnce(Readable.from(['fake-pdf-content']));
    const res = await request(createApp())
      .get('/api/admin/aerotermia/facturas/FAC-001/descargar')
      .set('Authorization', `Bearer ${userToken('admin', '1A')}`);
    expect(res.status).toBe(200);
    expect(mockGetPDFStream).toHaveBeenCalledWith('drive-admin');
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM facturacion_recibos');
    expect(sql).toContain('JOIN facturacion_periodos');
    expect(sql).toContain("p.estado = 'emitido'");
  });
});

describe('Endpoints admin en modo nueva', () => {
  const facturaAdminFixture = { ...facturaApiFixture, piso: '1A' };

  it('GET /api/admin/aerotermia/facturas lista recibos nuevos con contrato legacy', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({ rows: [{ ...facturaAdminFixture }] });
    const res = await request(createApp())
      .get('/api/admin/aerotermia/facturas')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([facturaAdminFixture]);
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM facturacion_recibos');
    expect(sql).toContain('facturacion_periodos');
    expect(sql).toContain("p.estado = 'emitido'");
    expect(sql).toContain('tiene_pdf');
    expect(sql).toContain("AT TIME ZONE 'Europe/Madrid'");
  });

  it('GET /api/admin/aerotermia/facturas/:id devuelve el detalle por piso', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    const detalle = {
      piso: '1A',
      periodo: '2026-01-01',
      kwh_calor: 100.5,
      kwh_frio: 30.25,
      kwh_acs: 46.5,
      m3_acs: 1.0,
      importe_total: 80.5,
      importe_calor: 40.25,
      importe_frio: 12.1,
      importe_variable_acs: 18.65,
      importe_acs: 18.65,
      fecha_factura_inicio: '2026-01-01',
      fecha_factura_fin: '2026-01-31',
    };
    mockQuery.mockResolvedValueOnce({ rows: [{ ...detalle }] });
    const res = await request(createApp())
      .get('/api/admin/aerotermia/facturas/FAC-001')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([detalle]);
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM facturacion_recibos');
    expect(sql).toContain('r.id_factura = $1');
    expect(sql).toContain("p.estado = 'emitido'");
    expect(sql).toContain("AT TIME ZONE 'Europe/Madrid'");
    expect(sql).toContain('p.fecha_inicio::timestamp');
    expect(sql).toContain('p.fecha_fin::timestamp');
  });

  it('GET /api/admin/vecinos/:piso/facturas en modo nueva mantiene exactamente el contrato legacy', async () => {
    const app = createApp();
    const { tiene_pdf: _tienePdf, ...fixtureVecino } = facturaApiFixture;

    config.facturacionFuenteRecibos = 'legacy';
    mockQuery.mockResolvedValueOnce({ rows: [{ ...fixtureVecino }] });
    const legacy = await request(app)
      .get('/api/admin/vecinos/1A/facturas')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(legacy.status).toBe(200);

    config.facturacionFuenteRecibos = 'nueva';
    mockQuery.mockResolvedValueOnce({
      rows: [{ ...fixtureVecino, piso: '1A' }],
    });
    const nueva = await request(app)
      .get('/api/admin/vecinos/1A/facturas')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(nueva.status).toBe(200);

    expect(nueva.body).toEqual(legacy.body);
    expect(Object.keys(nueva.body[0]).sort()).toEqual(
      Object.keys(legacy.body[0]).sort(),
    );
    expect(tiposDeFila(nueva.body[0])).toEqual(tiposDeFila(legacy.body[0]));
    expect(nueva.body[0]).not.toHaveProperty('tiene_pdf');
    expect(nueva.body[0]).not.toHaveProperty('piso');
    const sql = String(mockQuery.mock.calls[1][0]);
    const selectClause = sql.split('FROM facturacion_recibos')[0];
    expect(sql).toContain('FROM facturacion_recibos');
    expect(sql).toContain('r.piso = $1');
    expect(sql).toContain("p.estado = 'emitido'");
    expect(sql).toContain("AT TIME ZONE 'Europe/Madrid'");
    expect(selectClause).not.toContain('r.piso');
    expect(mockQuery.mock.calls[1][1]).toEqual(['1A']);
  });

  it('la consulta legacy de admin/vecinos/:piso/facturas sigue intacta', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(createApp())
      .get('/api/admin/vecinos/1A/facturas')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(res.status).toBe(200);
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM facturas f');
    expect(sql).toContain('f.fecha_factura_inicio AS periodo');
    expect(sql).not.toContain('facturacion_recibos');
  });
});

describe('GET /api/admin/aerotermia/cop', () => {
  it('en modo nueva usa facturacion_periodos y facturas_suministro.consumo', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    const fila = {
      id: 'FAC-E-1',
      startdate: '2026-01-01',
      enddate: '2026-01-31',
      amount: 100.5,
      kwh_electricos: 500.5,
      kwh_termicos: 1500.25,
      cop: 3,
    };
    mockQuery.mockResolvedValueOnce({ rows: [{ ...fila }] });
    const res = await request(createApp())
      .get('/api/admin/aerotermia/cop')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([fila]);
    expect(typeof res.body[0].kwh_electricos).toBe('number');
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('facturacion_periodos');
    expect(sql).toContain("p.estado = 'emitido'");
    expect(sql).toContain('facturas_suministro');
    expect(sql).toContain("unidad_consumo = 'kWh'");
    expect(sql).toContain("estado = 'procesada'");
    expect(sql).toContain('numero_factura_electrica');
    expect(sql).toContain('NULLIF');
  });

  it('en modo nueva conserva null en consumo/COP ausentes', async () => {
    config.facturacionFuenteRecibos = 'nueva';
    const fila = {
      id: 'FAC-E-2',
      startdate: '2026-02-01',
      enddate: '2026-02-28',
      amount: 90,
      kwh_electricos: null,
      kwh_termicos: 1200,
      cop: null,
    };
    mockQuery.mockResolvedValueOnce({ rows: [{ ...fila }] });
    const res = await request(createApp())
      .get('/api/admin/aerotermia/cop')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([fila]);
    expect(res.body[0].kwh_electricos).toBeNull();
    expect(res.body[0].cop).toBeNull();
  });

  it('mantiene la consulta legacy del COP intacta', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(createApp())
      .get('/api/admin/aerotermia/cop')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(res.status).toBe(200);
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM facturaelectrica fe');
    expect(sql).toContain('LEFT JOIN facturas f');
    expect(sql).not.toContain('facturacion_periodos');
    expect(sql).not.toContain('facturas_suministro');
  });
});
