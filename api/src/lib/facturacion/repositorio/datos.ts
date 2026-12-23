import { query } from '../../../db';
import type {
  FacturaSuministroFacturable,
  LecturaDispositivo,
  VecinoFacturacion,
  VentanaLecturas,
} from '../tipos';

/** Fila histórica de `facturas` (tabla de n8n, solo lectura). */
export interface FacturaHistorica {
  idFactura: string;
  piso: string | null;
  nombre: string | null;
  email: string | null;
  devicePositionIni: string | null;
  devicePositionFin: string | null;
  deviceIdentification: string | null;
  fechaFacturaCreacion: Date | null;
  fechaFacturaInicio: Date | null;
  fechaFacturaFin: Date | null;
  fechaLecturaInicio: Date | null;
  fechaLecturaFin: Date | null;
  importeViviendaTotal: number | null;
  importeViviendaFijo: number | null;
  importeViviendaVariableCalor: number | null;
  importeViviendaVariableFrio: number | null;
  importeViviendaVariableAcs: number | null;
  importeViviendaAcs: number | null;
  coeficienteVivienda: number | null;
  porcentajeCoeficienteVivienda: number | null;
  m3ViviendaAcsInicial: number | null;
  m3ViviendaAcsFinal: number | null;
  m3ViviendaAcs: number | null;
  kwhViviendaAcs: number | null;
  importeFacturaElectrica: number | null;
  importeTotalFijo: number | null;
  importeTotalVariable: number | null;
  importeKwh: number | null;
  importeM3Acs: number | null;
  kwhViviendaCalorInicial: number | null;
  kwhViviendaCalorFinal: number | null;
  kwhViviendaFrioInicial: number | null;
  kwhViviendaFrioFinal: number | null;
  kwhViviendaCalor: number | null;
  kwhViviendaFrio: number | null;
  kwhTotalViviendas: number | null;
  enviarEmail: boolean;
  idFacturaElectrica: string | null;
  driveFileId: string | null;
  kwhM3CalentarAcs: number | null;
}

/** Fila histórica de `facturaelectrica` con su cobertura en `facturas_suministro`. */
export interface FacturaElectricaHistorica {
  id: string;
  startDate: string | null;
  endDate: string | null;
  amount: number | null;
  facturada: boolean | null;
  kwhElectricos: number | null;
  facturaSuministroId: string | null;
  suministroPeriodoInicio: string | null;
  suministroPeriodoFin: string | null;
  suministroImporte: number | null;
  suministroConsumo: number | null;
  suministroUnidadConsumo: string | null;
  suministroEstado: string | null;
  suministroClaseFactura: string | null;
}

interface FilaFacturaSuministroDb {
  id: string;
  numero_factura: string;
  importe: number;
  periodo_inicio: string;
  periodo_fin: string;
}

interface FilaVecinoDb {
  piso: string;
  nombre: string | null;
  email: string | null;
  enviar_email: boolean;
  coeficiente: string | number | null;
}

interface FilaLecturaDb {
  device_identification: string;
  device_position_ini: string | null;
  device_position_fin: string | null;
  lectura_inicio: Date;
  lectura_fin: Date;
  energy_wh_calor_inicial: number;
  energy_wh_calor_final: number;
  energy_wh_frio_inicial: number;
  energy_wh_frio_final: number;
  volume_m3_acs_inicial: number;
  volume_m3_acs_final: number;
}

interface FilaFacturaHistoricaDb {
  id_factura: string;
  piso: string | null;
  nombre: string | null;
  email: string | null;
  device_position_ini: string | null;
  device_position_fin: string | null;
  device_identification: string | null;
  fecha_factura_creacion: Date | null;
  fecha_factura_inicio: Date | null;
  fecha_factura_fin: Date | null;
  fecha_lectura_inicio: Date | null;
  fecha_lectura_fin: Date | null;
  importe_vivienda_total: number | null;
  importe_vivienda_fijo: number | null;
  importe_vivienda_variable_calor: number | null;
  importe_vivienda_variable_frio: number | null;
  importe_vivienda_variable_acs: number | null;
  importe_vivienda_acs: number | null;
  coeficiente_vivienda: number | null;
  porcentaje_coeficiente_vivienda: number | null;
  m3_vivienda_acs_inicial: number | null;
  m3_vivienda_acs_final: number | null;
  m3_vivienda_acs: number | null;
  kwh_vivienda_acs: number | null;
  importe_factura_electrica: number | null;
  importe_total_fijo: number | null;
  importe_total_variable: number | null;
  importe_kwh: number | null;
  importe_m3_acs: number | null;
  kwh_vivienda_calor_inicial: number | null;
  kwh_vivienda_calor_final: number | null;
  kwh_vivienda_frio_inicial: number | null;
  kwh_vivienda_frio_final: number | null;
  kwh_vivienda_calor: number | null;
  kwh_vivienda_frio: number | null;
  kwh_total_viviendas: number | null;
  enviar_email: boolean;
  id_factura_electrica: string | null;
  drive_file_id: string | null;
  kwh_m3_calentar_acs: number | null;
}

interface FilaFacturaelectricaDb {
  id: string;
  startdate: string | null;
  enddate: string | null;
  amount: number | null;
  facturada: boolean | null;
  kwh_electricos: number | null;
  factura_suministro_id: string | null;
  suministro_periodo_inicio: string | null;
  suministro_periodo_fin: string | null;
  suministro_importe: number | null;
  suministro_consumo: number | null;
  suministro_unidad_consumo: string | null;
  suministro_estado: string | null;
  suministro_clase_factura: string | null;
}

function mapearFactura(row: FilaFacturaSuministroDb): FacturaSuministroFacturable {
  return {
    id: row.id,
    numeroFactura: row.numero_factura,
    importe: row.importe,
    periodoInicio: row.periodo_inicio,
    periodoFin: row.periodo_fin,
  };
}

/**
 * Convierte una fecha impresa (`YYYY-MM-DD`) a la medianoche de Europe/Madrid
 * en SQL. El cálculo puro recibe la ventana ya calculada.
 */
export async function ventanaLecturasMadrid(
  fechaInicio: string,
  fechaFin: string,
): Promise<VentanaLecturas> {
  const { rows } = await query(
    `SELECT
       ($1::date::timestamp AT TIME ZONE 'Europe/Madrid') AS inicio,
       ($2::date::timestamp AT TIME ZONE 'Europe/Madrid') AS fin`,
    [fechaInicio, fechaFin],
  );

  const row = rows[0];
  if (!row) {
    throw new Error('No se pudo calcular la ventana de lecturas');
  }

  return {
    inicio: new Date(row.inicio),
    fin: new Date(row.fin),
  };
}

const FILTRO_FACTURA_FACTURABLE = `tipo = 'electricidad'
         AND clase_factura = 'consumo'
         AND estado = 'procesada'
         AND importe IS NOT NULL
         AND periodo_inicio IS NOT NULL
         AND periodo_fin IS NOT NULL
         AND numero_factura IS NOT NULL`;

export async function listarFacturasFacturables(
  lineaSuministroId: number,
): Promise<FacturaSuministroFacturable[]> {
  const { rows } = await query(
    `SELECT id, numero_factura, importe,
            periodo_inicio::text AS periodo_inicio,
            periodo_fin::text AS periodo_fin
       FROM facturas_suministro
      WHERE ${FILTRO_FACTURA_FACTURABLE}
        AND linea_id = $1
      ORDER BY periodo_inicio, periodo_fin, id`,
    [lineaSuministroId],
  );

  return (rows as FilaFacturaSuministroDb[]).map(mapearFactura);
}

export async function obtenerFacturaFacturable(
  id: string,
): Promise<FacturaSuministroFacturable | null> {
  const { rows } = await query(
    `SELECT id, numero_factura, importe,
            periodo_inicio::text AS periodo_inicio,
            periodo_fin::text AS periodo_fin
       FROM facturas_suministro
      WHERE id = $1
        AND ${FILTRO_FACTURA_FACTURABLE}`,
    [id],
  );

  const row = rows[0] as FilaFacturaSuministroDb | undefined;
  return row ? mapearFactura(row) : null;
}

export async function cargarVecinosFacturacion(): Promise<VecinoFacturacion[]> {
  const { rows } = await query(
    `SELECT piso, nombre, email, enviar_email, coeficiente
       FROM vecinos
      ORDER BY piso`,
  );

  return (rows as FilaVecinoDb[]).map((fila) => ({
    piso: fila.piso,
    nombre: fila.nombre,
    email: fila.email,
    enviarEmail: fila.enviar_email,
    coeficiente: fila.coeficiente,
  }));
}

/**
 * Devuelve primera y última lectura dentro de `[inicio, fin]` por contador.
 * Solo aparecen los `device_identification` con al menos una lectura en el
 * periodo; un contador retirado antes del periodo no aparece. No se rellenan
 * lecturas ausentes con 0.
 */
export async function cargarLecturasDispositivos(
  inicio: Date,
  fin: Date,
): Promise<LecturaDispositivo[]> {
  const { rows } = await query(
    `WITH dispositivos AS (
       SELECT DISTINCT ct.device_identification
         FROM contadores ct
        WHERE ct.created >= $1
          AND ct.created <= $2
     ),
     primera AS (
       SELECT DISTINCT ON (ct.device_identification)
              ct.device_identification,
              ct.device_position,
              ct.created,
              ct.energy_wh_inst_value_0_0_0::float8 AS energy_wh_inst_value_0_0_0,
              ct.energy_manufacturer_specific_02_wh_inst_value_0_0_0::float8
                AS energy_manufacturer_specific_02_wh_inst_value_0_0_0,
              ct.volume_m3_inst_value_0_1_0
         FROM contadores ct
         JOIN dispositivos d
           ON d.device_identification = ct.device_identification
        WHERE ct.created >= $1
          AND ct.created <= $2
        ORDER BY ct.device_identification, ct.created ASC
     ),
     ultima AS (
       SELECT DISTINCT ON (ct.device_identification)
              ct.device_identification,
              ct.device_position,
              ct.created,
              ct.energy_wh_inst_value_0_0_0::float8 AS energy_wh_inst_value_0_0_0,
              ct.energy_manufacturer_specific_02_wh_inst_value_0_0_0::float8
                AS energy_manufacturer_specific_02_wh_inst_value_0_0_0,
              ct.volume_m3_inst_value_0_1_0
         FROM contadores ct
         JOIN dispositivos d
           ON d.device_identification = ct.device_identification
        WHERE ct.created >= $1
          AND ct.created <= $2
        ORDER BY ct.device_identification, ct.created DESC
     )
     SELECT p.device_identification,
            p.device_position AS device_position_ini,
            u.device_position AS device_position_fin,
            p.created AS lectura_inicio,
            u.created AS lectura_fin,
            p.energy_wh_inst_value_0_0_0 AS energy_wh_calor_inicial,
            u.energy_wh_inst_value_0_0_0 AS energy_wh_calor_final,
            p.energy_manufacturer_specific_02_wh_inst_value_0_0_0
              AS energy_wh_frio_inicial,
            u.energy_manufacturer_specific_02_wh_inst_value_0_0_0
              AS energy_wh_frio_final,
            p.volume_m3_inst_value_0_1_0 AS volume_m3_acs_inicial,
            u.volume_m3_inst_value_0_1_0 AS volume_m3_acs_final
       FROM primera p
       JOIN ultima u
         ON u.device_identification = p.device_identification
      ORDER BY p.device_identification`,
    [inicio, fin],
  );

  return (rows as FilaLecturaDb[]).map((fila) => ({
    deviceIdentification: fila.device_identification,
    devicePositionIni: fila.device_position_ini,
    devicePositionFin: fila.device_position_fin,
    lecturaInicio: fila.lectura_inicio,
    lecturaFin: fila.lectura_fin,
    energyWhCalorInicial: fila.energy_wh_calor_inicial,
    energyWhCalorFinal: fila.energy_wh_calor_final,
    energyWhFrioInicial: fila.energy_wh_frio_inicial,
    energyWhFrioFinal: fila.energy_wh_frio_final,
    volumeM3AcsInicial: fila.volume_m3_acs_inicial,
    volumeM3AcsFinal: fila.volume_m3_acs_final,
  }));
}

export async function cargarFacturasHistoricas(): Promise<FacturaHistorica[]> {
  const { rows } = await query(
    `SELECT id_factura, piso, nombre, email,
            device_position_ini, device_position_fin, device_identification,
            fecha_factura_creacion, fecha_factura_inicio, fecha_factura_fin,
            fecha_lectura_inicio, fecha_lectura_fin,
            importe_vivienda_total, importe_vivienda_fijo,
            importe_vivienda_variable_calor, importe_vivienda_variable_frio,
            importe_vivienda_variable_acs, importe_vivienda_acs,
            coeficiente_vivienda, porcentaje_coeficiente_vivienda,
            m3_vivienda_acs_inicial, m3_vivienda_acs_final, m3_vivienda_acs,
            kwh_vivienda_acs::float8 AS kwh_vivienda_acs,
            importe_factura_electrica,
            importe_total_fijo, importe_total_variable, importe_kwh, importe_m3_acs,
            kwh_vivienda_calor_inicial::float8 AS kwh_vivienda_calor_inicial,
            kwh_vivienda_calor_final::float8 AS kwh_vivienda_calor_final,
            kwh_vivienda_frio_inicial::float8 AS kwh_vivienda_frio_inicial,
            kwh_vivienda_frio_final::float8 AS kwh_vivienda_frio_final,
            kwh_vivienda_calor::float8 AS kwh_vivienda_calor,
            kwh_vivienda_frio::float8 AS kwh_vivienda_frio,
            kwh_total_viviendas::float8 AS kwh_total_viviendas,
            enviar_email, id_factura_electrica, drive_file_id,
            kwh_m3_calentar_acs
       FROM facturas
      ORDER BY fecha_factura_inicio, id_factura`,
  );

  return (rows as FilaFacturaHistoricaDb[]).map((f) => {
    return {
      idFactura: f.id_factura,
      piso: f.piso,
      nombre: f.nombre,
      email: f.email,
      devicePositionIni: f.device_position_ini,
      devicePositionFin: f.device_position_fin,
      deviceIdentification: f.device_identification,
      fechaFacturaCreacion: f.fecha_factura_creacion,
      fechaFacturaInicio: f.fecha_factura_inicio,
      fechaFacturaFin: f.fecha_factura_fin,
      fechaLecturaInicio: f.fecha_lectura_inicio,
      fechaLecturaFin: f.fecha_lectura_fin,
      importeViviendaTotal: f.importe_vivienda_total,
      importeViviendaFijo: f.importe_vivienda_fijo,
      importeViviendaVariableCalor: f.importe_vivienda_variable_calor,
      importeViviendaVariableFrio: f.importe_vivienda_variable_frio,
      importeViviendaVariableAcs: f.importe_vivienda_variable_acs,
      importeViviendaAcs: f.importe_vivienda_acs,
      coeficienteVivienda: f.coeficiente_vivienda,
      porcentajeCoeficienteVivienda: f.porcentaje_coeficiente_vivienda,
      m3ViviendaAcsInicial: f.m3_vivienda_acs_inicial,
      m3ViviendaAcsFinal: f.m3_vivienda_acs_final,
      m3ViviendaAcs: f.m3_vivienda_acs,
      kwhViviendaAcs: f.kwh_vivienda_acs,
      importeFacturaElectrica: f.importe_factura_electrica,
      importeTotalFijo: f.importe_total_fijo,
      importeTotalVariable: f.importe_total_variable,
      importeKwh: f.importe_kwh,
      importeM3Acs: f.importe_m3_acs,
      kwhViviendaCalorInicial: f.kwh_vivienda_calor_inicial,
      kwhViviendaCalorFinal: f.kwh_vivienda_calor_final,
      kwhViviendaFrioInicial: f.kwh_vivienda_frio_inicial,
      kwhViviendaFrioFinal: f.kwh_vivienda_frio_final,
      kwhViviendaCalor: f.kwh_vivienda_calor,
      kwhViviendaFrio: f.kwh_vivienda_frio,
      kwhTotalViviendas: f.kwh_total_viviendas,
      enviarEmail: f.enviar_email,
      idFacturaElectrica: f.id_factura_electrica,
      driveFileId: f.drive_file_id,
      kwhM3CalentarAcs: f.kwh_m3_calentar_acs,
    };
  });
}

export async function cargarFacturaelectricaHistorica(): Promise<
  FacturaElectricaHistorica[]
> {
  const { rows } = await query(
    `SELECT fe.id,
            fe.startdate::text AS startdate,
            fe.enddate::text AS enddate,
            fe.amount,
            fe.facturada,
            fe.kwh_electricos::float8 AS kwh_electricos,
            fs.id AS factura_suministro_id,
            fs.periodo_inicio::text AS suministro_periodo_inicio,
            fs.periodo_fin::text AS suministro_periodo_fin,
            fs.importe AS suministro_importe,
            fs.consumo AS suministro_consumo,
            fs.unidad_consumo AS suministro_unidad_consumo,
            fs.estado AS suministro_estado,
            fs.clase_factura AS suministro_clase_factura
       FROM facturaelectrica fe
       LEFT JOIN facturas_suministro fs
         ON fs.numero_factura = fe.id
        AND fs.tipo = 'electricidad'
      ORDER BY fe.startdate DESC NULLS LAST, fe.id, fs.periodo_inicio NULLS LAST`,
  );

  return (rows as FilaFacturaelectricaDb[]).map((fila) => ({
    id: fila.id,
    startDate: fila.startdate,
    endDate: fila.enddate,
    amount: fila.amount,
    facturada: fila.facturada,
    kwhElectricos: fila.kwh_electricos,
    facturaSuministroId: fila.factura_suministro_id,
    suministroPeriodoInicio: fila.suministro_periodo_inicio,
    suministroPeriodoFin: fila.suministro_periodo_fin,
    suministroImporte: fila.suministro_importe,
    suministroConsumo: fila.suministro_consumo,
    suministroUnidadConsumo: fila.suministro_unidad_consumo,
    suministroEstado: fila.suministro_estado,
    suministroClaseFactura: fila.suministro_clase_factura,
  }));
}

export async function facturaYaFacturadaPorN8n(
  numeroFactura: string,
): Promise<boolean> {
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM facturaelectrica
        WHERE id = $1
          AND facturada = true
     ) AS facturada`,
    [numeroFactura],
  );

  return rows[0]?.facturada === true;
}
