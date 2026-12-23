import * as db from '../../../db';
import type {
  CodigoIncidencia,
  ParametrosFacturacion,
  PeriodoCalculado,
} from '../tipos';

export type EstadoPeriodo = 'calculado' | 'emitido' | 'error';
export type EstadoEmailFacturacion =
  | 'no_aplica'
  | 'omitido'
  | 'pendiente'
  | 'enviado'
  | 'error';
export type EstadoFacturacionAdmin = 'pendiente' | EstadoPeriodo;

export interface PeriodoGuardado {
  id: string;
  facturaSuministroId: string;
  numeroFacturaElectrica: string;
  periodoImpresoInicio: string;
  periodoImpresoFin: string;
  fechaInicio: string;
  fechaFin: string;
  importeFacturaElectrica: number;
  importeTotalFijo: number;
  importeTotalVariable: number;
  kwhTotalCalor: number;
  kwhTotalFrio: number;
  kwhTotalAcs: number;
  kwhTotalViviendas: number;
  m3TotalAcs: number;
  importeKwh: number;
  parametros: ParametrosFacturacion;
  estado: EstadoPeriodo;
  errorUltimo: string | null;
  adminEmailEstado: EstadoEmailFacturacion;
  adminEmailIntentos: number;
  adminEmailEnviadoAt: Date | null;
  adminEmailError: string | null;
  reemisionPendiente: boolean;
  reemisionReenviarEmail: boolean;
  reemisionMotivo: string | null;
  reemisionSolicitadaAt: Date | null;
  reemitidoAt: Date | null;
  reemisiones: number;
  reemisionError: string | null;
  driveFolderId: string | null;
  driveExcelFileId: string | null;
  calculadoEn: Date | null;
  emitidoEn: Date | null;
  updatedAt: Date | null;
  createdAt: Date;
}

export interface ReciboGuardado {
  id: string;
  periodoId: string;
  idFactura: string;
  piso: string;
  nombre: string | null;
  email: string | null;
  enviarEmail: boolean;
  coeficienteVivienda: number;
  porcentajeCoeficienteVivienda: number;
  deviceIdentifications: string[];
  devicePositionIni: string | null;
  devicePositionFin: string | null;
  lecturaInicio: Date;
  lecturaFin: Date;
  kwhCalorInicial: number | null;
  kwhCalorFinal: number | null;
  kwhFrioInicial: number | null;
  kwhFrioFinal: number | null;
  m3AcsInicial: number | null;
  m3AcsFinal: number | null;
  kwhCalor: number | null;
  kwhFrio: number | null;
  m3Acs: number | null;
  kwhAcs: number | null;
  importeFijo: number | null;
  importeVariableCalor: number | null;
  importeVariableFrio: number | null;
  importeVariableAcs: number | null;
  importeAcs: number | null;
  importeTotal: number | null;
  driveFileId: string | null;
  nombreArchivo: string | null;
  emailEstado: EstadoEmailFacturacion;
  emailIntentos: number;
  emailEnviadoAt: Date | null;
  emailError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IncidenciaFacturacion {
  facturaSuministroId: string;
  codigo: CodigoIncidencia;
  detalle: string | null;
  createdAt: Date;
  updatedAt: Date;
  numeroFactura: string | null;
  periodoInicio: string | null;
  periodoFin: string | null;
  importe: number | null;
}

export interface ResumenFacturacionAdmin {
  facturaSuministroId: string;
  numeroFactura: string;
  periodoInicio: string;
  periodoFin: string;
  importe: number;
  estado: EstadoFacturacionAdmin;
  periodoId: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  importeFacturaElectrica: number | null;
  importeTotalFijo: number | null;
  importeTotalVariable: number | null;
  kwhTotalCalor: number | null;
  kwhTotalFrio: number | null;
  kwhTotalAcs: number | null;
  kwhTotalViviendas: number | null;
  m3TotalAcs: number | null;
  importeKwh: number | null;
  numeroRecibos: number;
  incidenciaCodigo: CodigoIncidencia | null;
  incidenciaDetalle: string | null;
  errorUltimo: string | null;
  adminEmailEstado: EstadoEmailFacturacion;
  adminEmailIntentos: number;
  adminEmailError: string | null;
  recibosEmailError: number;
  recibosEmailPendiente: number;
  reemisionPendiente: boolean;
  reemisionError: string | null;
  reemisiones: number;
  driveFolderId: string | null;
  driveExcelFileId: string | null;
  enviadoPorN8n: boolean;
}

export interface DetalleFacturacionAdmin extends PeriodoGuardado {
  enviadoPorN8n: boolean;
  recibos: ReciboGuardado[];
}

export interface ResumenFacturacionEstado {
  totalFacturas: number;
  pendientes: number;
  bloqueados: number;
  calculados: number;
  emitidos: number;
  errores: number;
  reemisionesPendientes: number;
  emailsPendientes: number;
  emailsError: number;
  envioEmailActivo: boolean;
}

interface FilaConfigDb {
  linea_suministro_id: number;
  porcentaje_fijo: number | string;
  porcentaje_variable: number | string;
  kwh_m3_acs: number | string;
  importe_m3_acs: number | string;
  desplazamiento_dias_periodo: number | string;
  max_desfase_lectura_minutos: number | string;
  max_intentos_email: number | string;
  envio_email_activo: boolean;
}

interface FilaPeriodoDb {
  id: string;
  factura_suministro_id: string;
  numero_factura_electrica: string;
  periodo_impreso_inicio: string;
  periodo_impreso_fin: string;
  fecha_inicio: string;
  fecha_fin: string;
  importe_factura_electrica: number | string;
  importe_total_fijo: number | string;
  importe_total_variable: number | string;
  kwh_total_calor: number | string;
  kwh_total_frio: number | string;
  kwh_total_acs: number | string;
  kwh_total_viviendas: number | string;
  m3_total_acs: number | string;
  importe_kwh: number | string;
  parametros: unknown;
  estado: EstadoPeriodo;
  error_ultimo: string | null;
  admin_email_estado: EstadoEmailFacturacion;
  admin_email_intentos: number | string;
  admin_email_enviado_at: Date | null;
  admin_email_error: string | null;
  reemision_pendiente: boolean;
  reemision_reenviar_email: boolean;
  reemision_motivo: string | null;
  reemision_solicitada_at: Date | null;
  reemitido_at: Date | null;
  reemisiones: number | string;
  reemision_error: string | null;
  drive_folder_id: string | null;
  drive_excel_file_id: string | null;
  calculado_en: Date | null;
  emitido_en: Date | null;
  updated_at: Date | null;
  created_at: Date;
}

interface FilaReciboDb {
  id: string;
  periodo_id: string;
  id_factura: string;
  piso: string;
  nombre: string | null;
  email: string | null;
  enviar_email: boolean;
  coeficiente_vivienda: number | string;
  porcentaje_coeficiente_vivienda: number | string;
  device_identifications: unknown;
  device_position_ini: string | null;
  device_position_fin: string | null;
  lectura_inicio: Date;
  lectura_fin: Date;
  kwh_calor_inicial: number | string | null;
  kwh_calor_final: number | string | null;
  kwh_frio_inicial: number | string | null;
  kwh_frio_final: number | string | null;
  m3_acs_inicial: number | string | null;
  m3_acs_final: number | string | null;
  kwh_calor: number | string | null;
  kwh_frio: number | string | null;
  m3_acs: number | string | null;
  kwh_acs: number | string | null;
  importe_fijo: number | string | null;
  importe_variable_calor: number | string | null;
  importe_variable_frio: number | string | null;
  importe_variable_acs: number | string | null;
  importe_acs: number | string | null;
  importe_total: number | string | null;
  drive_file_id: string | null;
  nombre_archivo: string | null;
  email_estado: EstadoEmailFacturacion;
  email_intentos: number | string;
  email_enviado_at: Date | null;
  email_error: string | null;
  created_at: Date;
  updated_at: Date;
}

interface FilaIncidenciaDb {
  factura_suministro_id: string;
  codigo: CodigoIncidencia;
  detalle: string | null;
  created_at: Date;
  updated_at: Date;
  numero_factura: string | null;
  periodo_inicio: string | null;
  periodo_fin: string | null;
  importe: number | string | null;
}

interface FilaEstadoAdminDb {
  factura_suministro_id: string;
  numero_factura: string;
  periodo_inicio: string;
  periodo_fin: string;
  importe: number | string;
  estado: EstadoFacturacionAdmin;
  periodo_id: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  importe_factura_electrica: number | string | null;
  importe_total_fijo: number | string | null;
  importe_total_variable: number | string | null;
  kwh_total_calor: number | string | null;
  kwh_total_frio: number | string | null;
  kwh_total_acs: number | string | null;
  kwh_total_viviendas: number | string | null;
  m3_total_acs: number | string | null;
  importe_kwh: number | string | null;
  numero_recibos: number | string;
  incidencia_codigo: CodigoIncidencia | null;
  incidencia_detalle: string | null;
  error_ultimo: string | null;
  admin_email_estado: EstadoEmailFacturacion;
  admin_email_intentos: number | string;
  admin_email_error: string | null;
  recibos_email_error: number | string;
  recibos_email_pendiente: number | string;
  reemision_pendiente: boolean;
  reemision_error: string | null;
  reemisiones: number | string;
  drive_folder_id: string | null;
  drive_excel_file_id: string | null;
  enviado_por_n8n: boolean;
}

interface FilaResumenDb {
  total_facturas: number | string;
  pendientes: number | string;
  bloqueados: number | string;
  calculados: number | string;
  emitidos: number | string;
  errores: number | string;
  reemisiones_pendientes: number | string;
  emails_pendientes: number | string;
  emails_error: number | string;
  envio_email_activo: boolean | null;
}

function aNumero(valor: number | string | null | undefined): number {
  return Number(valor ?? 0);
}

function aNumeroONull(valor: number | string | null | undefined): number | null {
  return valor === null || valor === undefined ? null : Number(valor);
}

function aJson<T>(valor: unknown, respaldo: T): T {
  if (typeof valor === 'string') {
    try {
      return JSON.parse(valor) as T;
    } catch {
      return respaldo;
    }
  }
  return (valor ?? respaldo) as T;
}

function mapearParametros(fila: FilaConfigDb): ParametrosFacturacion {
  return {
    lineaSuministroId: Number(fila.linea_suministro_id),
    porcentajeFijo: Number(fila.porcentaje_fijo),
    porcentajeVariable: Number(fila.porcentaje_variable),
    kwhM3Acs: Number(fila.kwh_m3_acs),
    importeM3Acs: Number(fila.importe_m3_acs),
    desplazamientoDiasPeriodo: Number(fila.desplazamiento_dias_periodo),
    maxDesfaseLecturaMinutos: Number(fila.max_desfase_lectura_minutos),
    maxIntentosEmail: Number(fila.max_intentos_email),
    envioEmailActivo: fila.envio_email_activo === true,
  };
}

const COLUMNAS_PERIODO = `id,
            factura_suministro_id,
            numero_factura_electrica,
            periodo_impreso_inicio::text AS periodo_impreso_inicio,
            periodo_impreso_fin::text AS periodo_impreso_fin,
            fecha_inicio::text AS fecha_inicio,
            fecha_fin::text AS fecha_fin,
            importe_factura_electrica,
            importe_total_fijo,
            importe_total_variable,
            kwh_total_calor,
            kwh_total_frio,
            kwh_total_acs,
            kwh_total_viviendas,
            m3_total_acs,
            importe_kwh,
            parametros,
            estado,
            error_ultimo,
            admin_email_estado,
            admin_email_intentos,
            admin_email_enviado_at,
            admin_email_error,
            reemision_pendiente,
            reemision_reenviar_email,
            reemision_motivo,
            reemision_solicitada_at,
            reemitido_at,
            reemisiones,
            reemision_error,
            drive_folder_id,
            drive_excel_file_id,
            calculado_en,
            emitido_en,
            updated_at,
            created_at`;

const COLUMNAS_PERIODO_P = COLUMNAS_PERIODO.split('\n')
  .map((columna) => columna.replace(/^(\s*)/, '$1p.'))
  .join('\n');

const COLUMNAS_RECIBO = `id,
            periodo_id,
            id_factura,
            piso,
            nombre,
            email,
            enviar_email,
            coeficiente_vivienda,
            porcentaje_coeficiente_vivienda,
            device_identifications,
            device_position_ini,
            device_position_fin,
            lectura_inicio,
            lectura_fin,
            kwh_calor_inicial,
            kwh_calor_final,
            kwh_frio_inicial,
            kwh_frio_final,
            m3_acs_inicial,
            m3_acs_final,
            kwh_calor,
            kwh_frio,
            m3_acs,
            kwh_acs,
            importe_fijo,
            importe_variable_calor,
            importe_variable_frio,
            importe_variable_acs,
            importe_acs,
            importe_total,
            drive_file_id,
            nombre_archivo,
            email_estado,
            email_intentos,
            email_enviado_at,
            email_error,
            created_at,
            updated_at`;

const FILTRO_FACTURA_ELEGIBLE = `fs.tipo = 'electricidad'
         AND fs.clase_factura = 'consumo'
         AND fs.estado = 'procesada'
         AND fs.importe IS NOT NULL
         AND fs.periodo_inicio IS NOT NULL
         AND fs.periodo_fin IS NOT NULL
         AND fs.numero_factura IS NOT NULL`;

function mapearPeriodo(fila: FilaPeriodoDb): PeriodoGuardado {
  return {
    id: fila.id,
    facturaSuministroId: fila.factura_suministro_id,
    numeroFacturaElectrica: fila.numero_factura_electrica,
    periodoImpresoInicio: fila.periodo_impreso_inicio,
    periodoImpresoFin: fila.periodo_impreso_fin,
    fechaInicio: fila.fecha_inicio,
    fechaFin: fila.fecha_fin,
    importeFacturaElectrica: aNumero(fila.importe_factura_electrica),
    importeTotalFijo: aNumero(fila.importe_total_fijo),
    importeTotalVariable: aNumero(fila.importe_total_variable),
    kwhTotalCalor: aNumero(fila.kwh_total_calor),
    kwhTotalFrio: aNumero(fila.kwh_total_frio),
    kwhTotalAcs: aNumero(fila.kwh_total_acs),
    kwhTotalViviendas: aNumero(fila.kwh_total_viviendas),
    m3TotalAcs: aNumero(fila.m3_total_acs),
    importeKwh: aNumero(fila.importe_kwh),
    parametros: aJson<ParametrosFacturacion>(fila.parametros, {
      lineaSuministroId: 0,
      porcentajeFijo: 0,
      porcentajeVariable: 0,
      kwhM3Acs: 0,
      importeM3Acs: 0,
      desplazamientoDiasPeriodo: 0,
      maxDesfaseLecturaMinutos: 0,
      maxIntentosEmail: 0,
      envioEmailActivo: false,
    }),
    estado: fila.estado,
    errorUltimo: fila.error_ultimo,
    adminEmailEstado: fila.admin_email_estado,
    adminEmailIntentos: aNumero(fila.admin_email_intentos),
    adminEmailEnviadoAt: fila.admin_email_enviado_at,
    adminEmailError: fila.admin_email_error,
    reemisionPendiente: fila.reemision_pendiente === true,
    reemisionReenviarEmail: fila.reemision_reenviar_email === true,
    reemisionMotivo: fila.reemision_motivo,
    reemisionSolicitadaAt: fila.reemision_solicitada_at,
    reemitidoAt: fila.reemitido_at,
    reemisiones: aNumero(fila.reemisiones),
    reemisionError: fila.reemision_error,
    driveFolderId: fila.drive_folder_id,
    driveExcelFileId: fila.drive_excel_file_id,
    calculadoEn: fila.calculado_en,
    emitidoEn: fila.emitido_en,
    updatedAt: fila.updated_at,
    createdAt: fila.created_at,
  };
}

function mapearRecibo(fila: FilaReciboDb): ReciboGuardado {
  return {
    id: fila.id,
    periodoId: fila.periodo_id,
    idFactura: fila.id_factura,
    piso: fila.piso,
    nombre: fila.nombre,
    email: fila.email,
    enviarEmail: fila.enviar_email === true,
    coeficienteVivienda: aNumero(fila.coeficiente_vivienda),
    porcentajeCoeficienteVivienda: aNumero(fila.porcentaje_coeficiente_vivienda),
    deviceIdentifications: aJson<string[]>(fila.device_identifications, []),
    devicePositionIni: fila.device_position_ini,
    devicePositionFin: fila.device_position_fin,
    lecturaInicio: fila.lectura_inicio,
    lecturaFin: fila.lectura_fin,
    kwhCalorInicial: aNumeroONull(fila.kwh_calor_inicial),
    kwhCalorFinal: aNumeroONull(fila.kwh_calor_final),
    kwhFrioInicial: aNumeroONull(fila.kwh_frio_inicial),
    kwhFrioFinal: aNumeroONull(fila.kwh_frio_final),
    m3AcsInicial: aNumeroONull(fila.m3_acs_inicial),
    m3AcsFinal: aNumeroONull(fila.m3_acs_final),
    kwhCalor: aNumeroONull(fila.kwh_calor),
    kwhFrio: aNumeroONull(fila.kwh_frio),
    m3Acs: aNumeroONull(fila.m3_acs),
    kwhAcs: aNumeroONull(fila.kwh_acs),
    importeFijo: aNumeroONull(fila.importe_fijo),
    importeVariableCalor: aNumeroONull(fila.importe_variable_calor),
    importeVariableFrio: aNumeroONull(fila.importe_variable_frio),
    importeVariableAcs: aNumeroONull(fila.importe_variable_acs),
    importeAcs: aNumeroONull(fila.importe_acs),
    importeTotal: aNumeroONull(fila.importe_total),
    driveFileId: fila.drive_file_id,
    nombreArchivo: fila.nombre_archivo,
    emailEstado: fila.email_estado,
    emailIntentos: aNumero(fila.email_intentos),
    emailEnviadoAt: fila.email_enviado_at,
    emailError: fila.email_error,
    createdAt: fila.created_at,
    updatedAt: fila.updated_at,
  };
}

function mapearEstadoAdmin(fila: FilaEstadoAdminDb): ResumenFacturacionAdmin {
  return {
    facturaSuministroId: fila.factura_suministro_id,
    numeroFactura: fila.numero_factura,
    periodoInicio: fila.periodo_inicio,
    periodoFin: fila.periodo_fin,
    importe: aNumero(fila.importe),
    estado: fila.estado,
    periodoId: fila.periodo_id,
    fechaInicio: fila.fecha_inicio,
    fechaFin: fila.fecha_fin,
    importeFacturaElectrica: aNumeroONull(fila.importe_factura_electrica),
    importeTotalFijo: aNumeroONull(fila.importe_total_fijo),
    importeTotalVariable: aNumeroONull(fila.importe_total_variable),
    kwhTotalCalor: aNumeroONull(fila.kwh_total_calor),
    kwhTotalFrio: aNumeroONull(fila.kwh_total_frio),
    kwhTotalAcs: aNumeroONull(fila.kwh_total_acs),
    kwhTotalViviendas: aNumeroONull(fila.kwh_total_viviendas),
    m3TotalAcs: aNumeroONull(fila.m3_total_acs),
    importeKwh: aNumeroONull(fila.importe_kwh),
    numeroRecibos: aNumero(fila.numero_recibos),
    incidenciaCodigo: fila.incidencia_codigo,
    incidenciaDetalle: fila.incidencia_detalle,
    errorUltimo: fila.error_ultimo,
    adminEmailEstado: fila.admin_email_estado,
    adminEmailIntentos: aNumero(fila.admin_email_intentos),
    adminEmailError: fila.admin_email_error,
    recibosEmailError: aNumero(fila.recibos_email_error),
    recibosEmailPendiente: aNumero(fila.recibos_email_pendiente),
    reemisionPendiente: fila.reemision_pendiente === true,
    reemisionError: fila.reemision_error,
    reemisiones: aNumero(fila.reemisiones),
    driveFolderId: fila.drive_folder_id,
    driveExcelFileId: fila.drive_excel_file_id,
    enviadoPorN8n: fila.enviado_por_n8n === true,
  };
}

export async function obtenerPeriodoPorFactura(
  facturaSuministroId: string,
): Promise<PeriodoGuardado | null> {
  const { rows } = await db.query(
    `SELECT ${COLUMNAS_PERIODO}
       FROM facturacion_periodos
      WHERE factura_suministro_id = $1`,
    [facturaSuministroId],
  );

  const fila = rows[0] as FilaPeriodoDb | undefined;
  return fila ? mapearPeriodo(fila) : null;
}

export interface OpcionesGuardarPeriodo {
  facturaSuministroId?: string;
  parametros?: ParametrosFacturacion;
}

export async function guardarPeriodoCalculado(
  periodo: PeriodoCalculado,
  opciones?: OpcionesGuardarPeriodo,
): Promise<string> {
  const cliente = await db.pool.connect();
  let errorRollback: Error | undefined;

  try {
    await cliente.query('BEGIN');

    let facturaSuministroId = opciones?.facturaSuministroId;
    if (!facturaSuministroId) {
      const { rows } = await cliente.query(
        `SELECT fs.id
           FROM facturas_suministro fs
           JOIN facturacion_config c
             ON c.id = 1 AND fs.linea_id = c.linea_suministro_id
          WHERE fs.numero_factura = $1
            AND fs.tipo = 'electricidad'
            AND fs.clase_factura = 'consumo'
            AND fs.estado = 'procesada'
            AND fs.periodo_inicio = $2::date
            AND fs.periodo_fin = $3::date
            AND fs.importe = $4
          ORDER BY fs.id
          LIMIT 1`,
        [
          periodo.numeroFactura,
          periodo.periodoInicio,
          periodo.periodoFin,
          periodo.importeFacturaElectrica,
        ],
      );
      facturaSuministroId = rows[0]?.id as string | undefined;
      if (!facturaSuministroId) {
        throw new Error(
          `No se encontró la factura de suministro para ${periodo.numeroFactura}`,
        );
      }
    }

    let parametros = opciones?.parametros;
    if (!parametros) {
      const { rows } = await cliente.query(
        `SELECT linea_suministro_id, porcentaje_fijo, porcentaje_variable,
                kwh_m3_acs, importe_m3_acs, desplazamiento_dias_periodo,
                max_desfase_lectura_minutos, max_intentos_email,
                envio_email_activo
           FROM facturacion_config
          WHERE id = 1`,
      );
      const filaConfig = rows[0] as FilaConfigDb | undefined;
      if (!filaConfig) {
        throw new Error('No existe la configuración de facturación');
      }
      parametros = mapearParametros(filaConfig);
    }

    const { rows: filasPeriodo } = await cliente.query(
      `INSERT INTO facturacion_periodos
         (factura_suministro_id, numero_factura_electrica,
          periodo_impreso_inicio, periodo_impreso_fin, fecha_inicio, fecha_fin,
          importe_factura_electrica, importe_total_fijo, importe_total_variable,
          kwh_total_calor, kwh_total_frio, kwh_total_acs, kwh_total_viviendas,
          m3_total_acs, importe_kwh, parametros, estado, calculado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
               $15, $16::jsonb, 'calculado', NOW())
       ON CONFLICT (factura_suministro_id) DO NOTHING
       RETURNING id`,
      [
        facturaSuministroId,
        periodo.numeroFactura,
        periodo.periodoInicio,
        periodo.periodoFin,
        periodo.fechaInicio,
        periodo.fechaFin,
        periodo.importeFacturaElectrica,
        periodo.importeTotalFijo,
        periodo.importeTotalVariable,
        periodo.kwhTotalCalor,
        periodo.kwhTotalFrio,
        periodo.kwhTotalAcs,
        periodo.kwhTotalViviendas,
        periodo.m3TotalAcs,
        periodo.importeKwh,
        JSON.stringify(parametros),
      ],
    );

    const periodoId = filasPeriodo[0]?.id as string | undefined;
    if (!periodoId) {
      const { rows: existentes } = await cliente.query(
        `SELECT id
           FROM facturacion_periodos
          WHERE factura_suministro_id = $1`,
        [facturaSuministroId],
      );
      const existenteId = existentes[0]?.id as string | undefined;
      if (!existenteId) {
        throw new Error('No se pudo obtener el periodo guardado');
      }
      await cliente.query('COMMIT');
      return existenteId;
    }

    for (const recibo of periodo.recibos) {
      await cliente.query(
        `INSERT INTO facturacion_recibos
           (periodo_id, id_factura, piso, nombre, email, enviar_email,
            coeficiente_vivienda, porcentaje_coeficiente_vivienda,
            device_identifications, device_position_ini, device_position_fin,
            lectura_inicio, lectura_fin,
            kwh_calor_inicial, kwh_calor_final, kwh_frio_inicial, kwh_frio_final,
            m3_acs_inicial, m3_acs_final, kwh_calor, kwh_frio, m3_acs, kwh_acs,
            importe_fijo, importe_variable_calor, importe_variable_frio,
            importe_variable_acs, importe_acs, importe_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12,
                 $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24,
                 $25, $26, $27, $28, $29)`,
        [
          periodoId,
          recibo.idFactura,
          recibo.piso,
          recibo.nombre,
          recibo.email,
          recibo.enviarEmail,
          recibo.coeficienteVivienda,
          recibo.porcentajeCoeficienteVivienda,
          JSON.stringify(recibo.deviceIdentifications),
          recibo.devicePositionIni,
          recibo.devicePositionFin,
          recibo.lecturaInicio,
          recibo.lecturaFin,
          recibo.kwhCalorInicial,
          recibo.kwhCalorFinal,
          recibo.kwhFrioInicial,
          recibo.kwhFrioFinal,
          recibo.m3AcsInicial,
          recibo.m3AcsFinal,
          recibo.kwhCalor,
          recibo.kwhFrio,
          recibo.m3Acs,
          recibo.kwhAcs,
          recibo.importeFijo,
          recibo.importeVariableCalor,
          recibo.importeVariableFrio,
          recibo.importeVariableAcs,
          recibo.importeAcs,
          recibo.importeTotal,
        ],
      );
    }

    await cliente.query(
      'DELETE FROM facturacion_incidencias WHERE factura_suministro_id = $1',
      [facturaSuministroId],
    );

    await cliente.query('COMMIT');
    return periodoId;
  } catch (err) {
    try {
      await cliente.query('ROLLBACK');
    } catch (errorRollbackSecundario) {
      errorRollback =
        errorRollbackSecundario instanceof Error
          ? errorRollbackSecundario
          : new Error(String(errorRollbackSecundario));
    }
    throw err;
  } finally {
    if (errorRollback) {
      // Destruir la conexión si el rollback falló: podría seguir en una
      // transacción abortada o muerta y contaminar el pool.
      cliente.release(errorRollback);
    } else {
      cliente.release();
    }
  }
}

export async function guardarIncidencia(
  facturaSuministroId: string,
  codigo: CodigoIncidencia,
  detalle: string,
): Promise<void> {
  await db.query(
    `INSERT INTO facturacion_incidencias
       (factura_suministro_id, codigo, detalle)
     VALUES ($1, $2, $3)
     ON CONFLICT (factura_suministro_id) DO UPDATE SET
       codigo = EXCLUDED.codigo,
       detalle = EXCLUDED.detalle,
       updated_at = NOW()`,
    [facturaSuministroId, codigo, detalle],
  );
}

export async function eliminarIncidencia(
  facturaSuministroId: string,
): Promise<void> {
  await db.query(
    'DELETE FROM facturacion_incidencias WHERE factura_suministro_id = $1',
    [facturaSuministroId],
  );
}

export async function listarIncidenciasFacturacion(): Promise<
  IncidenciaFacturacion[]
> {
  const { rows } = await db.query(
    `SELECT i.factura_suministro_id,
            i.codigo,
            i.detalle,
            i.created_at,
            i.updated_at,
            fs.numero_factura,
            fs.periodo_inicio::text AS periodo_inicio,
            fs.periodo_fin::text AS periodo_fin,
            fs.importe
       FROM facturacion_incidencias i
       LEFT JOIN facturas_suministro fs
         ON fs.id = i.factura_suministro_id
      ORDER BY i.updated_at DESC, i.factura_suministro_id`,
  );

  return (rows as FilaIncidenciaDb[]).map((fila) => ({
    facturaSuministroId: fila.factura_suministro_id,
    codigo: fila.codigo,
    detalle: fila.detalle,
    createdAt: fila.created_at,
    updatedAt: fila.updated_at,
    numeroFactura: fila.numero_factura,
    periodoInicio: fila.periodo_inicio,
    periodoFin: fila.periodo_fin,
    importe: aNumeroONull(fila.importe),
  }));
}

export async function listarEstadoFacturacion(filtros?: {
  estado?: string;
  limite?: number;
}): Promise<ResumenFacturacionAdmin[]> {
  const estado = filtros?.estado ?? null;
  const limiteSolicitado = filtros?.limite ?? 100;
  const limite = Math.max(1, Math.min(500, Math.trunc(limiteSolicitado)));

  const { rows } = await db.query(
    `SELECT fs.id AS factura_suministro_id,
            fs.numero_factura,
            fs.periodo_inicio::text AS periodo_inicio,
            fs.periodo_fin::text AS periodo_fin,
            fs.importe,
            COALESCE(p.estado, 'pendiente') AS estado,
            p.id AS periodo_id,
            p.fecha_inicio::text AS fecha_inicio,
            p.fecha_fin::text AS fecha_fin,
            p.importe_factura_electrica,
            p.importe_total_fijo,
            p.importe_total_variable,
            p.kwh_total_calor,
            p.kwh_total_frio,
            p.kwh_total_acs,
            p.kwh_total_viviendas,
            p.m3_total_acs,
            p.importe_kwh,
            COALESCE(rc.total, 0) AS numero_recibos,
            i.codigo AS incidencia_codigo,
            i.detalle AS incidencia_detalle,
            p.error_ultimo,
            COALESCE(p.admin_email_estado, 'no_aplica') AS admin_email_estado,
            COALESCE(p.admin_email_intentos, 0) AS admin_email_intentos,
            p.admin_email_error,
            COALESCE(rc.errores, 0) AS recibos_email_error,
            COALESCE(rc.pendientes, 0) AS recibos_email_pendiente,
            COALESCE(p.reemision_pendiente, FALSE) AS reemision_pendiente,
            p.reemision_error,
            COALESCE(p.reemisiones, 0) AS reemisiones,
            p.drive_folder_id,
            p.drive_excel_file_id,
            EXISTS (
              SELECT 1 FROM facturaelectrica
               WHERE id = p.numero_factura_electrica
                 AND facturada = true
            ) AS enviado_por_n8n
       FROM facturas_suministro fs
       JOIN facturacion_config c
         ON c.id = 1 AND fs.linea_id = c.linea_suministro_id
       LEFT JOIN facturacion_periodos p
         ON p.factura_suministro_id = fs.id
       LEFT JOIN facturacion_incidencias i
         ON i.factura_suministro_id = fs.id
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE r.email_estado = 'error')::int AS errores,
                COUNT(*) FILTER (WHERE r.email_estado = 'pendiente')::int AS pendientes
           FROM facturacion_recibos r
          WHERE r.periodo_id = p.id
       ) rc ON TRUE
      WHERE ${FILTRO_FACTURA_ELEGIBLE}
        AND ($1::text IS NULL OR COALESCE(p.estado, 'pendiente') = $1)
      ORDER BY fs.periodo_inicio DESC, fs.periodo_fin DESC, fs.id
      LIMIT $2`,
    [estado, limite],
  );

  return (rows as FilaEstadoAdminDb[]).map(mapearEstadoAdmin);
}

export async function obtenerDetalleFacturacion(
  id: string,
): Promise<DetalleFacturacionAdmin | null> {
  const { rows } = await db.query(
    `SELECT ${COLUMNAS_PERIODO_P},
            EXISTS (
              SELECT 1 FROM facturaelectrica
               WHERE id = p.numero_factura_electrica
                 AND facturada = true
            ) AS enviado_por_n8n
       FROM facturacion_periodos p
      WHERE p.id = $1`,
    [id],
  );

  const fila = rows[0] as (FilaPeriodoDb & { enviado_por_n8n: boolean }) | undefined;
  if (!fila) return null;

  const recibos = await cargarRecibosPeriodo(id);
  return {
    ...mapearPeriodo(fila),
    enviadoPorN8n: fila.enviado_por_n8n === true,
    recibos,
  };
}

export async function obtenerResumenFacturacion(): Promise<ResumenFacturacionEstado> {
  const { rows } = await db.query(
    `SELECT
       (SELECT COUNT(*)::int
          FROM facturas_suministro fs
          JOIN facturacion_config c
            ON c.id = 1 AND fs.linea_id = c.linea_suministro_id
         WHERE ${FILTRO_FACTURA_ELEGIBLE}) AS total_facturas,
       (SELECT COUNT(*)::int
          FROM facturas_suministro fs
          JOIN facturacion_config c
            ON c.id = 1 AND fs.linea_id = c.linea_suministro_id
          LEFT JOIN facturacion_periodos p
            ON p.factura_suministro_id = fs.id
          LEFT JOIN facturacion_incidencias i
            ON i.factura_suministro_id = fs.id
         WHERE ${FILTRO_FACTURA_ELEGIBLE}
           AND p.id IS NULL
           AND i.factura_suministro_id IS NULL) AS pendientes,
       (SELECT COUNT(*)::int FROM facturacion_incidencias) AS bloqueados,
       (SELECT COUNT(*)::int FROM facturacion_periodos
         WHERE estado = 'calculado') AS calculados,
       (SELECT COUNT(*)::int FROM facturacion_periodos
         WHERE estado = 'emitido') AS emitidos,
       (SELECT COUNT(*)::int FROM facturacion_periodos
         WHERE estado = 'error') AS errores,
       (SELECT COUNT(*)::int FROM facturacion_periodos
         WHERE reemision_pendiente = TRUE) AS reemisiones_pendientes,
       (SELECT COUNT(*)::int FROM facturacion_recibos
         WHERE email_estado = 'pendiente')
       + (SELECT COUNT(*)::int FROM facturacion_periodos
           WHERE admin_email_estado = 'pendiente') AS emails_pendientes,
       (SELECT COUNT(*)::int FROM facturacion_recibos
         WHERE email_estado = 'error')
       + (SELECT COUNT(*)::int FROM facturacion_periodos
           WHERE admin_email_estado = 'error') AS emails_error,
       (SELECT envio_email_activo FROM facturacion_config WHERE id = 1)
         AS envio_email_activo`,
  );

  const fila = rows[0] as FilaResumenDb | undefined;
  if (!fila) {
    throw new Error('No se pudo obtener el resumen de facturación');
  }

  return {
    totalFacturas: aNumero(fila.total_facturas),
    pendientes: aNumero(fila.pendientes),
    bloqueados: aNumero(fila.bloqueados),
    calculados: aNumero(fila.calculados),
    emitidos: aNumero(fila.emitidos),
    errores: aNumero(fila.errores),
    reemisionesPendientes: aNumero(fila.reemisiones_pendientes),
    emailsPendientes: aNumero(fila.emails_pendientes),
    emailsError: aNumero(fila.emails_error),
    envioEmailActivo: fila.envio_email_activo === true,
  };
}

export async function listarPeriodosPendientesEmision(): Promise<
  PeriodoGuardado[]
> {
  const { rows } = await db.query(
    `SELECT ${COLUMNAS_PERIODO}
       FROM facturacion_periodos
      WHERE estado IN ('calculado', 'error')
      ORDER BY fecha_inicio, id`,
  );

  return (rows as FilaPeriodoDb[]).map(mapearPeriodo);
}

export async function cargarRecibosPeriodo(
  periodoId: string,
): Promise<ReciboGuardado[]> {
  const { rows } = await db.query(
    `SELECT ${COLUMNAS_RECIBO}
       FROM facturacion_recibos
      WHERE periodo_id = $1
      ORDER BY piso`,
    [periodoId],
  );

  return (rows as FilaReciboDb[]).map(mapearRecibo);
}

export async function guardarDrivePeriodo(
  periodoId: string,
  driveFolderId: string,
  driveExcelFileId: string,
): Promise<void> {
  await db.query(
    `UPDATE facturacion_periodos
        SET drive_folder_id = $2,
            drive_excel_file_id = $3,
            updated_at = NOW()
      WHERE id = $1`,
    [periodoId, driveFolderId, driveExcelFileId],
  );
}

export async function guardarPdfRecibo(
  reciboId: string,
  driveFileId: string,
  nombreArchivo: string,
): Promise<void> {
  await db.query(
    `UPDATE facturacion_recibos
        SET drive_file_id = $2,
            nombre_archivo = $3,
            updated_at = NOW()
      WHERE id = $1`,
    [reciboId, driveFileId, nombreArchivo],
  );
}

export async function marcarPeriodoEmitido(periodoId: string): Promise<void> {
  await db.query(
    `UPDATE facturacion_periodos
        SET estado = 'emitido',
            error_ultimo = NULL,
            emitido_en = COALESCE(emitido_en, NOW()),
            updated_at = NOW()
      WHERE id = $1`,
    [periodoId],
  );
}

export async function marcarPeriodoErrorEmision(
  periodoId: string,
  error: string,
): Promise<void> {
  await db.query(
    `UPDATE facturacion_periodos
        SET estado = 'error',
            error_ultimo = $2,
            updated_at = NOW()
      WHERE id = $1`,
    [periodoId, error],
  );
}

export async function marcarCorreosOmitidosPeriodo(
  periodoId: string,
  adminConfigurado: boolean,
): Promise<void> {
  await db.query(
    `UPDATE facturacion_recibos
        SET email_estado = 'omitido',
            email_error = NULL,
            updated_at = NOW()
      WHERE periodo_id = $1
        AND email IS NOT NULL
        AND enviar_email = TRUE`,
    [periodoId],
  );

  await db.query(
    `UPDATE facturacion_recibos
        SET email_estado = 'no_aplica',
            email_error = NULL,
            updated_at = NOW()
      WHERE periodo_id = $1
        AND NOT (email IS NOT NULL AND enviar_email = TRUE)`,
    [periodoId],
  );

  await db.query(
    `UPDATE facturacion_periodos
        SET admin_email_estado = CASE WHEN $2 THEN 'omitido' ELSE 'no_aplica' END,
            admin_email_error = NULL,
            updated_at = NOW()
      WHERE id = $1`,
    [periodoId, adminConfigurado],
  );
}
