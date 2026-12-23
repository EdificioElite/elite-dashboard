import cron from 'node-cron';
import { PoolClient } from 'pg';
import { pool } from '../db';
import { config } from '../config';
import { logger } from './logger';
import { ejecutarConCaptura } from './capturaLog';
import {
  guardarEjecucion as guardarEjecucionPorDefecto,
  serializarError,
  type EjecucionTareaInput,
  type OutcomeEjecucion,
} from './tareasEjecuciones';
import {
  tareasEjecucionesTotal,
  tareasUltimaEjecucionTimestamp,
  tareasDuracionSegundos,
  tareasEnCurso,
} from './metrics';

const LOCK_NAMESPACE = 'dashboard-tareas';

export interface TareaProgramada {
  nombre: string;
  expresion: string;
  handler: () => Promise<void>;
}

export interface EstadoTarea {
  nombre: string;
  expresion: string;
  ultimaEjecucion: string | null;
  ultimoIntento: string | null;
  duracionMs: number | null;
  ultimoOutcome: 'success' | 'error' | 'skipped' | null;
  enCurso: boolean;
  ultimoError: string | null;
}

export interface Planificador {
  registrarTarea(tarea: TareaProgramada): void;
  iniciar(): void;
  detener(): void;
  ejecutar(tarea: TareaProgramada): Promise<void>;
  tareas(): TareaProgramada[];
  estado(): EstadoTarea[];
}

export interface Dependencias {
  pool?: { connect: () => Promise<PoolClient> };
  cron?: typeof cron;
  timezone?: string;
  guardarEjecucion?: (datos: EjecucionTareaInput) => Promise<unknown>;
}

export interface PoolLockTarea {
  connect: () => Promise<PoolClient>;
}

export type ResultadoConLock<T> =
  | { ejecutada: true; resultado: T }
  | { ejecutada: false };

/**
 * Ejecuta `fn` bajo el advisory lock de sesión de la tarea. La conexión se
 * libera siempre; si falla el unlock se destruye para no devolver al pool una
 * sesión con el lock vivo. Si el lock está ocupado devuelve `ejecutada:false`.
 */
export async function conLockDeTarea<T>(
  nombre: string,
  fn: () => Promise<T>,
  deps: { pool?: PoolLockTarea } = {},
): Promise<ResultadoConLock<T>> {
  const db = deps.pool ?? pool;
  const cliente = await db.connect();
  let bloqueada = false;
  let errorLiberacion: Error | null = null;

  try {
    const resultado = await cliente.query(
      'SELECT pg_try_advisory_lock(hashtext($1), hashtext($2)) AS locked',
      [LOCK_NAMESPACE, nombre],
    );
    bloqueada = resultado.rows[0]?.locked === true;

    if (!bloqueada) {
      return { ejecutada: false };
    }

    const valor = await fn();
    return { ejecutada: true, resultado: valor };
  } finally {
    if (bloqueada) {
      try {
        await cliente.query(
          'SELECT pg_advisory_unlock(hashtext($1), hashtext($2))',
          [LOCK_NAMESPACE, nombre],
        );
      } catch (err) {
        errorLiberacion = err as Error;
        logger.error({ err, job: nombre }, 'Tarea: fallo al liberar el lock');
      }
    }
    try {
      if (errorLiberacion) {
        // Destruir la conexión si el unlock falló: si vuelve al pool,
        // el lock de sesión seguiría vivo y la tarea no volvería a correr.
        cliente.release(errorLiberacion);
      } else {
        cliente.release();
      }
    } catch (err) {
      logger.error({ err, job: nombre }, 'Tarea: fallo al devolver la conexión al pool');
    }
  }
}

export function crearPlanificador(deps: Dependencias = {}): Planificador {
  const db = deps.pool ?? pool;
  const cronLib = deps.cron ?? cron;
  const timezone = deps.timezone ?? config.schedulerTimezone;
  const guardarEjecucion = deps.guardarEjecucion ?? guardarEjecucionPorDefecto;

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
  } catch {
    throw new Error(`Zona horaria inválida para el planificador: ${timezone}`);
  }

  const tareasRegistradas = new Map<string, TareaProgramada>();
  const estadoTareas = new Map<string, EstadoTarea>();
  const programadas: Array<{ stop: () => void }> = [];
  let iniciado = false;

  function actualizarEstado(nombre: string, cambios: Partial<EstadoTarea>): void {
    const actual = estadoTareas.get(nombre);
    if (actual) Object.assign(actual, cambios);
  }

  function mensajeError(err: unknown): string {
    return serializarError(err).mensaje;
  }

  function inicializarEstado(tarea: TareaProgramada): void {
    if (estadoTareas.has(tarea.nombre)) return;
    estadoTareas.set(tarea.nombre, {
      nombre: tarea.nombre,
      expresion: tarea.expresion,
      ultimaEjecucion: null,
      ultimoIntento: null,
      duracionMs: null,
      ultimoOutcome: null,
      enCurso: false,
      ultimoError: null,
    });
  }

  function registrarTarea(tarea: TareaProgramada): void {
    if (iniciado) {
      throw new Error('No se pueden registrar tareas después de iniciar el planificador');
    }
    if (tareasRegistradas.has(tarea.nombre)) {
      throw new Error(`Tarea duplicada: ${tarea.nombre}`);
    }
    if (!cronLib.validate(tarea.expresion)) {
      throw new Error(`Expresión cron inválida para ${tarea.nombre}: ${tarea.expresion}`);
    }
    tareasRegistradas.set(tarea.nombre, tarea);
    inicializarEstado(tarea);
  }

  async function ejecutar(tarea: TareaProgramada): Promise<void> {
    inicializarEstado(tarea);

    await ejecutarConCaptura(async (captura) => {
      let inicioMs = Date.now();
      let inicioIso = new Date(inicioMs).toISOString();
      let pendiente: { outcome: OutcomeEjecucion; finMs: number; err: unknown | null } | null = null;

      const persistir = async (
        outcome: OutcomeEjecucion,
        finMs: number,
        err: unknown | null,
      ): Promise<void> => {
        try {
          const serializado = err === null ? null : serializarError(err);
          const datos: EjecucionTareaInput = {
            tarea: tarea.nombre,
            inicio: inicioIso,
            fin: new Date(finMs).toISOString(),
            duracionMs: Math.max(0, finMs - inicioMs),
            outcome,
            errorMensaje: serializado ? serializado.mensaje : null,
            errorDetalle: serializado ? serializado.detalle : null,
            log: [...captura.entradas],
          };
          await guardarEjecucion(datos);
        } catch (guardarErr) {
          logger.warn(
            { err: guardarErr, job: tarea.nombre },
            'No se pudo guardar la ejecución de la tarea',
          );
        }
      };

      try {
        const resultado = await conLockDeTarea(
          tarea.nombre,
          async () => {
            const inicio = Date.now();
            inicioMs = inicio;
            inicioIso = new Date(inicio).toISOString();
            tareasEnCurso.set({ job: tarea.nombre }, 1);
            actualizarEstado(tarea.nombre, { enCurso: true, ultimoError: null });
            logger.info({ job: tarea.nombre }, 'Tarea iniciada');

            try {
              await tarea.handler();
              const finMs = Date.now();
              const duracionMs = finMs - inicio;
              const ahora = new Date(finMs).toISOString();
              actualizarEstado(tarea.nombre, {
                ultimaEjecucion: ahora,
                ultimoIntento: ahora,
                duracionMs,
                ultimoOutcome: 'success',
                enCurso: false,
                ultimoError: null,
              });
              tareasEjecucionesTotal.inc({ job: tarea.nombre, outcome: 'success' });
              tareasUltimaEjecucionTimestamp.set({ job: tarea.nombre }, Date.now() / 1000);
              tareasDuracionSegundos.set({ job: tarea.nombre }, duracionMs / 1000);
              logger.info({ job: tarea.nombre, durationMs: duracionMs }, 'Tarea completada');
              pendiente = { outcome: 'success', finMs, err: null };
            } catch (err) {
              const finMs = Date.now();
              const duracionMs = finMs - inicio;
              const ahora = new Date(finMs).toISOString();
              actualizarEstado(tarea.nombre, {
                ultimaEjecucion: ahora,
                ultimoIntento: ahora,
                duracionMs,
                ultimoOutcome: 'error',
                enCurso: false,
                ultimoError: mensajeError(err),
              });
              tareasEjecucionesTotal.inc({ job: tarea.nombre, outcome: 'error' });
              tareasUltimaEjecucionTimestamp.set({ job: tarea.nombre }, Date.now() / 1000);
              tareasDuracionSegundos.set({ job: tarea.nombre }, duracionMs / 1000);
              logger.error({ err, job: tarea.nombre, durationMs: duracionMs }, 'Tarea fallida');
              pendiente = { outcome: 'error', finMs, err };
            } finally {
              tareasEnCurso.set({ job: tarea.nombre }, 0);
              actualizarEstado(tarea.nombre, { enCurso: false });
            }
          },
          { pool: db },
        );

        if (!resultado.ejecutada) {
          actualizarEstado(tarea.nombre, {
            ultimoIntento: new Date().toISOString(),
            ultimoOutcome: 'skipped',
          });
          tareasEjecucionesTotal.inc({ job: tarea.nombre, outcome: 'skipped' });
          logger.warn({ job: tarea.nombre }, 'Tarea omitida: ya en ejecución');
          return;
        }
      } catch (err) {
        const finMs = Date.now();
        const ahora = new Date(finMs).toISOString();
        actualizarEstado(tarea.nombre, {
          ultimoIntento: ahora,
          ultimoOutcome: 'error',
          enCurso: false,
          ultimoError: mensajeError(err),
        });
        tareasEjecucionesTotal.inc({ job: tarea.nombre, outcome: 'error' });
        logger.error({ err, job: tarea.nombre }, 'Tarea fallida al obtener o liberar el lock');
        pendiente = { outcome: 'error', finMs, err };
      }

      if (pendiente) {
        await persistir(pendiente.outcome, pendiente.finMs, pendiente.err);
      }
    });
  }

  function iniciar(): void {
    if (iniciado) return;
    for (const tarea of tareasRegistradas.values()) {
      programadas.push(
        cronLib.schedule(
          tarea.expresion,
          () => {
            void ejecutar(tarea);
          },
          { timezone },
        ),
      );
    }
    iniciado = true;
    logger.info({ tareas: tareasRegistradas.size, timezone }, 'Planificador iniciado');
  }

  function detener(): void {
    for (const tarea of programadas) tarea.stop();
    programadas.length = 0;
    iniciado = false;
    logger.info('Planificador detenido');
  }

  return {
    registrarTarea,
    iniciar,
    detener,
    ejecutar,
    tareas: () => [...tareasRegistradas.values()],
    estado: () => [...estadoTareas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre)),
  };
}

export const planificador = crearPlanificador();
