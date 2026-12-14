import { config, validateConfig } from './config';
import { logger } from './lib/logger';
import { createApp } from './app';
import { planificador } from './lib/scheduler';
import { registrarTareas } from './lib/tareas';

validateConfig();

const app = createApp();

registrarTareas(planificador, {
  schedulerEnabled: config.schedulerEnabled,
  datadisUser: config.datadisUser,
  datadisPassword: config.datadisPassword,
  imapUser: config.imapUser,
  imapPass: config.imapPass,
  facturasEmailEnabled: config.facturasEmailEnabled,
});

const server = app.listen(config.port, () => {
  logger.info({ port: config.port }, 'API running');
  if (config.schedulerEnabled) {
    planificador.iniciar();
  } else {
    logger.info('Planificador deshabilitado por SCHEDULER_ENABLED=false');
  }
});

let cerrando = false;

function shutdown(signal: NodeJS.Signals): void {
  if (cerrando) return;
  cerrando = true;
  logger.info({ signal }, 'Shutting down');
  planificador.detener();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
