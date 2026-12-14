import { ingestarFacturas } from '../lib/facturas/ingesta';
import { logger } from '../lib/logger';

async function main(): Promise<void> {
  const resultado = await ingestarFacturas();
  logger.info(resultado, 'Ingesta de facturas completada');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.error({ err }, 'Ingesta de facturas fallida');
    process.exit(1);
  });
