import { query } from '../../db';
import type { LineaSuministro, ReglaCorreo, TipoSuministro } from './tipos';

export type EstadoFactura = 'procesada' | 'revisar' | 'error';
export type UnidadConsumo = 'kWh' | 'm3';
export type ClaseFactura = 'consumo' | 'especial';
export type EstadoEmail = 'procesado' | 'ignorado' | 'error';

// Fila de `facturas_suministro`. En TS camelCase; el SQL usa snake_case.
export interface FilaFactura {
  clave: string;
  tipo: TipoSuministro;
  proveedor: string;
  lineaId: number | null;
  numeroFactura: string | null;
  referencia: string | null;
  periodoInicio: string | null;
  periodoFin: string | null;
  fechaEmision: string | null;
  importe: number | null;
  moneda: string;
  consumo: number | null;
  unidadConsumo: UnidadConsumo | null;
  driveFileId: string | null;
  nombreArchivo: string | null;
  emailMessageId: string | null;
  estado: EstadoFactura;
  motivoEstado: string | null;
  claseFactura: ClaseFactura;
  datos: Record<string, unknown>;
}

// Fila de `emails_procesados` que se registra al terminar con un correo.
// El pipeline solo conoce el `messageId` y el estado; el resto es opcional.
export interface EmailProcesado {
  messageId: string;
  reglaId?: number | null;
  fechaCorreo?: Date | null;
  remitente?: string | null;
  asunto?: string | null;
  estado: EstadoEmail;
  motivo?: string | null;
}

interface FilaReglaDb {
  id: number;
  nombre: string;
  activa: boolean;
  tipo: TipoSuministro;
  proveedor: string;
  remitente: string | null;
  asunto: string | null;
  carpeta_imap: string | null;
  modo: 'adjunto' | 'enlace';
  adjunto_patron: string | null;
  enlace_selector: string | null;
  parser: string;
  prioridad: number;
  ultima_sincronizacion: Date | null;
}

interface FilaLineaDb {
  id: number;
  tipo: TipoSuministro;
  referencia: string;
  nombre: string;
  carpeta_drive: string;
  color: string | null;
  activa: boolean;
}

export async function cargarReglas(): Promise<ReglaCorreo[]> {
  const { rows } = await query(
    `SELECT id, nombre, activa, tipo, proveedor, remitente, asunto,
            carpeta_imap, modo, adjunto_patron, enlace_selector, parser,
            prioridad, ultima_sincronizacion
       FROM reglas_correo
      WHERE activa = TRUE
      ORDER BY prioridad, id`,
  );

  return (rows as FilaReglaDb[]).map((fila) => ({
    id: fila.id,
    nombre: fila.nombre,
    activa: fila.activa,
    tipo: fila.tipo,
    proveedor: fila.proveedor,
    remitente: fila.remitente,
    asunto: fila.asunto,
    carpetaImap: fila.carpeta_imap,
    modo: fila.modo,
    adjuntoPatron: fila.adjunto_patron,
    enlaceSelector: fila.enlace_selector,
    parser: fila.parser,
    prioridad: fila.prioridad,
    ultimaSincronizacion: fila.ultima_sincronizacion,
  }));
}

export async function cargarLineas(): Promise<LineaSuministro[]> {
  const { rows } = await query(
    `SELECT id, tipo, referencia, nombre, carpeta_drive, color, activa
       FROM lineas_suministro
      ORDER BY id`,
  );

  return (rows as FilaLineaDb[]).map((fila) => ({
    id: fila.id,
    tipo: fila.tipo,
    referencia: fila.referencia,
    nombre: fila.nombre,
    carpetaDrive: fila.carpeta_drive,
    color: fila.color,
    activa: fila.activa,
  }));
}

/**
 * Indica si el correo ya está resuelto y no debe reintentarse: lo están los
 * estados terminales (`procesado`, `ignorado`) y un `error` que ya agotó los
 * intentos. Un `error` con menos de 3 intentos devuelve `false` para que la
 * siguiente pasada lo reintente.
 */
export async function existeEmail(messageId: string): Promise<boolean> {
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM emails_procesados
        WHERE message_id = $1
          AND (
            estado IN ('procesado', 'ignorado')
            OR (estado = 'error' AND intentos >= 3)
          )
     ) AS existe`,
    [messageId],
  );

  return rows[0]?.existe === true;
}

/** Indica si ya hay una factura registrada para ese archivo de Drive. */
export async function existeFacturaPorDriveFileId(
  driveFileId: string,
): Promise<boolean> {
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM facturas_suministro WHERE drive_file_id = $1
     ) AS existe`,
    [driveFileId],
  );

  return rows[0]?.existe === true;
}

/** Indica si ya hay una factura registrada con esa clave natural. */
export async function existeFacturaPorClave(clave: string): Promise<boolean> {
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM facturas_suministro WHERE clave = $1
     ) AS existe`,
    [clave],
  );

  return rows[0]?.existe === true;
}

/** Devuelve el `drive_file_id` ya archivado para una factura, si lo hay. */
export async function obtenerDriveFileId(clave: string): Promise<string | null> {
  const { rows } = await query(
    'SELECT drive_file_id FROM facturas_suministro WHERE clave = $1',
    [clave],
  );

  const fileId = rows[0]?.drive_file_id;
  return typeof fileId === 'string' && fileId !== '' ? fileId : null;
}

export interface FacturaSinConsumo {
  id: string;
  proveedor: string;
  driveFileId: string;
  datos: Record<string, unknown>;
}

/**
 * Facturas eléctricas con consumo pendiente de leer y PDF ya archivado.
 * `datos.consumoRevisado` evita reintentar cada hora las que no tienen consumo
 * (por ejemplo, suministros sin energía facturada).
 */
export async function cargarFacturasSinConsumo(
  limite: number,
): Promise<FacturaSinConsumo[]> {
  const { rows } = await query(
    `SELECT id, proveedor, drive_file_id, datos
       FROM facturas_suministro
      WHERE tipo = 'electricidad'
        AND consumo IS NULL
        AND drive_file_id IS NOT NULL
        AND COALESCE((datos->>'consumoRevisado')::boolean, FALSE) = FALSE
      ORDER BY periodo_inicio NULLS LAST, id
      LIMIT $1`,
    [limite],
  );

  return (rows as Array<{
    id: string;
    proveedor: string;
    drive_file_id: string;
    datos: Record<string, unknown> | null;
  }>).map((fila) => ({
    id: fila.id,
    proveedor: fila.proveedor,
    driveFileId: fila.drive_file_id,
    datos: fila.datos ?? {},
  }));
}

/** Actualiza solo el consumo y marca la factura como revisada. */
export async function actualizarConsumoFactura(
  id: string,
  consumo: number | null,
  unidad: UnidadConsumo | null,
  datos: Record<string, unknown>,
): Promise<void> {
  await query(
    `UPDATE facturas_suministro
        SET consumo = $2,
            unidad_consumo = $3,
            datos = $4::jsonb,
            updated_at = NOW()
      WHERE id = $1`,
    [id, consumo, unidad, JSON.stringify(datos)],
  );
}

export async function upsertFactura(fila: FilaFactura): Promise<void> {
  await query(
    `INSERT INTO facturas_suministro
       (clave, tipo, proveedor, linea_id, numero_factura, referencia,
        periodo_inicio, periodo_fin, fecha_emision, importe, moneda, consumo,
        unidad_consumo, drive_file_id, nombre_archivo, email_message_id,
        estado, motivo_estado, datos, clase_factura)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
             $14, $15, $16, $17, $18, $19, $20)
     ON CONFLICT (clave) DO UPDATE SET
       tipo = EXCLUDED.tipo,
       proveedor = EXCLUDED.proveedor,
       linea_id = EXCLUDED.linea_id,
       numero_factura = EXCLUDED.numero_factura,
       referencia = EXCLUDED.referencia,
       periodo_inicio = EXCLUDED.periodo_inicio,
       periodo_fin = EXCLUDED.periodo_fin,
       fecha_emision = EXCLUDED.fecha_emision,
       importe = EXCLUDED.importe,
       moneda = EXCLUDED.moneda,
       consumo = EXCLUDED.consumo,
       unidad_consumo = EXCLUDED.unidad_consumo,
       drive_file_id = COALESCE(EXCLUDED.drive_file_id, facturas_suministro.drive_file_id),
       nombre_archivo = EXCLUDED.nombre_archivo,
       email_message_id = EXCLUDED.email_message_id,
       estado = EXCLUDED.estado,
       motivo_estado = EXCLUDED.motivo_estado,
       datos = EXCLUDED.datos,
       clase_factura = EXCLUDED.clase_factura,
       updated_at = NOW()`,
    [
      fila.clave,
      fila.tipo,
      fila.proveedor,
      fila.lineaId,
      fila.numeroFactura,
      fila.referencia,
      fila.periodoInicio,
      fila.periodoFin,
      fila.fechaEmision,
      fila.importe,
      fila.moneda,
      fila.consumo,
      fila.unidadConsumo,
      fila.driveFileId,
      fila.nombreArchivo,
      fila.emailMessageId,
      fila.estado,
      fila.motivoEstado,
      JSON.stringify(fila.datos),
      fila.claseFactura,
    ],
  );
}

export async function marcarEmail(fila: EmailProcesado): Promise<void> {
  await query(
    `INSERT INTO emails_procesados
       (message_id, regla_id, fecha_correo, remitente, asunto, estado, motivo, intentos)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 1)
     ON CONFLICT (message_id) DO UPDATE SET
       estado = EXCLUDED.estado,
       motivo = EXCLUDED.motivo,
       intentos = emails_procesados.intentos + 1,
       updated_at = NOW()`,
    [
      fila.messageId,
      fila.reglaId ?? null,
      fila.fechaCorreo ?? null,
      fila.remitente ?? null,
      fila.asunto ?? null,
      fila.estado,
      fila.motivo ?? null,
    ],
  );
}

export async function actualizarSincronizacion(
  reglaId: number,
  fecha: Date | string | null,
): Promise<void> {
  await query(
    'UPDATE reglas_correo SET ultima_sincronizacion = $2 WHERE id = $1',
    [reglaId, fecha],
  );
}
