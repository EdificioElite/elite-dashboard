import { buscarArchivoEnCarpeta } from '../googleDrive';
import { logger } from '../logger';
import {
  facturacionPeriodosTotal,
  facturacionRecibosTotal,
} from '../metrics';
import {
  carpetaFacturacionPeriodo,
  subirExcelResumen,
  subirPdfRecibo,
} from './drive';
import { enviarReciboVecino, enviarResumenAdmin } from './correos';
import { generarExcelResumen } from './excel';
import { generarPdfRecibo } from './pdf';
import {
  actualizarEmailAdminPeriodo,
  actualizarEmailRecibo,
  facturaYaFacturadaPorN8n,
  guardarDrivePeriodo,
  guardarPdfRecibo,
  marcarCorreosOmitidosPeriodo,
  marcarPeriodoEmitido,
  marcarPeriodoErrorEmision,
  obtenerDetalleFacturacion,
  type DetalleFacturacionAdmin,
  type PeriodoGuardado,
  type ReciboGuardado,
} from './repositorio';
import type { PeriodoCalculado, ReciboCalculado } from './tipos';

const JOB_FACTURACION = 'facturacion-aerotermia';
const MAX_SUBIDAS_CONCURRENTES = 4;
export const MOTIVO_OMITIDO_N8N = 'enviado por n8n';

export interface ResultadoEmision {
  ok: boolean;
  error?: string;
}

export interface CorreosFacturacion {
  enviarReciboVecino: typeof enviarReciboVecino;
  enviarResumenAdmin: typeof enviarResumenAdmin;
}

export interface OpcionesEmision {
  forzarEnvioN8n?: boolean;
}

/**
 * Dependencias inyectables de la emisión. En producción se usan las
 * implementaciones por defecto; en tests se sustituyen todas.
 *
 * `envioEmailActivo` y `maxIntentosEmail` se leen del snapshot
 * `periodo.parametros` guardado al calcular el periodo, nunca de la
 * configuración vigente. `adminConfigurado` lo inyecta el orquestador
 * (config de destinatario administrativo) para no acoplar este módulo a ella.
 */
export interface DepsEmision {
  adminConfigurado?: boolean;
  obtenerPeriodo?: (periodoId: string) => Promise<DetalleFacturacionAdmin | null>;
  generarPdfRecibo?: typeof generarPdfRecibo;
  generarExcelResumen?: typeof generarExcelResumen;
  carpetaFacturacionPeriodo?: typeof carpetaFacturacionPeriodo;
  buscarArchivoEnCarpeta?: typeof buscarArchivoEnCarpeta;
  subirPdfRecibo?: typeof subirPdfRecibo;
  subirExcelResumen?: typeof subirExcelResumen;
  guardarDrivePeriodo?: typeof guardarDrivePeriodo;
  guardarPdfRecibo?: typeof guardarPdfRecibo;
  marcarPeriodoEmitido?: typeof marcarPeriodoEmitido;
  marcarPeriodoErrorEmision?: typeof marcarPeriodoErrorEmision;
  marcarCorreosOmitidosPeriodo?: typeof marcarCorreosOmitidosPeriodo;
  correos?: CorreosFacturacion;
  facturaYaFacturadaPorN8n?: typeof facturaYaFacturadaPorN8n;
  actualizarEmailRecibo?: typeof actualizarEmailRecibo;
  actualizarEmailAdminPeriodo?: typeof actualizarEmailAdminPeriodo;
}

function resolverDeps(deps: DepsEmision): Required<DepsEmision> {
  return {
    adminConfigurado: deps.adminConfigurado ?? false,
    obtenerPeriodo: deps.obtenerPeriodo ?? obtenerDetalleFacturacion,
    generarPdfRecibo: deps.generarPdfRecibo ?? generarPdfRecibo,
    generarExcelResumen: deps.generarExcelResumen ?? generarExcelResumen,
    carpetaFacturacionPeriodo: deps.carpetaFacturacionPeriodo ?? carpetaFacturacionPeriodo,
    buscarArchivoEnCarpeta: deps.buscarArchivoEnCarpeta ?? buscarArchivoEnCarpeta,
    subirPdfRecibo: deps.subirPdfRecibo ?? subirPdfRecibo,
    subirExcelResumen: deps.subirExcelResumen ?? subirExcelResumen,
    guardarDrivePeriodo: deps.guardarDrivePeriodo ?? guardarDrivePeriodo,
    guardarPdfRecibo: deps.guardarPdfRecibo ?? guardarPdfRecibo,
    marcarPeriodoEmitido: deps.marcarPeriodoEmitido ?? marcarPeriodoEmitido,
    marcarPeriodoErrorEmision: deps.marcarPeriodoErrorEmision ?? marcarPeriodoErrorEmision,
    marcarCorreosOmitidosPeriodo:
      deps.marcarCorreosOmitidosPeriodo ?? marcarCorreosOmitidosPeriodo,
    correos: deps.correos ?? { enviarReciboVecino, enviarResumenAdmin },
    facturaYaFacturadaPorN8n: deps.facturaYaFacturadaPorN8n ?? facturaYaFacturadaPorN8n,
    actualizarEmailRecibo: deps.actualizarEmailRecibo ?? actualizarEmailRecibo,
    actualizarEmailAdminPeriodo:
      deps.actualizarEmailAdminPeriodo ?? actualizarEmailAdminPeriodo,
  };
}

function sanitizarNombreArchivo(nombre: string): string {
  return nombre.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
}

export function nombrePdfRecibo(recibo: Pick<ReciboGuardado, 'idFactura'>): string {
  return `${sanitizarNombreArchivo(recibo.idFactura)}.pdf`;
}

export function nombreExcelResumen(
  periodo: Pick<PeriodoGuardado, 'numeroFacturaElectrica'>,
): string {
  return `resumen-${sanitizarNombreArchivo(periodo.numeroFacturaElectrica)}.xlsx`;
}

function numeroRequerido(
  valor: number | null,
  idFactura: string,
  campo: string,
): number {
  if (valor === null || !Number.isFinite(valor)) {
    throw new Error(`El recibo ${idFactura} no tiene el campo ${campo}`);
  }
  return valor;
}

function aReciboCalculado(recibo: ReciboGuardado): ReciboCalculado {
  return {
    idFactura: recibo.idFactura,
    piso: recibo.piso,
    nombre: recibo.nombre,
    email: recibo.email,
    enviarEmail: recibo.enviarEmail,
    coeficienteVivienda: recibo.coeficienteVivienda,
    porcentajeCoeficienteVivienda: recibo.porcentajeCoeficienteVivienda,
    deviceIdentifications: recibo.deviceIdentifications,
    devicePositionIni: recibo.devicePositionIni ?? '',
    devicePositionFin: recibo.devicePositionFin ?? '',
    lecturaInicio: recibo.lecturaInicio,
    lecturaFin: recibo.lecturaFin,
    kwhCalorInicial: numeroRequerido(
      recibo.kwhCalorInicial,
      recibo.idFactura,
      'kwh_calor_inicial',
    ),
    kwhCalorFinal: numeroRequerido(
      recibo.kwhCalorFinal,
      recibo.idFactura,
      'kwh_calor_final',
    ),
    kwhFrioInicial: numeroRequerido(
      recibo.kwhFrioInicial,
      recibo.idFactura,
      'kwh_frio_inicial',
    ),
    kwhFrioFinal: numeroRequerido(
      recibo.kwhFrioFinal,
      recibo.idFactura,
      'kwh_frio_final',
    ),
    m3AcsInicial: numeroRequerido(recibo.m3AcsInicial, recibo.idFactura, 'm3_acs_inicial'),
    m3AcsFinal: numeroRequerido(recibo.m3AcsFinal, recibo.idFactura, 'm3_acs_final'),
    kwhCalor: numeroRequerido(recibo.kwhCalor, recibo.idFactura, 'kwh_calor'),
    kwhFrio: numeroRequerido(recibo.kwhFrio, recibo.idFactura, 'kwh_frio'),
    m3Acs: numeroRequerido(recibo.m3Acs, recibo.idFactura, 'm3_acs'),
    kwhAcs: numeroRequerido(recibo.kwhAcs, recibo.idFactura, 'kwh_acs'),
    importeFijo: numeroRequerido(recibo.importeFijo, recibo.idFactura, 'importe_fijo'),
    importeVariableCalor: numeroRequerido(
      recibo.importeVariableCalor,
      recibo.idFactura,
      'importe_variable_calor',
    ),
    importeVariableFrio: numeroRequerido(
      recibo.importeVariableFrio,
      recibo.idFactura,
      'importe_variable_frio',
    ),
    importeVariableAcs: numeroRequerido(
      recibo.importeVariableAcs,
      recibo.idFactura,
      'importe_variable_acs',
    ),
    importeAcs: numeroRequerido(recibo.importeAcs, recibo.idFactura, 'importe_acs'),
    importeTotal: numeroRequerido(recibo.importeTotal, recibo.idFactura, 'importe_total'),
  };
}

/**
 * Construye la vista de cálculo que consumen PDF/Excel a partir del snapshot
 * guardado. No recalcula importes ni lee configuración vigente.
 */
function aPeriodoCalculado(
  periodo: PeriodoGuardado,
  recibos: ReciboGuardado[],
): PeriodoCalculado {
  return {
    numeroFactura: periodo.numeroFacturaElectrica,
    periodoInicio: periodo.periodoImpresoInicio,
    periodoFin: periodo.periodoImpresoFin,
    fechaInicio: periodo.fechaInicio,
    fechaFin: periodo.fechaFin,
    importeFacturaElectrica: periodo.importeFacturaElectrica,
    importeTotalFijo: periodo.importeTotalFijo,
    importeTotalVariable: periodo.importeTotalVariable,
    importeKwh: periodo.importeKwh,
    kwhTotalCalor: periodo.kwhTotalCalor,
    kwhTotalFrio: periodo.kwhTotalFrio,
    kwhTotalAcs: periodo.kwhTotalAcs,
    kwhTotalViviendas: periodo.kwhTotalViviendas,
    m3TotalAcs: periodo.m3TotalAcs,
    parametros: periodo.parametros,
    recibos: recibos.map(aReciboCalculado),
  };
}

async function ejecutarConLimite<T>(
  elementos: readonly T[],
  limite: number,
  tarea: (elemento: T) => Promise<void>,
): Promise<void> {
  let siguiente = 0;
  let primerError: unknown = null;

  const trabajador = async (): Promise<void> => {
    while (primerError === null) {
      const indice = siguiente;
      siguiente += 1;
      if (indice >= elementos.length) return;

      try {
        await tarea(elementos[indice]);
      } catch (err) {
        if (primerError === null) primerError = err;
        return;
      }
    }
  };

  const totalTrabajadores = Math.max(1, Math.min(limite, elementos.length));
  await Promise.all(
    Array.from({ length: totalTrabajadores }, () => trabajador()),
  );

  if (primerError !== null) throw primerError;
}

function mensajeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function esReciboElegible(recibo: ReciboGuardado): boolean {
  return (
    recibo.enviarEmail &&
    recibo.email !== null &&
    recibo.email.trim() !== ''
  );
}

function reciboPendienteDeEnvio(
  recibo: ReciboGuardado,
  maxIntentos: number,
  permitirNoAplica: boolean,
): boolean {
  if (maxIntentos <= 0) return false;
  if (recibo.emailEstado === 'pendiente' || recibo.emailEstado === 'error') {
    return recibo.emailIntentos < maxIntentos;
  }
  return permitirNoAplica && recibo.emailEstado === 'no_aplica';
}

function adminPendienteDeEnvio(
  detalle: DetalleFacturacionAdmin,
  maxIntentos: number,
  permitirNoAplica: boolean,
  adminConfigurado: boolean,
): boolean {
  if (!adminConfigurado || maxIntentos <= 0) return false;
  if (
    detalle.adminEmailEstado === 'pendiente' ||
    detalle.adminEmailEstado === 'error'
  ) {
    return detalle.adminEmailIntentos < maxIntentos;
  }
  return permitirNoAplica && detalle.adminEmailEstado === 'no_aplica';
}

interface ArgumentosEnvios {
  d: Required<DepsEmision>;
  detalle: DetalleFacturacionAdmin;
  periodo: PeriodoCalculado;
  esEmisionNueva: boolean;
  forzarEnvioN8n: boolean;
  pdfBuffers: Map<string, Buffer>;
  excelBuffer?: Buffer;
}

/**
 * Envía (o marca omitidos por protección frente a n8n) los correos de un
 * periodo. Nunca propaga fallos de un destinatario: cada error queda persistido
 * en su estado de correo para reintentos posteriores.
 */
async function procesarEnviosCorreos({
  d,
  detalle,
  periodo,
  esEmisionNueva,
  forzarEnvioN8n,
  pdfBuffers,
  excelBuffer,
}: ArgumentosEnvios): Promise<void> {
  const maxIntentos = periodo.parametros.maxIntentosEmail;
  const candidatosRecibo = detalle.recibos.filter(
    (recibo) =>
      esReciboElegible(recibo) &&
      reciboPendienteDeEnvio(recibo, maxIntentos, esEmisionNueva),
  );
  const adminCandidato = adminPendienteDeEnvio(
    detalle,
    maxIntentos,
    esEmisionNueva,
    d.adminConfigurado,
  );

  if (candidatosRecibo.length === 0 && !adminCandidato) return;

  if (!forzarEnvioN8n) {
    const yaFacturada = await d.facturaYaFacturadaPorN8n(detalle.numeroFacturaElectrica);
    if (yaFacturada) {
      for (const recibo of candidatosRecibo) {
        try {
          await d.actualizarEmailRecibo(
            recibo.id,
            'omitido',
            recibo.emailIntentos,
            MOTIVO_OMITIDO_N8N,
          );
        } catch (err) {
          logger.error(
            { err, job: JOB_FACTURACION, periodo: detalle.id, recibo: recibo.idFactura },
            'No se pudo marcar un recibo como omitido por envío previo de n8n',
          );
        }
        facturacionRecibosTotal.inc({ outcome: 'email_omitido' });
      }
      if (adminCandidato) {
        try {
          await d.actualizarEmailAdminPeriodo(
            detalle.id,
            'omitido',
            detalle.adminEmailIntentos,
            MOTIVO_OMITIDO_N8N,
          );
        } catch (err) {
          logger.error(
            { err, job: JOB_FACTURACION, periodo: detalle.id },
            'No se pudo marcar el resumen admin como omitido por envío previo de n8n',
          );
        }
      }
      logger.info(
        {
          job: JOB_FACTURACION,
          periodo: detalle.id,
          factura: detalle.numeroFacturaElectrica,
        },
        'Correos omitidos porque la factura ya fue enviada por n8n',
      );
      return;
    }
  }

  for (const recibo of candidatosRecibo) {
    const intentosPrevios =
      recibo.emailEstado === 'no_aplica' ? 0 : recibo.emailIntentos;
    const intentos = intentosPrevios + 1;

    let errorEnvio: string | null = null;
    try {
      if (recibo.emailEstado === 'no_aplica') {
        await d.actualizarEmailRecibo(recibo.id, 'pendiente', 0, null);
      }
      let pdf = pdfBuffers.get(recibo.id);
      if (!pdf) {
        const reciboCalculado = aReciboCalculado(recibo);
        pdf = await d.generarPdfRecibo(periodo, reciboCalculado);
      }
      const reciboCalculado = aReciboCalculado(recibo);
      await d.correos.enviarReciboVecino(reciboCalculado, pdf, periodo);
    } catch (err) {
      errorEnvio = mensajeError(err);
      logger.error(
        {
          err,
          job: JOB_FACTURACION,
          periodo: detalle.id,
          recibo: recibo.idFactura,
        },
        'Error al enviar recibo de facturación',
      );
    }

    facturacionRecibosTotal.inc({
      outcome: errorEnvio === null ? 'email_enviado' : 'email_error',
    });

    try {
      if (errorEnvio === null) {
        await d.actualizarEmailRecibo(recibo.id, 'enviado', intentos, null);
      } else {
        await d.actualizarEmailRecibo(recibo.id, 'error', intentos, errorEnvio);
      }
    } catch (err) {
      logger.error(
        { err, job: JOB_FACTURACION, periodo: detalle.id, recibo: recibo.idFactura },
        'No se pudo guardar el estado del correo del recibo',
      );
    }
  }

  if (!adminCandidato) return;

  const intentosAdminPrevios =
    detalle.adminEmailEstado === 'no_aplica' ? 0 : detalle.adminEmailIntentos;
  const intentosAdmin = intentosAdminPrevios + 1;

  let errorAdmin: string | null = null;
  try {
    if (detalle.adminEmailEstado === 'no_aplica') {
      await d.actualizarEmailAdminPeriodo(detalle.id, 'pendiente', 0, null);
    }
    const excel =
      excelBuffer ?? (await d.generarExcelResumen(periodo));
    await d.correos.enviarResumenAdmin(periodo, excel);
  } catch (err) {
    errorAdmin = mensajeError(err);
    logger.error(
      { err, job: JOB_FACTURACION, periodo: detalle.id },
      'Error al enviar resumen de facturación al administrador',
    );
  }

  try {
    if (errorAdmin === null) {
      await d.actualizarEmailAdminPeriodo(
        detalle.id,
        'enviado',
        intentosAdmin,
        null,
      );
    } else {
      await d.actualizarEmailAdminPeriodo(
        detalle.id,
        'error',
        intentosAdmin,
        errorAdmin,
      );
    }
  } catch (err) {
    logger.error(
      { err, job: JOB_FACTURACION, periodo: detalle.id },
      'No se pudo guardar el estado del resumen de facturación al administrador',
    );
  }
}

/**
 * Emite un periodo: asegura carpeta, Excel y PDFs en Drive usando los datos
 * ya guardados (sin recalcular), envía o marca omitidos los correos según la
 * configuración del snapshot y deja el periodo `emitido` o `error`. Es
 * idempotente: reutiliza carpeta, Excel y `drive_file_id` existentes.
 *
 * Sobre un periodo ya `emitido` y con envío activo solo procesa correos
 * pendientes/reintentos, sin volver a tocar Drive ni recalcular importes.
 */
export async function emitirPeriodo(
  periodoId: string,
  deps: DepsEmision = {},
  opciones: OpcionesEmision = {},
): Promise<ResultadoEmision> {
  const d = resolverDeps(deps);
  const forzarEnvioN8n = opciones.forzarEnvioN8n === true;

  let detalle: DetalleFacturacionAdmin | null;
  try {
    detalle = await d.obtenerPeriodo(periodoId);
  } catch (err) {
    const error = mensajeError(err);
    logger.error(
      { err, job: JOB_FACTURACION, periodo: periodoId },
      'No se pudo cargar el periodo de facturación',
    );
    facturacionPeriodosTotal.inc({ outcome: 'error' });
    return { ok: false, error };
  }

  if (!detalle) {
    const error = `Periodo de facturación ${periodoId} no encontrado`;
    logger.error(
      { job: JOB_FACTURACION, periodo: periodoId },
      'Periodo de facturación no encontrado',
    );
    facturacionPeriodosTotal.inc({ outcome: 'error' });
    return { ok: false, error };
  }

  const yaEmitido = detalle.estado === 'emitido';
  if (yaEmitido) {
    if (!detalle.parametros.envioEmailActivo) {
      logger.info(
        {
          job: JOB_FACTURACION,
          periodo: periodoId,
          factura: detalle.numeroFacturaElectrica,
        },
        'Periodo de facturación ya emitido con envío desactivado; no se tocan correos',
      );
      return { ok: true };
    }
    const maxIntentos = detalle.parametros.maxIntentosEmail;
    const hayRecibosPendientes = detalle.recibos.some(
      (recibo) =>
        esReciboElegible(recibo) &&
        reciboPendienteDeEnvio(recibo, maxIntentos, false),
    );
    const hayAdminPendiente = adminPendienteDeEnvio(
      detalle,
      maxIntentos,
      false,
      d.adminConfigurado,
    );
    if (!hayRecibosPendientes && !hayAdminPendiente) {
      logger.info(
        {
          job: JOB_FACTURACION,
          periodo: periodoId,
          factura: detalle.numeroFacturaElectrica,
        },
        'Periodo de facturación ya emitido sin correos pendientes; no se recalcula',
      );
      return { ok: true };
    }
  }

  try {
    const periodo = aPeriodoCalculado(detalle, detalle.recibos);
    const pdfBuffers = new Map<string, Buffer>();
    let excelBuffer: Buffer | undefined;

    if (!yaEmitido) {
      const carpetaNueva = !detalle.driveFolderId;
      const carpetaId =
        detalle.driveFolderId ??
        (await d.carpetaFacturacionPeriodo(detalle.numeroFacturaElectrica));

      let excelId = detalle.driveExcelFileId;
      let excelNuevo = false;
      if (!excelId) {
        const nombreExcel = nombreExcelResumen(detalle);
        excelId = await d.buscarArchivoEnCarpeta(nombreExcel, carpetaId);
        if (!excelId) {
          const contenidoExcel = await d.generarExcelResumen(periodo);
          excelBuffer = contenidoExcel;
          excelId = await d.subirExcelResumen(contenidoExcel, nombreExcel, carpetaId);
        }
        excelNuevo = true;
      }

      if (carpetaNueva || excelNuevo) {
        await d.guardarDrivePeriodo(detalle.id, carpetaId, excelId);
      }

      await ejecutarConLimite(
        detalle.recibos,
        MAX_SUBIDAS_CONCURRENTES,
        async (reciboGuardado) => {
          if (reciboGuardado.driveFileId) return;

          const nombrePdf = nombrePdfRecibo(reciboGuardado);
          try {
            let fileId = await d.buscarArchivoEnCarpeta(nombrePdf, carpetaId);
            if (!fileId) {
              const reciboCalculado = aReciboCalculado(reciboGuardado);
              const contenidoPdf = await d.generarPdfRecibo(periodo, reciboCalculado);
              pdfBuffers.set(reciboGuardado.id, contenidoPdf);
              fileId = await d.subirPdfRecibo(contenidoPdf, nombrePdf, carpetaId);
            }
            await d.guardarPdfRecibo(reciboGuardado.id, fileId, nombrePdf);
            facturacionRecibosTotal.inc({ outcome: 'pdf' });
          } catch (err) {
            facturacionRecibosTotal.inc({ outcome: 'error' });
            logger.error(
              {
                err,
                job: JOB_FACTURACION,
                periodo: periodoId,
                recibo: reciboGuardado.idFactura,
              },
              'Error al emitir PDF de recibo',
            );
            throw err;
          }
        },
      );
    }

    const envioEmailActivo = periodo.parametros.envioEmailActivo;
    if (!envioEmailActivo) {
      await d.marcarCorreosOmitidosPeriodo(periodoId, d.adminConfigurado);
      const elegibles = detalle.recibos.filter(esReciboElegible).length;
      if (elegibles > 0) {
        facturacionRecibosTotal.inc({ outcome: 'email_omitido' }, elegibles);
      }
    } else {
      await procesarEnviosCorreos({
        d,
        detalle,
        periodo,
        esEmisionNueva: !yaEmitido,
        forzarEnvioN8n,
        pdfBuffers,
        excelBuffer,
      });
    }

    if (!yaEmitido) {
      await d.marcarPeriodoEmitido(periodoId);
      facturacionPeriodosTotal.inc({ outcome: 'emitido' });
      logger.info(
        {
          job: JOB_FACTURACION,
          periodo: periodoId,
          factura: detalle.numeroFacturaElectrica,
          recibos: detalle.recibos.length,
        },
        'Periodo de facturación emitido',
      );
    }
    return { ok: true };
  } catch (err) {
    const error = mensajeError(err);
    logger.error(
      {
        err,
        job: JOB_FACTURACION,
        periodo: periodoId,
        factura: detalle.numeroFacturaElectrica,
      },
      yaEmitido
        ? 'Error al procesar correos pendientes del periodo de facturación'
        : 'Error al emitir periodo de facturación',
    );
    if (!yaEmitido) {
      try {
        await d.marcarPeriodoErrorEmision(periodoId, error);
      } catch (errMarcar) {
        logger.error(
          { err: errMarcar, job: JOB_FACTURACION, periodo: periodoId },
          'No se pudo marcar el periodo de facturación como error',
        );
      }
      facturacionPeriodosTotal.inc({ outcome: 'error' });
    }
    return { ok: false, error };
  }
}
