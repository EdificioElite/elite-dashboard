import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db', () => ({
  query: vi.fn(),
  pool: { connect: vi.fn() },
}));

import { query, pool } from '../db';
import {
  cargarRecibosPeriodo,
  eliminarIncidencia,
  guardarDrivePeriodo,
  guardarIncidencia,
  guardarPdfRecibo,
  guardarPeriodoCalculado,
  listarEstadoFacturacion,
  listarIncidenciasFacturacion,
  listarPeriodosPendientesEmision,
  marcarCorreosOmitidosPeriodo,
  marcarPeriodoEmitido,
  marcarPeriodoErrorEmision,
  obtenerDetalleFacturacion,
  obtenerPeriodoPorFactura,
  obtenerResumenFacturacion,
} from '../lib/facturacion/repositorio';
import type { PeriodoCalculado, ParametrosFacturacion } from '../lib/facturacion/tipos';

const mockQuery = query as ReturnType<typeof vi.fn>;
const mockConnect = pool.connect as ReturnType<typeof vi.fn>;

const ESCRITURA_SQL = /\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CREATE)\b/i;

const PARAMETROS: ParametrosFacturacion = {
  lineaSuministroId: 7,
  porcentajeFijo: 0.3,
  porcentajeVariable: 0.7,
  kwhM3Acs: 46.5,
  importeM3Acs: 2,
  desplazamientoDiasPeriodo: 1,
  maxDesfaseLecturaMinutos: 720,
  maxIntentosEmail: 3,
  envioEmailActivo: false,
};

const FI = new Date('2026-11-01T00:00:00.000Z');
const FF = new Date('2026-12-01T00:00:00.000Z');

const PERIODO: PeriodoCalculado = {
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
  recibos: [
    {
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
    },
    {
      idFactura: 'F-2026-001-2B',
      piso: '2B',
      nombre: null,
      email: null,
      enviarEmail: false,
      coeficienteVivienda: 0.75,
      porcentajeCoeficienteVivienda: 75,
      deviceIdentifications: ['dev-2'],
      devicePositionIni: '2B',
      devicePositionFin: '2B',
      lecturaInicio: FI,
      lecturaFin: FF,
      kwhCalorInicial: 0,
      kwhCalorFinal: 300,
      kwhFrioInicial: 0,
      kwhFrioFinal: 90,
      m3AcsInicial: 0,
      m3AcsFinal: 0,
      kwhCalor: 300,
      kwhFrio: 90,
      m3Acs: 0,
      kwhAcs: 0,
      importeFijo: 27.78,
      importeVariableCalor: 46.28,
      importeVariableFrio: 15.42,
      importeVariableAcs: 0,
      importeAcs: 0,
      importeTotal: 89.48,
    },
  ],
};

const FILA_CONFIG = {
  linea_suministro_id: 7,
  porcentaje_fijo: 0.3,
  porcentaje_variable: 0.7,
  kwh_m3_acs: 46.5,
  importe_m3_acs: 2,
  desplazamiento_dias_periodo: 1,
  max_desfase_lectura_minutos: 720,
  max_intentos_email: 3,
  envio_email_activo: false,
};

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
  estado: 'calculado',
  error_ultimo: null,
  admin_email_estado: 'no_aplica',
  admin_email_intentos: 0,
  admin_email_enviado_at: null,
  admin_email_error: null,
  reemision_pendiente: false,
  reemision_reenviar_email: false,
  reemision_motivo: null,
  reemision_solicitada_at: null,
  reemitido_at: null,
  reemisiones: 0,
  reemision_error: null,
  drive_folder_id: null,
  drive_excel_file_id: null,
  calculado_en: FI,
  emitido_en: null,
  updated_at: FI,
  created_at: FI,
};

const FILA_RECIBO = {
  id: 'recibo-1',
  periodo_id: 'periodo-1',
  id_factura: 'F-2026-001-1A',
  piso: '1A',
  nombre: 'Vecino Ejemplo',
  email: 'vecino@example.com',
  enviar_email: true,
  coeficiente_vivienda: 0.25,
  porcentaje_coeficiente_vivienda: 25,
  device_identifications: ['dev-1'],
  device_position_ini: '1A',
  device_position_fin: '1A',
  lectura_inicio: FI,
  lectura_fin: FF,
  kwh_calor_inicial: 100,
  kwh_calor_final: 200,
  kwh_frio_inicial: 10,
  kwh_frio_final: 20,
  m3_acs_inicial: 1,
  m3_acs_final: 2,
  kwh_calor: 100,
  kwh_frio: 10,
  m3_acs: 1,
  kwh_acs: 46,
  importe_fijo: 9.26,
  importe_variable_calor: 15.43,
  importe_variable_frio: 1.54,
  importe_variable_acs: 7.1,
  importe_acs: 2,
  importe_total: 35.33,
  drive_file_id: null,
  nombre_archivo: null,
  email_estado: 'no_aplica',
  email_intentos: 0,
  email_enviado_at: null,
  email_error: null,
  created_at: FI,
  updated_at: FI,
};

function crearCliente() {
  return {
    query: vi.fn<
      (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>
    >(async () => ({ rows: [] })),
    release: vi.fn(),
  };
}

describe('facturación: incidencias', () => {
  beforeEach(() => vi.resetAllMocks());

  it('guarda la incidencia como upsert por factura de suministro', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await guardarIncidencia('factura-1', 'lecturas_incompletas', 'Falta lectura final');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('INSERT INTO facturacion_incidencias');
    expect(sql).toContain('ON CONFLICT (factura_suministro_id) DO UPDATE');
    expect(sql).toContain('updated_at = NOW()');
    expect(params).toEqual(['factura-1', 'lecturas_incompletas', 'Falta lectura final']);
  });

  it('elimina la incidencia de una factura', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await eliminarIncidencia('factura-1');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('DELETE FROM facturacion_incidencias');
    expect(sql).toContain('factura_suministro_id = $1');
    expect(params).toEqual(['factura-1']);
  });

  it('lista incidencias con el contexto de la factura en camelCase', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          factura_suministro_id: 'factura-1',
          codigo: 'lecturas_desfasadas',
          detalle: 'Lectura fuera de margen',
          created_at: FI,
          updated_at: FF,
          numero_factura: 'F-2026-001',
          periodo_inicio: '2026-10-31',
          periodo_fin: '2026-11-30',
          importe: 123.45,
        },
      ],
    });

    const incidencias = await listarIncidenciasFacturacion();

    const [sql] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturacion_incidencias');
    expect(sql).toContain('facturas_suministro');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(incidencias).toEqual([
      {
        facturaSuministroId: 'factura-1',
        codigo: 'lecturas_desfasadas',
        detalle: 'Lectura fuera de margen',
        createdAt: FI,
        updatedAt: FF,
        numeroFactura: 'F-2026-001',
        periodoInicio: '2026-10-31',
        periodoFin: '2026-11-30',
        importe: 123.45,
      },
    ]);
  });
});

describe('facturación: guardar periodo calculado', () => {
  beforeEach(() => vi.resetAllMocks());

  it('abre transacción, inserta periodo y recibos, borra incidencia y hace commit', async () => {
    const cliente = crearCliente();
    mockConnect.mockResolvedValueOnce(cliente);
    cliente.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM facturas_suministro')) {
        return { rows: [{ id: 'factura-1' }] };
      }
      if (sql.includes('FROM facturacion_config')) {
        return { rows: [FILA_CONFIG] };
      }
      if (sql.includes('INSERT INTO facturacion_periodos')) {
        return { rows: [{ id: 'periodo-1' }] };
      }
      return { rows: [] };
    });

    const id = await guardarPeriodoCalculado(PERIODO);

    expect(id).toBe('periodo-1');
    expect(cliente.query.mock.calls[0][0]).toBe('BEGIN');
    expect(cliente.query.mock.calls.at(-1)?.[0]).toBe('COMMIT');
    expect(cliente.release).toHaveBeenCalledTimes(1);
    expect(mockQuery).not.toHaveBeenCalled();

    const insercionesRecibo = cliente.query.mock.calls.filter(([sql]) =>
      String(sql).includes('INSERT INTO facturacion_recibos'),
    );
    expect(insercionesRecibo).toHaveLength(2);
    expect(insercionesRecibo[0][1]).toContain('F-2026-001-1A');
    expect(insercionesRecibo[0][1]).toContain('["dev-1"]');
    expect(insercionesRecibo[1][1]).toContain('F-2026-001-2B');

    const borrado = cliente.query.mock.calls.find(([sql]) =>
      String(sql).includes('DELETE FROM facturacion_incidencias'),
    );
    expect(borrado?.[1]).toEqual(['factura-1']);

    const insercionPeriodo = cliente.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO facturacion_periodos'),
    );
    expect(insercionPeriodo?.[0]).toContain(
      'ON CONFLICT (factura_suministro_id) DO NOTHING',
    );
    expect(insercionPeriodo?.[0]).toContain("'calculado'");
    expect(insercionPeriodo?.[1]).toContain('factura-1');
    expect(insercionPeriodo?.[1]).toContain(JSON.stringify(PARAMETROS));
  });

  it('no sobrescribe un periodo existente y devuelve su id', async () => {
    const cliente = crearCliente();
    mockConnect.mockResolvedValueOnce(cliente);
    cliente.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM facturas_suministro')) {
        return { rows: [{ id: 'factura-1' }] };
      }
      if (sql.includes('FROM facturacion_config')) {
        return { rows: [FILA_CONFIG] };
      }
      if (sql.includes('INSERT INTO facturacion_periodos')) {
        return { rows: [] };
      }
      if (sql.includes('SELECT id') && sql.includes('FROM facturacion_periodos')) {
        return { rows: [{ id: 'periodo-existente' }] };
      }
      return { rows: [] };
    });

    const id = await guardarPeriodoCalculado(PERIODO);

    expect(id).toBe('periodo-existente');
    expect(cliente.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO facturacion_recibos'))).toBe(false);
    expect(cliente.query.mock.calls.some(([sql]) => String(sql).includes('UPDATE facturacion_periodos'))).toBe(false);
    expect(cliente.query.mock.calls.at(-1)?.[0]).toBe('COMMIT');
    expect(cliente.release).toHaveBeenCalledTimes(1);
  });

  it('hace rollback y libera la conexión si falla la inserción de recibos', async () => {
    const cliente = crearCliente();
    mockConnect.mockResolvedValueOnce(cliente);
    cliente.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM facturas_suministro')) {
        return { rows: [{ id: 'factura-1' }] };
      }
      if (sql.includes('FROM facturacion_config')) {
        return { rows: [FILA_CONFIG] };
      }
      if (sql.includes('INSERT INTO facturacion_periodos')) {
        return { rows: [{ id: 'periodo-1' }] };
      }
      if (sql.includes('INSERT INTO facturacion_recibos')) {
        throw new Error('conflicto de recibo');
      }
      return { rows: [] };
    });

    await expect(guardarPeriodoCalculado(PERIODO)).rejects.toThrow('conflicto de recibo');

    const sqls = cliente.query.mock.calls.map(([sql]) => String(sql));
    expect(sqls).toContain('BEGIN');
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
    expect(cliente.release).toHaveBeenCalledTimes(1);
  });

  it('hace rollback si no encuentra la factura de suministro', async () => {
    const cliente = crearCliente();
    mockConnect.mockResolvedValueOnce(cliente);
    cliente.query.mockImplementation(async (sql: string) => {
      if (sql === 'BEGIN' || sql === 'ROLLBACK' || sql === 'COMMIT') return { rows: [] };
      return { rows: [] };
    });

    await expect(guardarPeriodoCalculado(PERIODO)).rejects.toThrow(/factura/i);

    const sqls = cliente.query.mock.calls.map(([sql]) => String(sql));
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
    expect(cliente.release).toHaveBeenCalledTimes(1);
    expect(cliente.release).toHaveBeenCalledWith();
  });

  it('libera la conexión con el error de rollback si el ROLLBACK falla', async () => {
    const cliente = crearCliente();
    const errorRollback = new Error('rollback roto');
    mockConnect.mockResolvedValueOnce(cliente);
    cliente.query.mockImplementation(async (sql: string) => {
      if (sql === 'BEGIN') return { rows: [] };
      if (sql === 'ROLLBACK') throw errorRollback;
      return { rows: [] };
    });

    await expect(guardarPeriodoCalculado(PERIODO)).rejects.toThrow(/factura/i);

    expect(cliente.release).toHaveBeenCalledTimes(1);
    expect(cliente.release).toHaveBeenCalledWith(errorRollback);
  });

  it('acota la búsqueda de factura por la línea configurada y el importe', async () => {
    const cliente = crearCliente();
    mockConnect.mockResolvedValueOnce(cliente);
    cliente.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM facturacion_config') && sql.includes('SELECT linea_suministro_id')) {
        return { rows: [FILA_CONFIG] };
      }
      return { rows: [] };
    });

    await expect(guardarPeriodoCalculado(PERIODO)).rejects.toThrow(/factura/i);

    const llamadaFactura = cliente.query.mock.calls.find(([sql]) =>
      String(sql).includes('FROM facturas_suministro fs'),
    );
    expect(llamadaFactura).toBeDefined();
    const [sqlFactura, paramsFactura] = llamadaFactura!;
    expect(sqlFactura).toContain('JOIN facturacion_config c');
    expect(sqlFactura).toContain('fs.linea_id = c.linea_suministro_id');
    expect(sqlFactura).toContain('c.id = 1');
    expect(sqlFactura).toContain('fs.importe = $4');
    expect(paramsFactura).toEqual([
      'F-2026-001',
      '2026-10-31',
      '2026-11-30',
      123.45,
    ]);
  });
});

describe('facturación: lectura de periodos y recibos', () => {
  beforeEach(() => vi.resetAllMocks());

  it('obtiene el periodo por factura de suministro o null', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [FILA_PERIODO] });

    const periodo = await obtenerPeriodoPorFactura('factura-1');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturacion_periodos');
    expect(sql).toContain('factura_suministro_id = $1');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(params).toEqual(['factura-1']);
    expect(periodo).toMatchObject({
      id: 'periodo-1',
      facturaSuministroId: 'factura-1',
      numeroFacturaElectrica: 'F-2026-001',
      periodoImpresoInicio: '2026-10-31',
      periodoImpresoFin: '2026-11-30',
      fechaInicio: '2026-11-01',
      fechaFin: '2026-12-01',
      importeFacturaElectrica: 123.45,
      importeTotalFijo: 37.04,
      importeTotalVariable: 86.41,
      kwhTotalCalor: 400,
      kwhTotalFrio: 100,
      kwhTotalAcs: 46,
      kwhTotalViviendas: 546,
      m3TotalAcs: 1,
      importeKwh: 0.123456,
      parametros: PARAMETROS,
      estado: 'calculado',
      adminEmailEstado: 'no_aplica',
      adminEmailIntentos: 0,
      reemisionPendiente: false,
      calculadoEn: FI,
      createdAt: FI,
    });

    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await obtenerPeriodoPorFactura('inexistente')).toBeNull();
  });

  it('lista solo periodos calculado o error pendientes de emisión', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [FILA_PERIODO] });

    const periodos = await listarPeriodosPendientesEmision();

    const [sql] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturacion_periodos');
    expect(sql).toContain("estado IN ('calculado', 'error')");
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(periodos).toHaveLength(1);
    expect(periodos[0].id).toBe('periodo-1');
  });

  it('carga los recibos de un periodo en camelCase y ordenados por piso', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [FILA_RECIBO] });

    const recibos = await cargarRecibosPeriodo('periodo-1');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturacion_recibos');
    expect(sql).toContain('periodo_id = $1');
    expect(sql).toContain('ORDER BY piso');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(params).toEqual(['periodo-1']);
    expect(recibos).toEqual([
      {
        id: 'recibo-1',
        periodoId: 'periodo-1',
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
        driveFileId: null,
        nombreArchivo: null,
        emailEstado: 'no_aplica',
        emailIntentos: 0,
        emailEnviadoAt: null,
        emailError: null,
        createdAt: FI,
        updatedAt: FI,
      },
    ]);
  });
});

describe('facturación: estado administrativo', () => {
  beforeEach(() => vi.resetAllMocks());

  const FILA_ADMIN = {
    factura_suministro_id: 'factura-1',
    numero_factura: 'F-2026-001',
    periodo_inicio: '2026-10-31',
    periodo_fin: '2026-11-30',
    importe: 123.45,
    estado: 'calculado',
    periodo_id: 'periodo-1',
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
    numero_recibos: 2,
    incidencia_codigo: null,
    incidencia_detalle: null,
    error_ultimo: null,
    admin_email_estado: 'no_aplica',
    admin_email_intentos: 0,
    admin_email_error: null,
    recibos_email_error: 0,
    recibos_email_pendiente: 0,
    reemision_pendiente: false,
    reemision_error: null,
    reemisiones: 0,
    drive_folder_id: null,
    drive_excel_file_id: null,
    enviado_por_n8n: false,
  };

  it('lista facturas elegibles con estado, incidencia y enviadoPorN8n', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        { ...FILA_ADMIN, factura_suministro_id: 'factura-pend', numero_factura: 'F-PEND', estado: 'pendiente', periodo_id: null, fecha_inicio: null, fecha_fin: null, importe_factura_electrica: null, importe_total_fijo: null, importe_total_variable: null, kwh_total_calor: null, kwh_total_frio: null, kwh_total_acs: null, kwh_total_viviendas: null, m3_total_acs: null, importe_kwh: null, numero_recibos: 0, incidencia_codigo: 'lecturas_incompletas', incidencia_detalle: 'Falta lectura', admin_email_estado: 'no_aplica', enviado_por_n8n: false },
        { ...FILA_ADMIN, factura_suministro_id: 'factura-calc', numero_factura: 'F-CALC', estado: 'calculado', enviado_por_n8n: true },
        { ...FILA_ADMIN, factura_suministro_id: 'factura-emit', numero_factura: 'F-EMIT', estado: 'emitido', enviado_por_n8n: true },
        { ...FILA_ADMIN, factura_suministro_id: 'factura-error', numero_factura: 'F-ERR', estado: 'error', error_ultimo: 'Drive caído', admin_email_estado: 'error', admin_email_intentos: 2, admin_email_error: 'SMTP caído', recibos_email_error: 1, enviado_por_n8n: false },
      ],
    });

    const filas = await listarEstadoFacturacion();

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturas_suministro');
    expect(sql).toContain('facturacion_periodos');
    expect(sql).toContain('facturacion_incidencias');
    expect(sql).toContain('COALESCE(p.estado, \'pendiente\')');
    expect(sql).toContain('EXISTS');
    expect(sql).toContain('FROM facturaelectrica');
    expect(sql).toContain('id = p.numero_factura_electrica');
    expect(sql).toContain('facturada = true');
    expect(sql).toContain('LIMIT $2');
    expect(sql).not.toMatch(/INSERT INTO facturaelectrica|UPDATE facturaelectrica|DELETE FROM facturaelectrica/i);
    expect(params).toEqual([null, 100]);
    expect(filas.map((f) => f.estado)).toEqual(['pendiente', 'calculado', 'emitido', 'error']);
    expect(filas[0]).toMatchObject({
      facturaSuministroId: 'factura-pend',
      estado: 'pendiente',
      incidenciaCodigo: 'lecturas_incompletas',
      incidenciaDetalle: 'Falta lectura',
      enviadoPorN8n: false,
      recibosEmailError: 0,
      reemisionPendiente: false,
    });
    expect(filas[1].enviadoPorN8n).toBe(true);
    expect(filas[2]).toMatchObject({ estado: 'emitido', enviadoPorN8n: true });
    expect(filas[3]).toMatchObject({
      estado: 'error',
      errorUltimo: 'Drive caído',
      adminEmailEstado: 'error',
      adminEmailIntentos: 2,
      adminEmailError: 'SMTP caído',
      recibosEmailError: 1,
      enviadoPorN8n: false,
    });
  });

  it('aplica filtro de estado y límite al listado admin', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [FILA_ADMIN] });

    await listarEstadoFacturacion({ estado: 'emitido', limite: 25 });

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('($1::text IS NULL OR COALESCE(p.estado, \'pendiente\') = $1)');
    expect(params).toEqual(['emitido', 25]);
  });

  it('obtiene el detalle de un periodo con recibos y enviadoPorN8n', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ...FILA_PERIODO, enviado_por_n8n: true }] });
    mockQuery.mockResolvedValueOnce({ rows: [FILA_RECIBO] });

    const detalle = await obtenerDetalleFacturacion('periodo-1');

    const [sqlPeriodo, paramsPeriodo] = mockQuery.mock.calls[0];
    expect(sqlPeriodo).toContain('FROM facturacion_periodos p');
    expect(sqlPeriodo).toContain('p.id = $1');
    expect(sqlPeriodo).toContain('EXISTS');
    expect(sqlPeriodo).toContain('FROM facturaelectrica');
    expect(sqlPeriodo).toContain('id = p.numero_factura_electrica');
    expect(sqlPeriodo).toContain('facturada = true');
    expect(sqlPeriodo).not.toMatch(ESCRITURA_SQL);
    expect(paramsPeriodo).toEqual(['periodo-1']);
    const [sqlRecibos, paramsRecibos] = mockQuery.mock.calls[1];
    expect(sqlRecibos).toContain('FROM facturacion_recibos');
    expect(paramsRecibos).toEqual(['periodo-1']);
    expect(detalle).toMatchObject({
      id: 'periodo-1',
      facturaSuministroId: 'factura-1',
      numeroFacturaElectrica: 'F-2026-001',
      estado: 'calculado',
      enviadoPorN8n: true,
    });
    expect(detalle?.recibos).toHaveLength(1);
    expect(detalle?.recibos[0].idFactura).toBe('F-2026-001-1A');
  });

  it('devuelve null si el periodo del detalle no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    expect(await obtenerDetalleFacturacion('inexistente')).toBeNull();
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('obtiene el resumen de estado de facturación', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          total_facturas: 10,
          pendientes: 2,
          bloqueados: 1,
          calculados: 3,
          emitidos: 4,
          errores: 1,
          reemisiones_pendientes: 0,
          emails_pendientes: 2,
          emails_error: 1,
          envio_email_activo: false,
        },
      ],
    });

    const resumen = await obtenerResumenFacturacion();

    const [sql] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturas_suministro');
    expect(sql).toContain('facturacion_config');
    expect(sql).toContain('facturacion_incidencias');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(resumen).toEqual({
      totalFacturas: 10,
      pendientes: 2,
      bloqueados: 1,
      calculados: 3,
      emitidos: 4,
      errores: 1,
      reemisionesPendientes: 0,
      emailsPendientes: 2,
      emailsError: 1,
      envioEmailActivo: false,
    });
  });
});

describe('facturación: emisión', () => {
  beforeEach(() => vi.resetAllMocks());

  it('guarda la carpeta y el Excel de Drive del periodo', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await guardarDrivePeriodo('periodo-1', 'carpeta-1', 'excel-1');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_periodos');
    expect(sql).toContain('drive_folder_id = $2');
    expect(sql).toContain('drive_excel_file_id = $3');
    expect(sql).toContain('WHERE id = $1');
    expect(params).toEqual(['periodo-1', 'carpeta-1', 'excel-1']);
  });

  it('guarda el PDF en el recibo', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await guardarPdfRecibo('recibo-1', 'pdf-1', 'recibo.pdf');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_recibos');
    expect(sql).toContain('drive_file_id = $2');
    expect(sql).toContain('nombre_archivo = $3');
    expect(sql).toContain('WHERE id = $1');
    expect(params).toEqual(['recibo-1', 'pdf-1', 'recibo.pdf']);
  });

  it('marca el periodo emitido y limpia el error último', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await marcarPeriodoEmitido('periodo-1');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_periodos');
    expect(sql).toContain("estado = 'emitido'");
    expect(sql).toContain('error_ultimo = NULL');
    expect(sql).toContain('emitido_en = COALESCE(emitido_en, NOW())');
    expect(sql).toContain('updated_at = NOW()');
    expect(sql).toContain('WHERE id = $1');
    expect(sql).not.toContain('facturacion_recibos');
    expect(params).toEqual(['periodo-1']);
  });

  it('marca error de emisión sin tocar recibos ni importes', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await marcarPeriodoErrorEmision('periodo-1', 'Drive no disponible');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_periodos');
    expect(sql).toContain("estado = 'error'");
    expect(sql).toContain('error_ultimo = $2');
    expect(sql).toContain('updated_at = NOW()');
    expect(sql).toContain('WHERE id = $1');
    expect(sql).not.toContain('facturacion_recibos');
    expect(sql).not.toMatch(/importe_/i);
    expect(params).toEqual(['periodo-1', 'Drive no disponible']);
  });

  it('marca correos omitidos con admin configurado y no_aplica en no elegibles', async () => {
    mockQuery.mockResolvedValue({ rows: [] });

    await marcarCorreosOmitidosPeriodo('periodo-1', true);

    expect(mockQuery).toHaveBeenCalledTimes(3);
    const [sqlElegibles, paramsElegibles] = mockQuery.mock.calls[0];
    expect(sqlElegibles).toContain('UPDATE facturacion_recibos');
    expect(sqlElegibles).toContain("email_estado = 'omitido'");
    expect(sqlElegibles).toContain('email IS NOT NULL');
    expect(sqlElegibles).toContain('enviar_email = TRUE');
    expect(sqlElegibles).toContain('periodo_id = $1');
    expect(sqlElegibles).not.toContain('admin_email');
    expect(paramsElegibles).toEqual(['periodo-1']);

    const [sqlNoElegibles, paramsNoElegibles] = mockQuery.mock.calls[1];
    expect(sqlNoElegibles).toContain('UPDATE facturacion_recibos');
    expect(sqlNoElegibles).toContain("email_estado = 'no_aplica'");
    expect(sqlNoElegibles).toContain('NOT (email IS NOT NULL AND enviar_email = TRUE)');
    expect(paramsNoElegibles).toEqual(['periodo-1']);

    const [sqlAdmin, paramsAdmin] = mockQuery.mock.calls[2];
    expect(sqlAdmin).toContain('UPDATE facturacion_periodos');
    expect(sqlAdmin).toContain('admin_email_estado');
    expect(sqlAdmin).toContain("CASE WHEN $2 THEN 'omitido' ELSE 'no_aplica' END");
    expect(sqlAdmin).toContain('admin_email_error = NULL');
    expect(sqlAdmin).toContain('WHERE id = $1');
    expect(paramsAdmin).toEqual(['periodo-1', true]);
  });

  it('marca el resumen admin como no_aplica si no hay destinatario configurado', async () => {
    mockQuery.mockResolvedValue({ rows: [] });

    await marcarCorreosOmitidosPeriodo('periodo-1', false);

    expect(mockQuery).toHaveBeenCalledTimes(3);
    const [sqlAdmin, paramsAdmin] = mockQuery.mock.calls[2];
    expect(sqlAdmin).toContain('admin_email_estado');
    expect(paramsAdmin).toEqual(['periodo-1', false]);
  });
});
