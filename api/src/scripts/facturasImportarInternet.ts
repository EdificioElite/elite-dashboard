import { listarArchivosEnCarpeta } from '../lib/googleDrive';
import type { ArchivoDrive } from '../lib/googleDrive';
import { importarFacturasInternet } from '../lib/facturas/importarInternet';
import type { ResultadoImportacion } from '../lib/facturas/importarInternet';
import { cargarLineas } from '../lib/facturas/repositorio';
import { resolverLinea } from '../lib/facturas/reglas';
import type { LineaSuministro } from '../lib/facturas/tipos';
import { logger } from '../lib/logger';

export interface ArgsImportacion {
  carpeta: string | null;
  dryRun: boolean;
}

export interface CliDeps {
  listar?: (carpeta: string) => Promise<ArchivoDrive[]>;
  importar?: (
    carpeta: string,
    options: { linea: LineaSuministro | null },
  ) => Promise<ResultadoImportacion>;
  cargarLineas?: () => Promise<LineaSuministro[]>;
  logger?: {
    info: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  };
}

export function parseArgs(argv: string[]): ArgsImportacion {
  let carpeta: string | null = null;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--carpeta') {
      const valor = argv[i + 1];
      if (valor && !valor.startsWith('--')) {
        carpeta = valor;
        i += 1;
      }
    }
  }

  return { carpeta, dryRun };
}

export async function ejecutarImportacionCli(
  argv: string[],
  deps: CliDeps = {},
): Promise<number> {
  const { carpeta, dryRun } = parseArgs(argv);
  const log = deps.logger ?? logger;

  if (!carpeta) {
    log.error(
      'Falta --carpeta con el id de la carpeta de Drive que se quiere importar',
    );
    return 1;
  }

  if (dryRun) {
    const archivos = await (deps.listar ?? listarArchivosEnCarpeta)(carpeta);
    log.info(
      {
        carpeta,
        encontrados: archivos.length,
        archivos: archivos.map((archivo) => archivo.nombre),
      },
      'Dry run de importación de facturas de Internet',
    );
    return 0;
  }

  const lineas = await (deps.cargarLineas ?? cargarLineas)();
  const linea = resolverLinea(lineas, 'internet', null);
  const resultado = await (deps.importar ?? importarFacturasInternet)(carpeta, { linea });
  log.info(resultado, 'Importación de facturas de Internet completada');
  return 0;
}

if (require.main === module) {
  ejecutarImportacionCli(process.argv.slice(2))
    .then((codigo) => process.exit(codigo))
    .catch((err) => {
      const motivo = err instanceof Error ? err.message : String(err);
      logger.error({ motivo }, 'Importación de facturas de Internet fallida');
      process.exit(1);
    });
}
