import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import adminFacturacionRoutes from '../routes/adminFacturacion';
import { signToken } from '../lib/jwt';

const scheduler = vi.hoisted(() => ({
  tarea: {
    nombre: 'facturacion-aerotermia',
    expresion: '0 8 * * *',
    handler: async () => {},
  },
  tareas: [] as Array<{
    nombre: string;
    expresion: string;
    handler: () => Promise<void>;
  }>,
  ejecutar: vi.fn(),
}));
vi.mock('../lib/scheduler', () => ({
  planificador: {
    tareas: () => scheduler.tareas,
    ejecutar: scheduler.ejecutar,
    estado: () => [],
  },
}));
vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
vi.mock('../lib/facturacion/repositorio', () => ({
  cargarConfiguracionFacturacion: vi.fn(),
  guardarConfiguracionFacturacion: vi.fn(),
  listarEstadoFacturacion: vi.fn(),
  obtenerDetalleFacturacion: vi.fn(),
  obtenerResumenFacturacion: vi.fn(),
  listarIncidenciasFacturacion: vi.fn(),
  reintentarEnviosPeriodo: vi.fn(),
  solicitarReemisionPeriodo: vi.fn(),
}));
vi.mock('../lib/auditoria', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auditoria')>();
  return { ...actual, registrarAuditoria: vi.fn() };
});
vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { query } from '../db';
import { registrarAuditoria } from '../lib/auditoria';
import { logger } from '../lib/logger';
import { facturacionConfigTotal } from '../lib/metrics';
import {
  cargarConfiguracionFacturacion,
  guardarConfiguracionFacturacion,
  listarEstadoFacturacion,
  obtenerDetalleFacturacion,
  obtenerResumenFacturacion,
  reintentarEnviosPeriodo,
  solicitarReemisionPeriodo,
} from '../lib/facturacion/repositorio';
import type { ParametrosFacturacion } from '../lib/facturacion/tipos';

const mockQuery = query as ReturnType<typeof vi.fn>;
const registrarAuditoriaMock = registrarAuditoria as ReturnType<typeof vi.fn>;
const cargarConfigMock = cargarConfiguracionFacturacion as ReturnType<typeof vi.fn>;
const guardarConfigMock = guardarConfiguracionFacturacion as ReturnType<typeof vi.fn>;
const listarEstadoMock = listarEstadoFacturacion as ReturnType<typeof vi.fn>;
const obtenerDetalleMock = obtenerDetalleFacturacion as ReturnType<typeof vi.fn>;
const obtenerResumenMock = obtenerResumenFacturacion as ReturnType<typeof vi.fn>;
const reintentarEnviosMock = reintentarEnviosPeriodo as ReturnType<typeof vi.fn>;
const solicitarReemisionMock = solicitarReemisionPeriodo as ReturnType<typeof vi.fn>;
const loggerMock = logger as unknown as {
  info: ReturnType<typeof vi.fn>;
  warn: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
};

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/api', adminFacturacionRoutes);
  return a;
};

const tokenAdmin = signToken({ userId: 1, vecinoPiso: '1A', email: 'admin@elite.com', role: 'admin' });
const tokenDirectiva = signToken({ userId: 3, vecinoPiso: '3A', email: 'directiva@elite.com', role: 'directiva' });
const tokenUsuario = signToken({ userId: 2, vecinoPiso: '2A', email: 'usuario@elite.com', role: 'usuario' });

const CONFIG: ParametrosFacturacion = {
  lineaSuministroId: 1,
  porcentajeFijo: 0.3,
  porcentajeVariable: 0.7,
  kwhM3Acs: 46.5,
  importeM3Acs: 2,
  desplazamientoDiasPeriodo: 1,
  maxDesfaseLecturaMinutos: 720,
  maxIntentosEmail: 3,
  envioEmailActivo: false,
};

const LINEA_ELECTRICIDAD = {
  id: 1,
  tipo: 'electricidad',
  referencia: '898418392',
  nombre: 'Aerotermia',
  carpeta_drive: 'drive-folder',
  color: '#112233',
  activa: true,
};

const UUID_VALIDO = '11111111-2222-4333-8444-555555555555';

function filaPeriodo(over: Record<string, unknown> = {}) {
  return {
    facturaSuministroId: 'factura-1',
    numeroFactura: 'FV-2026-001',
    periodoInicio: '2026-10-01',
    periodoFin: '2026-10-31',
    importe: 100,
    estado: 'pendiente',
    periodoId: null,
    fechaInicio: null,
    fechaFin: null,
    importeFacturaElectrica: null,
    importeTotalFijo: null,
    importeTotalVariable: null,
    kwhTotalCalor: null,
    kwhTotalFrio: null,
    kwhTotalAcs: null,
    kwhTotalViviendas: null,
    m3TotalAcs: null,
    importeKwh: null,
    numeroRecibos: 0,
    incidenciaCodigo: 'lecturas_incompletas',
    incidenciaDetalle: 'Falta lectura final',
    errorUltimo: null,
    adminEmailEstado: 'no_aplica',
    adminEmailIntentos: 0,
    adminEmailError: null,
    recibosEmailError: 0,
    recibosEmailPendiente: 0,
    reemisionPendiente: false,
    reemisionError: null,
    reemisiones: 0,
    driveFolderId: null,
    driveExcelFileId: null,
    enviadoPorN8n: true,
    ...over,
  };
}

function filaDetalle(over: Record<string, unknown> = {}) {
  return {
    id: UUID_VALIDO,
    facturaSuministroId: 'factura-1',
    numeroFacturaElectrica: 'FV-2026-001',
    periodoImpresoInicio: '2026-10-01',
    periodoImpresoFin: '2026-10-31',
    fechaInicio: '2026-10-02',
    fechaFin: '2026-11-01',
    importeFacturaElectrica: 100,
    importeTotalFijo: 30,
    importeTotalVariable: 70,
    kwhTotalCalor: 100,
    kwhTotalFrio: 10,
    kwhTotalAcs: 46,
    kwhTotalViviendas: 110,
    m3TotalAcs: 1,
    importeKwh: 0.5,
    parametros: CONFIG,
    estado: 'emitido',
    errorUltimo: null,
    adminEmailEstado: 'omitido',
    adminEmailIntentos: 0,
    adminEmailEnviadoAt: null,
    adminEmailError: null,
    reemisionPendiente: false,
    reemisionReenviarEmail: false,
    reemisionMotivo: null,
    reemisionSolicitadaAt: null,
    reemitidoAt: null,
    reemisiones: 0,
    reemisionError: null,
    driveFolderId: 'folder-1',
    driveExcelFileId: 'excel-1',
    calculadoEn: null,
    emitidoEn: null,
    updatedAt: null,
    createdAt: '2026-12-01T00:00:00Z',
    enviadoPorN8n: false,
    recibos: [
      {
        id: 'recibo-1',
        periodoId: UUID_VALIDO,
        idFactura: 'FV-2026-001-1A',
        piso: '1A',
        nombre: 'Vecino Ejemplo',
        email: 'vecino@example.com',
        enviarEmail: true,
        coeficienteVivienda: 0.25,
        porcentajeCoeficienteVivienda: 25,
        deviceIdentifications: ['dev-1'],
        devicePositionIni: '1A',
        devicePositionFin: '1A',
        lecturaInicio: '2026-10-02T00:00:00.000Z',
        lecturaFin: '2026-11-01T00:00:00.000Z',
        kwhCalorInicial: 0,
        kwhCalorFinal: 100,
        kwhFrioInicial: 0,
        kwhFrioFinal: 10,
        m3AcsInicial: 0,
        m3AcsFinal: 1,
        kwhCalor: 100,
        kwhFrio: 10,
        m3Acs: 1,
        kwhAcs: 46,
        importeFijo: 30,
        importeVariableCalor: 30,
        importeVariableFrio: 3,
        importeVariableAcs: 4,
        importeAcs: 2,
        importeTotal: 67,
        driveFileId: 'pdf-1',
        nombreArchivo: 'FV-2026-001-1A.pdf',
        emailEstado: 'omitido',
        emailIntentos: 0,
        emailEnviadoAt: null,
        emailError: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    ...over,
  };
}

async function contadorConfigActualizar(): Promise<number> {
  const { values } = await facturacionConfigTotal.get();
  return values
    .filter((valor) => String(valor.labels.action) === 'actualizar')
    .reduce((suma, valor) => suma + valor.value, 0);
}

function llamadasLogger(): string {
  return JSON.stringify([
    ...loggerMock.info.mock.calls,
    ...loggerMock.warn.mock.calls,
    ...loggerMock.error.mock.calls,
  ]);
}

beforeEach(() => {
  vi.resetAllMocks();
  scheduler.tareas = [scheduler.tarea];
  scheduler.ejecutar.mockResolvedValue(undefined);
  registrarAuditoriaMock.mockResolvedValue(undefined);
  cargarConfigMock.mockResolvedValue({ ...CONFIG });
  guardarConfigMock.mockImplementation(async (valores: ParametrosFacturacion) => valores);
  listarEstadoMock.mockResolvedValue([]);
  obtenerDetalleMock.mockResolvedValue(null);
  reintentarEnviosMock.mockResolvedValue('ok');
  solicitarReemisionMock.mockResolvedValue('ok');
  obtenerResumenMock.mockResolvedValue({
    totalFacturas: 0,
    pendientes: 0,
    bloqueados: 0,
    calculados: 0,
    emitidos: 0,
    errores: 0,
    reemisionesPendientes: 0,
    emailsPendientes: 0,
    emailsError: 0,
    envioEmailActivo: false,
  });
});

describe('GET /api/admin/facturacion/config', () => {
  it('exige token', async () => {
    const res = await request(app()).get('/api/admin/facturacion/config');
    expect(res.status).toBe(401);
  });

  it('rechaza a un usuario normal', async () => {
    const res = await request(app())
      .get('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenUsuario}`);
    expect(res.status).toBe(403);
    expect(cargarConfigMock).not.toHaveBeenCalled();
  });

  it('devuelve la configuración vigente y su línea para directiva', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [LINEA_ELECTRICIDAD] });
    const res = await request(app())
      .get('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenDirectiva}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...CONFIG, linea: LINEA_ELECTRICIDAD });
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('FROM lineas_suministro'),
      [CONFIG.lineaSuministroId],
    );
  });

  it('devuelve linea null si la línea no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app())
      .get('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(res.status).toBe(200);
    expect(res.body.linea).toBeNull();
  });

  it('devuelve 500 controlado si falla la carga', async () => {
    cargarConfigMock.mockRejectedValueOnce(new Error('db down'));
    const res = await request(app())
      .get('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
    expect(loggerMock.error).toHaveBeenCalled();
  });
});

describe('PUT /api/admin/facturacion/config', () => {
  it('rechaza a directiva y a usuario en la escritura sin tocar la base', async () => {
    const resDirectiva = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenDirectiva}`)
      .send(CONFIG);
    expect(resDirectiva.status).toBe(403);

    const resUsuario = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenUsuario}`)
      .send(CONFIG);
    expect(resUsuario.status).toBe(403);

    expect(mockQuery).not.toHaveBeenCalled();
    expect(guardarConfigMock).not.toHaveBeenCalled();
  });

  it('permite activar envioEmailActivo y audita el cambio', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [LINEA_ELECTRICIDAD] });
    const actualizada = { ...CONFIG, envioEmailActivo: true };
    guardarConfigMock.mockResolvedValueOnce(actualizada);
    const antes = await contadorConfigActualizar();

    const res = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send(actualizada);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(actualizada);
    expect(guardarConfigMock).toHaveBeenCalledWith(actualizada, 1);
    expect(registrarAuditoriaMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'facturacion.config',
        entityType: 'facturacion',
        entityId: 1,
        details: {
          before: { envioEmailActivo: false },
          after: { envioEmailActivo: true },
          changed: ['envioEmailActivo'],
        },
      }),
    );
    expect(await contadorConfigActualizar()).toBe(antes + 1);
  });

  it('permite desactivar envioEmailActivo y audita el cambio', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [LINEA_ELECTRICIDAD] });
    cargarConfigMock.mockResolvedValueOnce({ ...CONFIG, envioEmailActivo: true });
    const actualizada = { ...CONFIG, envioEmailActivo: false };
    guardarConfigMock.mockResolvedValueOnce(actualizada);

    const res = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send(actualizada);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(actualizada);
    expect(registrarAuditoriaMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'facturacion.config',
        details: {
          before: { envioEmailActivo: true },
          after: { envioEmailActivo: false },
          changed: ['envioEmailActivo'],
        },
      }),
    );
  });

  it('valida los parámetros con validarParametrosFacturacion', async () => {
    const res = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ ...CONFIG, porcentajeFijo: 0.5, porcentajeVariable: 0.6 });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('sumar 1');
    expect(mockQuery).not.toHaveBeenCalled();
    expect(guardarConfigMock).not.toHaveBeenCalled();
  });

  it('rechaza una línea inexistente', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send(CONFIG);

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('no existe');
    expect(guardarConfigMock).not.toHaveBeenCalled();
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
  });

  it('rechaza una línea que no es de electricidad', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ...LINEA_ELECTRICIDAD, tipo: 'internet' }] });
    const res = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send(CONFIG);

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('electricidad');
    expect(guardarConfigMock).not.toHaveBeenCalled();
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
  });

  it('guarda, audita con before/after, incrementa la métrica y registra log sin secretos', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [LINEA_ELECTRICIDAD] });
    const actualizada = { ...CONFIG, porcentajeFijo: 0.4, porcentajeVariable: 0.6 };
    guardarConfigMock.mockResolvedValueOnce(actualizada);
    const antesMetrica = await contadorConfigActualizar();

    const res = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ ...actualizada, password: 'super-secreto' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(actualizada);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('FROM lineas_suministro'),
      [CONFIG.lineaSuministroId],
    );
    expect(guardarConfigMock).toHaveBeenCalledWith(actualizada, 1);
    expect(registrarAuditoriaMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'facturacion.config',
        entityType: 'facturacion',
        details: {
          before: { porcentajeFijo: 0.3, porcentajeVariable: 0.7 },
          after: { porcentajeFijo: 0.4, porcentajeVariable: 0.6 },
          changed: ['porcentajeFijo', 'porcentajeVariable'],
        },
      }),
    );
    expect(await contadorConfigActualizar()).toBe(antesMetrica + 1);
    expect(loggerMock.info).toHaveBeenCalled();
    const logs = llamadasLogger();
    expect(logs).not.toContain('admin@elite.com');
    expect(logs).not.toContain('super-secreto');
  });

  it('acepta alias snake_case del formulario y normaliza a camelCase', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [LINEA_ELECTRICIDAD] });
    const res = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        linea_suministro_id: 1,
        porcentaje_fijo: 0.25,
        porcentaje_variable: 0.75,
        kwh_m3_acs: 46.5,
        importe_m3_acs: 2,
        desplazamiento_dias_periodo: 1,
        max_desfase_lectura_minutos: 720,
        max_intentos_email: 3,
        envio_email_activo: false,
      });

    expect(res.status).toBe(200);
    expect(guardarConfigMock).toHaveBeenCalledWith(
      { ...CONFIG, porcentajeFijo: 0.25, porcentajeVariable: 0.75 },
      1,
    );
  });

  it('devuelve 500 controlado si falla el guardado sin incrementar métrica ni auditar', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [LINEA_ELECTRICIDAD] });
    guardarConfigMock.mockRejectedValueOnce(new Error('db down'));
    const antesMetrica = await contadorConfigActualizar();

    const res = await request(app())
      .put('/api/admin/facturacion/config')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ ...CONFIG, importeM3Acs: 3 });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(await contadorConfigActualizar()).toBe(antesMetrica);
    expect(loggerMock.error).toHaveBeenCalled();
    expect(llamadasLogger()).not.toContain('admin@elite.com');
  });
});

describe('GET /api/admin/facturacion/periodos', () => {
  it('exige token y rechaza a un usuario normal', async () => {
    expect((await request(app()).get('/api/admin/facturacion/periodos')).status).toBe(401);
    const res = await request(app())
      .get('/api/admin/facturacion/periodos')
      .set('Authorization', `Bearer ${tokenUsuario}`);
    expect(res.status).toBe(403);
    expect(listarEstadoMock).not.toHaveBeenCalled();
  });

  it('lista periodos con incidencias/pendientes y mapea enviado_por_n8n a snake_case', async () => {
    listarEstadoMock.mockResolvedValueOnce([
      filaPeriodo(),
      filaPeriodo({ facturaSuministroId: 'factura-2', estado: 'emitido', incidenciaCodigo: null, incidenciaDetalle: null, enviadoPorN8n: false }),
    ]);

    const res = await request(app())
      .get('/api/admin/facturacion/periodos')
      .set('Authorization', `Bearer ${tokenDirectiva}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({
      estado: 'pendiente',
      incidenciaCodigo: 'lecturas_incompletas',
      incidenciaDetalle: 'Falta lectura final',
      enviado_por_n8n: true,
    });
    expect(res.body[0]).not.toHaveProperty('enviadoPorN8n');
    expect(res.body[1]).toMatchObject({ estado: 'emitido', enviado_por_n8n: false });
    expect(res.body[1]).not.toHaveProperty('enviadoPorN8n');
    expect(listarEstadoMock).toHaveBeenCalledWith({ estado: undefined, limite: undefined });
  });

  it('pasa los filtros de estado y límite al repositorio', async () => {
    listarEstadoMock.mockResolvedValueOnce([]);
    const res = await request(app())
      .get('/api/admin/facturacion/periodos?estado=error&limite=25')
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(200);
    expect(listarEstadoMock).toHaveBeenCalledWith({ estado: 'error', limite: 25 });
  });

  it('rechaza un estado no permitido', async () => {
    const res = await request(app())
      .get('/api/admin/facturacion/periodos?estado=otro')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(res.status).toBe(400);
    expect(listarEstadoMock).not.toHaveBeenCalled();
  });

  it('rechaza límites no válidos', async () => {
    for (const limite of ['0', '-1', 'abc', '501', '1.5']) {
      const res = await request(app())
        .get(`/api/admin/facturacion/periodos?limite=${limite}`)
        .set('Authorization', `Bearer ${tokenAdmin}`);
      expect(res.status).toBe(400);
    }
    expect(listarEstadoMock).not.toHaveBeenCalled();
  });

  it('devuelve 500 controlado si falla el listado', async () => {
    listarEstadoMock.mockRejectedValueOnce(new Error('db down'));
    const res = await request(app())
      .get('/api/admin/facturacion/periodos')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
    expect(loggerMock.error).toHaveBeenCalled();
  });
});

describe('GET /api/admin/facturacion/periodos/:id', () => {
  it('exige token y rechaza a un usuario normal', async () => {
    expect((await request(app()).get(`/api/admin/facturacion/periodos/${UUID_VALIDO}`)).status).toBe(401);
    const res = await request(app())
      .get(`/api/admin/facturacion/periodos/${UUID_VALIDO}`)
      .set('Authorization', `Bearer ${tokenUsuario}`);
    expect(res.status).toBe(403);
    expect(obtenerDetalleMock).not.toHaveBeenCalled();
  });

  it('devuelve el detalle con recibos y enviado_por_n8n', async () => {
    obtenerDetalleMock.mockResolvedValueOnce(filaDetalle());
    const res = await request(app())
      .get(`/api/admin/facturacion/periodos/${UUID_VALIDO}`)
      .set('Authorization', `Bearer ${tokenDirectiva}`);

    expect(res.status).toBe(200);
    expect(obtenerDetalleMock).toHaveBeenCalledWith(UUID_VALIDO);
    expect(res.body.id).toBe(UUID_VALIDO);
    expect(res.body.enviado_por_n8n).toBe(false);
    expect(res.body).not.toHaveProperty('enviadoPorN8n');
    expect(res.body.recibos).toHaveLength(1);
    expect(res.body.recibos[0]).toMatchObject({ idFactura: 'FV-2026-001-1A', piso: '1A' });
  });

  it('devuelve 404 si el id no es un UUID sin consultar el repositorio', async () => {
    const res = await request(app())
      .get('/api/admin/facturacion/periodos/no-es-uuid')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(res.status).toBe(404);
    expect(obtenerDetalleMock).not.toHaveBeenCalled();
  });

  it('devuelve 404 si el periodo no existe', async () => {
    obtenerDetalleMock.mockResolvedValueOnce(null);
    const res = await request(app())
      .get(`/api/admin/facturacion/periodos/${UUID_VALIDO}`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Periodo no encontrado' });
  });

  it('devuelve 500 controlado si falla el detalle', async () => {
    obtenerDetalleMock.mockRejectedValueOnce(new Error('db down'));
    const res = await request(app())
      .get(`/api/admin/facturacion/periodos/${UUID_VALIDO}`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
    expect(loggerMock.error).toHaveBeenCalled();
  });
});

describe('GET /api/admin/facturacion/resumen', () => {
  it('exige token y rechaza a un usuario normal', async () => {
    expect((await request(app()).get('/api/admin/facturacion/resumen')).status).toBe(401);
    const res = await request(app())
      .get('/api/admin/facturacion/resumen')
      .set('Authorization', `Bearer ${tokenUsuario}`);
    expect(res.status).toBe(403);
    expect(obtenerResumenMock).not.toHaveBeenCalled();
  });

  it('devuelve el resumen para directiva/admin', async () => {
    const resumen = {
      totalFacturas: 12,
      pendientes: 2,
      bloqueados: 1,
      calculados: 3,
      emitidos: 6,
      errores: 1,
      reemisionesPendientes: 0,
      emailsPendientes: 0,
      emailsError: 0,
      envioEmailActivo: false,
    };
    obtenerResumenMock.mockResolvedValueOnce(resumen);
    const res = await request(app())
      .get('/api/admin/facturacion/resumen')
      .set('Authorization', `Bearer ${tokenDirectiva}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(resumen);
  });

  it('devuelve 500 controlado si falla el resumen', async () => {
    obtenerResumenMock.mockRejectedValueOnce(new Error('db down'));
    const res = await request(app())
      .get('/api/admin/facturacion/resumen')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
    expect(loggerMock.error).toHaveBeenCalled();
  });
});

describe('POST /api/admin/facturacion/periodos/:id/reintentar-envios', () => {
  const ruta = `/api/admin/facturacion/periodos/${UUID_VALIDO}/reintentar-envios`;

  it('exige token y rechaza a directiva y usuario', async () => {
    expect((await request(app()).post(ruta)).status).toBe(401);

    const resDirectiva = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenDirectiva}`);
    expect(resDirectiva.status).toBe(403);

    const resUsuario = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenUsuario}`);
    expect(resUsuario.status).toBe(403);

    expect(cargarConfigMock).not.toHaveBeenCalled();
    expect(reintentarEnviosMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 404 si el id no es un UUID sin consultar la base', async () => {
    const res = await request(app())
      .post('/api/admin/facturacion/periodos/no-es-uuid/reintentar-envios')
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Periodo no encontrado' });
    expect(cargarConfigMock).not.toHaveBeenCalled();
    expect(reintentarEnviosMock).not.toHaveBeenCalled();
  });

  it('devuelve 409 claro si el envío de correos está desactivado', async () => {
    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: 'El envío de correos está desactivado en la configuración',
    });
    expect(reintentarEnviosMock).not.toHaveBeenCalled();
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 404 si el periodo no existe', async () => {
    cargarConfigMock.mockResolvedValueOnce({ ...CONFIG, envioEmailActivo: true });
    reintentarEnviosMock.mockResolvedValueOnce('no_encontrado');

    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Periodo no encontrado' });
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 409 si no hay correos pendientes o con error', async () => {
    cargarConfigMock.mockResolvedValueOnce({ ...CONFIG, envioEmailActivo: true });
    reintentarEnviosMock.mockResolvedValueOnce('sin_correos');

    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: 'No hay correos pendientes o con error para reintentar',
    });
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('audita, encola la tarea y responde 202 cuando el reintento es válido', async () => {
    cargarConfigMock.mockResolvedValueOnce({ ...CONFIG, envioEmailActivo: true });

    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      status: 'encolada',
      nombre: 'facturacion-aerotermia',
    });
    expect(res.body.mensaje).toContain('próxima ejecución');
    expect(reintentarEnviosMock).toHaveBeenCalledWith(UUID_VALIDO);
    expect(registrarAuditoriaMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'facturacion.reintentar_envios',
        entityType: 'facturacion',
        entityId: UUID_VALIDO,
      }),
    );
    expect(scheduler.ejecutar).toHaveBeenCalledWith(scheduler.tarea);
    expect(loggerMock.info).toHaveBeenCalled();
  });

  it('responde 202 pendiente de ejecución manual si la tarea no está registrada', async () => {
    scheduler.tareas = [];
    cargarConfigMock.mockResolvedValueOnce({ ...CONFIG, envioEmailActivo: true });

    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      status: 'pendiente',
      nombre: 'facturacion-aerotermia',
    });
    expect(res.body.mensaje).toContain('/admin/estado');
    expect(registrarAuditoriaMock).toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 500 controlado si falla el repositorio', async () => {
    cargarConfigMock.mockResolvedValueOnce({ ...CONFIG, envioEmailActivo: true });
    reintentarEnviosMock.mockRejectedValueOnce(new Error('db down'));

    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
    expect(loggerMock.error).toHaveBeenCalled();
  });
});

describe('POST /api/admin/facturacion/periodos/:id/reemitir', () => {
  const ruta = `/api/admin/facturacion/periodos/${UUID_VALIDO}/reemitir`;

  it('exige token y rechaza a directiva y usuario', async () => {
    expect((await request(app()).post(ruta).send({})).status).toBe(401);

    const resDirectiva = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenDirectiva}`)
      .send({});
    expect(resDirectiva.status).toBe(403);

    const resUsuario = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenUsuario}`)
      .send({});
    expect(resUsuario.status).toBe(403);

    expect(solicitarReemisionMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 404 si el id no es un UUID sin llamar al repositorio', async () => {
    const res = await request(app())
      .post('/api/admin/facturacion/periodos/no-es-uuid/reemitir')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ motivo: 'x' });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Periodo no encontrado' });
    expect(solicitarReemisionMock).not.toHaveBeenCalled();
  });

  it('valida el body: motivo y reenviar_email', async () => {
    const casos: unknown[] = [
      { reenviar_email: 'true' },
      { reenviar_email: 1 },
      { motivo: 123 },
      { motivo: 'x'.repeat(501) },
      ['no-es-objeto'],
    ];

    for (const body of casos) {
      const res = await request(app())
        .post(ruta)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send(body as object);
      expect(res.status).toBe(400);
      expect(typeof res.body.error).toBe('string');
    }
    expect(solicitarReemisionMock).not.toHaveBeenCalled();
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
  });

  it('devuelve 404 si el periodo no existe', async () => {
    solicitarReemisionMock.mockResolvedValueOnce('no_encontrado');
    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({});

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Periodo no encontrado' });
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 409 si el estado no permite reemisión', async () => {
    solicitarReemisionMock.mockResolvedValueOnce('estado_invalido');
    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({});

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/emitido o con error/i);
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 409 si ya hay una reemisión pendiente', async () => {
    solicitarReemisionMock.mockResolvedValueOnce('pendiente');
    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({});

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/reemisión pendiente/i);
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('audita, encola y responde 202 con motivo recortado y reenviar_email', async () => {
    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ motivo: '  Error en el importe  ', reenviar_email: true });

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      status: 'encolada',
      nombre: 'facturacion-aerotermia',
    });
    expect(res.body.mensaje).toContain('próxima ejecución');
    expect(solicitarReemisionMock).toHaveBeenCalledWith(
      UUID_VALIDO,
      'Error en el importe',
      true,
    );
    expect(registrarAuditoriaMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'facturacion.reemitir',
        entityType: 'facturacion',
        entityId: UUID_VALIDO,
        details: { motivo: 'Error en el importe', reenviar_email: true },
      }),
    );
    expect(scheduler.ejecutar).toHaveBeenCalledWith(scheduler.tarea);
    expect(loggerMock.info).toHaveBeenCalled();
  });

  it('aplica valores por defecto y normaliza motivo vacío a null', async () => {
    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ motivo: '   ' });

    expect(res.status).toBe(202);
    expect(solicitarReemisionMock).toHaveBeenCalledWith(UUID_VALIDO, null, false);
    expect(registrarAuditoriaMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'facturacion.reemitir',
        details: { motivo: null, reenviar_email: false },
      }),
    );
  });

  it('responde 202 pendiente de ejecución manual si la tarea no está registrada', async () => {
    scheduler.tareas = [];
    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({});

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      status: 'pendiente',
      nombre: 'facturacion-aerotermia',
    });
    expect(res.body.mensaje).toContain('/admin/estado');
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
  });

  it('devuelve 500 controlado si falla el repositorio', async () => {
    solicitarReemisionMock.mockRejectedValueOnce(new Error('db down'));
    const res = await request(app())
      .post(ruta)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({});

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Error interno del servidor' });
    expect(registrarAuditoriaMock).not.toHaveBeenCalled();
    expect(scheduler.ejecutar).not.toHaveBeenCalled();
    expect(loggerMock.error).toHaveBeenCalled();
  });
});
