import { query } from '../../db';

/**
 * Contrato de lectura de facturas (tablas nuevas `facturacion_recibos` /
 * `facturacion_periodos`). Los nombres de campos y tipos son los mismos que
 * devuelve el modo legacy desde `facturas` (frontend y Home Assistant).
 */

export interface FacturaApi {
  id_factura: string;
  periodo: string;
  importe_total: number | null;
  importe_fijo: number | null;
  kwh_calor: number | null;
  kwh_frio: number | null;
  kwh_acs: number | null;
  m3_acs: number | null;
  importe_calor: number | null;
  importe_frio: number | null;
  importe_variable_acs: number | null;
  importe_acs: number | null;
  fecha_factura_inicio: string;
  fecha_factura_fin: string;
  tiene_pdf: boolean;
}

export interface FacturaAdmin extends FacturaApi {
  piso: string;
}

export type FacturaVecinoAdmin = Omit<FacturaAdmin, 'tiene_pdf'>;

export interface FacturaDetalleAdmin {
  piso: string;
  periodo: string;
  kwh_calor: number | null;
  kwh_frio: number | null;
  kwh_acs: number | null;
  m3_acs: number | null;
  importe_total: number | null;
  importe_calor: number | null;
  importe_frio: number | null;
  importe_variable_acs: number | null;
  importe_acs: number | null;
  fecha_factura_inicio: string;
  fecha_factura_fin: string;
}

export interface CopFila {
  id: string;
  startdate: string | null;
  enddate: string | null;
  amount: number | null;
  kwh_electricos: number | null;
  kwh_termicos: number | null;
  cop: number | null;
}

interface FilaFacturaApiDb {
  id_factura: string;
  periodo: string;
  importe_total: number | null;
  importe_fijo: number | null;
  kwh_calor: number | null;
  kwh_frio: number | null;
  kwh_acs: number | null;
  m3_acs: number | null;
  importe_calor: number | null;
  importe_frio: number | null;
  importe_variable_acs: number | null;
  importe_acs: number | null;
  fecha_factura_inicio: string;
  fecha_factura_fin: string;
  tiene_pdf: boolean;
}

interface FilaFacturaAdminDb extends FilaFacturaApiDb {
  piso: string;
}

type FilaFacturaVecinoAdminDb = Omit<FilaFacturaAdminDb, 'tiene_pdf'>;

interface FilaDetalleAdminDb {
  piso: string;
  periodo: string;
  kwh_calor: number | null;
  kwh_frio: number | null;
  kwh_acs: number | null;
  m3_acs: number | null;
  importe_total: number | null;
  importe_calor: number | null;
  importe_frio: number | null;
  importe_variable_acs: number | null;
  importe_acs: number | null;
  fecha_factura_inicio: string;
  fecha_factura_fin: string;
}

interface FilaDescargaDb {
  piso: string;
  drive_file_id: string | null;
}

interface FilaCopDb {
  id: string;
  startdate: string | null;
  enddate: string | null;
  amount: number | null;
  kwh_electricos: number | null;
  kwh_termicos: number | null;
  cop: number | null;
}

/**
 * Único punto de conversión numérica del mapeo: `pg` ya devuelve `numeric`
 * como `number` (parser 1700 en `db.ts`), y el SQL también castea a `float8`
 * para no depender de esa configuración. Se preserva `null`.
 */
function numeroONull(valor: number | null | undefined): number | null {
  if (valor === null || valor === undefined) return null;
  return typeof valor === 'number' ? valor : Number(valor);
}

function mapearFacturaApi(fila: FilaFacturaApiDb): FacturaApi {
  return {
    id_factura: fila.id_factura,
    periodo: fila.periodo,
    importe_total: numeroONull(fila.importe_total),
    importe_fijo: numeroONull(fila.importe_fijo),
    kwh_calor: numeroONull(fila.kwh_calor),
    kwh_frio: numeroONull(fila.kwh_frio),
    kwh_acs: numeroONull(fila.kwh_acs),
    m3_acs: numeroONull(fila.m3_acs),
    importe_calor: numeroONull(fila.importe_calor),
    importe_frio: numeroONull(fila.importe_frio),
    importe_variable_acs: numeroONull(fila.importe_variable_acs),
    importe_acs: numeroONull(fila.importe_acs),
    fecha_factura_inicio: fila.fecha_factura_inicio,
    fecha_factura_fin: fila.fecha_factura_fin,
    tiene_pdf: fila.tiene_pdf === true,
  };
}

function mapearFacturaAdmin(fila: FilaFacturaAdminDb): FacturaAdmin {
  return {
    ...mapearFacturaApi(fila),
    piso: fila.piso,
  };
}

function mapearDetalleAdmin(fila: FilaDetalleAdminDb): FacturaDetalleAdmin {
  return {
    piso: fila.piso,
    periodo: fila.periodo,
    kwh_calor: numeroONull(fila.kwh_calor),
    kwh_frio: numeroONull(fila.kwh_frio),
    kwh_acs: numeroONull(fila.kwh_acs),
    m3_acs: numeroONull(fila.m3_acs),
    importe_total: numeroONull(fila.importe_total),
    importe_calor: numeroONull(fila.importe_calor),
    importe_frio: numeroONull(fila.importe_frio),
    importe_variable_acs: numeroONull(fila.importe_variable_acs),
    importe_acs: numeroONull(fila.importe_acs),
    fecha_factura_inicio: fila.fecha_factura_inicio,
    fecha_factura_fin: fila.fecha_factura_fin,
  };
}

function mapearCop(fila: FilaCopDb): CopFila {
  return {
    id: fila.id,
    startdate: fila.startdate,
    enddate: fila.enddate,
    amount: numeroONull(fila.amount),
    kwh_electricos: numeroONull(fila.kwh_electricos),
    kwh_termicos: numeroONull(fila.kwh_termicos),
    cop: numeroONull(fila.cop),
  };
}

const COLUMNAS_FACTURA = `
  r.id_factura,
  p.fecha_inicio AS periodo,
  r.importe_total::float8 AS importe_total,
  r.importe_fijo::float8 AS importe_fijo,
  r.kwh_calor::float8 AS kwh_calor,
  r.kwh_frio::float8 AS kwh_frio,
  r.kwh_acs::float8 AS kwh_acs,
  r.m3_acs::float8 AS m3_acs,
  r.importe_variable_calor::float8 AS importe_calor,
  r.importe_variable_frio::float8 AS importe_frio,
  r.importe_variable_acs::float8 AS importe_variable_acs,
  r.importe_acs::float8 AS importe_acs,
  p.fecha_inicio AS fecha_factura_inicio,
  p.fecha_fin AS fecha_factura_fin`;

export async function listarFacturasPiso(piso: string): Promise<FacturaApi[]> {
  const { rows } = await query(
    `SELECT ${COLUMNAS_FACTURA},
            (r.drive_file_id IS NOT NULL) AS tiene_pdf
       FROM facturacion_recibos r
       JOIN facturacion_periodos p ON p.id = r.periodo_id
      WHERE r.piso = $1
      ORDER BY p.fecha_inicio DESC`,
    [piso],
  );

  return (rows as FilaFacturaApiDb[]).map(mapearFacturaApi);
}

export async function obtenerFacturaDescarga(
  idFactura: string,
  piso?: string | null,
  esAdmin?: boolean,
): Promise<{ piso: string; driveFileId: string | null } | null> {
  const { rows } = await query(
    `SELECT r.piso, r.drive_file_id
       FROM facturacion_recibos r
      WHERE r.id_factura = $1`,
    [idFactura],
  );

  const fila = rows[0] as FilaDescargaDb | undefined;
  if (!fila) return null;

  if (esAdmin !== true) {
    if (!piso || fila.piso !== piso) return null;
  }

  return { piso: fila.piso, driveFileId: fila.drive_file_id };
}

export async function listarFacturasAdmin(): Promise<FacturaAdmin[]> {
  const { rows } = await query(
    `SELECT ${COLUMNAS_FACTURA},
            r.piso,
            (r.drive_file_id IS NOT NULL) AS tiene_pdf
       FROM facturacion_recibos r
       JOIN facturacion_periodos p ON p.id = r.periodo_id
      ORDER BY p.fecha_inicio DESC, r.piso ASC`,
  );

  return (rows as FilaFacturaAdminDb[]).map(mapearFacturaAdmin);
}

export async function obtenerDetalleFacturasAdmin(
  idFactura: string,
): Promise<FacturaDetalleAdmin[]> {
  const { rows } = await query(
    `SELECT r.piso,
            p.fecha_inicio AS periodo,
            r.kwh_calor::float8 AS kwh_calor,
            r.kwh_frio::float8 AS kwh_frio,
            r.kwh_acs::float8 AS kwh_acs,
            r.m3_acs::float8 AS m3_acs,
            r.importe_total::float8 AS importe_total,
            r.importe_variable_calor::float8 AS importe_calor,
            r.importe_variable_frio::float8 AS importe_frio,
            r.importe_variable_acs::float8 AS importe_variable_acs,
            r.importe_acs::float8 AS importe_acs,
            p.fecha_inicio AS fecha_factura_inicio,
            p.fecha_fin AS fecha_factura_fin
       FROM facturacion_recibos r
       JOIN facturacion_periodos p ON p.id = r.periodo_id
      WHERE r.id_factura = $1
      ORDER BY r.piso ASC`,
    [idFactura],
  );

  return (rows as FilaDetalleAdminDb[]).map(mapearDetalleAdmin);
}

export async function obtenerCop(): Promise<CopFila[]> {
  const { rows } = await query(
    `SELECT
       fe.id,
       fe.startdate,
       fe.enddate,
       fe.amount::float8 AS amount,
       NULLIF(MAX(fs.consumo), 0)::float8 AS kwh_electricos,
       MAX(p.kwh_total_viviendas)::float8 AS kwh_termicos,
       CASE WHEN MAX(fs.consumo) > 0 AND MAX(p.kwh_total_viviendas) IS NOT NULL
         THEN ROUND(MAX(p.kwh_total_viviendas)::numeric / MAX(fs.consumo)::numeric, 2)
         ELSE NULL
       END AS cop
     FROM facturaelectrica fe
     LEFT JOIN facturacion_periodos p
       ON p.numero_factura_electrica = fe.id
     LEFT JOIN facturas_suministro fs
       ON fs.id = p.factura_suministro_id
      AND fs.numero_factura = p.numero_factura_electrica
      AND fs.tipo = 'electricidad'
      AND fs.clase_factura = 'consumo'
      AND fs.estado = 'procesada'
      AND fs.unidad_consumo = 'kWh'
     GROUP BY fe.id, fe.startdate, fe.enddate
     ORDER BY fe.startdate DESC`,
  );

  return (rows as FilaCopDb[]).map(mapearCop);
}

export async function listarFacturasVecinoAdmin(
  piso: string,
): Promise<FacturaVecinoAdmin[]> {
  const { rows } = await query(
    `SELECT ${COLUMNAS_FACTURA},
            r.piso
       FROM facturacion_recibos r
       JOIN facturacion_periodos p ON p.id = r.periodo_id
      WHERE r.piso = $1
      ORDER BY p.fecha_inicio DESC`,
    [piso],
  );

  return (rows as FilaFacturaVecinoAdminDb[]).map((fila) => {
    const factura = mapearFacturaApi({ ...fila, tiene_pdf: false });
    return {
      id_factura: factura.id_factura,
      piso: fila.piso,
      periodo: factura.periodo,
      importe_total: factura.importe_total,
      importe_fijo: factura.importe_fijo,
      kwh_calor: factura.kwh_calor,
      kwh_frio: factura.kwh_frio,
      kwh_acs: factura.kwh_acs,
      m3_acs: factura.m3_acs,
      importe_calor: factura.importe_calor,
      importe_frio: factura.importe_frio,
      importe_variable_acs: factura.importe_variable_acs,
      importe_acs: factura.importe_acs,
      fecha_factura_inicio: factura.fecha_factura_inicio,
      fecha_factura_fin: factura.fecha_factura_fin,
    };
  });
}
