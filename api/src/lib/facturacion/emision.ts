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
import { generarExcelResumen } from './excel';
import { generarPdfRecibo } from './pdf';
import {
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

export interface ResultadoEmision {
  ok: boolean;
  error?: string;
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

/**
 * Emite un periodo: asegura carpeta, Excel y PDFs en Drive usando los datos
 * ya guardados (sin recalcular), marca correos omitidos si el envío está
 * desactivado y deja el periodo `emitido` o `error`. Es idempotente: reutiliza
 * carpeta, Excel y `drive_file_id` existentes.
 */
export async function emitirPeriodo(
  periodoId: string,
  deps: DepsEmision = {},
): Promise<ResultadoEmision> {
  const d = resolverDeps(deps);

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

  if (detalle.estado === 'emitido') {
    logger.info(
      {
        job: JOB_FACTURACION,
        periodo: periodoId,
        factura: detalle.numeroFacturaElectrica,
      },
      'Periodo de facturación ya emitido; no se recalcula',
    );
    return { ok: true };
  }

  try {
    const periodo = aPeriodoCalculado(detalle, detalle.recibos);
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

    const envioEmailActivo = periodo.parametros.envioEmailActivo;
    if (!envioEmailActivo) {
      await d.marcarCorreosOmitidosPeriodo(periodoId, d.adminConfigurado);
      const elegibles = detalle.recibos.filter(
        (recibo) => recibo.email !== null && recibo.enviarEmail,
      ).length;
      if (elegibles > 0) {
        facturacionRecibosTotal.inc({ outcome: 'email_omitido' }, elegibles);
      }
    } else {
      // En esta fase no existe módulo de correos/SMTP: no se envía nada.
      logger.warn(
        {
          job: JOB_FACTURACION,
          periodo: periodoId,
          factura: detalle.numeroFacturaElectrica,
        },
        'Envío de correos activo sin módulo de correos; no se envían correos',
      );
    }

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
      'Error al emitir periodo de facturación',
    );
    try {
      await d.marcarPeriodoErrorEmision(periodoId, error);
    } catch (errMarcar) {
      logger.error(
        { err: errMarcar, job: JOB_FACTURACION, periodo: periodoId },
        'No se pudo marcar el periodo de facturación como error',
      );
    }
    facturacionPeriodosTotal.inc({ outcome: 'error' });
    return { ok: false, error };
  }
}
