import { ingestarFacturas } from '../lib/facturas/ingesta';
import type { ResultadoIngesta } from '../lib/facturas/ingesta';
import { repararConsumosPendientes } from '../lib/facturas/reparacion';
import type { ResultadoReparacion } from '../lib/facturas/reparacion';
import { logger } from '../lib/logger';
import { exportarContadoresFacturas } from '../lib/metrics';
import type { ContadorFacturasSnapshot } from '../lib/metrics';

export type EnviarMensajeIpc = (
  mensaje: unknown,
  callback: (error: Error | null) => void,
) => boolean;

const TIMEOUT_ENVIO_IPC_MS = 1000;

function enviarPorDefecto(): EnviarMensajeIpc | undefined {
  if (typeof process.send !== 'function') return undefined;
  return (mensaje, callback) => process.send!(mensaje, callback);
}

/**
 * Envía al proceso padre los contadores de ingesta y espera a que el envío
 * termine. Nunca lanza: un fallo de IPC no debe convertir una ingesta correcta
 * en una tarea fallida.
 */
export async function enviarContadoresFacturas(
  exportar: () => Promise<ContadorFacturasSnapshot[]> = exportarContadoresFacturas,
  enviar: EnviarMensajeIpc | null = enviarPorDefecto() ?? null,
): Promise<void> {
  if (!enviar) return;

  let contadores: ContadorFacturasSnapshot[];
  try {
    contadores = await exportar();
  } catch (err) {
    logger.warn({ err }, 'No se pudieron exportar las métricas de facturas');
    return;
  }

  await new Promise<void>((resolve) => {
    let resuelto = false;
    let temporizador: NodeJS.Timeout | undefined;

    const terminar = (error?: Error | null): void => {
      if (resuelto) return;
      resuelto = true;
      if (temporizador) clearTimeout(temporizador);
      if (error) {
        logger.warn(
          { err: error },
          'No se pudieron enviar las métricas de facturas al proceso padre',
        );
      }
      resolve();
    };

    temporizador = setTimeout(() => {
      terminar(new Error('Tiempo de espera agotado enviando las métricas de facturas'));
    }, TIMEOUT_ENVIO_IPC_MS);

    try {
      const enviado = enviar(contadores, terminar);
      if (enviado === false) {
        terminar(new Error('El canal IPC no está disponible'));
      }
    } catch (err) {
      terminar(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export interface FacturasSyncDeps {
  ingestar?: () => Promise<ResultadoIngesta>;
  repararConsumos?: () => Promise<ResultadoReparacion>;
  enviarMetricas?: () => Promise<void>;
}

export async function ejecutarFacturasSync(deps: FacturasSyncDeps = {}): Promise<void> {
  const resultado = await (deps.ingestar ?? ingestarFacturas)();
  logger.info(resultado, 'Ingesta de facturas completada');

  // Reparación acotada de facturas antiguas sin consumo. Nunca tumba la tarea:
  // si Drive o el parser fallan, se reintenta en la siguiente pasada.
  try {
    const reparacion = await (deps.repararConsumos ?? repararConsumosPendientes)();
    if (reparacion.pendientes > 0) {
      logger.info(reparacion, 'Consumos de facturas reparados');
    }
  } catch (err) {
    logger.warn({ err }, 'No se pudieron reparar los consumos de facturas');
  }

  await (deps.enviarMetricas ?? enviarContadoresFacturas)();
}

if (require.main === module) {
  ejecutarFacturasSync()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error({ err }, 'Ingesta de facturas fallida');
      process.exit(1);
    });
}
