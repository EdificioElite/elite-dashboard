import cron from 'node-cron';
import { PoolClient } from 'pg';
import { pool } from '../db';
import { config } from '../config';
import { logger } from './logger';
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
}

export function crearPlanificador(deps: Dependencias = {}): Planificador {
  const db = deps.pool ?? pool;
  const cronLib = deps.cron ?? cron;
  const timezone = deps.timezone ?? config.schedulerTimezone;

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
    return err instanceof Error ? err.message : String(err);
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
    let cliente: PoolClient | null = null;
    let bloqueada = false;
    let errorLiberacion: Error | null = null;

    try {
      cliente = await db.connect();
      const resultado = await cliente.query(
        'SELECT pg_try_advisory_lock(hashtext($1), hashtext($2)) AS locked',
        [LOCK_NAMESPACE, tarea.nombre],
      );
      bloqueada = resultado.rows[0]?.locked === true;

      if (!bloqueada) {
        actualizarEstado(tarea.nombre, {
          ultimoIntento: new Date().toISOString(),
          ultimoOutcome: 'skipped',
        });
        tareasEjecucionesTotal.inc({ job: tarea.nombre, outcome: 'skipped' });
        logger.warn({ job: tarea.nombre }, 'Tarea omitida: ya en ejecución');
        return;
      }

      const inicio = Date.now();
      tareasEnCurso.set({ job: tarea.nombre }, 1);
      actualizarEstado(tarea.nombre, { enCurso: true, ultimoError: null });
      logger.info({ job: tarea.nombre }, 'Tarea iniciada');

      try {
        await tarea.handler();
        const duracionMs = Date.now() - inicio;
        const ahora = new Date().toISOString();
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
      } catch (err) {
        const duracionMs = Date.now() - inicio;
        const ahora = new Date().toISOString();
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
      } finally {
        tareasEnCurso.set({ job: tarea.nombre }, 0);
        actualizarEstado(tarea.nombre, { enCurso: false });
      }
    } catch (err) {
      actualizarEstado(tarea.nombre, {
        ultimoIntento: new Date().toISOString(),
        ultimoOutcome: 'error',
        enCurso: false,
        ultimoError: mensajeError(err),
      });
      tareasEjecucionesTotal.inc({ job: tarea.nombre, outcome: 'error' });
      logger.error({ err, job: tarea.nombre }, 'Tarea fallida al obtener o liberar el lock');
    } finally {
      if (cliente) {
        if (bloqueada) {
          try {
            await cliente.query(
              'SELECT pg_advisory_unlock(hashtext($1), hashtext($2))',
              [LOCK_NAMESPACE, tarea.nombre],
            );
          } catch (err) {
            errorLiberacion = err as Error;
            logger.error({ err, job: tarea.nombre }, 'Tarea: fallo al liberar el lock');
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
          logger.error({ err, job: tarea.nombre }, 'Tarea: fallo al devolver la conexión al pool');
        }
      }
    }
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
