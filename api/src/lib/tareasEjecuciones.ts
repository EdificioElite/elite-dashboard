import { query } from '../db';
import type { EntradaLog } from './capturaLog';

export type OutcomeEjecucion = 'success' | 'error';

export interface ErrorDetalle {
  tipo: string;
  stack: string | null;
  detalle: Record<string, unknown> | null;
}

export interface EjecucionTareaInput {
  tarea: string;
  inicio: string;
  fin: string;
  duracionMs: number;
  outcome: OutcomeEjecucion;
  errorMensaje: string | null;
  errorDetalle: ErrorDetalle | null;
  log: EntradaLog[];
}

export interface ErrorEjecucion {
  mensaje: string;
  tipo: string | null;
  stack: string | null;
  detalle: Record<string, unknown> | null;
}

export interface EjecucionTarea {
  id: number;
  tarea: string;
  inicio: string;
  fin: string;
  duracionMs: number;
  outcome: OutcomeEjecucion;
  error: ErrorEjecucion | null;
  log: EntradaLog[];
}

export interface ResumenEjecucion {
  tarea: string;
  inicio: string;
  fin: string;
  duracionMs: number;
  outcome: OutcomeEjecucion;
  error: ErrorEjecucion | null;
}

export const RETENCION_EJECUCIONES = 20;
export const MAX_BYTES_DETALLE_ERROR = 16 * 1024;
const MAX_ITEMS_ARRAY = 200;
const MAX_LARGO_STRING = 4096;

function valorSeguro(valor: unknown, vistos: WeakSet<object>, profundidad: number): unknown {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'string') {
    return valor.length > MAX_LARGO_STRING
      ? `${valor.slice(0, MAX_LARGO_STRING)}… [truncado]`
      : valor;
  }
  if (typeof valor === 'number' || typeof valor === 'boolean') return valor;
  if (typeof valor === 'bigint') return valor.toString();
  if (typeof valor === 'function' || typeof valor === 'symbol') return undefined;
  if (profundidad > 10) return '[Profundidad máxima]';
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor.toISOString();
  if (valor instanceof RegExp) return valor.toString();
  if (Buffer.isBuffer(valor)) return { tipo: 'Buffer', bytes: valor.length };
  if (ArrayBuffer.isView(valor)) {
    const nombre = (valor as { constructor?: { name?: string } }).constructor?.name ?? 'Binario';
    const bytes = (valor as { byteLength?: number }).byteLength ?? 0;
    return { tipo: nombre, bytes };
  }
  if (valor instanceof Error) {
    let tipo = 'Error';
    let mensaje = '';
    let stack: string | null = null;
    try { tipo = valor.name || 'Error'; } catch { /* no legible */ }
    try { mensaje = valor.message; } catch { mensaje = 'Error no serializable'; }
    try { stack = typeof valor.stack === 'string' ? valor.stack : null; } catch { stack = null; }
    return { tipo, mensaje, stack };
  }
  if (typeof valor === 'object') {
    if (vistos.has(valor)) return '[Circular]';
    vistos.add(valor);
    try {
      if (Array.isArray(valor)) {
        const salida = valor
          .slice(0, MAX_ITEMS_ARRAY)
          .map((v) => valorSeguro(v, vistos, profundidad + 1) ?? null);
        if (valor.length > MAX_ITEMS_ARRAY) salida.push(`… [${valor.length - MAX_ITEMS_ARRAY} elementos truncados]`);
        return salida;
      }
      const salida: Record<string, unknown> = {};
      for (const [clave, v] of Object.entries(valor as Record<string, unknown>)) {
        try {
          const seguro = valorSeguro(v, vistos, profundidad + 1);
          if (seguro !== undefined) salida[clave] = seguro;
        } catch {
          salida[clave] = '[No legible]';
        }
      }
      return salida;
    } finally {
      vistos.delete(valor);
    }
  }
  try {
    return String(valor);
  } catch {
    return '[No serializable]';
  }
}

function limitarDetalle(props: Record<string, unknown>): Record<string, unknown> {
  let texto: string;
  try {
    texto = JSON.stringify(props) ?? '{}';
  } catch {
    return { truncado: true };
  }
  if (Buffer.byteLength(texto, 'utf8') <= MAX_BYTES_DETALLE_ERROR) return props;

  let corte = Math.min(texto.length, MAX_BYTES_DETALLE_ERROR);
  while (corte > 0) {
    const parcial = texto.slice(0, corte);
    const objeto = { truncado: true, parcial };
    if (Buffer.byteLength(JSON.stringify(objeto), 'utf8') <= MAX_BYTES_DETALLE_ERROR) return objeto;
    corte = Math.floor(corte * 0.8);
  }
  return { truncado: true, parcial: '' };
}

export function serializarError(err: unknown): { mensaje: string; detalle: ErrorDetalle } {
  let mensaje: string;
  try {
    mensaje = err instanceof Error ? err.message : String(err);
    if (typeof mensaje !== 'string') mensaje = 'Error no serializable';
  } catch {
    mensaje = 'Error no serializable';
  }

  let tipo = 'Error';
  let stack: string | null = null;
  try {
    if (err instanceof Error) {
      tipo = err.name || 'Error';
      stack = typeof err.stack === 'string' ? err.stack : null;
    }
  } catch {
    tipo = 'Error';
    stack = null;
  }

  let detalle: Record<string, unknown> | null = null;
  try {
    if (err && typeof err === 'object') {
      const props: Record<string, unknown> = {};
      let claves: string[] = [];
      try {
        claves = Object.keys(err as object);
      } catch {
        claves = [];
      }
      for (const clave of claves) {
        if (clave === 'name' || clave === 'message' || clave === 'stack') continue;
        try {
          const valor = (err as Record<string, unknown>)[clave];
          const seguro = valorSeguro(valor, new WeakSet<object>(), 0);
          if (seguro !== undefined) props[clave] = seguro;
        } catch {
          props[clave] = '[No legible]';
        }
      }
      if (Object.keys(props).length > 0) detalle = limitarDetalle(props);
    }
  } catch {
    detalle = null;
  }

  return { mensaje, detalle: { tipo, stack, detalle } };
}

function parseJson(valor: unknown): unknown {
  if (typeof valor !== 'string') return valor;
  try {
    return JSON.parse(valor);
  } catch {
    return null;
  }
}

function aIso(valor: Date | string): string {
  return new Date(valor).toISOString();
}

function construirError(
  outcome: OutcomeEjecucion,
  errorMensaje: string | null,
  errorDetalleRaw: unknown,
): ErrorEjecucion | null {
  if (outcome !== 'error' && errorMensaje === null) return null;
  const detalleRaw = parseJson(errorDetalleRaw) as Partial<ErrorDetalle> | null;
  return {
    mensaje: errorMensaje ?? 'Error desconocido',
    tipo: typeof detalleRaw?.tipo === 'string' ? detalleRaw.tipo : null,
    stack: typeof detalleRaw?.stack === 'string' ? detalleRaw.stack : null,
    detalle:
      detalleRaw?.detalle && typeof detalleRaw.detalle === 'object'
        ? (detalleRaw.detalle as Record<string, unknown>)
        : null,
  };
}

export async function guardarEjecucion(datos: EjecucionTareaInput): Promise<number> {
  const insercion = await query(
    `INSERT INTO tareas_ejecuciones
       (tarea, inicio, fin, duracion_ms, outcome, error_mensaje, error_detalle, log)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      datos.tarea,
      datos.inicio,
      datos.fin,
      datos.duracionMs,
      datos.outcome,
      datos.errorMensaje,
      datos.errorDetalle ? JSON.stringify(datos.errorDetalle) : null,
      JSON.stringify(datos.log),
    ],
  );

  await query(
    `DELETE FROM tareas_ejecuciones
      WHERE tarea = $1
        AND id NOT IN (
          SELECT id FROM tareas_ejecuciones
           WHERE tarea = $1
           ORDER BY inicio DESC, id DESC
           LIMIT $2
        )`,
    [datos.tarea, RETENCION_EJECUCIONES],
  );

  return Number(insercion.rows[0].id);
}

interface FilaEjecucion {
  id: number;
  tarea: string;
  inicio: Date | string;
  fin: Date | string;
  duracion_ms: number;
  outcome: OutcomeEjecucion;
  error_mensaje: string | null;
  error_detalle: unknown;
  log: unknown;
}

export async function obtenerUltimaEjecucion(tarea: string): Promise<EjecucionTarea | null> {
  const res = await query(
    `SELECT id, tarea, inicio, fin, duracion_ms, outcome, error_mensaje, error_detalle, log
       FROM tareas_ejecuciones
      WHERE tarea = $1
      ORDER BY inicio DESC, id DESC
      LIMIT 1`,
    [tarea],
  );
  const fila = res.rows[0] as FilaEjecucion | undefined;
  if (!fila) return null;

  const logRaw = parseJson(fila.log);
  const log = Array.isArray(logRaw) ? (logRaw as EntradaLog[]) : [];
  return {
    id: Number(fila.id),
    tarea: fila.tarea,
    inicio: aIso(fila.inicio),
    fin: aIso(fila.fin),
    duracionMs: Number(fila.duracion_ms),
    outcome: fila.outcome,
    error: construirError(fila.outcome, fila.error_mensaje, fila.error_detalle),
    log,
  };
}

interface FilaResumen {
  tarea: string;
  inicio: Date | string;
  fin: Date | string;
  duracion_ms: number;
  outcome: OutcomeEjecucion;
  error_mensaje: string | null;
  error_detalle: unknown;
}

export async function obtenerUltimasPorTarea(): Promise<ResumenEjecucion[]> {
  const res = await query(
    `SELECT DISTINCT ON (tarea)
            tarea, inicio, fin, duracion_ms, outcome, error_mensaje, error_detalle
       FROM tareas_ejecuciones
      ORDER BY tarea, inicio DESC, id DESC`,
  );
  return (res.rows as FilaResumen[]).map((fila) => ({
    tarea: fila.tarea,
    inicio: aIso(fila.inicio),
    fin: aIso(fila.fin),
    duracionMs: Number(fila.duracion_ms),
    outcome: fila.outcome,
    error: construirError(fila.outcome, fila.error_mensaje, fila.error_detalle),
  }));
}
