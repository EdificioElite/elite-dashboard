// Generación/emisión manual de facturación de aerotermia.
//
// Desarrollo:
//   npm run facturacion:generar
// Producción:
//   node dist/scripts/facturacionGenerar.js
//
// Usa el mismo advisory lock que el planificador (`facturacion-aerotermia`):
// si la tarea ya está en ejecución no toca la base ni Drive y sale con error.

import { pool } from '../db';
import {
  procesarFacturacionAerotermia,
  type ResumenFacturacion,
} from '../lib/facturacion/servicio';
import { conLockDeTarea } from '../lib/scheduler';

export function formatearResumenFacturacion(resumen: ResumenFacturacion): string {
  return [
    'Facturación aerotermia: generación completada',
    `Facturas facturables: ${resumen.facturasFacturables}`,
    `Periodos creados: ${resumen.periodosCreados}`,
    `Periodos existentes: ${resumen.periodosExistentes}`,
    `Incidencias: ${resumen.incidencias}`,
    `Periodos emitidos: ${resumen.periodosEmitidos}`,
    `Errores de emisión: ${resumen.erroresEmision}`,
    `Errores de cálculo: ${resumen.erroresCalculo}`,
    `Resultado: ${resumen.ok ? 'OK' : 'REVISAR'}`,
  ].join('\n');
}

function mensajeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function main(): Promise<number> {
  try {
    const resultado = await conLockDeTarea('facturacion-aerotermia', () =>
      procesarFacturacionAerotermia(),
    );

    if (!resultado.ejecutada) {
      console.error(
        'La tarea facturacion-aerotermia ya está en ejecución (lock ocupado); no se genera nada.',
      );
      return 1;
    }

    console.log(formatearResumenFacturacion(resultado.resultado));
    return 0;
  } catch (err) {
    console.error(`Error generando la facturación de aerotermia: ${mensajeError(err)}`);
    return 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main()
    .then((codigo) => process.exit(codigo))
    .catch((err) => {
      console.error(
        `Error ejecutando la generación de facturación: ${mensajeError(err)}`,
      );
      process.exit(1);
    });
}
