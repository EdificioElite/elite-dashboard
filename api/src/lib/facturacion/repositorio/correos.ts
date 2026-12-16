import * as db from '../../../db';
import type { ParametrosFacturacion } from '../tipos';
import type {
  EstadoEmailFacturacion,
  PeriodoGuardado,
} from './periodos';

/**
 * Columnas y mapeo del periodo compartidos con `reemision.ts` para no
 * duplicar el contrato de `PeriodoGuardado`.
 */
export interface FilaPeriodoDb {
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
  estado: 'calculado' | 'emitido' | 'error';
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

export const COLUMNAS_PERIODO_P = `p.id,
            p.factura_suministro_id,
            p.numero_factura_electrica,
            p.periodo_impreso_inicio::text AS periodo_impreso_inicio,
            p.periodo_impreso_fin::text AS periodo_impreso_fin,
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
            p.parametros,
            p.estado,
            p.error_ultimo,
            p.admin_email_estado,
            p.admin_email_intentos,
            p.admin_email_enviado_at,
            p.admin_email_error,
            p.reemision_pendiente,
            p.reemision_reenviar_email,
            p.reemision_motivo,
            p.reemision_solicitada_at,
            p.reemitido_at,
            p.reemisiones,
            p.reemision_error,
            p.drive_folder_id,
            p.drive_excel_file_id,
            p.calculado_en,
            p.emitido_en,
            p.updated_at,
            p.created_at`;

function aNumero(valor: number | string | null | undefined): number {
  return Number(valor ?? 0);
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

export function mapearPeriodo(fila: FilaPeriodoDb): PeriodoGuardado {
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

export async function actualizarEmailRecibo(
  reciboId: string,
  estado: EstadoEmailFacturacion,
  intentos: number,
  error: string | null,
): Promise<void> {
  await db.query(
    `UPDATE facturacion_recibos
        SET email_estado = $2,
            email_intentos = $3,
            email_error = $4,
            email_enviado_at = CASE WHEN $2 = 'enviado' THEN NOW() ELSE NULL END,
            updated_at = NOW()
      WHERE id = $1`,
    [reciboId, estado, intentos, error],
  );
}

export async function actualizarEmailAdminPeriodo(
  periodoId: string,
  estado: EstadoEmailFacturacion,
  intentos: number,
  error: string | null,
): Promise<void> {
  await db.query(
    `UPDATE facturacion_periodos
        SET admin_email_estado = $2,
            admin_email_intentos = $3,
            admin_email_error = $4,
            admin_email_enviado_at = CASE WHEN $2 = 'enviado' THEN NOW() ELSE NULL END,
            updated_at = NOW()
      WHERE id = $1`,
    [periodoId, estado, intentos, error],
  );
}

export async function listarPeriodosConCorreosPendientes(
  maxIntentos: number,
): Promise<PeriodoGuardado[]> {
  const { rows } = await db.query(
    `SELECT ${COLUMNAS_PERIODO_P}
       FROM facturacion_periodos p
      WHERE (
              p.admin_email_estado IN ('pendiente', 'error')
              AND p.admin_email_intentos < $1
            )
         OR EXISTS (
              SELECT 1
                FROM facturacion_recibos r
               WHERE r.periodo_id = p.id
                 AND r.email_estado IN ('pendiente', 'error')
                 AND r.email_intentos < $1
            )
      ORDER BY p.fecha_inicio, p.id`,
    [maxIntentos],
  );

  return (rows as FilaPeriodoDb[]).map(mapearPeriodo);
}

export async function reintentarEnviosPeriodo(
  periodoId: string,
): Promise<'ok' | 'no_encontrado' | 'sin_correos'> {
  const cliente = await db.pool.connect();
  let errorRollback: Error | undefined;

  try {
    await cliente.query('BEGIN');

    const { rows: periodoRows } = await cliente.query(
      `SELECT id
         FROM facturacion_periodos
        WHERE id = $1
        FOR UPDATE`,
      [periodoId],
    );
    if (periodoRows.length === 0) {
      await cliente.query('COMMIT');
      return 'no_encontrado';
    }

    const { rows: recibosActualizados } = await cliente.query(
      `UPDATE facturacion_recibos
          SET email_estado = 'pendiente',
              email_intentos = 0,
              email_error = NULL,
              email_enviado_at = NULL,
              updated_at = NOW()
        WHERE periodo_id = $1
          AND email_estado IN ('pendiente', 'error')
        RETURNING id`,
      [periodoId],
    );

    const { rows: adminActualizado } = await cliente.query(
      `UPDATE facturacion_periodos
          SET admin_email_estado = 'pendiente',
              admin_email_intentos = 0,
              admin_email_error = NULL,
              admin_email_enviado_at = NULL,
              updated_at = NOW()
        WHERE id = $1
          AND admin_email_estado IN ('pendiente', 'error')
        RETURNING id`,
      [periodoId],
    );

    await cliente.query('COMMIT');
    return recibosActualizados.length === 0 && adminActualizado.length === 0
      ? 'sin_correos'
      : 'ok';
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
      cliente.release(errorRollback);
    } else {
      cliente.release();
    }
  }
}
