import { descargarArchivo } from '../googleDrive';
import { logger } from '../logger';
import { getParser } from './parsers';
import {
  actualizarConsumoFactura,
  cargarFacturasSinConsumo,
} from './repositorio';
import type { FacturaSinConsumo, UnidadConsumo } from './repositorio';
import type {
  ContextoFactura,
  CorreoResumen,
  ParserFactura,
  ReglaCorreo,
} from './tipos';

/**
 * Parser por proveedor para las facturas ya archivadas. Solo hace falta el
 * nombre del parser; el PDF se vuelve a descargar de Drive.
 */
const PARSER_POR_PROVEEDOR: Record<string, string> = {
  iberdrola: 'iberdrola-electricidad',
};

export interface ResultadoReparacion {
  pendientes: number;
  reparadas: number;
  revisadas: number;
  errores: number;
}

export interface ReparacionDeps {
  cargarPendientes?: (limite: number) => Promise<FacturaSinConsumo[]>;
  descargarPDF?: (fileId: string) => Promise<Buffer>;
  obtenerParser?: (proveedor: string) => ParserFactura | null;
  actualizar?: (
    id: string,
    consumo: number | null,
    unidad: UnidadConsumo | null,
    datos: Record<string, unknown>,
  ) => Promise<void>;
  limite?: number;
}

function parserPorProveedor(proveedor: string): ParserFactura | null {
  const nombre = PARSER_POR_PROVEEDOR[proveedor];
  return nombre ? getParser(nombre) : null;
}

/** Contexto mínimo: los parsers de electricidad no lo usan para estos campos. */
function contextoReparacion(proveedor: string, parser: string): ContextoFactura {
  const regla: ReglaCorreo = {
    id: 0,
    nombre: 'reparacion-consumo',
    activa: true,
    tipo: 'electricidad',
    proveedor,
    remitente: null,
    asunto: null,
    carpetaImap: null,
    modo: 'adjunto',
    adjuntoPatron: null,
    enlaceSelector: null,
    parser,
    prioridad: 0,
    ultimaSincronizacion: null,
  };
  const email: CorreoResumen = {
    messageId: '',
    uid: 0,
    uidValidity: 0n,
    remitente: '',
    asunto: '',
    fecha: new Date(0),
    carpeta: '',
  };

  return { regla, linea: null, email, nombreArchivo: '' };
}

/**
 * Repara el consumo de facturas ya registradas cuyo PDF está en Drive.
 *
 * Es un paso acotado (por defecto 25 facturas) que se ejecuta dentro del
 * proceso hijo después de la ingesta. Si el parser no encuentra consumo, la
 * fila se marca con `datos.consumoRevisado = true` para no descargar su PDF en
 * cada pasada. Un fallo de Drive o del parser no la marca: se reintenta.
 */
export async function repararConsumosPendientes(
  over: ReparacionDeps = {},
): Promise<ResultadoReparacion> {
  const deps = {
    cargarPendientes: over.cargarPendientes ?? cargarFacturasSinConsumo,
    descargarPDF: over.descargarPDF ?? descargarArchivo,
    obtenerParser: over.obtenerParser ?? parserPorProveedor,
    actualizar: over.actualizar ?? actualizarConsumoFactura,
    limite: over.limite ?? 25,
  };

  const resultado: ResultadoReparacion = {
    pendientes: 0,
    reparadas: 0,
    revisadas: 0,
    errores: 0,
  };

  try {
    const pendientes = await deps.cargarPendientes(deps.limite);
    resultado.pendientes = pendientes.length;

    for (const factura of pendientes) {
      const parser = deps.obtenerParser(factura.proveedor);
      if (!parser) {
        resultado.errores += 1;
        logger.warn(
          { proveedor: factura.proveedor, facturaId: factura.id },
          'Sin parser para reparar el consumo de una factura',
        );
        continue;
      }

      try {
        const pdf = await deps.descargarPDF(factura.driveFileId);
        const datos = await parser.parse(
          pdf,
          contextoReparacion(factura.proveedor, parser.nombre),
        );
        const consumo =
          datos.consumo !== null && Number.isFinite(datos.consumo)
            ? datos.consumo
            : null;
        const unidad: UnidadConsumo | null =
          consumo === null ? null : (datos.unidadConsumo ?? 'kWh');

        await deps.actualizar(factura.id, consumo, unidad, {
          ...factura.datos,
          ...datos.datos,
          consumoRevisado: true,
        });

        if (consumo === null) resultado.revisadas += 1;
        else resultado.reparadas += 1;
      } catch (err) {
        resultado.errores += 1;
        logger.warn(
          { err, facturaId: factura.id },
          'No se pudo reparar el consumo de una factura',
        );
      }
    }
  } catch (err) {
    resultado.errores += 1;
    logger.warn({ err }, 'No se pudieron cargar las facturas sin consumo');
  }

  return resultado;
}
