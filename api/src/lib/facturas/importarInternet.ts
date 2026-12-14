import { config } from '../../config';
import { descargarArchivo, listarArchivosEnCarpeta } from '../googleDrive';
import type { ArchivoDrive } from '../googleDrive';
import { logger } from '../logger';
import { extraerFacturaGemini } from './gemini';
import { construirClave } from './ingesta';
import { excomInternet } from './parsers/excom';
import {
  existeFacturaPorClave,
  existeFacturaPorDriveFileId,
  upsertFactura,
} from './repositorio';
import type { FilaFactura } from './repositorio';
import type {
  ContextoFactura,
  CorreoResumen,
  DatosFactura,
  LineaSuministro,
  ReglaCorreo,
} from './tipos';

export interface ResultadoImportacion {
  encontrados: number;
  importados: number;
  saltados: number;
  errores: number;
}

export interface ImportarDeps {
  listar?: (carpeta: string) => Promise<ArchivoDrive[]>;
  descargar?: (fileId: string) => Promise<Buffer>;
  existeDriveFileId?: (fileId: string) => Promise<boolean>;
  existeClave?: (clave: string) => Promise<boolean>;
  parsear?: (pdf: Buffer) => Promise<DatosFactura>;
  upsert?: (fila: FilaFactura) => Promise<void>;
  linea?: LineaSuministro | null;
  ahora?: () => Date;
  geminiFallback?: (pdf: Buffer) => Promise<DatosFactura | null>;
  logger?: {
    warn: (...args: unknown[]) => void;
  };
}

function faltanCampos(datos: DatosFactura): boolean {
  return datos.importe === null || !datos.periodoInicio || !datos.periodoFin;
}

function nombrePdf(nombre: string): string {
  return /\.pdf$/i.test(nombre) ? nombre : `${nombre}.pdf`;
}

function contexto(proveedor: string, linea: LineaSuministro | null): ContextoFactura {
  const regla: ReglaCorreo = {
    id: 0,
    nombre: 'importacion-internet',
    activa: true,
    tipo: 'internet',
    proveedor,
    remitente: null,
    asunto: null,
    carpetaImap: null,
    modo: 'enlace',
    adjuntoPatron: null,
    enlaceSelector: null,
    parser: excomInternet.nombre,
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

  return { regla, linea, email, nombreArchivo: '' };
}

/**
 * Importa una carpeta de PDFs históricos de Internet (la que archivó n8n).
 *
 * Es idempotente: salta los archivos que ya tienen una factura por
 * `drive_file_id` y las claves que ya existen. No mueve ni borra PDFs.
 * Un fallo en un PDF se cuenta y no interrumpe el resto.
 */
export async function importarFacturasInternet(
  carpeta: string,
  over: ImportarDeps = {},
): Promise<ResultadoImportacion> {
  const deps = {
    listar: over.listar ?? listarArchivosEnCarpeta,
    descargar: over.descargar ?? descargarArchivo,
    existeDriveFileId: over.existeDriveFileId ?? existeFacturaPorDriveFileId,
    existeClave: over.existeClave ?? existeFacturaPorClave,
    parsear:
      over.parsear ??
      ((pdf: Buffer) => excomInternet.parse(pdf, contexto('excom', over.linea ?? null))),
    upsert: over.upsert ?? upsertFactura,
    linea: over.linea ?? null,
    ahora: over.ahora ?? (() => new Date()),
    geminiFallback:
      over.geminiFallback ??
      (config.facturasParserFallback === 'gemini' && config.geminiApiKey.trim()
        ? (pdf: Buffer) => extraerFacturaGemini(pdf, { apiKey: config.geminiApiKey })
        : undefined),
    logger: over.logger ?? logger,
  };

  const archivos = await deps.listar(carpeta);
  const resultado: ResultadoImportacion = {
    encontrados: archivos.length,
    importados: 0,
    saltados: 0,
    errores: 0,
  };

  for (const archivo of archivos) {
    try {
      if (await deps.existeDriveFileId(archivo.id)) {
        resultado.saltados += 1;
        continue;
      }

      const pdf = await deps.descargar(archivo.id);
      let datos = await deps.parsear(pdf);

      // Gemini solo si faltan periodo o importe; el parser/OCR siempre va
      // primero. Si tampoco devuelve los campos, no se registra una fila
      // incompleta: se cuenta como error para reintentar en otra pasada.
      if (faltanCampos(datos) && deps.geminiFallback) {
        const respaldo = await deps.geminiFallback(pdf);
        if (respaldo) {
          datos = {
            ...respaldo,
            confianza: 'media',
            datos: { ...datos.datos, ...respaldo.datos },
          };
        }
      }

      if (faltanCampos(datos)) {
        resultado.errores += 1;
        deps.logger.warn(
          { archivo: archivo.nombre, driveFileId: archivo.id },
          'El PDF de Internet no tiene periodo e importe ni tras el respaldo Gemini',
        );
        continue;
      }

      const nombre = nombrePdf(archivo.nombre);
      const clave = construirClave({
        tipo: 'internet',
        numeroFactura: datos.numeroFactura,
        referencia: datos.referencia,
        periodoInicio: datos.periodoInicio,
        periodoFin: datos.periodoFin,
        messageId: null,
        nombrePdf: nombre,
      });

      if (await deps.existeClave(clave)) {
        resultado.saltados += 1;
        continue;
      }

      const estado =
        datos.confianza === 'alta' && deps.linea !== null ? 'procesada' : 'revisar';
      await deps.upsert({
        clave,
        tipo: 'internet',
        proveedor: 'excom',
        lineaId: deps.linea?.id ?? null,
        numeroFactura: datos.numeroFactura,
        referencia: datos.referencia,
        periodoInicio: datos.periodoInicio,
        periodoFin: datos.periodoFin,
        fechaEmision: datos.fechaEmision,
        importe: datos.importe,
        moneda: 'EUR',
        consumo: datos.consumo,
        unidadConsumo: datos.unidadConsumo,
        driveFileId: archivo.id,
        nombreArchivo: nombre,
        emailMessageId: null,
        estado,
        motivoEstado: estado === 'revisar' ? 'importado desde Drive' : null,
        claseFactura: 'consumo',
        datos: {
          ...datos.datos,
          importado: 'n8n',
          importadoEn: deps.ahora().toISOString(),
        },
      });
      resultado.importados += 1;
    } catch (err) {
      resultado.errores += 1;
      // No se loguea el error completo: los errores de googleapis pueden
      // incluir las cabeceras de la petición con el token OAuth.
      const motivo = err instanceof Error ? err.message : String(err);
      deps.logger.warn(
        { motivo, archivo: archivo.nombre, driveFileId: archivo.id },
        'No se pudo importar un PDF de Internet desde Drive',
      );
    }
  }

  return resultado;
}
