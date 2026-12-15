import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { aplicarContadoresFacturas } from './metrics';
import { capturarSalida } from './capturaLog';

export interface HijoDeps {
  spawnFn?: typeof spawn;
  scriptPath?: string;
  timeoutMs?: number;
  /** Aplica los contadores que el hijo envía por IPC (inyectable en tests). */
  aplicarMetricas?: (snapshot: unknown) => void;
  salidaStdout?: { write(chunk: string): unknown };
  salidaStderr?: { write(chunk: string): unknown };
}

/** 15 minutos: la ingesta de correo recorre IMAP y descarga PDFs. */
const TIMEOUT_POR_DEFECTO_MS = 15 * 60 * 1000;

/**
 * Ruta del script compilado que ejecuta la ingesta aislada.
 *
 * Este módulo vive en `dist/lib/`, así que el script queda en
 * `dist/scripts/facturasSync.js`.
 */
export function rutaScriptFacturas(): string {
  return path.resolve(__dirname, '../scripts/facturasSync.js');
}

/**
 * Ejecuta la ingesta de facturas en un proceso hijo y espera a que termine.
 *
 * Aísla la API del parser de PDF: un fallo nativo (segfault, SIGILL) o un
 * cuelgue del parser solo mata al hijo, nunca al proceso de Express. El padre
 * redirige stdout/stderr del hijo al suyo y, además, captura sus líneas para
 * el log de la ejecución activa. Los contadores de facturas viajan por un canal
 * IPC aparte para que `/metrics` los exponga desde el padre.
 */
export function ejecutarFacturasEnHijo(deps: HijoDeps = {}): Promise<void> {
  const spawnFn = deps.spawnFn ?? spawn;
  const scriptPath = deps.scriptPath ?? rutaScriptFacturas();
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_POR_DEFECTO_MS;
  const aplicarMetricas = deps.aplicarMetricas ?? aplicarContadoresFacturas;

  return new Promise<void>((resolve, reject) => {
    let terminado = false;
    let temporizador: NodeJS.Timeout | undefined;

    function finalizar(accion: () => void): void {
      if (terminado) return;
      terminado = true;
      if (temporizador) clearTimeout(temporizador);
      accion();
    }

    let hijo: ChildProcess;
    try {
      hijo = spawnFn(process.execPath, [scriptPath], {
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      });
    } catch (err) {
      reject(err);
      return;
    }

    if (hijo.stdout) {
      capturarSalida(hijo.stdout, deps.salidaStdout ?? process.stdout);
    }
    if (hijo.stderr) {
      capturarSalida(hijo.stderr, deps.salidaStderr ?? process.stderr);
    }

    hijo.on('message', (mensaje) => {
      try {
        aplicarMetricas(mensaje);
      } catch {
        // Un mensaje inválido no debe alterar el resultado de la tarea.
      }
    });

    hijo.on('error', (err) => finalizar(() => reject(err)));

    hijo.on('close', (code, signal) => {
      if (code === 0) {
        finalizar(resolve);
        return;
      }
      const motivo = signal
        ? `El proceso de facturas terminó por la señal ${signal}`
        : `El proceso de facturas terminó con código ${code}`;
      finalizar(() => reject(new Error(motivo)));
    });

    temporizador = setTimeout(() => {
      finalizar(() => {
        hijo.kill('SIGKILL');
        reject(new Error(`El proceso de facturas superó el tiempo máximo de ${timeoutMs} ms`));
      });
    }, timeoutMs);
  });
}
