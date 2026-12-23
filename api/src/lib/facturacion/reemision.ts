import { config } from '../../config';
import { buscarArchivoEnCarpeta, deleteFile } from '../googleDrive';
import { logger } from '../logger';
import {
  facturacionIncidenciasTotal,
  facturacionReemisionesTotal,
} from '../metrics';
import { calcularPeriodo, derivarFechasPeriodo } from './calculo';
import { validarParametrosFacturacion } from './configuracion';
import {
  actualizarExcelResumen,
  actualizarPdfRecibo,
  carpetaFacturacionPeriodo,
  subirExcelResumen,
  subirPdfRecibo,
} from './drive';
import {
  emitirPeriodo,
  type CorreosFacturacion,
  type DepsEmision,
} from './emision';
import { generarExcelResumen } from './excel';
import { generarPdfRecibo } from './pdf';
import {
  cargarConfiguracionFacturacion,
  cargarLecturasDispositivos,
  cargarRecibosPeriodo,
  cargarVecinosFacturacion,
  eliminarIncidencia,
  guardarIncidencia,
  guardarReemisionPeriodo,
  marcarCorreosOmitidosPeriodo,
  marcarReemisionError,
  obtenerFacturaFacturable,
  ventanaLecturasMadrid,
  type PeriodoGuardado,
  type ReciboGuardado,
  type ReciboReemitido,
} from './repositorio';
import type {
  FacturaSuministroFacturable,
  LecturaDispositivo,
  ParametrosFacturacion,
  PeriodoCalculado,
  VecinoFacturacion,
  VentanaLecturas,
} from './tipos';

const JOB_FACTURACION = 'facturacion-aerotermia';

export interface ResultadoReemision {
  ok: boolean;
  error?: string;
}

export interface DepsReemision {
  adminConfigurado?: boolean;
  cargarConfiguracion?: () => Promise<ParametrosFacturacion>;
  obtenerFacturaFacturable?: (
    id: string,
  ) => Promise<FacturaSuministroFacturable | null>;
  ventanaLecturasMadrid?: (
    fechaInicio: string,
    fechaFin: string,
  ) => Promise<VentanaLecturas>;
  cargarVecinosFacturacion?: () => Promise<VecinoFacturacion[]>;
  cargarLecturasDispositivos?: (
    inicio: Date,
    fin: Date,
  ) => Promise<LecturaDispositivo[]>;
  calcularPeriodo?: typeof calcularPeriodo;
  guardarIncidencia?: (
    facturaSuministroId: string,
    codigo: Parameters<typeof guardarIncidencia>[1],
    detalle: string,
  ) => Promise<void>;
  eliminarIncidencia?: (facturaSuministroId: string) => Promise<void>;
  cargarRecibosPeriodo?: (periodoId: string) => Promise<ReciboGuardado[]>;
  generarPdfRecibo?: typeof generarPdfRecibo;
  generarExcelResumen?: typeof generarExcelResumen;
  carpetaFacturacionPeriodo?: typeof carpetaFacturacionPeriodo;
  buscarArchivoEnCarpeta?: typeof buscarArchivoEnCarpeta;
  subirPdfRecibo?: typeof subirPdfRecibo;
  actualizarPdfRecibo?: typeof actualizarPdfRecibo;
  subirExcelResumen?: typeof subirExcelResumen;
  actualizarExcelResumen?: typeof actualizarExcelResumen;
  eliminarArchivoDrive?: (fileId: string) => Promise<void>;
  guardarReemisionPeriodo?: typeof guardarReemisionPeriodo;
  marcarReemisionError?: typeof marcarReemisionError;
  marcarCorreosOmitidosPeriodo?: typeof marcarCorreosOmitidosPeriodo;
  emitirPeriodo?: typeof emitirPeriodo;
  depsEmision?: DepsEmision;
  correos?: CorreosFacturacion;
}

interface DepsResueltas {
  adminConfigurado: boolean;
  cargarConfiguracion: () => Promise<ParametrosFacturacion>;
  obtenerFacturaFacturable: (
    id: string,
  ) => Promise<FacturaSuministroFacturable | null>;
  ventanaLecturasMadrid: (
    fechaInicio: string,
    fechaFin: string,
  ) => Promise<VentanaLecturas>;
  cargarVecinosFacturacion: () => Promise<VecinoFacturacion[]>;
  cargarLecturasDispositivos: (
    inicio: Date,
    fin: Date,
  ) => Promise<LecturaDispositivo[]>;
  calcularPeriodo: typeof calcularPeriodo;
  guardarIncidencia: typeof guardarIncidencia;
  eliminarIncidencia: typeof eliminarIncidencia;
  cargarRecibosPeriodo: typeof cargarRecibosPeriodo;
  generarPdfRecibo: typeof generarPdfRecibo;
  generarExcelResumen: typeof generarExcelResumen;
  carpetaFacturacionPeriodo: typeof carpetaFacturacionPeriodo;
  buscarArchivoEnCarpeta: typeof buscarArchivoEnCarpeta;
  subirPdfRecibo: typeof subirPdfRecibo;
  actualizarPdfRecibo: typeof actualizarPdfRecibo;
  subirExcelResumen: typeof subirExcelResumen;
  actualizarExcelResumen: typeof actualizarExcelResumen;
  eliminarArchivoDrive: (fileId: string) => Promise<void>;
  guardarReemisionPeriodo: typeof guardarReemisionPeriodo;
  marcarReemisionError: typeof marcarReemisionError;
  marcarCorreosOmitidosPeriodo: typeof marcarCorreosOmitidosPeriodo;
  emitirPeriodo: typeof emitirPeriodo;
  depsEmision?: DepsEmision;
  correos?: CorreosFacturacion;
}

function resolverDeps(deps: DepsReemision): DepsResueltas {
  return {
    adminConfigurado:
      deps.adminConfigurado ??
      Boolean(config.facturacionAdminEmail || config.facturacionAdminCc),
    cargarConfiguracion: deps.cargarConfiguracion ?? cargarConfiguracionFacturacion,
    obtenerFacturaFacturable:
      deps.obtenerFacturaFacturable ?? obtenerFacturaFacturable,
    ventanaLecturasMadrid: deps.ventanaLecturasMadrid ?? ventanaLecturasMadrid,
    cargarVecinosFacturacion:
      deps.cargarVecinosFacturacion ?? cargarVecinosFacturacion,
    cargarLecturasDispositivos:
      deps.cargarLecturasDispositivos ?? cargarLecturasDispositivos,
    calcularPeriodo: deps.calcularPeriodo ?? calcularPeriodo,
    guardarIncidencia: deps.guardarIncidencia ?? guardarIncidencia,
    eliminarIncidencia: deps.eliminarIncidencia ?? eliminarIncidencia,
    cargarRecibosPeriodo: deps.cargarRecibosPeriodo ?? cargarRecibosPeriodo,
    generarPdfRecibo: deps.generarPdfRecibo ?? generarPdfRecibo,
    generarExcelResumen: deps.generarExcelResumen ?? generarExcelResumen,
    carpetaFacturacionPeriodo:
      deps.carpetaFacturacionPeriodo ?? carpetaFacturacionPeriodo,
    buscarArchivoEnCarpeta: deps.buscarArchivoEnCarpeta ?? buscarArchivoEnCarpeta,
    subirPdfRecibo: deps.subirPdfRecibo ?? subirPdfRecibo,
    actualizarPdfRecibo: deps.actualizarPdfRecibo ?? actualizarPdfRecibo,
    subirExcelResumen: deps.subirExcelResumen ?? subirExcelResumen,
    actualizarExcelResumen: deps.actualizarExcelResumen ?? actualizarExcelResumen,
    eliminarArchivoDrive: deps.eliminarArchivoDrive ?? deleteFile,
    guardarReemisionPeriodo:
      deps.guardarReemisionPeriodo ?? guardarReemisionPeriodo,
    marcarReemisionError: deps.marcarReemisionError ?? marcarReemisionError,
    marcarCorreosOmitidosPeriodo:
      deps.marcarCorreosOmitidosPeriodo ?? marcarCorreosOmitidosPeriodo,
    emitirPeriodo: deps.emitirPeriodo ?? emitirPeriodo,
    ...(deps.depsEmision ? { depsEmision: deps.depsEmision } : {}),
    ...(deps.correos ? { correos: deps.correos } : {}),
  };
}

function mensajeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sanitizarNombreArchivo(nombre: string): string {
  return nombre.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
}

export function nombrePdfReemision(idFactura: string, version: number): string {
  return `${sanitizarNombreArchivo(idFactura)}_v${version}.pdf`;
}

export function nombreExcelReemision(
  numeroFactura: string,
  version: number,
): string {
  return `resumen-${sanitizarNombreArchivo(numeroFactura)}_v${version}.xlsx`;
}

/**
 * Procesa una reemisión manual: recalcula el periodo con la configuración,
 * vecinos, lecturas y factura vigentes, sube versión nueva de archivos a la
 * misma carpeta de Drive y actualiza en sitio periodo y recibos. Ante cualquier
 * fallo previo a la transacción limpia los archivos nuevos y conserva
 * intactos el periodo, los recibos y los archivos anteriores.
 */
export async function procesarPeriodoReemision(
  periodo: PeriodoGuardado,
  deps: DepsReemision = {},
): Promise<ResultadoReemision> {
  const d = resolverDeps(deps);

  const fallar = async (error: string): Promise<ResultadoReemision> => {
    try {
      await d.marcarReemisionError(periodo.id, error);
    } catch (err) {
      logger.error(
        { err, job: JOB_FACTURACION, periodo: periodo.id },
        'No se pudo registrar el error de reemisión de facturación',
      );
    }
    facturacionReemisionesTotal.inc({ outcome: 'error' });
    logger.error(
      {
        job: JOB_FACTURACION,
        periodo: periodo.id,
        motivo: periodo.reemisionMotivo,
        error,
      },
      'Reemisión de facturación fallida',
    );
    return { ok: false, error };
  };

  let archivosNuevos: string[] = [];
  let recibosAnteriores: ReciboGuardado[] = [];
  let recibosReemitidos: ReciboReemitido[] = [];
  let parametrosCalculados: ParametrosFacturacion | null = null;
  let facturaSuministroId: string | null = null;
  let excelIdNuevo: string | null = null;

  const limpiarArchivosNuevos = async (): Promise<void> => {
    const pendientes = archivosNuevos;
    archivosNuevos = [];
    for (const fileId of pendientes) {
      try {
        await d.eliminarArchivoDrive(fileId);
      } catch (err) {
        logger.warn(
          { err, job: JOB_FACTURACION, periodo: periodo.id, archivo: fileId },
          'No se pudo limpiar un archivo nuevo de reemisión en Drive',
        );
      }
    }
  };

  try {
    const configuracion = await d.cargarConfiguracion();
    const validacion = validarParametrosFacturacion(configuracion);
    if (!validacion.ok) {
      return await fallar(
        `Configuración de facturación inválida: ${validacion.error}`,
      );
    }
    const parametros = validacion.valores;
    parametrosCalculados = parametros;

    const factura = await d.obtenerFacturaFacturable(periodo.facturaSuministroId);
    if (!factura) {
      return await fallar(
        `No se encontró la factura de suministro ${periodo.numeroFacturaElectrica}`,
      );
    }
    facturaSuministroId = factura.id;

    recibosAnteriores = await d.cargarRecibosPeriodo(periodo.id);

    const { fechaInicio, fechaFin } = derivarFechasPeriodo(
      factura.periodoInicio,
      factura.periodoFin,
      parametros.desplazamientoDiasPeriodo,
    );
    const ventana = await d.ventanaLecturasMadrid(fechaInicio, fechaFin);
    const vecinos = await d.cargarVecinosFacturacion();
    const lecturas = await d.cargarLecturasDispositivos(ventana.inicio, ventana.fin);
    const resultado = d.calcularPeriodo(
      factura,
      parametros,
      lecturas,
      vecinos,
      ventana,
    );

    if (!resultado.ok) {
      await d.guardarIncidencia(
        factura.id,
        resultado.incidencia.codigo,
        resultado.incidencia.detalle,
      );
      facturacionIncidenciasTotal.inc({ codigo: resultado.incidencia.codigo });
      return await fallar(resultado.incidencia.detalle);
    }

    const periodoCalculado: PeriodoCalculado = resultado.periodo;
    const version = periodo.reemisiones + 1;
    const carpetaId =
      periodo.driveFolderId ??
      (await d.carpetaFacturacionPeriodo(periodoCalculado.numeroFactura));

    const nombreExcel = nombreExcelReemision(periodoCalculado.numeroFactura, version);
    const excelBuffer = await d.generarExcelResumen(periodoCalculado);
    const excelExistente = await d.buscarArchivoEnCarpeta(nombreExcel, carpetaId);
    let excelId: string;
    if (excelExistente) {
      await d.actualizarExcelResumen(excelExistente, excelBuffer);
      excelId = excelExistente;
    } else {
      excelId = await d.subirExcelResumen(excelBuffer, nombreExcel, carpetaId);
    }
    archivosNuevos.push(excelId);
    excelIdNuevo = excelId;

    const recibos: ReciboReemitido[] = [];
    for (const recibo of periodoCalculado.recibos) {
      const nombrePdf = nombrePdfReemision(recibo.idFactura, version);
      const pdf = await d.generarPdfRecibo(periodoCalculado, recibo);
      const pdfExistente = await d.buscarArchivoEnCarpeta(nombrePdf, carpetaId);
      let fileId: string;
      if (pdfExistente) {
        await d.actualizarPdfRecibo(pdfExistente, pdf);
        fileId = pdfExistente;
      } else {
        fileId = await d.subirPdfRecibo(pdf, nombrePdf, carpetaId);
      }
      archivosNuevos.push(fileId);
      recibos.push({ ...recibo, driveFileId: fileId, nombreArchivo: nombrePdf });
    }
    recibosReemitidos = recibos;

    await d.guardarReemisionPeriodo(
      periodo.id,
      periodoCalculado,
      recibosReemitidos,
      {
        driveFolderId: carpetaId,
        driveExcelFileId: excelId,
      },
    );
    archivosNuevos = [];

    if (facturaSuministroId) {
      try {
        await d.eliminarIncidencia(facturaSuministroId);
      } catch (err) {
        logger.warn(
          { err, job: JOB_FACTURACION, periodo: periodo.id },
          'No se pudo eliminar la incidencia tras la reemisión',
        );
      }
    }
  } catch (err) {
    await limpiarArchivosNuevos();
    return await fallar(mensajeError(err));
  }

  const idsNuevos = new Set<string>();
  if (excelIdNuevo) idsNuevos.add(excelIdNuevo);
  for (const recibo of recibosReemitidos) {
    if (recibo.driveFileId) idsNuevos.add(recibo.driveFileId);
  }
  const archivosAntiguos = new Set<string>();
  if (periodo.driveExcelFileId) archivosAntiguos.add(periodo.driveExcelFileId);
  for (const recibo of recibosAnteriores) {
    if (recibo.driveFileId) archivosAntiguos.add(recibo.driveFileId);
  }
  for (const fileId of archivosAntiguos) {
    if (idsNuevos.has(fileId)) continue;
    try {
      await d.eliminarArchivoDrive(fileId);
    } catch (err) {
      logger.warn(
        { err, job: JOB_FACTURACION, periodo: periodo.id, archivo: fileId },
        'No se pudo borrar un archivo antiguo de reemisión en Drive',
      );
    }
  }

  const reenviarEmail = periodo.reemisionReenviarEmail === true;
  const envioEmailActivo = parametrosCalculados?.envioEmailActivo === true;
  if (reenviarEmail) {
    if (envioEmailActivo) {
      const depsEmision: DepsEmision = {
        ...(d.depsEmision ?? {}),
        ...(d.correos ? { correos: d.correos } : {}),
        adminConfigurado: d.adminConfigurado,
      };
      try {
        const resultadoEmision = await d.emitirPeriodo(
          periodo.id,
          depsEmision,
          { forzarEnvioN8n: true },
        );
        if (!resultadoEmision.ok) {
          logger.error(
            {
              job: JOB_FACTURACION,
              periodo: periodo.id,
              motivo: periodo.reemisionMotivo,
              error: resultadoEmision.error,
            },
            'No se pudieron enviar los correos de la reemisión de facturación',
          );
        }
      } catch (err) {
        logger.error(
          { err, job: JOB_FACTURACION, periodo: periodo.id, motivo: periodo.reemisionMotivo },
          'Error al enviar los correos de la reemisión de facturación',
        );
      }
    } else {
      try {
        await d.marcarCorreosOmitidosPeriodo(periodo.id, d.adminConfigurado);
      } catch (err) {
        logger.error(
          { err, job: JOB_FACTURACION, periodo: periodo.id, motivo: periodo.reemisionMotivo },
          'No se pudieron marcar como omitidos los correos de la reemisión',
        );
      }
    }
  }

  facturacionReemisionesTotal.inc({ outcome: 'ok' });
  logger.info(
    {
      job: JOB_FACTURACION,
      periodo: periodo.id,
      motivo: periodo.reemisionMotivo,
      reenviarEmail,
      reemisiones: periodo.reemisiones + 1,
    },
    'Reemisión de facturación completada',
  );
  return { ok: true };
}
