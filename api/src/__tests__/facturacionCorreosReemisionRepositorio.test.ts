import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db', () => ({
  query: vi.fn(),
  pool: { connect: vi.fn() },
}));

import { query, pool } from '../db';
import {
  actualizarEmailAdminPeriodo,
  actualizarEmailRecibo,
  guardarReemisionPeriodo,
  listarPeriodosConCorreosPendientes,
  listarPeriodosReemisionPendiente,
  marcarReemisionError,
  reintentarEnviosPeriodo,
  solicitarReemisionPeriodo,
} from '../lib/facturacion/repositorio';
import type { ReciboReemitido } from '../lib/facturacion/repositorio/reemision';
import type {
  ParametrosFacturacion,
  PeriodoCalculado,
} from '../lib/facturacion/tipos';

const mockQuery = query as ReturnType<typeof vi.fn>;
const mockConnect = pool.connect as ReturnType<typeof vi.fn>;

const PARAMETROS: ParametrosFacturacion = {
  lineaSuministroId: 7,
  porcentajeFijo: 0.3,
  porcentajeVariable: 0.7,
  kwhM3Acs: 46.5,
  importeM3Acs: 2,
  desplazamientoDiasPeriodo: 1,
  maxDesfaseLecturaMinutos: 720,
  maxIntentosEmail: 3,
  envioEmailActivo: true,
};

const FI = new Date('2026-11-01T00:00:00.000Z');
const FF = new Date('2026-12-01T00:00:00.000Z');

const FILA_PERIODO = {
  id: 'periodo-1',
  factura_suministro_id: 'factura-1',
  numero_factura_electrica: 'F-2026-001',
  periodo_impreso_inicio: '2026-10-31',
  periodo_impreso_fin: '2026-11-30',
  fecha_inicio: '2026-11-01',
  fecha_fin: '2026-12-01',
  importe_factura_electrica: 123.45,
  importe_total_fijo: 37.04,
  importe_total_variable: 86.41,
  kwh_total_calor: 400,
  kwh_total_frio: 100,
  kwh_total_acs: 46,
  kwh_total_viviendas: 546,
  m3_total_acs: 1,
  importe_kwh: 0.123456,
  parametros: PARAMETROS,
  estado: 'emitido',
  error_ultimo: null,
  admin_email_estado: 'enviado',
  admin_email_intentos: 1,
  admin_email_enviado_at: FI,
  admin_email_error: null,
  reemision_pendiente: true,
  reemision_reenviar_email: false,
  reemision_motivo: 'Lectura corregida',
  reemision_solicitada_at: FI,
  reemitido_at: null,
  reemisiones: 0,
  reemision_error: null,
  drive_folder_id: 'carpeta-1',
  drive_excel_file_id: 'excel-1',
  calculado_en: FI,
  emitido_en: FI,
  updated_at: FI,
  created_at: FI,
};

const RECIBO_1A: ReciboReemitido = {
  idFactura: 'F-2026-001-1A',
  piso: '1A',
  nombre: 'Vecino Ejemplo',
  email: 'vecino@example.com',
  enviarEmail: true,
  coeficienteVivienda: 0.25,
  porcentajeCoeficienteVivienda: 25,
  deviceIdentifications: ['dev-1'],
  devicePositionIni: '1A',
  devicePositionFin: '1A',
  lecturaInicio: FI,
  lecturaFin: FF,
  kwhCalorInicial: 100,
  kwhCalorFinal: 200,
  kwhFrioInicial: 10,
  kwhFrioFinal: 20,
  m3AcsInicial: 1,
  m3AcsFinal: 2,
  kwhCalor: 100,
  kwhFrio: 10,
  m3Acs: 1,
  kwhAcs: 46,
  importeFijo: 9.26,
  importeVariableCalor: 15.43,
  importeVariableFrio: 1.54,
  importeVariableAcs: 7.1,
  importeAcs: 2,
  importeTotal: 35.33,
  driveFileId: 'pdf-v2-1a',
  nombreArchivo: 'F-2026-001-1A_v2.pdf',
};

const RECIBO_3C: ReciboReemitido = {
  ...RECIBO_1A,
  idFactura: 'F-2026-001-3C',
  piso: '3C',
  nombre: 'Vecino Nuevo',
  email: 'nuevo@example.com',
  enviarEmail: true,
  driveFileId: 'pdf-v2-3c',
  nombreArchivo: 'F-2026-001-3C_v2.pdf',
};

const RECIBO_4D: ReciboReemitido = {
  ...RECIBO_1A,
  idFactura: 'F-2026-001-4D',
  piso: '4D',
  nombre: null,
  email: null,
  enviarEmail: false,
  driveFileId: null,
  nombreArchivo: null,
};

const PERIODO_CALCULADO: PeriodoCalculado = {
  numeroFactura: 'F-2026-001',
  periodoInicio: '2026-10-31',
  periodoFin: '2026-11-30',
  fechaInicio: '2026-11-01',
  fechaFin: '2026-12-01',
  importeFacturaElectrica: 123.45,
  importeTotalFijo: 37.04,
  importeTotalVariable: 86.41,
  importeKwh: 0.123456,
  kwhTotalCalor: 400,
  kwhTotalFrio: 100,
  kwhTotalAcs: 46,
  kwhTotalViviendas: 546,
  m3TotalAcs: 1,
  parametros: PARAMETROS,
  recibos: [RECIBO_1A, RECIBO_3C, RECIBO_4D],
};

type ResultadoQuery = { rows: Array<Record<string, unknown>> };

function crearCliente(
  respuestas: (sql: string) => ResultadoQuery | undefined = () => undefined,
) {
  return {
    query: vi.fn<(sql: string, params?: unknown[]) => Promise<ResultadoQuery>>(
      async (sql) => respuestas(sql) ?? { rows: [] },
    ),
    release: vi.fn(),
  };
}

describe('facturación: correos repositorio', () => {
  beforeEach(() => vi.resetAllMocks());

  it('actualiza el estado de correo de un recibo persistiendo intentos y error', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await actualizarEmailRecibo('recibo-1', 'error', 2, 'SMTP caído');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_recibos');
    expect(sql).toContain('email_estado = $2');
    expect(sql).toContain('email_intentos = $3');
    expect(sql).toContain('email_error = $4');
    expect(sql).toContain("CASE WHEN $2 = 'enviado' THEN NOW() ELSE NULL END");
    expect(sql).toContain('updated_at = NOW()');
    expect(sql).toContain('WHERE id = $1');
    expect(params).toEqual(['recibo-1', 'error', 2, 'SMTP caído']);
  });

  it('actualiza el estado de correo administrativo de un periodo', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await actualizarEmailAdminPeriodo('periodo-1', 'enviado', 1, null);

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_periodos');
    expect(sql).toContain('admin_email_estado = $2');
    expect(sql).toContain('admin_email_intentos = $3');
    expect(sql).toContain('admin_email_error = $4');
    expect(sql).toContain(
      "admin_email_enviado_at = CASE WHEN $2 = 'enviado' THEN NOW() ELSE NULL END",
    );
    expect(sql).toContain('WHERE id = $1');
    expect(params).toEqual(['periodo-1', 'enviado', 1, null]);
  });

  it('lista solo periodos con correos pendientes o con error por debajo del máximo', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [FILA_PERIODO] });

    const periodos = await listarPeriodosConCorreosPendientes(3);

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturacion_periodos p');
    expect(sql).toContain("p.admin_email_estado IN ('pendiente', 'error')");
    expect(sql).toContain('p.admin_email_intentos < $1');
    expect(sql).toContain('FROM facturacion_recibos r');
    expect(sql).toContain("r.email_estado IN ('pendiente', 'error')");
    expect(sql).toContain('r.email_intentos < $1');
    expect(sql).not.toMatch(/'omitido'|'no_aplica'|'enviado'/);
    expect(params).toEqual([3]);
    expect(periodos).toHaveLength(1);
    expect(periodos[0]).toMatchObject({
      id: 'periodo-1',
      adminEmailEstado: 'enviado',
      reemisionPendiente: true,
      reemisionMotivo: 'Lectura corregida',
    });
  });

  it('reintenta envíos del periodo reencolando solo pendiente/error sin tocar omitido/enviado', async () => {
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT id')) return { rows: [{ id: 'periodo-1' }] };
      if (sql.includes('UPDATE facturacion_recibos')) return { rows: [{ id: 'r-1' }] };
      if (sql.includes('UPDATE facturacion_periodos')) return { rows: [] };
      return undefined;
    });
    mockConnect.mockResolvedValueOnce(cliente);

    const resultado = await reintentarEnviosPeriodo('periodo-1');

    expect(resultado).toBe('ok');
    expect(cliente.query.mock.calls[0][0]).toBe('BEGIN');
    const llamadaRecibos = cliente.query.mock.calls.find(([sql]) =>
      sql.includes('UPDATE facturacion_recibos'),
    );
    expect(llamadaRecibos).toBeDefined();
    const [sqlRecibos, paramsRecibos] = llamadaRecibos!;
    expect(sqlRecibos).toContain("SET email_estado = 'pendiente'");
    expect(sqlRecibos).toContain('email_intentos = 0');
    expect(sqlRecibos).toContain('email_error = NULL');
    expect(sqlRecibos).toContain("WHERE periodo_id = $1");
    expect(sqlRecibos).toContain("email_estado IN ('pendiente', 'error')");
    expect(sqlRecibos).not.toContain("'omitido'");
    expect(sqlRecibos).not.toContain("'enviado'");
    expect(paramsRecibos).toEqual(['periodo-1']);
    const llamadaAdmin = cliente.query.mock.calls.find(([sql]) =>
      sql.includes('UPDATE facturacion_periodos'),
    );
    expect(llamadaAdmin).toBeDefined();
    const [sqlAdmin] = llamadaAdmin!;
    expect(sqlAdmin).toContain("SET admin_email_estado = 'pendiente'");
    expect(sqlAdmin).toContain('admin_email_intentos = 0');
    expect(sqlAdmin).toContain('admin_email_error = NULL');
    expect(sqlAdmin).toContain("admin_email_estado IN ('pendiente', 'error')");
    expect(cliente.query.mock.calls.at(-1)?.[0]).toBe('COMMIT');
    expect(cliente.release).toHaveBeenCalledWith();
  });

  it('devuelve sin_correos cuando no hay recibos ni resumen admin reencolables', async () => {
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT id')) return { rows: [{ id: 'periodo-1' }] };
      return undefined;
    });
    mockConnect.mockResolvedValueOnce(cliente);

    expect(await reintentarEnviosPeriodo('periodo-1')).toBe('sin_correos');
    expect(cliente.query.mock.calls.at(-1)?.[0]).toBe('COMMIT');
  });

  it('devuelve no_encontrado si el periodo no existe al reintentar', async () => {
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT id')) return { rows: [] };
      return undefined;
    });
    mockConnect.mockResolvedValueOnce(cliente);

    expect(await reintentarEnviosPeriodo('inexistente')).toBe('no_encontrado');
    expect(
      cliente.query.mock.calls.some(([sql]) => sql.includes('UPDATE facturacion_recibos')),
    ).toBe(false);
    expect(cliente.query.mock.calls.at(-1)?.[0]).toBe('COMMIT');
  });
});

describe('facturación: reemisión repositorio', () => {
  beforeEach(() => vi.resetAllMocks());

  it('solicita reemisión de un periodo emitido con motivo y bandera de reenvío', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'periodo-1' }] });

    const resultado = await solicitarReemisionPeriodo('periodo-1', 'Lectura corregida', true);

    expect(resultado).toBe('ok');
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_periodos');
    expect(sql).toContain('reemision_pendiente = TRUE');
    expect(sql).toContain('reemision_reenviar_email = $3');
    expect(sql).toContain('reemision_motivo = $2');
    expect(sql).toContain('reemision_solicitada_at = NOW()');
    expect(sql).toContain("estado IN ('emitido', 'error')");
    expect(sql).toContain('reemision_pendiente = FALSE');
    expect(sql).toContain('RETURNING id');
    expect(params).toEqual(['periodo-1', 'Lectura corregida', true]);
  });

  it('devuelve no_encontrado si el periodo a reemitir no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    mockQuery.mockResolvedValueOnce({ rows: [] });

    expect(await solicitarReemisionPeriodo('inexistente', null, false)).toBe(
      'no_encontrado',
    );
  });

  it('rechaza reemisión en estado inválido', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    mockQuery.mockResolvedValueOnce({
      rows: [{ estado: 'calculado', reemision_pendiente: false }],
    });

    expect(await solicitarReemisionPeriodo('periodo-1', null, false)).toBe(
      'estado_invalido',
    );
  });

  it('rechaza reemisión si ya hay una pendiente', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    mockQuery.mockResolvedValueOnce({
      rows: [{ estado: 'emitido', reemision_pendiente: true }],
    });

    expect(await solicitarReemisionPeriodo('periodo-1', null, true)).toBe('pendiente');
  });

  it('lista periodos con reemisión pendiente en camelCase', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [FILA_PERIODO] });

    const periodos = await listarPeriodosReemisionPendiente();

    const [sql] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturacion_periodos p');
    expect(sql).toContain('p.reemision_pendiente = TRUE');
    expect(periodos).toEqual([
      expect.objectContaining({
        id: 'periodo-1',
        facturaSuministroId: 'factura-1',
        reemisionPendiente: true,
        reemisionReenviarEmail: false,
        reemisionMotivo: 'Lectura corregida',
        reemisiones: 0,
      }),
    ]);
  });

  it('marca error de reemisión limpiando la bandera de pendiente', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await marcarReemisionError('periodo-1', 'Drive caído');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_periodos');
    expect(sql).toContain('reemision_pendiente = FALSE');
    expect(sql).toContain('reemision_error = $2');
    expect(sql).toContain('updated_at = NOW()');
    expect(params).toEqual(['periodo-1', 'Drive caído']);
  });

  it('actualiza en sitio recibos conservando historial de correo cuando no se reenvía', async () => {
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT estado')) {
        return { rows: [{ estado: 'emitido', reemision_reenviar_email: false }] };
      }
      return undefined;
    });
    mockConnect.mockResolvedValueOnce(cliente);

    await guardarReemisionPeriodo('periodo-1', PERIODO_CALCULADO, [RECIBO_1A, RECIBO_3C, RECIBO_4D], {
      driveFolderId: 'carpeta-1',
      driveExcelFileId: 'excel-v2',
    });

    expect(cliente.query.mock.calls[0][0]).toBe('BEGIN');
    const llamadaSelect = cliente.query.mock.calls.find(([sql]) =>
      sql.includes('reemision_reenviar_email'),
    );
    expect(llamadaSelect?.[0]).toContain('FOR UPDATE');

    const llamadaPeriodo = cliente.query.mock.calls.find(([sql]) =>
      sql.includes('UPDATE facturacion_periodos'),
    );
    expect(llamadaPeriodo).toBeDefined();
    const [sqlPeriodo, paramsPeriodoRaw] = llamadaPeriodo!;
    const paramsPeriodo = paramsPeriodoRaw as unknown[];
    expect(sqlPeriodo).toContain('estado = \'emitido\'');
    expect(sqlPeriodo).toContain('error_ultimo = NULL');
    expect(sqlPeriodo).toContain('reemitido_at = NOW()');
    expect(sqlPeriodo).toContain('reemisiones = reemisiones + 1');
    expect(sqlPeriodo).toContain('reemision_pendiente = FALSE');
    expect(sqlPeriodo).toContain('reemision_error = NULL');
    expect(sqlPeriodo).toContain('drive_folder_id = COALESCE($17, drive_folder_id)');
    expect(sqlPeriodo).toContain('drive_excel_file_id = COALESCE($18, drive_excel_file_id)');
    expect(sqlPeriodo).toContain('parametros = $16::jsonb');
    expect(paramsPeriodo[0]).toBe('periodo-1');
    expect(paramsPeriodo[1]).toBe('F-2026-001');
    expect(paramsPeriodo[9]).toBe(400);
    expect(paramsPeriodo[15]).toBe(JSON.stringify(PARAMETROS));
    expect(paramsPeriodo[16]).toBe('carpeta-1');
    expect(paramsPeriodo[17]).toBe('excel-v2');
    expect(paramsPeriodo[18]).toBe(false);

    const llamadaDelete = cliente.query.mock.calls.find(([sql]) =>
      sql.startsWith('DELETE FROM facturacion_recibos'),
    );
    expect(llamadaDelete).toBeDefined();
    expect(llamadaDelete![0]).toContain('NOT (piso = ANY($2::text[]))');
    expect(llamadaDelete![1]).toEqual(['periodo-1', ['1A', '3C', '4D']]);

    const llamadasInsert = cliente.query.mock.calls.filter(([sql]) =>
      sql.includes('INSERT INTO facturacion_recibos'),
    );
    expect(llamadasInsert).toHaveLength(3);
    for (const [sql] of llamadasInsert) {
      expect(sql).toContain('ON CONFLICT (periodo_id, piso) DO UPDATE');
      const columnas = sql
        .slice(sql.indexOf('(') + 1, sql.indexOf(')'))
        .split(',')
        .map((columna) => columna.trim());
      const valores = sql
        .slice(sql.indexOf('VALUES') + 'VALUES'.length, sql.indexOf('ON CONFLICT'))
        .trim()
        .replace(/^\(/, '')
        .replace(/\)$/, '')
        .split(',')
        .map((valor) => valor.trim());
      expect(columnas).toHaveLength(32);
      expect(valores).toHaveLength(columnas.length);
      expect(valores.at(-1)).toBe('$32');
      const parteUpdate = sql.split('ON CONFLICT')[1];
      expect(parteUpdate).not.toContain('email_estado =');
      expect(parteUpdate).not.toContain('email_intentos =');
      expect(parteUpdate).not.toContain('email_enviado_at =');
      expect(parteUpdate).not.toContain('email_error =');
      expect(parteUpdate).toContain(
        'drive_file_id = COALESCE(EXCLUDED.drive_file_id, facturacion_recibos.drive_file_id)',
      );
    }
    const params1A = llamadasInsert.find(([, params]) => params?.[2] === '1A')![1] as unknown[];
    expect(params1A[4]).toBe('vecino@example.com');
    expect(params1A[31]).toBe('pendiente');
    const params4D = llamadasInsert.find(([, params]) => params?.[2] === '4D')![1] as unknown[];
    expect(params4D[31]).toBe('no_aplica');
    expect(cliente.query.mock.calls.at(-1)?.[0]).toBe('COMMIT');
    expect(cliente.release).toHaveBeenCalledWith();
  });

  it('reencola elegibles y conserva no elegibles cuando se reenvían correos', async () => {
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT estado')) {
        return { rows: [{ estado: 'error', reemision_reenviar_email: true }] };
      }
      return undefined;
    });
    mockConnect.mockResolvedValueOnce(cliente);

    await guardarReemisionPeriodo('periodo-1', PERIODO_CALCULADO, [RECIBO_1A, RECIBO_4D]);

    const llamadaPeriodo = cliente.query.mock.calls.find(([sql]) =>
      sql.includes('UPDATE facturacion_periodos'),
    );
    const [sqlPeriodo, paramsPeriodoRaw] = llamadaPeriodo!;
    const paramsPeriodo = paramsPeriodoRaw as unknown[];
    expect(paramsPeriodo[18]).toBe(true);
    expect(sqlPeriodo).toContain('admin_email_estado = CASE WHEN $19::boolean');
    expect(sqlPeriodo).toContain("THEN 'pendiente'");
    expect(sqlPeriodo).toContain('admin_email_intentos = CASE WHEN $19::boolean');
    expect(sqlPeriodo).toContain('admin_email_error = CASE WHEN $19::boolean');

    const llamadasInsert = cliente.query.mock.calls.filter(([sql]) =>
      sql.includes('INSERT INTO facturacion_recibos'),
    );
    expect(llamadasInsert).toHaveLength(2);
    for (const [sql] of llamadasInsert) {
      const parteUpdate = sql.split('ON CONFLICT')[1];
      expect(parteUpdate).toContain(
        "email_estado = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN 'pendiente' ELSE facturacion_recibos.email_estado END",
      );
      expect(parteUpdate).toContain(
        'email_intentos = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN 0 ELSE facturacion_recibos.email_intentos END',
      );
      expect(parteUpdate).toContain(
        'email_enviado_at = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN NULL ELSE facturacion_recibos.email_enviado_at END',
      );
      expect(parteUpdate).toContain(
        'email_error = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN NULL ELSE facturacion_recibos.email_error END',
      );
    }
    const params4D = llamadasInsert.find(([, params]) => params?.[2] === '4D')![1] as unknown[];
    expect(params4D[31]).toBe('no_aplica');
  });

  it('reemite desde error fijando emitido_en si estaba nulo', async () => {
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT estado')) {
        return {
          rows: [{ estado: 'error', emitido_en: null, reemision_reenviar_email: false }],
        };
      }
      return undefined;
    });
    mockConnect.mockResolvedValueOnce(cliente);

    await guardarReemisionPeriodo('periodo-1', PERIODO_CALCULADO, [RECIBO_1A]);

    const llamadaPeriodo = cliente.query.mock.calls.find(([sql]) =>
      sql.includes('UPDATE facturacion_periodos'),
    );
    expect(llamadaPeriodo).toBeDefined();
    const [sqlPeriodo] = llamadaPeriodo!;
    expect(sqlPeriodo).toContain("estado = 'emitido'");
    expect(sqlPeriodo).toContain('emitido_en = COALESCE(emitido_en, NOW())');
    expect(sqlPeriodo).toContain('reemitido_at = NOW()');
    expect(sqlPeriodo).toContain('reemision_pendiente = FALSE');
  });

  it('con envío inactivo deja los recibos nuevos y existentes omitidos o no_aplica, sin pendientes', async () => {
    const parametrosInactivos: ParametrosFacturacion = {
      ...PARAMETROS,
      envioEmailActivo: false,
    };
    const periodoInactivo: PeriodoCalculado = {
      ...PERIODO_CALCULADO,
      parametros: parametrosInactivos,
    };
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT estado')) {
        return { rows: [{ estado: 'emitido', reemision_reenviar_email: false }] };
      }
      return undefined;
    });
    mockConnect.mockResolvedValueOnce(cliente);

    await guardarReemisionPeriodo('periodo-1', periodoInactivo, [
      RECIBO_1A,
      RECIBO_3C,
      RECIBO_4D,
    ]);

    const llamadasInsert = cliente.query.mock.calls.filter(([sql]) =>
      sql.includes('INSERT INTO facturacion_recibos'),
    );
    expect(llamadasInsert).toHaveLength(3);
    for (const [sql] of llamadasInsert) {
      const parteUpdate = sql.split('ON CONFLICT')[1];
      expect(parteUpdate).toContain(
        "email_estado = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN 'omitido' ELSE 'no_aplica' END",
      );
      expect(parteUpdate).toContain('email_intentos = 0');
      expect(parteUpdate).toContain('email_enviado_at = NULL');
      expect(parteUpdate).toContain('email_error = NULL');
      expect(parteUpdate).not.toContain("THEN 'pendiente'");
    }

    const recibosPorPiso = new Map<string, unknown[]>();
    for (const [, params] of llamadasInsert) {
      recibosPorPiso.set(params?.[2] as string, params as unknown[]);
    }
    expect(recibosPorPiso.get('1A')?.[31]).toBe('omitido');
    expect(recibosPorPiso.get('3C')?.[31]).toBe('omitido');
    expect(recibosPorPiso.get('4D')?.[31]).toBe('no_aplica');

    const recibosSimulados = [...recibosPorPiso.values()].map((params) => ({
      piso: params[2] as string,
      emailEstado: params[31] as string,
      emailIntentos: 0,
    }));
    mockQuery.mockImplementationOnce(async (sql: string, params?: unknown[]) => {
      expect(sql).toContain("r.email_estado IN ('pendiente', 'error')");
      const maxIntentos = Number(params?.[0]);
      const hayPendientes = recibosSimulados.some(
        (recibo) =>
          (recibo.emailEstado === 'pendiente' || recibo.emailEstado === 'error') &&
          recibo.emailIntentos < maxIntentos,
      );
      return { rows: hayPendientes ? [FILA_PERIODO] : [] };
    });
    expect(await listarPeriodosConCorreosPendientes(PARAMETROS.maxIntentosEmail)).toEqual(
      [],
    );
  });

  it('hace rollback y rethrown si falla la transacción de reemisión', async () => {
    const errorTransaccion = new Error('fallo al insertar recibo');
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT estado')) {
        return { rows: [{ estado: 'emitido', reemision_reenviar_email: false }] };
      }
      return undefined;
    });
    const queryOriginal = cliente.query.getMockImplementation();
    cliente.query.mockImplementation(async (sql, params) => {
      if (sql.includes('INSERT INTO facturacion_recibos')) throw errorTransaccion;
      return queryOriginal ? queryOriginal(sql, params) : { rows: [] };
    });
    mockConnect.mockResolvedValueOnce(cliente);

    await expect(
      guardarReemisionPeriodo('periodo-1', PERIODO_CALCULADO, [RECIBO_1A]),
    ).rejects.toThrow('fallo al insertar recibo');

    const sqls = cliente.query.mock.calls.map(([sql]) => sql);
    expect(sqls).toContain('ROLLBACK');
    expect(sqls.at(-1)).toBe('ROLLBACK');
    expect(cliente.release).toHaveBeenCalledWith();
  });

  it('libera la conexión con error si falla también el rollback', async () => {
    const errorTransaccion = new Error('fallo al insertar recibo');
    const errorRollback = new Error('fallo rollback');
    const cliente = crearCliente((sql) => {
      if (sql.startsWith('SELECT estado')) {
        return { rows: [{ estado: 'emitido', reemision_reenviar_email: false }] };
      }
      return undefined;
    });
    const queryOriginal = cliente.query.getMockImplementation();
    cliente.query.mockImplementation(async (sql, params) => {
      if (sql.includes('INSERT INTO facturacion_recibos')) throw errorTransaccion;
      if (sql === 'ROLLBACK') throw errorRollback;
      return queryOriginal ? queryOriginal(sql, params) : { rows: [] };
    });
    mockConnect.mockResolvedValueOnce(cliente);

    await expect(
      guardarReemisionPeriodo('periodo-1', PERIODO_CALCULADO, [RECIBO_1A]),
    ).rejects.toThrow('fallo al insertar recibo');

    expect(cliente.release).toHaveBeenCalledWith(errorRollback);
  });
});
