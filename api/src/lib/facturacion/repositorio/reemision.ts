import * as db from '../../../db';
import type { PeriodoCalculado, ReciboCalculado } from '../tipos';
import {
  COLUMNAS_PERIODO_P,
  mapearPeriodo,
  type FilaPeriodoDb,
} from './correos';
import type { PeriodoGuardado } from './periodos';

export interface ReciboReemitido extends ReciboCalculado {
  driveFileId?: string | null;
  nombreArchivo?: string | null;
}

export interface OpcionesGuardarReemision {
  driveFolderId?: string | null;
  driveExcelFileId?: string | null;
}

export async function solicitarReemisionPeriodo(
  periodoId: string,
  motivo: string | null | undefined,
  reenviarEmail: boolean,
): Promise<'ok' | 'no_encontrado' | 'estado_invalido' | 'pendiente'> {
  const { rows } = await db.query(
    `UPDATE facturacion_periodos
        SET reemision_pendiente = TRUE,
            reemision_reenviar_email = $3,
            reemision_motivo = $2,
            reemision_solicitada_at = NOW(),
            reemision_error = NULL,
            updated_at = NOW()
      WHERE id = $1
        AND estado IN ('emitido', 'error')
        AND reemision_pendiente = FALSE
      RETURNING id`,
    [periodoId, motivo ?? null, reenviarEmail],
  );

  if (rows.length > 0) return 'ok';

  const { rows: existentes } = await db.query(
    `SELECT estado, reemision_pendiente
       FROM facturacion_periodos
      WHERE id = $1`,
    [periodoId],
  );
  const fila = existentes[0] as
    | { estado: 'calculado' | 'emitido' | 'error'; reemision_pendiente: boolean }
    | undefined;
  if (!fila) return 'no_encontrado';
  if (fila.estado !== 'emitido' && fila.estado !== 'error') {
    return 'estado_invalido';
  }
  if (fila.reemision_pendiente === true) return 'pendiente';
  return 'estado_invalido';
}

export async function listarPeriodosReemisionPendiente(): Promise<
  PeriodoGuardado[]
> {
  const { rows } = await db.query(
    `SELECT ${COLUMNAS_PERIODO_P}
       FROM facturacion_periodos p
      WHERE p.reemision_pendiente = TRUE
      ORDER BY p.reemision_solicitada_at, p.fecha_inicio, p.id`,
  );

  return (rows as FilaPeriodoDb[]).map(mapearPeriodo);
}

export async function marcarReemisionError(
  periodoId: string,
  error: string,
): Promise<void> {
  await db.query(
    `UPDATE facturacion_periodos
        SET reemision_pendiente = FALSE,
            reemision_error = $2,
            updated_at = NOW()
      WHERE id = $1`,
    [periodoId, error],
  );
}

const CAMPOS_ACTUALIZACION_RECIBO = `id_factura = EXCLUDED.id_factura,
            nombre = EXCLUDED.nombre,
            email = EXCLUDED.email,
            enviar_email = EXCLUDED.enviar_email,
            coeficiente_vivienda = EXCLUDED.coeficiente_vivienda,
            porcentaje_coeficiente_vivienda = EXCLUDED.porcentaje_coeficiente_vivienda,
            device_identifications = EXCLUDED.device_identifications,
            device_position_ini = EXCLUDED.device_position_ini,
            device_position_fin = EXCLUDED.device_position_fin,
            lectura_inicio = EXCLUDED.lectura_inicio,
            lectura_fin = EXCLUDED.lectura_fin,
            kwh_calor_inicial = EXCLUDED.kwh_calor_inicial,
            kwh_calor_final = EXCLUDED.kwh_calor_final,
            kwh_frio_inicial = EXCLUDED.kwh_frio_inicial,
            kwh_frio_final = EXCLUDED.kwh_frio_final,
            m3_acs_inicial = EXCLUDED.m3_acs_inicial,
            m3_acs_final = EXCLUDED.m3_acs_final,
            kwh_calor = EXCLUDED.kwh_calor,
            kwh_frio = EXCLUDED.kwh_frio,
            m3_acs = EXCLUDED.m3_acs,
            kwh_acs = EXCLUDED.kwh_acs,
            importe_fijo = EXCLUDED.importe_fijo,
            importe_variable_calor = EXCLUDED.importe_variable_calor,
            importe_variable_frio = EXCLUDED.importe_variable_frio,
            importe_variable_acs = EXCLUDED.importe_variable_acs,
            importe_acs = EXCLUDED.importe_acs,
            importe_total = EXCLUDED.importe_total,
            drive_file_id = COALESCE(EXCLUDED.drive_file_id, facturacion_recibos.drive_file_id),
            nombre_archivo = COALESCE(EXCLUDED.nombre_archivo, facturacion_recibos.nombre_archivo)`;

const CAMPOS_REENVIO_EMAIL = `email_estado = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN 'pendiente' ELSE facturacion_recibos.email_estado END,
            email_intentos = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN 0 ELSE facturacion_recibos.email_intentos END,
            email_enviado_at = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN NULL ELSE facturacion_recibos.email_enviado_at END,
            email_error = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN NULL ELSE facturacion_recibos.email_error END`;

const CAMPOS_CORREOS_INACTIVOS = `email_estado = CASE WHEN EXCLUDED.email IS NOT NULL AND EXCLUDED.enviar_email THEN 'omitido' ELSE 'no_aplica' END,
            email_intentos = 0,
            email_enviado_at = NULL,
            email_error = NULL`;

/**
 * Guarda una reemisión actualizando el periodo y sus recibos en sitio dentro
 * de una transacción. Los recibos existentes se actualizan por
 * `(periodo_id, piso)` para conservar su `id` y el historial de correos; los
 * pisos nuevos se insertan y los desaparecidos se eliminan.
 */
export async function guardarReemisionPeriodo(
  periodoId: string,
  periodo: PeriodoCalculado,
  recibos: ReciboReemitido[],
  opciones?: OpcionesGuardarReemision,
): Promise<void> {
  const extra = periodo as PeriodoCalculado & {
    driveFolderId?: string | null;
    driveExcelFileId?: string | null;
  };
  const driveFolderId =
    opciones?.driveFolderId ?? extra.driveFolderId ?? null;
  const driveExcelFileId =
    opciones?.driveExcelFileId ?? extra.driveExcelFileId ?? null;

  const cliente = await db.pool.connect();
  let errorRollback: Error | undefined;

  try {
    await cliente.query('BEGIN');

    const { rows: filasPeriodo } = await cliente.query(
      `SELECT estado, reemision_reenviar_email
         FROM facturacion_periodos
        WHERE id = $1
        FOR UPDATE`,
      [periodoId],
    );
    const filaPeriodo = filasPeriodo[0] as
      | { estado: string; reemision_reenviar_email: boolean }
      | undefined;
    if (!filaPeriodo) {
      throw new Error(`Periodo de facturación ${periodoId} no encontrado`);
    }
    const reenviarEmail = filaPeriodo.reemision_reenviar_email === true;

    await cliente.query(
      `UPDATE facturacion_periodos
          SET numero_factura_electrica = $2,
              periodo_impreso_inicio = $3,
              periodo_impreso_fin = $4,
              fecha_inicio = $5,
              fecha_fin = $6,
              importe_factura_electrica = $7,
              importe_total_fijo = $8,
              importe_total_variable = $9,
              kwh_total_calor = $10,
              kwh_total_frio = $11,
              kwh_total_acs = $12,
              kwh_total_viviendas = $13,
              m3_total_acs = $14,
              importe_kwh = $15,
              parametros = $16::jsonb,
              estado = 'emitido',
              error_ultimo = NULL,
              drive_folder_id = COALESCE($17, drive_folder_id),
              drive_excel_file_id = COALESCE($18, drive_excel_file_id),
              admin_email_estado = CASE WHEN $19::boolean AND admin_email_estado <> 'no_aplica' THEN 'pendiente' ELSE admin_email_estado END,
              admin_email_intentos = CASE WHEN $19::boolean AND admin_email_estado <> 'no_aplica' THEN 0 ELSE admin_email_intentos END,
              admin_email_enviado_at = CASE WHEN $19::boolean AND admin_email_estado <> 'no_aplica' THEN NULL ELSE admin_email_enviado_at END,
              admin_email_error = CASE WHEN $19::boolean AND admin_email_estado <> 'no_aplica' THEN NULL ELSE admin_email_error END,
              emitido_en = COALESCE(emitido_en, NOW()),
              reemitido_at = NOW(),
              reemisiones = reemisiones + 1,
              reemision_pendiente = FALSE,
              reemision_error = NULL,
              updated_at = NOW()
        WHERE id = $1`,
      [
        periodoId,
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
        JSON.stringify(periodo.parametros),
        driveFolderId,
        driveExcelFileId,
        reenviarEmail,
      ],
    );

    await cliente.query(
      `DELETE FROM facturacion_recibos
        WHERE periodo_id = $1
          AND NOT (piso = ANY($2::text[]))`,
      [periodoId, recibos.map((recibo) => recibo.piso)],
    );

    const envioEmailActivo = periodo.parametros?.envioEmailActivo === true;
    const conflictEmail = !envioEmailActivo
      ? `,\n            ${CAMPOS_CORREOS_INACTIVOS}`
      : reenviarEmail
        ? `,\n            ${CAMPOS_REENVIO_EMAIL}`
        : '';

    for (const recibo of recibos) {
      const elegible = recibo.email !== null && recibo.enviarEmail === true;
      const emailEstado = elegible
        ? envioEmailActivo
          ? 'pendiente'
          : 'omitido'
        : 'no_aplica';

      await cliente.query(
        `INSERT INTO facturacion_recibos
           (periodo_id, id_factura, piso, nombre, email, enviar_email,
            coeficiente_vivienda, porcentaje_coeficiente_vivienda,
            device_identifications, device_position_ini, device_position_fin,
            lectura_inicio, lectura_fin,
            kwh_calor_inicial, kwh_calor_final, kwh_frio_inicial, kwh_frio_final,
            m3_acs_inicial, m3_acs_final, kwh_calor, kwh_frio, m3_acs, kwh_acs,
            importe_fijo, importe_variable_calor, importe_variable_frio,
            importe_variable_acs, importe_acs, importe_total,
            drive_file_id, nombre_archivo, email_estado)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12,
                 $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24,
                 $25, $26, $27, $28, $29, $30, $31, $32)
         ON CONFLICT (periodo_id, piso) DO UPDATE SET
            ${CAMPOS_ACTUALIZACION_RECIBO}${conflictEmail},
            updated_at = NOW()`,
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
          recibo.driveFileId ?? null,
          recibo.nombreArchivo ?? null,
          emailEstado,
        ],
      );
    }

    await cliente.query('COMMIT');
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
