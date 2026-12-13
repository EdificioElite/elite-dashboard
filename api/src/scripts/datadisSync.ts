import { pool } from '../db';
import { logger } from '../lib/logger';
import {
  ErrorSincronizacionDatadis,
  sincronizarConsumoElectrico,
} from '../lib/datadis';

async function main(): Promise<void> {
  try {
    const resumen = await sincronizarConsumoElectrico();
    logger.info(
      { cups: resumen.cups, filas: resumen.filas, desde: resumen.desde, hasta: resumen.hasta },
      'Sincronización manual de Datadis completada',
    );
    await pool.end();
    process.exit(0);
  } catch (err) {
    if (err instanceof ErrorSincronizacionDatadis) {
      logger.error({ errores: err.resumen.errores }, 'Sincronización manual de Datadis con errores');
    } else {
      logger.error({ err }, 'Sincronización manual de Datadis fallida');
    }
    await pool.end();
    process.exit(1);
  }
}

main();
