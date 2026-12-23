import { config } from '../../config';
import { logger } from '../logger';
import { facturacionIncidenciasTotal } from '../metrics';
import { calcularPeriodo, derivarFechasPeriodo } from './calculo';
import { validarParametrosFacturacion } from './configuracion';
import {
  emitirPeriodo,
  type CorreosFacturacion,
  type DepsEmision,
  type OpcionesEmision,
  type ResultadoEmision,
} from './emision';
import {
  procesarPeriodoReemision,
  type DepsReemision,
} from './reemision';
import {
  cargarConfiguracionFacturacion,
  cargarLecturasDispositivos,
  cargarVecinosFacturacion,
  eliminarIncidencia,
  guardarIncidencia,
  guardarPeriodoCalculado,
  listarFacturasFacturables,
  listarPeriodosConCorreosPendientes,
  listarPeriodosPendientesEmision,
  listarPeriodosReemisionPendiente,
  obtenerPeriodoPorFactura,
  ventanaLecturasMadrid,
  type PeriodoGuardado,
} from './repositorio';
import type {
  CodigoIncidencia,
  FacturaSuministroFacturable,
  LecturaDispositivo,
  ParametrosFacturacion,
  PeriodoCalculado,
  VecinoFacturacion,
  VentanaLecturas,
} from './tipos';

const JOB_FACTURACION = 'facturacion-aerotermia';

export interface ResumenFacturacion {
  facturasFacturables: number;
  periodosCreados: number;
  periodosExistentes: number;
  incidencias: number;
  periodosEmitidos: number;
  erroresEmision: number;
  erroresCalculo: number;
  reemisionesProcesadas: number;
  erroresReemision: number;
  ok: boolean;
}

export class ErrorFacturacionAerotermia extends Error {
  readonly resumen: ResumenFacturacion;

  constructor(mensaje: string, resumen: ResumenFacturacion) {
    super(mensaje);
    this.name = 'ErrorFacturacionAerotermia';
    this.resumen = resumen;
  }
}

export interface DepsServicioFacturacion {
  cargarConfiguracion?: () => Promise<ParametrosFacturacion>;
  listarFacturasFacturables?: (
    lineaSuministroId: number,
  ) => Promise<FacturaSuministroFacturable[]>;
  obtenerPeriodoPorFactura?: (facturaSuministroId: string) => Promise<PeriodoGuardado | null>;
  ventanaLecturasMadrid?: (fechaInicio: string, fechaFin: string) => Promise<VentanaLecturas>;
  cargarVecinosFacturacion?: () => Promise<VecinoFacturacion[]>;
  cargarLecturasDispositivos?: (inicio: Date, fin: Date) => Promise<LecturaDispositivo[]>;
  calcularPeriodo?: typeof calcularPeriodo;
  guardarPeriodoCalculado?: typeof guardarPeriodoCalculado;
  guardarIncidencia?: (
    facturaSuministroId: string,
    codigo: CodigoIncidencia,
    detalle: string,
  ) => Promise<void>;
  eliminarIncidencia?: (facturaSuministroId: string) => Promise<void>;
  listarPeriodosPendientesEmision?: () => Promise<PeriodoGuardado[]>;
  listarPeriodosConCorreosPendientes?: (
    maxIntentos: number,
  ) => Promise<PeriodoGuardado[]>;
  emitirPeriodo?: (
    periodoId: string,
    deps?: DepsEmision,
    opciones?: OpcionesEmision,
  ) => Promise<ResultadoEmision>;
  depsEmision?: DepsEmision;
  correos?: CorreosFacturacion;
  listarPeriodosReemisionPendiente?: () => Promise<PeriodoGuardado[]>;
  procesarPeriodoReemision?: (
    periodo: PeriodoGuardado,
    deps?: DepsReemision,
  ) => Promise<{ ok: boolean; error?: string }>;
  depsReemision?: DepsReemision;
}

function mensajeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Orquesta una pasada completa de facturación de aerotermia:
 * 1. Carga y valida la configuración vigente.
 * 2. Calcula y persiste los periodos de las facturas facturables sin periodo
 *    (o registra la incidencia que bloquea el cálculo).
 * 3. Emite los periodos pendientes (`calculado`/`error`) sin recalcular sus
 *    importes.
 *
 * Es idempotente y no aborta el resto ante el fallo de una factura/periodo.
 * Si al terminar queda alguna incidencia o error, lanza
 * `ErrorFacturacionAerotermia` con el resumen agregado.
 */
export async function procesarFacturacionAerotermia(
  deps: DepsServicioFacturacion = {},
): Promise<ResumenFacturacion> {
  const cargarConfiguracion = deps.cargarConfiguracion ?? cargarConfiguracionFacturacion;
  const listarFacturas = deps.listarFacturasFacturables ?? listarFacturasFacturables;
  const obtenerPeriodo = deps.obtenerPeriodoPorFactura ?? obtenerPeriodoPorFactura;
  const obtenerVentana = deps.ventanaLecturasMadrid ?? ventanaLecturasMadrid;
  const cargarVecinos = deps.cargarVecinosFacturacion ?? cargarVecinosFacturacion;
  const cargarLecturas = deps.cargarLecturasDispositivos ?? cargarLecturasDispositivos;
  const calcular = deps.calcularPeriodo ?? calcularPeriodo;
  const guardarPeriodo = deps.guardarPeriodoCalculado ?? guardarPeriodoCalculado;
  const guardarIncidenciaFn = deps.guardarIncidencia ?? guardarIncidencia;
  const eliminarIncidenciaFn = deps.eliminarIncidencia ?? eliminarIncidencia;
  const listarPendientes =
    deps.listarPeriodosPendientesEmision ?? listarPeriodosPendientesEmision;
  const listarCorreosPendientes =
    deps.listarPeriodosConCorreosPendientes ?? listarPeriodosConCorreosPendientes;
  const emitir = deps.emitirPeriodo ?? emitirPeriodo;
  const depsEmisionBase = deps.depsEmision;
  const listarReemisiones =
    deps.listarPeriodosReemisionPendiente ?? listarPeriodosReemisionPendiente;
  const procesarReemision =
    deps.procesarPeriodoReemision ?? procesarPeriodoReemision;

  const configuracion = await cargarConfiguracion();
  const validacion = validarParametrosFacturacion(configuracion);
  if (!validacion.ok) {
    logger.error(
      { job: JOB_FACTURACION, error: validacion.error },
      'Configuración de facturación inválida; no se ejecuta la pasada',
    );
    throw new Error(`Configuración de facturación inválida: ${validacion.error}`);
  }
  const parametros = validacion.valores;

  const facturas = await listarFacturas(parametros.lineaSuministroId);

  let periodosCreados = 0;
  let periodosExistentes = 0;
  let incidencias = 0;
  let periodosEmitidos = 0;
  let erroresEmision = 0;
  let erroresCalculo = 0;
  let reemisionesProcesadas = 0;
  let erroresReemision = 0;
  const detallesError: string[] = [];

  let vecinos: VecinoFacturacion[] | null = null;

  for (const factura of facturas) {
    try {
      const existente = await obtenerPeriodo(factura.id);
      if (existente) {
        periodosExistentes += 1;
        continue;
      }

      if (vecinos === null) {
        vecinos = await cargarVecinos();
      }

      const { fechaInicio, fechaFin } = derivarFechasPeriodo(
        factura.periodoInicio,
        factura.periodoFin,
        parametros.desplazamientoDiasPeriodo,
      );
      const ventana = await obtenerVentana(fechaInicio, fechaFin);
      const lecturas = await cargarLecturas(ventana.inicio, ventana.fin);
      const resultado = calcular(factura, parametros, lecturas, vecinos, ventana);

      if (!resultado.ok) {
        await guardarIncidenciaFn(
          factura.id,
          resultado.incidencia.codigo,
          resultado.incidencia.detalle,
        );
        facturacionIncidenciasTotal.inc({ codigo: resultado.incidencia.codigo });
        incidencias += 1;
        detallesError.push(
          `Incidencia ${factura.numeroFactura} (${resultado.incidencia.codigo}): ${resultado.incidencia.detalle}`,
        );
        logger.warn(
          {
            job: JOB_FACTURACION,
            factura: factura.numeroFactura,
            codigo: resultado.incidencia.codigo,
          },
          'Factura de facturación bloqueada por incidencia',
        );
        continue;
      }

      await guardarPeriodo(resultado.periodo, {
        facturaSuministroId: factura.id,
        parametros,
      });
      await eliminarIncidenciaFn(factura.id);
      periodosCreados += 1;
    } catch (err) {
      erroresCalculo += 1;
      detallesError.push(
        `Error calculando la factura ${factura.numeroFactura}: ${mensajeError(err)}`,
      );
      logger.error(
        { err, job: JOB_FACTURACION, factura: factura.numeroFactura },
        'Error al calcular o guardar un periodo de facturación',
      );
    }
  }

  let pendientes: PeriodoGuardado[] = [];
  try {
    pendientes = await listarPendientes();
  } catch (err) {
    erroresCalculo += 1;
    detallesError.push(`Error listando periodos pendientes de emisión: ${mensajeError(err)}`);
    logger.error(
      { err, job: JOB_FACTURACION },
      'Error al listar periodos pendientes de emisión de facturación',
    );
  }

  const adminConfigurado = Boolean(
    config.facturacionAdminEmail || config.facturacionAdminCc,
  );
  const depsEmision: DepsEmision = {
    ...depsEmisionBase,
    ...(deps.correos ? { correos: deps.correos } : {}),
    adminConfigurado,
  };
  const periodosEmitidosEnPasada = new Set<string>();

  for (const periodo of pendientes) {
    try {
      const resultado = await emitir(periodo.id, depsEmision);
      if (resultado.ok) {
        periodosEmitidos += 1;
        periodosEmitidosEnPasada.add(periodo.id);
      } else {
        erroresEmision += 1;
        detallesError.push(
          `Error de emisión del periodo ${periodo.id}: ${resultado.error ?? 'error desconocido'}`,
        );
        logger.error(
          {
            job: JOB_FACTURACION,
            periodo: periodo.id,
            factura: periodo.numeroFacturaElectrica,
          },
          'Emisión de periodo de facturación fallida',
        );
      }
    } catch (err) {
      erroresEmision += 1;
      detallesError.push(
        `Error de emisión del periodo ${periodo.id}: ${mensajeError(err)}`,
      );
      logger.error(
        {
          err,
          job: JOB_FACTURACION,
          periodo: periodo.id,
          factura: periodo.numeroFacturaElectrica,
        },
        'Error inesperado al emitir periodo de facturación',
      );
    }
  }

  const depsReemision: DepsReemision = {
    ...(deps.depsReemision ?? {}),
    ...(deps.correos ? { correos: deps.correos } : {}),
    ...(deps.depsEmision ? { depsEmision: deps.depsEmision } : {}),
    adminConfigurado,
  };

  let reemisionesPendientes: PeriodoGuardado[] = [];
  try {
    reemisionesPendientes = await listarReemisiones();
  } catch (err) {
    erroresReemision += 1;
    detallesError.push(
      `Error listando periodos con reemisión pendiente de facturación: ${mensajeError(err)}`,
    );
    logger.error(
      { err, job: JOB_FACTURACION },
      'Error al listar periodos con reemisión pendiente de facturación',
    );
  }

  for (const periodo of reemisionesPendientes) {
    try {
      const resultado = await procesarReemision(periodo, depsReemision);
      if (resultado.ok) {
        reemisionesProcesadas += 1;
        periodosEmitidosEnPasada.add(periodo.id);
        logger.info(
          {
            job: JOB_FACTURACION,
            periodo: periodo.id,
            factura: periodo.numeroFacturaElectrica,
          },
          'Reemisión de periodo de facturación completada',
        );
      } else {
        erroresReemision += 1;
        detallesError.push(
          `Error de reemisión del periodo ${periodo.id}: ${resultado.error ?? 'error desconocido'}`,
        );
        logger.error(
          {
            job: JOB_FACTURACION,
            periodo: periodo.id,
            factura: periodo.numeroFacturaElectrica,
          },
          'Reemisión de periodo de facturación fallida',
        );
      }
    } catch (err) {
      erroresReemision += 1;
      detallesError.push(
        `Error de reemisión del periodo ${periodo.id}: ${mensajeError(err)}`,
      );
      logger.error(
        {
          err,
          job: JOB_FACTURACION,
          periodo: periodo.id,
          factura: periodo.numeroFacturaElectrica,
        },
        'Error inesperado al reemitir periodo de facturación',
      );
    }
  }

  if (parametros.envioEmailActivo) {
    let periodosConCorreosPendientes: PeriodoGuardado[] = [];
    try {
      periodosConCorreosPendientes = await listarCorreosPendientes(
        parametros.maxIntentosEmail,
      );
    } catch (err) {
      erroresCalculo += 1;
      detallesError.push(
        `Error listando periodos con correos pendientes de emisión: ${mensajeError(err)}`,
      );
      logger.error(
        { err, job: JOB_FACTURACION },
        'Error al listar periodos con correos pendientes de facturación',
      );
    }

    for (const periodo of periodosConCorreosPendientes) {
      if (
        periodo.estado !== 'emitido' ||
        periodosEmitidosEnPasada.has(periodo.id)
      ) {
        continue;
      }
      try {
        const resultado = periodo.reemisionReenviarEmail
          ? await emitir(periodo.id, depsEmision, { forzarEnvioN8n: true })
          : await emitir(periodo.id, depsEmision);
        if (!resultado.ok) {
          erroresEmision += 1;
          detallesError.push(
            `Error procesando correos pendientes del periodo ${periodo.id}: ${resultado.error ?? 'error desconocido'}`,
          );
          logger.error(
            {
              job: JOB_FACTURACION,
              periodo: periodo.id,
              factura: periodo.numeroFacturaElectrica,
            },
            'Procesamiento de correos pendientes de facturación fallido',
          );
        }
      } catch (err) {
        erroresEmision += 1;
        detallesError.push(
          `Error procesando correos pendientes del periodo ${periodo.id}: ${mensajeError(err)}`,
        );
        logger.error(
          {
            err,
            job: JOB_FACTURACION,
            periodo: periodo.id,
            factura: periodo.numeroFacturaElectrica,
          },
          'Error inesperado al procesar correos pendientes de facturación',
        );
      }
    }
  }

  const ok =
    incidencias === 0 &&
    erroresEmision === 0 &&
    erroresCalculo === 0 &&
    erroresReemision === 0;
  const resumen: ResumenFacturacion = {
    facturasFacturables: facturas.length,
    periodosCreados,
    periodosExistentes,
    incidencias,
    periodosEmitidos,
    erroresEmision,
    erroresCalculo,
    reemisionesProcesadas,
    erroresReemision,
    ok,
  };

  if (!ok) {
    const detalle = detallesError.length > 0 ? `; ${detallesError.join('; ')}` : '';
    const mensaje =
      `Facturación aerotermia con errores ` +
      `(incidencias=${incidencias}, erroresEmision=${erroresEmision}, erroresCalculo=${erroresCalculo}, erroresReemision=${erroresReemision})` +
      detalle;
    logger.error({ job: JOB_FACTURACION, ...resumen }, 'Pasada de facturación de aerotermia con errores');
    throw new ErrorFacturacionAerotermia(mensaje, resumen);
  }

  logger.info({ job: JOB_FACTURACION, ...resumen }, 'Pasada de facturación de aerotermia completada');
  return resumen;
}
