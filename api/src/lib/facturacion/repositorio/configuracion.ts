import { query } from '../../../db';
import { validarParametrosFacturacion } from '../configuracion';
import type { ParametrosFacturacion } from '../tipos';

interface FilaConfiguracionDb {
  linea_suministro_id: number;
  porcentaje_fijo: string | number;
  porcentaje_variable: string | number;
  kwh_m3_acs: string | number;
  importe_m3_acs: string | number;
  desplazamiento_dias_periodo: number;
  max_desfase_lectura_minutos: number;
  max_intentos_email: number;
  envio_email_activo: boolean;
}

const COLUMNAS_CONFIGURACION = `linea_suministro_id,
            porcentaje_fijo,
            porcentaje_variable,
            kwh_m3_acs,
            importe_m3_acs,
            desplazamiento_dias_periodo,
            max_desfase_lectura_minutos,
            max_intentos_email,
            envio_email_activo`;

function mapearConfiguracion(fila: FilaConfiguracionDb): ParametrosFacturacion {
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

export async function cargarConfiguracionFacturacion(): Promise<ParametrosFacturacion> {
  const { rows } = await query(
    `SELECT ${COLUMNAS_CONFIGURACION}
       FROM facturacion_config
      WHERE id = 1`,
  );

  const fila = rows[0] as FilaConfiguracionDb | undefined;
  if (!fila) {
    throw new Error('No existe la configuración de facturación');
  }

  return mapearConfiguracion(fila);
}

export async function guardarConfiguracionFacturacion(
  valores: ParametrosFacturacion,
  usuarioId: number,
): Promise<ParametrosFacturacion> {
  const validacion = validarParametrosFacturacion(valores);
  if (!validacion.ok) {
    throw new Error(validacion.error);
  }

  const v = validacion.valores;
  const { rows } = await query(
    `UPDATE facturacion_config
        SET linea_suministro_id = $1,
            porcentaje_fijo = $2,
            porcentaje_variable = $3,
            kwh_m3_acs = $4,
            importe_m3_acs = $5,
            desplazamiento_dias_periodo = $6,
            max_desfase_lectura_minutos = $7,
            max_intentos_email = $8,
            envio_email_activo = $9,
            updated_at = NOW(),
            updated_by = $10
      WHERE id = 1
      RETURNING ${COLUMNAS_CONFIGURACION}`,
    [
      v.lineaSuministroId,
      v.porcentajeFijo,
      v.porcentajeVariable,
      v.kwhM3Acs,
      v.importeM3Acs,
      v.desplazamientoDiasPeriodo,
      v.maxDesfaseLecturaMinutos,
      v.maxIntentosEmail,
      v.envioEmailActivo,
      usuarioId,
    ],
  );

  const fila = rows[0] as FilaConfiguracionDb | undefined;
  if (!fila) {
    throw new Error('No existe la configuración de facturación');
  }

  return mapearConfiguracion(fila);
}
