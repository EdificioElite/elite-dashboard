import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from '@prometheus-io/client';

const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));

vi.mock('nodemailer', () => ({
  default: { createTransport: createTransportMock },
}));

vi.mock('../db', () => ({
  query: vi.fn(),
  pool: { connect: vi.fn() },
}));

vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { config } from '../config';
import {
  procesarPeriodoReemision,
  type DepsReemision,
} from '../lib/facturacion/reemision';
import { procesarFacturacionAerotermia } from '../lib/facturacion/servicio';
import type { DepsEmision } from '../lib/facturacion/emision';
import type {
  DetalleFacturacionAdmin,
  PeriodoGuardado,
  ReciboGuardado,
  ReciboReemitido,
} from '../lib/facturacion/repositorio';
import type {
  FacturaSuministroFacturable,
  LecturaDispositivo,
  ParametrosFacturacion,
  PeriodoCalculado,
  ReciboCalculado,
  VecinoFacturacion,
  VentanaLecturas,
} from '../lib/facturacion/tipos';
import {
  facturacionIncidenciasTotal,
  facturacionReemisionesTotal,
  facturacionRecibosTotal,
} from '../lib/metrics';
import { etiquetasDe } from './etiquetas';

const FI = new Date('2026-11-01T00:00:00.000Z');
const FF = new Date('2026-12-01T00:00:00.000Z');

const CONFIG: ParametrosFacturacion = {
  lineaSuministroId: 7,
  porcentajeFijo: 0.3,
  porcentajeVariable: 0.7,
  kwhM3Acs: 46.5,
  importeM3Acs: 2,
  desplazamientoDiasPeriodo: 1,
  maxDesfaseLecturaMinutos: 720,
  maxIntentosEmail: 3,
  envioEmailActivo: true,
};

const FACTURA: FacturaSuministroFacturable = {
  id: 'factura-1',
  numeroFactura: 'F-2026-001',
  importe: 123.45,
  periodoInicio: '2026-10-31',
  periodoFin: '2026-11-30',
};

const VENTANA: VentanaLecturas = { inicio: FI, fin: FF };

const VECINO: VecinoFacturacion = {
  piso: '1A',
  nombre: 'Vecino Ejemplo',
  email: 'vecino@example.com',
  enviarEmail: true,
  coeficiente: '0.25',
};

const LECTURA: LecturaDispositivo = {
  deviceIdentification: 'dev-1',
  devicePositionIni: '1A',
  devicePositionFin: '1A',
  lecturaInicio: FI,
  lecturaFin: FF,
  energyWhCalorInicial: 100,
  energyWhCalorFinal: 200,
  energyWhFrioInicial: 10,
  energyWhFrioFinal: 20,
  volumeM3AcsInicial: 1,
  volumeM3AcsFinal: 2,
};

function reciboCalculado(overrides: Partial<ReciboCalculado> = {}): ReciboCalculado {
  return {
    idFactura: 'F-2026-001-1A',
    piso: '1A',
    nombre: 'Vecino Ejemplo',
    email: 'vecino@example.com',
    enviarEmail: true,
    coeficienteVivienda: 0.25,
    porcentajeCoeficienteVivienda: 25,
    deviceIdentifications: ['dev-1'],
    devicePositionIni: '1A',
    devicePositionFin: '1A',
    lecturaInicio: FI,
    lecturaFin: FF,
    kwhCalorInicial: 100,
    kwhCalorFinal: 200,
    kwhFrioInicial: 10,
    kwhFrioFinal: 20,
    m3AcsInicial: 1,
    m3AcsFinal: 2,
    kwhCalor: 100,
    kwhFrio: 10,
    m3Acs: 1,
    kwhAcs: 46,
    importeFijo: 9.26,
    importeVariableCalor: 15.43,
    importeVariableFrio: 1.54,
    importeVariableAcs: 7.1,
    importeAcs: 2,
    importeTotal: 35.33,
    ...overrides,
  };
}

const PERIODO_CALCULADO: PeriodoCalculado = {
  numeroFactura: FACTURA.numeroFactura,
  periodoInicio: FACTURA.periodoInicio,
  periodoFin: FACTURA.periodoFin,
  fechaInicio: '2026-11-01',
  fechaFin: '2026-12-01',
  importeFacturaElectrica: 999.99,
  importeTotalFijo: 300,
  importeTotalVariable: 699.99,
  importeKwh: 0.2,
  kwhTotalCalor: 500,
  kwhTotalFrio: 50,
  kwhTotalAcs: 46,
  kwhTotalViviendas: 596,
  m3TotalAcs: 1,
  parametros: CONFIG,
  recibos: [reciboCalculado()],
};

function periodoGuardado(overrides: Partial<PeriodoGuardado> = {}): PeriodoGuardado {
  return {
    id: 'periodo-1',
    facturaSuministroId: FACTURA.id,
    numeroFacturaElectrica: FACTURA.numeroFactura,
    periodoImpresoInicio: FACTURA.periodoInicio,
    periodoImpresoFin: FACTURA.periodoFin,
    fechaInicio: '2026-11-01',
    fechaFin: '2026-12-01',
    importeFacturaElectrica: 123.45,
    importeTotalFijo: 37.04,
    importeTotalVariable: 86.41,
    kwhTotalCalor: 400,
    kwhTotalFrio: 100,
    kwhTotalAcs: 46,
    kwhTotalViviendas: 546,
    m3TotalAcs: 1,
    importeKwh: 0.123456,
    parametros: CONFIG,
    estado: 'emitido',
    errorUltimo: null,
    adminEmailEstado: 'enviado',
    adminEmailIntentos: 1,
    adminEmailEnviadoAt: FI,
    adminEmailError: null,
    reemisionPendiente: true,
    reemisionReenviarEmail: false,
    reemisionMotivo: 'Lectura corregida',
    reemisionSolicitadaAt: FI,
    reemitidoAt: null,
    reemisiones: 1,
    reemisionError: null,
    driveFolderId: 'carpeta-1',
    driveExcelFileId: 'excel-old',
    calculadoEn: FI,
    emitidoEn: FI,
    updatedAt: FI,
    createdAt: FI,
    ...overrides,
  };
}

function reciboGuardado(overrides: Partial<ReciboGuardado> = {}): ReciboGuardado {
  return {
    id: 'recibo-1',
    periodoId: 'periodo-1',
    idFactura: 'F-2026-001-1A',
    piso: '1A',
    nombre: 'Vecino Ejemplo',
    email: 'vecino@example.com',
    enviarEmail: true,
    coeficienteVivienda: 0.25,
    porcentajeCoeficienteVivienda: 25,
    deviceIdentifications: ['dev-1'],
    devicePositionIni: '1A',
    devicePositionFin: '1A',
    lecturaInicio: FI,
    lecturaFin: FF,
    kwhCalorInicial: 100,
    kwhCalorFinal: 200,
    kwhFrioInicial: 10,
    kwhFrioFinal: 20,
    m3AcsInicial: 1,
    m3AcsFinal: 2,
    kwhCalor: 100,
    kwhFrio: 10,
    m3Acs: 1,
    kwhAcs: 46,
    importeFijo: 9.26,
    importeVariableCalor: 15.43,
    importeVariableFrio: 1.54,
    importeVariableAcs: 7.1,
    importeAcs: 2,
    importeTotal: 35.33,
    driveFileId: 'pdf-old-1A',
    nombreArchivo: 'F-2026-001-1A.pdf',
    emailEstado: 'enviado',
    emailIntentos: 1,
    emailEnviadoAt: FI,
    emailError: null,
    createdAt: FI,
    updatedAt: FF,
    ...overrides,
  };
}

function crearDeps(overrides: Partial<DepsReemision> = {}): Required<
  Pick<
    DepsReemision,
    | 'cargarConfiguracion'
    | 'obtenerFacturaFacturable'
    | 'ventanaLecturasMadrid'
    | 'cargarVecinosFacturacion'
    | 'cargarLecturasDispositivos'
    | 'calcularPeriodo'
    | 'guardarIncidencia'
    | 'eliminarIncidencia'
    | 'cargarRecibosPeriodo'
    | 'generarPdfRecibo'
    | 'generarExcelResumen'
    | 'carpetaFacturacionPeriodo'
    | 'buscarArchivoEnCarpeta'
    | 'subirPdfRecibo'
    | 'actualizarPdfRecibo'
    | 'subirExcelResumen'
    | 'actualizarExcelResumen'
    | 'eliminarArchivoDrive'
    | 'guardarReemisionPeriodo'
    | 'marcarReemisionError'
    | 'marcarCorreosOmitidosPeriodo'
    | 'emitirPeriodo'
  >
> &
  DepsReemision {
  return {
    cargarConfiguracion: vi.fn(async () => ({ ...CONFIG })),
    obtenerFacturaFacturable: vi.fn(async () => ({ ...FACTURA })),
    ventanaLecturasMadrid: vi.fn(async () => VENTANA),
    cargarVecinosFacturacion: vi.fn(async () => [VECINO]),
    cargarLecturasDispositivos: vi.fn(async () => [LECTURA]),
    calcularPeriodo: vi.fn(() => ({ ok: true as const, periodo: PERIODO_CALCULADO })),
    guardarIncidencia: vi.fn(async () => undefined),
    eliminarIncidencia: vi.fn(async () => undefined),
    cargarRecibosPeriodo: vi.fn(async () => [reciboGuardado()]),
    generarPdfRecibo: vi.fn(async () => Buffer.from('%PDF')),
    generarExcelResumen: vi.fn(async () => Buffer.from('XLSX')),
    carpetaFacturacionPeriodo: vi.fn(async () => 'carpeta-1'),
    buscarArchivoEnCarpeta: vi.fn(async () => null),
    subirPdfRecibo: vi.fn(async (_buffer: Buffer, nombre: string) => `pdf-nuevo-${nombre}`),
    actualizarPdfRecibo: vi.fn(async () => undefined),
    subirExcelResumen: vi.fn(async (_buffer: Buffer, nombre: string) => `excel-nuevo-${nombre}`),
    actualizarExcelResumen: vi.fn(async () => undefined),
    eliminarArchivoDrive: vi.fn(async () => undefined),
    guardarReemisionPeriodo: vi.fn(async () => undefined),
    marcarReemisionError: vi.fn(async () => undefined),
    marcarCorreosOmitidosPeriodo: vi.fn(async () => undefined),
    emitirPeriodo: vi.fn(async () => ({ ok: true })),
    adminConfigurado: false,
    ...overrides,
  };
}

async function valorMetrica(
  contador: typeof facturacionReemisionesTotal,
  labels: Record<string, string>,
): Promise<number> {
  const metrica = await contador.get();
  const encontrado = metrica.values.find((valor) => {
    const etiquetas = etiquetasDe(valor);
    return Object.entries(labels).every(([clave, esperado]) => etiquetas[clave] === esperado);
  });
  return typeof encontrado?.value === 'number' ? encontrado.value : 0;
}

const adminOriginal = {
  email: config.facturacionAdminEmail,
  cc: config.facturacionAdminCc,
};

beforeEach(() => {
  vi.clearAllMocks();
  register.resetMetrics();
  config.facturacionAdminEmail = '';
  config.facturacionAdminCc = '';
});

afterEach(() => {
  config.facturacionAdminEmail = adminOriginal.email;
  config.facturacionAdminCc = adminOriginal.cc;
});

describe('procesarPeriodoReemision', () => {
  it('recalcula con datos vigentes, usa _v<reemisiones+1>, actualiza en sitio y borra antiguos tras guardar', async () => {
    const periodo = periodoGuardado({ reemisiones: 1 });
    const deps = crearDeps();

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.cargarConfiguracion).toHaveBeenCalledTimes(1);
    expect(deps.obtenerFacturaFacturable).toHaveBeenCalledWith(FACTURA.id);
    expect(deps.ventanaLecturasMadrid).toHaveBeenCalledWith('2026-11-01', '2026-12-01');
    expect(deps.cargarVecinosFacturacion).toHaveBeenCalledTimes(1);
    expect(deps.cargarLecturasDispositivos).toHaveBeenCalledWith(FI, FF);
    expect(deps.calcularPeriodo).toHaveBeenCalledWith(
      FACTURA,
      CONFIG,
      [LECTURA],
      [VECINO],
      VENTANA,
    );
    expect(deps.cargarRecibosPeriodo).toHaveBeenCalledWith(periodo.id);

    expect(deps.generarExcelResumen).toHaveBeenCalledWith(PERIODO_CALCULADO);
    expect(deps.subirExcelResumen).toHaveBeenCalledWith(
      Buffer.from('XLSX'),
      'resumen-F-2026-001_v2.xlsx',
      'carpeta-1',
    );
    expect(deps.generarPdfRecibo).toHaveBeenCalledWith(
      PERIODO_CALCULADO,
      PERIODO_CALCULADO.recibos[0],
    );
    expect(deps.subirPdfRecibo).toHaveBeenCalledWith(
      Buffer.from('%PDF'),
      'F-2026-001-1A_v2.pdf',
      'carpeta-1',
    );

    expect(deps.guardarReemisionPeriodo).toHaveBeenCalledWith(
      periodo.id,
      PERIODO_CALCULADO,
      [
        expect.objectContaining({
          idFactura: 'F-2026-001-1A',
          piso: '1A',
          driveFileId: 'pdf-nuevo-F-2026-001-1A_v2.pdf',
          nombreArchivo: 'F-2026-001-1A_v2.pdf',
        }),
      ],
      {
        driveFolderId: 'carpeta-1',
        driveExcelFileId: 'excel-nuevo-resumen-F-2026-001_v2.xlsx',
      },
    );
    expect(deps.eliminarIncidencia).toHaveBeenCalledWith(FACTURA.id);

    const ordenGuardar = (deps.guardarReemisionPeriodo as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0];
    const ordenBorrar = (deps.eliminarArchivoDrive as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0];
    expect(ordenGuardar).toBeLessThan(ordenBorrar);
    expect(deps.eliminarArchivoDrive).toHaveBeenCalledWith('excel-old');
    expect(deps.eliminarArchivoDrive).toHaveBeenCalledWith('pdf-old-1A');
    expect(deps.eliminarArchivoDrive).toHaveBeenCalledTimes(2);

    expect(deps.marcarReemisionError).not.toHaveBeenCalled();
    expect(deps.marcarCorreosOmitidosPeriodo).not.toHaveBeenCalled();
    expect(deps.emitirPeriodo).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(await valorMetrica(facturacionReemisionesTotal, { outcome: 'ok' })).toBe(1);
    expect(await valorMetrica(facturacionReemisionesTotal, { outcome: 'error' })).toBe(0);
  });

  it('reutiliza y actualiza archivos de versión dejados por un intento fallido', async () => {
    const periodo = periodoGuardado({ reemisiones: 2 });
    const deps = crearDeps({
      buscarArchivoEnCarpeta: vi.fn(async (nombre: string) =>
        nombre.endsWith('.xlsx') ? 'excel-v3-existente' : 'pdf-v3-existente',
      ),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.buscarArchivoEnCarpeta).toHaveBeenCalledWith(
      'resumen-F-2026-001_v3.xlsx',
      'carpeta-1',
    );
    expect(deps.buscarArchivoEnCarpeta).toHaveBeenCalledWith(
      'F-2026-001-1A_v3.pdf',
      'carpeta-1',
    );
    expect(deps.actualizarExcelResumen).toHaveBeenCalledWith(
      'excel-v3-existente',
      Buffer.from('XLSX'),
    );
    expect(deps.actualizarPdfRecibo).toHaveBeenCalledWith(
      'pdf-v3-existente',
      Buffer.from('%PDF'),
    );
    expect(deps.subirExcelResumen).not.toHaveBeenCalled();
    expect(deps.subirPdfRecibo).not.toHaveBeenCalled();
    expect(deps.guardarReemisionPeriodo).toHaveBeenCalledWith(
      periodo.id,
      PERIODO_CALCULADO,
      [
        expect.objectContaining({
          driveFileId: 'pdf-v3-existente',
          nombreArchivo: 'F-2026-001-1A_v3.pdf',
        }),
      ],
      {
        driveFolderId: 'carpeta-1',
        driveExcelFileId: 'excel-v3-existente',
      },
    );
  });

  it('un fallo de validación de configuración deja intacto el periodo y guarda reemision_error', async () => {
    const periodo = periodoGuardado();
    const deps = crearDeps({
      cargarConfiguracion: vi.fn(async () => ({ ...CONFIG, porcentajeFijo: 2 })),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado.ok).toBe(false);
    expect(resultado.error).toMatch(/porcentajeFijo/);
    expect(deps.marcarReemisionError).toHaveBeenCalledWith(
      periodo.id,
      expect.stringMatching(/porcentajeFijo/),
    );
    expect(deps.guardarReemisionPeriodo).not.toHaveBeenCalled();
    expect(deps.generarExcelResumen).not.toHaveBeenCalled();
    expect(deps.generarPdfRecibo).not.toHaveBeenCalled();
    expect(deps.eliminarArchivoDrive).not.toHaveBeenCalled();
    expect(deps.emitirPeriodo).not.toHaveBeenCalled();
    expect(await valorMetrica(facturacionReemisionesTotal, { outcome: 'error' })).toBe(1);
  });

  it('una incidencia de cálculo no toca periodo ni archivos, la registra y guarda reemision_error', async () => {
    const periodo = periodoGuardado();
    const deps = crearDeps({
      calcularPeriodo: vi.fn(() => ({
        ok: false as const,
        incidencia: {
          codigo: 'lecturas_incompletas' as const,
          detalle: 'Contador con una sola marca',
        },
      })),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: false, error: 'Contador con una sola marca' });
    expect(deps.guardarIncidencia).toHaveBeenCalledWith(
      FACTURA.id,
      'lecturas_incompletas',
      'Contador con una sola marca',
    );
    expect(deps.guardarReemisionPeriodo).not.toHaveBeenCalled();
    expect(deps.generarExcelResumen).not.toHaveBeenCalled();
    expect(deps.subirPdfRecibo).not.toHaveBeenCalled();
    expect(deps.eliminarArchivoDrive).not.toHaveBeenCalled();
    expect(deps.marcarReemisionError).toHaveBeenCalledWith(periodo.id, 'Contador con una sola marca');
    const incidencias = await facturacionIncidenciasTotal.get();
    const incidencia = incidencias.values.find(
      (valor) => etiquetasDe(valor).codigo === 'lecturas_incompletas',
    );
    expect(incidencia?.value).toBe(1);
    expect(await valorMetrica(facturacionReemisionesTotal, { outcome: 'error' })).toBe(1);
  });

  it('un fallo de Drive a mitad limpia solo los archivos nuevos y conserva los anteriores', async () => {
    const periodo = periodoGuardado();
    const recibos = [
      reciboCalculado(),
      reciboCalculado({
        idFactura: 'F-2026-001-2B',
        piso: '2B',
        email: 'otro@example.com',
      }),
    ];
    const periodoCalculado = { ...PERIODO_CALCULADO, recibos };
    let subidasPdf = 0;
    const deps = crearDeps({
      calcularPeriodo: vi.fn(() => ({ ok: true as const, periodo: periodoCalculado })),
      cargarRecibosPeriodo: vi.fn(async () => [
        reciboGuardado(),
        reciboGuardado({
          id: 'recibo-2',
          idFactura: 'F-2026-001-2B',
          piso: '2B',
          email: 'otro@example.com',
          driveFileId: 'pdf-old-2B',
          nombreArchivo: 'F-2026-001-2B.pdf',
        }),
      ]),
      subirPdfRecibo: vi.fn(async (_buffer: Buffer, nombre: string) => {
        subidasPdf += 1;
        if (subidasPdf === 2) throw new Error('Drive caído');
        return `pdf-nuevo-${nombre}`;
      }),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: false, error: 'Drive caído' });
    expect(deps.guardarReemisionPeriodo).not.toHaveBeenCalled();
    expect(deps.eliminarIncidencia).not.toHaveBeenCalled();
    expect(deps.marcarReemisionError).toHaveBeenCalledWith(periodo.id, 'Drive caído');
    expect(deps.eliminarArchivoDrive).toHaveBeenCalledWith(
      'excel-nuevo-resumen-F-2026-001_v2.xlsx',
    );
    expect(deps.eliminarArchivoDrive).toHaveBeenCalledWith(
      'pdf-nuevo-F-2026-001-1A_v2.pdf',
    );
    expect(deps.eliminarArchivoDrive).not.toHaveBeenCalledWith('excel-old');
    expect(deps.eliminarArchivoDrive).not.toHaveBeenCalledWith('pdf-old-1A');
    expect(deps.eliminarArchivoDrive).not.toHaveBeenCalledWith('pdf-old-2B');
    expect(await valorMetrica(facturacionReemisionesTotal, { outcome: 'error' })).toBe(1);
  });

  it('un fallo en la actualización transaccional limpia los archivos nuevos y marca error', async () => {
    const periodo = periodoGuardado();
    const deps = crearDeps({
      guardarReemisionPeriodo: vi.fn(async () => {
        throw new Error('fallo de base de datos');
      }),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: false, error: 'fallo de base de datos' });
    expect(deps.eliminarArchivoDrive).toHaveBeenCalledWith(
      'excel-nuevo-resumen-F-2026-001_v2.xlsx',
    );
    expect(deps.eliminarArchivoDrive).toHaveBeenCalledWith(
      'pdf-nuevo-F-2026-001-1A_v2.pdf',
    );
    expect(deps.eliminarArchivoDrive).not.toHaveBeenCalledWith('excel-old');
    expect(deps.marcarReemisionError).toHaveBeenCalledWith(periodo.id, 'fallo de base de datos');
    expect(deps.emitirPeriodo).not.toHaveBeenCalled();
    expect(await valorMetrica(facturacionReemisionesTotal, { outcome: 'error' })).toBe(1);
  });

  it('el borrado best-effort de archivos antiguos no invalida la reemisión', async () => {
    const periodo = periodoGuardado();
    const deps = crearDeps({
      eliminarArchivoDrive: vi.fn(async () => {
        throw new Error('Drive no disponible para borrar');
      }),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.marcarReemisionError).not.toHaveBeenCalled();
    expect(await valorMetrica(facturacionReemisionesTotal, { outcome: 'ok' })).toBe(1);
  });

  it('con reenviar_email=false no envía ni reencola correos y conserva el historial', async () => {
    const periodo = periodoGuardado({ reemisionReenviarEmail: false });
    const deps = crearDeps({
      cargarRecibosPeriodo: vi.fn(async () => [reciboGuardado({ emailEstado: 'enviado' })]),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.guardarReemisionPeriodo).toHaveBeenCalledTimes(1);
    expect(deps.emitirPeriodo).not.toHaveBeenCalled();
    expect(deps.marcarCorreosOmitidosPeriodo).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('con reenviar_email=true y envío activo reencola y emite con forzarEnvioN8n', async () => {
    const periodo = periodoGuardado({ reemisionReenviarEmail: true });
    const correos = {
      enviarReciboVecino: vi.fn(async () => undefined),
      enviarResumenAdmin: vi.fn(async () => undefined),
    };
    const depsEmision: DepsEmision = {
      obtenerPeriodo: vi.fn(async () => null),
    };
    const deps = crearDeps({
      adminConfigurado: true,
      correos,
      depsEmision,
      guardarReemisionPeriodo: vi.fn(async () => undefined),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.emitirPeriodo).toHaveBeenCalledTimes(1);
    expect(deps.emitirPeriodo).toHaveBeenCalledWith(
      periodo.id,
      {
        ...depsEmision,
        correos,
        adminConfigurado: true,
      },
      { forzarEnvioN8n: true },
    );
    expect(deps.marcarCorreosOmitidosPeriodo).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('con envío inactivo y reenviar_email=false recalcula con snapshot inactivo y no envía ni marca correos', async () => {
    const configInactiva: ParametrosFacturacion = { ...CONFIG, envioEmailActivo: false };
    const periodoCalculadoInactivo: PeriodoCalculado = {
      ...PERIODO_CALCULADO,
      parametros: configInactiva,
      recibos: [
        reciboCalculado(),
        reciboCalculado({
          idFactura: 'F-2026-001-3C',
          piso: '3C',
          email: 'nuevo@example.com',
        }),
      ],
    };
    const periodo = periodoGuardado({ reemisionReenviarEmail: false });
    const capturado: { periodo: PeriodoCalculado | null } = { periodo: null };
    const guardarReemisionPeriodo = vi.fn(
      async (_periodoId: string, periodoGuardado: PeriodoCalculado) => {
        capturado.periodo = periodoGuardado;
      },
    );
    const deps = crearDeps({
      cargarConfiguracion: vi.fn(async () => configInactiva),
      calcularPeriodo: vi.fn(() => ({
        ok: true as const,
        periodo: periodoCalculadoInactivo,
      })),
      guardarReemisionPeriodo,
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(guardarReemisionPeriodo).toHaveBeenCalledWith(
      periodo.id,
      periodoCalculadoInactivo,
      expect.arrayContaining([
        expect.objectContaining({ piso: '1A' }),
        expect.objectContaining({ piso: '3C' }),
      ]),
      {
        driveFolderId: 'carpeta-1',
        driveExcelFileId: 'excel-nuevo-resumen-F-2026-001_v2.xlsx',
      },
    );
    expect(capturado.periodo?.parametros.envioEmailActivo).toBe(false);
    expect(deps.emitirPeriodo).not.toHaveBeenCalled();
    expect(deps.marcarCorreosOmitidosPeriodo).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('con reenviar_email=true y envío inactivo no llama a SMTP y deja los correos omitidos', async () => {
    const periodo = periodoGuardado({ reemisionReenviarEmail: true });
    const deps = crearDeps({
      cargarConfiguracion: vi.fn(async () => ({ ...CONFIG, envioEmailActivo: false })),
      adminConfigurado: true,
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.emitirPeriodo).not.toHaveBeenCalled();
    expect(deps.marcarCorreosOmitidosPeriodo).toHaveBeenCalledWith(periodo.id, true);
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('P11: facturada=true en n8n con reenviar_email=true y envío activo se salta la protección y envía el recibo corregido', async () => {
    const periodo = periodoGuardado({ reemisionReenviarEmail: true });
    const recibosNuevos = [
      reciboGuardado({
        driveFileId: 'pdf-nuevo-F-2026-001-1A_v2.pdf',
        nombreArchivo: 'F-2026-001-1A_v2.pdf',
        emailEstado: 'pendiente',
        emailIntentos: 0,
        emailEnviadoAt: null,
        emailError: null,
        importeTotal: 35.33,
      }),
    ];
    let detalleActual: DetalleFacturacionAdmin = {
      ...periodo,
      adminEmailEstado: 'pendiente',
      adminEmailIntentos: 0,
      adminEmailEnviadoAt: null,
      adminEmailError: null,
      enviadoPorN8n: true,
      recibos: recibosNuevos,
    };
    const correos = {
      enviarReciboVecino: vi.fn(async () => undefined),
      enviarResumenAdmin: vi.fn(async () => undefined),
    };
    const actualizarEmailRecibo = vi.fn(
      async (
        id: string,
        estado: ReciboGuardado['emailEstado'],
        intentos: number,
        error: string | null,
      ) => {
        const recibo = detalleActual.recibos.find((candidato) => candidato.id === id);
        if (recibo) {
          recibo.emailEstado = estado;
          recibo.emailIntentos = intentos;
          recibo.emailError = error;
        }
      },
    );
    const actualizarEmailAdminPeriodo = vi.fn(
      async (
        _id: string,
        estado: PeriodoGuardado['adminEmailEstado'],
        intentos: number,
        error: string | null,
      ) => {
        detalleActual.adminEmailEstado = estado;
        detalleActual.adminEmailIntentos = intentos;
        detalleActual.adminEmailError = error;
      },
    );
    const depsEmision: DepsEmision = {
      obtenerPeriodo: vi.fn(async () => ({
        ...detalleActual,
        recibos: detalleActual.recibos.map((recibo) => ({ ...recibo })),
      })),
      generarPdfRecibo: vi.fn(async () => Buffer.from('%PDF-NUEVO')),
      generarExcelResumen: vi.fn(async () => Buffer.from('XLSX-NUEVO')),
      carpetaFacturacionPeriodo: vi.fn(async () => 'carpeta-1'),
      buscarArchivoEnCarpeta: vi.fn(async () => null),
      subirPdfRecibo: vi.fn(async () => 'no-deberia-subir'),
      subirExcelResumen: vi.fn(async () => 'no-deberia-subir'),
      guardarDrivePeriodo: vi.fn(async () => undefined),
      guardarPdfRecibo: vi.fn(async () => undefined),
      marcarPeriodoEmitido: vi.fn(async () => undefined),
      marcarPeriodoErrorEmision: vi.fn(async () => undefined),
      marcarCorreosOmitidosPeriodo: vi.fn(async () => undefined),
      facturaYaFacturadaPorN8n: vi.fn(async () => true),
      actualizarEmailRecibo,
      actualizarEmailAdminPeriodo,
      correos,
      adminConfigurado: true,
    };
    const deps = crearDeps({
      adminConfigurado: true,
      correos,
      depsEmision,
      emitirPeriodo: undefined,
      guardarReemisionPeriodo: vi.fn(async (
        id: string,
        periodoCalculado: PeriodoCalculado,
        recibos: ReciboReemitido[],
      ) => {
        detalleActual = {
          ...detalleActual,
          ...periodoCalculado,
          id,
          estado: 'emitido',
          reemisionPendiente: false,
          reemisionError: null,
          reemisiones: periodo.reemisiones + 1,
          recibos: recibos.map((recibo, indice) => ({
            ...detalleActual.recibos[indice],
            ...recibo,
            id: detalleActual.recibos[indice]?.id ?? `recibo-${indice + 1}`,
            periodoId: id,
            emailEstado: recibo.email && recibo.enviarEmail ? 'pendiente' : 'no_aplica',
            emailIntentos: 0,
            emailEnviadoAt: null,
            emailError: null,
            createdAt: FI,
            updatedAt: FF,
          })),
          parametros: periodoCalculado.parametros,
        };
      }),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(depsEmision.facturaYaFacturadaPorN8n).not.toHaveBeenCalled();
    expect(correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(correos.enviarReciboVecino).toHaveBeenCalledWith(
      expect.objectContaining({
        idFactura: 'F-2026-001-1A',
        email: 'vecino@example.com',
        importeTotal: 35.33,
      }),
      Buffer.from('%PDF-NUEVO'),
      expect.objectContaining({ numeroFactura: 'F-2026-001', importeFacturaElectrica: 999.99 }),
    );
    expect(correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(actualizarEmailRecibo).toHaveBeenLastCalledWith('recibo-1', 'enviado', 1, null);
    expect(actualizarEmailAdminPeriodo).toHaveBeenLastCalledWith(
      'periodo-1',
      'enviado',
      1,
      null,
    );
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'email_enviado' })).toBe(1);
    expect(await valorMetrica(facturacionReemisionesTotal, { outcome: 'ok' })).toBe(1);
  });

  it('facturada=true en n8n con reenviar_email=false no envía y conserva el historial', async () => {
    const periodo = periodoGuardado({ reemisionReenviarEmail: false, adminEmailEstado: 'enviado' });
    const deps = crearDeps({
      cargarRecibosPeriodo: vi.fn(async () => [reciboGuardado({ emailEstado: 'enviado' })]),
    });

    const resultado = await procesarPeriodoReemision(periodo, deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.emitirPeriodo).not.toHaveBeenCalled();
    expect(deps.marcarCorreosOmitidosPeriodo).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();
  });
});

describe('procesarFacturacionAerotermia y reemisiones pendientes', () => {
  it('lista y procesa periodos con reemision_pendiente y resume el resultado', async () => {
    const pendiente = periodoGuardado({ id: 'periodo-1', reemisionPendiente: true });
    const procesarReemision = vi.fn(async () => ({ ok: true }));
    const listarReemisiones = vi.fn(async () => [pendiente]);

    const resumen = await procesarFacturacionAerotermia({
      cargarConfiguracion: vi.fn(async () => ({ ...CONFIG })),
      listarFacturasFacturables: vi.fn(async () => []),
      obtenerPeriodoPorFactura: vi.fn(async () => null),
      ventanaLecturasMadrid: vi.fn(async () => VENTANA),
      cargarVecinosFacturacion: vi.fn(async () => [VECINO]),
      cargarLecturasDispositivos: vi.fn(async () => [LECTURA]),
      calcularPeriodo: vi.fn(() => ({ ok: true as const, periodo: PERIODO_CALCULADO })),
      guardarPeriodoCalculado: vi.fn(async () => 'periodo-1'),
      guardarIncidencia: vi.fn(async () => undefined),
      eliminarIncidencia: vi.fn(async () => undefined),
      listarPeriodosPendientesEmision: vi.fn(async () => []),
      listarPeriodosConCorreosPendientes: vi.fn(async () => []),
      emitirPeriodo: vi.fn(async () => ({ ok: true })),
      listarPeriodosReemisionPendiente: listarReemisiones,
      procesarPeriodoReemision: procesarReemision,
    });

    expect(listarReemisiones).toHaveBeenCalledTimes(1);
    expect(procesarReemision).toHaveBeenCalledWith(pendiente, {
      adminConfigurado: false,
    });
    expect(resumen).toMatchObject({
      reemisionesProcesadas: 1,
      erroresReemision: 0,
      ok: true,
    });
  });

  it('continúa con otras reemisiones y termina en error si una falla', async () => {
    const p1 = periodoGuardado({ id: 'periodo-1' });
    const p2 = periodoGuardado({ id: 'periodo-2' });
    const procesarReemision = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'Drive caído' })
      .mockResolvedValueOnce({ ok: true });

    await expect(
      procesarFacturacionAerotermia({
        cargarConfiguracion: vi.fn(async () => ({ ...CONFIG })),
        listarFacturasFacturables: vi.fn(async () => []),
        obtenerPeriodoPorFactura: vi.fn(async () => null),
        ventanaLecturasMadrid: vi.fn(async () => VENTANA),
        cargarVecinosFacturacion: vi.fn(async () => [VECINO]),
        cargarLecturasDispositivos: vi.fn(async () => [LECTURA]),
        calcularPeriodo: vi.fn(() => ({ ok: true as const, periodo: PERIODO_CALCULADO })),
        guardarPeriodoCalculado: vi.fn(async () => 'periodo-1'),
        guardarIncidencia: vi.fn(async () => undefined),
        eliminarIncidencia: vi.fn(async () => undefined),
        listarPeriodosPendientesEmision: vi.fn(async () => []),
        listarPeriodosConCorreosPendientes: vi.fn(async () => []),
        emitirPeriodo: vi.fn(async () => ({ ok: true })),
        listarPeriodosReemisionPendiente: vi.fn(async () => [p1, p2]),
        procesarPeriodoReemision: procesarReemision,
      }),
    ).rejects.toThrow(/erroresReemision=1/);

    expect(procesarReemision).toHaveBeenCalledTimes(2);
  });
  it('mantiene el envío forzado en reintentos de reemisión con reenviar_email=true sobre factura de n8n', async () => {
    config.facturacionAdminEmail = 'admin@example.com';
    const configActiva: ParametrosFacturacion = { ...CONFIG, envioEmailActivo: true };
    const periodoBase = periodoGuardado({
      id: 'periodo-1',
      reemisionPendiente: true,
      reemisionReenviarEmail: true,
      reemisiones: 1,
      driveFolderId: 'carpeta-1',
      driveExcelFileId: 'excel-old',
    });
    let detalleActual: DetalleFacturacionAdmin = {
      ...periodoBase,
      enviadoPorN8n: true,
      recibos: [
        reciboGuardado({
          emailEstado: 'enviado',
          emailIntentos: 1,
          emailEnviadoAt: FI,
          emailError: null,
        }),
      ],
    };

    const aPeriodoGuardado = (): PeriodoGuardado => {
      const { recibos: _recibos, enviadoPorN8n: _enviadoPorN8n, ...periodo } = detalleActual;
      return { ...periodo };
    };

    let fallarCorreo = true;
    const correos = {
      enviarReciboVecino: vi.fn(async () => {
        if (fallarCorreo) throw new Error('SMTP caído');
      }),
      enviarResumenAdmin: vi.fn(async () => {
        if (fallarCorreo) throw new Error('SMTP admin caído');
      }),
    };

    const actualizarEmailRecibo = vi.fn(
      async (
        id: string,
        estado: ReciboGuardado['emailEstado'],
        intentos: number,
        error: string | null,
      ) => {
        const recibo = detalleActual.recibos.find((candidato) => candidato.id === id);
        if (recibo) {
          recibo.emailEstado = estado;
          recibo.emailIntentos = intentos;
          recibo.emailError = error;
          if (estado === 'enviado') recibo.emailEnviadoAt = FF;
        }
      },
    );
    const actualizarEmailAdminPeriodo = vi.fn(
      async (
        _id: string,
        estado: PeriodoGuardado['adminEmailEstado'],
        intentos: number,
        error: string | null,
      ) => {
        detalleActual.adminEmailEstado = estado;
        detalleActual.adminEmailIntentos = intentos;
        detalleActual.adminEmailError = error;
        if (estado === 'enviado') detalleActual.adminEmailEnviadoAt = FF;
      },
    );
    const marcarCorreosOmitidos = vi.fn(async () => undefined);

    const depsEmision: DepsEmision = {
      obtenerPeriodo: vi.fn(async () => ({
        ...aPeriodoGuardado(),
        enviadoPorN8n: true,
        recibos: detalleActual.recibos.map((recibo) => ({ ...recibo })),
      })),
      generarPdfRecibo: vi.fn(async () => Buffer.from('%PDF-NUEVO')),
      generarExcelResumen: vi.fn(async () => Buffer.from('XLSX-NUEVO')),
      carpetaFacturacionPeriodo: vi.fn(async () => 'carpeta-1'),
      buscarArchivoEnCarpeta: vi.fn(async () => null),
      subirPdfRecibo: vi.fn(async () => 'no-deberia-subir'),
      subirExcelResumen: vi.fn(async () => 'no-deberia-subir'),
      guardarDrivePeriodo: vi.fn(async () => undefined),
      guardarPdfRecibo: vi.fn(async () => undefined),
      marcarPeriodoEmitido: vi.fn(async () => undefined),
      marcarPeriodoErrorEmision: vi.fn(async () => undefined),
      marcarCorreosOmitidosPeriodo: marcarCorreosOmitidos,
      facturaYaFacturadaPorN8n: vi.fn(async () => true),
      actualizarEmailRecibo,
      actualizarEmailAdminPeriodo,
      correos,
      adminConfigurado: true,
    };

    const guardarReemisionPeriodo = vi.fn(
      async (id: string, periodoCalculado: PeriodoCalculado, recibos: ReciboReemitido[]) => {
        const recibosActualizados = recibos.map((recibo, indice) => {
          const anterior =
            detalleActual.recibos.find((candidato) => candidato.piso === recibo.piso) ??
            detalleActual.recibos[indice];
          return {
            ...(anterior ?? reciboGuardado({ id: `recibo-${indice + 1}` })),
            ...recibo,
            id: anterior?.id ?? `recibo-${indice + 1}`,
            periodoId: id,
            emailEstado: (recibo.email !== null && recibo.enviarEmail
              ? 'pendiente'
              : 'no_aplica') as ReciboGuardado['emailEstado'],
            emailIntentos: 0,
            emailEnviadoAt: null,
            emailError: null,
            createdAt: anterior?.createdAt ?? FI,
            updatedAt: FF,
          };
        });
        detalleActual = {
          ...detalleActual,
          ...periodoCalculado,
          id,
          estado: 'emitido',
          reemisionPendiente: false,
          reemisionReenviarEmail: true,
          reemisionError: null,
          reemisiones: periodoBase.reemisiones + 1,
          reemitidoAt: FF,
          adminEmailEstado: 'pendiente',
          adminEmailIntentos: 0,
          adminEmailEnviadoAt: null,
          adminEmailError: null,
          driveFolderId: 'carpeta-1',
          driveExcelFileId: 'excel-nuevo-resumen-F-2026-001_v2.xlsx',
          recibos: recibosActualizados,
        };
      },
    );

    const depsReemision: DepsReemision = {
      cargarConfiguracion: vi.fn(async () => ({ ...configActiva })),
      obtenerFacturaFacturable: vi.fn(async () => ({ ...FACTURA })),
      ventanaLecturasMadrid: vi.fn(async () => VENTANA),
      cargarVecinosFacturacion: vi.fn(async () => [VECINO]),
      cargarLecturasDispositivos: vi.fn(async () => [LECTURA]),
      calcularPeriodo: vi.fn(() => ({
        ok: true as const,
        periodo: { ...PERIODO_CALCULADO, parametros: configActiva },
      })),
      guardarIncidencia: vi.fn(async () => undefined),
      eliminarIncidencia: vi.fn(async () => undefined),
      cargarRecibosPeriodo: vi.fn(async () => detalleActual.recibos),
      generarPdfRecibo: vi.fn(async () => Buffer.from('%PDF-NUEVO')),
      generarExcelResumen: vi.fn(async () => Buffer.from('XLSX-NUEVO')),
      carpetaFacturacionPeriodo: vi.fn(async () => 'carpeta-1'),
      buscarArchivoEnCarpeta: vi.fn(async () => null),
      subirPdfRecibo: vi.fn(async (_buffer: Buffer, nombre: string) => `pdf-nuevo-${nombre}`),
      subirExcelResumen: vi.fn(async (_buffer: Buffer, nombre: string) => `excel-nuevo-${nombre}`),
      actualizarPdfRecibo: vi.fn(async () => undefined),
      actualizarExcelResumen: vi.fn(async () => undefined),
      eliminarArchivoDrive: vi.fn(async () => undefined),
      guardarReemisionPeriodo,
      marcarReemisionError: vi.fn(async () => undefined),
      marcarCorreosOmitidosPeriodo: marcarCorreosOmitidos,
    };

    const listarConCorreosPendientes = vi.fn(async (maxIntentos: number) => {
      if (detalleActual.estado !== 'emitido') return [];
      const adminPendiente =
        (detalleActual.adminEmailEstado === 'pendiente' ||
          detalleActual.adminEmailEstado === 'error') &&
        detalleActual.adminEmailIntentos < maxIntentos;
      const reciboPendiente = detalleActual.recibos.some(
        (recibo) =>
          (recibo.emailEstado === 'pendiente' || recibo.emailEstado === 'error') &&
          recibo.emailIntentos < maxIntentos,
      );
      return adminPendiente || reciboPendiente ? [aPeriodoGuardado()] : [];
    });

    const deps = {
      cargarConfiguracion: vi.fn(async () => ({ ...configActiva })),
      listarFacturasFacturables: vi.fn(async () => []),
      obtenerPeriodoPorFactura: vi.fn(async () => null),
      ventanaLecturasMadrid: vi.fn(async () => VENTANA),
      cargarVecinosFacturacion: vi.fn(async () => [VECINO]),
      cargarLecturasDispositivos: vi.fn(async () => [LECTURA]),
      calcularPeriodo: vi.fn(() => ({ ok: true as const, periodo: PERIODO_CALCULADO })),
      guardarPeriodoCalculado: vi.fn(async () => 'periodo-1'),
      guardarIncidencia: vi.fn(async () => undefined),
      eliminarIncidencia: vi.fn(async () => undefined),
      listarPeriodosPendientesEmision: vi.fn(async () => []),
      listarPeriodosConCorreosPendientes: listarConCorreosPendientes,
      listarPeriodosReemisionPendiente: vi.fn(async () =>
        detalleActual.reemisionPendiente ? [aPeriodoGuardado()] : [],
      ),
      depsReemision,
      depsEmision,
      correos,
    };

    const primeraPasada = await procesarFacturacionAerotermia(deps);
    expect(primeraPasada).toMatchObject({
      reemisionesProcesadas: 1,
      erroresReemision: 0,
      ok: true,
    });
    expect(correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(detalleActual.recibos[0].emailEstado).toBe('error');
    expect(detalleActual.recibos[0].emailIntentos).toBe(1);
    expect(detalleActual.recibos[0].emailError).toBe('SMTP caído');
    expect(detalleActual.adminEmailEstado).toBe('error');
    expect(depsEmision.facturaYaFacturadaPorN8n).not.toHaveBeenCalled();
    expect(listarConCorreosPendientes).toHaveBeenCalledTimes(1);
    expect(marcarCorreosOmitidos).not.toHaveBeenCalled();

    fallarCorreo = false;
    correos.enviarReciboVecino.mockClear();
    correos.enviarResumenAdmin.mockClear();
    (depsEmision.facturaYaFacturadaPorN8n as ReturnType<typeof vi.fn>).mockClear();
    actualizarEmailRecibo.mockClear();
    actualizarEmailAdminPeriodo.mockClear();

    const segundaPasada = await procesarFacturacionAerotermia(deps);
    expect(segundaPasada).toMatchObject({
      reemisionesProcesadas: 0,
      erroresEmision: 0,
      ok: true,
    });
    expect(listarConCorreosPendientes).toHaveBeenCalledWith(CONFIG.maxIntentosEmail);
    expect(depsEmision.facturaYaFacturadaPorN8n).not.toHaveBeenCalled();
    expect(correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(actualizarEmailRecibo).toHaveBeenLastCalledWith('recibo-1', 'enviado', 2, null);
    expect(actualizarEmailAdminPeriodo).toHaveBeenLastCalledWith('periodo-1', 'enviado', 2, null);
    expect(detalleActual.recibos[0].emailEstado).toBe('enviado');
    expect(detalleActual.recibos[0].emailEstado).not.toBe('omitido');
    expect(detalleActual.recibos[0].emailEstado).not.toBe('no_aplica');
    expect(detalleActual.recibos[0].emailIntentos).toBe(2);
    expect(detalleActual.adminEmailEstado).toBe('enviado');
    expect(detalleActual.adminEmailEstado).not.toBe('omitido');
    expect(detalleActual.reemisionReenviarEmail).toBe(true);
    expect(marcarCorreosOmitidos).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('un periodo normal facturado por n8n sigue protegido en el reintento de correos', async () => {
    config.facturacionAdminEmail = 'admin@example.com';
    const periodoNormal = periodoGuardado({
      id: 'periodo-normal',
      reemisionPendiente: false,
      reemisionReenviarEmail: false,
      reemisiones: 0,
      adminEmailEstado: 'error',
      adminEmailIntentos: 1,
      adminEmailEnviadoAt: null,
      adminEmailError: 'SMTP admin caído',
    });
    let detalleActual: DetalleFacturacionAdmin = {
      ...periodoNormal,
      enviadoPorN8n: true,
      recibos: [
        reciboGuardado({
          id: 'recibo-normal',
          periodoId: 'periodo-normal',
          emailEstado: 'error',
          emailIntentos: 1,
          emailEnviadoAt: null,
          emailError: 'SMTP caído',
        }),
      ],
    };
    const aPeriodoGuardado = (): PeriodoGuardado => {
      const { recibos: _recibos, enviadoPorN8n: _enviadoPorN8n, ...periodo } = detalleActual;
      return { ...periodo };
    };
    const correos = {
      enviarReciboVecino: vi.fn(async () => undefined),
      enviarResumenAdmin: vi.fn(async () => undefined),
    };
    const actualizarEmailRecibo = vi.fn(
      async (
        id: string,
        estado: ReciboGuardado['emailEstado'],
        intentos: number,
        error: string | null,
      ) => {
        const recibo = detalleActual.recibos.find((candidato) => candidato.id === id);
        if (recibo) {
          recibo.emailEstado = estado;
          recibo.emailIntentos = intentos;
          recibo.emailError = error;
        }
      },
    );
    const actualizarEmailAdminPeriodo = vi.fn(
      async (
        _id: string,
        estado: PeriodoGuardado['adminEmailEstado'],
        intentos: number,
        error: string | null,
      ) => {
        detalleActual.adminEmailEstado = estado;
        detalleActual.adminEmailIntentos = intentos;
        detalleActual.adminEmailError = error;
      },
    );
    const facturaYaFacturadaPorN8n = vi.fn(async () => true);
    const depsEmision: DepsEmision = {
      obtenerPeriodo: vi.fn(async () => ({
        ...aPeriodoGuardado(),
        enviadoPorN8n: true,
        recibos: detalleActual.recibos.map((recibo) => ({ ...recibo })),
      })),
      facturaYaFacturadaPorN8n,
      actualizarEmailRecibo,
      actualizarEmailAdminPeriodo,
      correos,
      adminConfigurado: true,
    };
    const deps = {
      cargarConfiguracion: vi.fn(async () => ({ ...CONFIG })),
      listarFacturasFacturables: vi.fn(async () => []),
      obtenerPeriodoPorFactura: vi.fn(async () => null),
      listarPeriodosPendientesEmision: vi.fn(async () => []),
      listarPeriodosConCorreosPendientes: vi.fn(async () => [aPeriodoGuardado()]),
      listarPeriodosReemisionPendiente: vi.fn(async () => []),
      depsEmision,
      correos,
    };

    const resumen = await procesarFacturacionAerotermia(deps);
    expect(resumen).toMatchObject({ erroresEmision: 0, ok: true });
    expect(facturaYaFacturadaPorN8n).toHaveBeenCalledWith('F-2026-001');
    expect(correos.enviarReciboVecino).not.toHaveBeenCalled();
    expect(correos.enviarResumenAdmin).not.toHaveBeenCalled();
    expect(actualizarEmailRecibo).toHaveBeenCalledWith(
      'recibo-normal',
      'omitido',
      1,
      'enviado por n8n',
    );
    expect(actualizarEmailAdminPeriodo).toHaveBeenCalledWith(
      'periodo-normal',
      'omitido',
      1,
      'enviado por n8n',
    );
    expect(detalleActual.recibos[0].emailEstado).toBe('omitido');
    expect(detalleActual.recibos[0].emailError).toBe('enviado por n8n');
    expect(detalleActual.adminEmailEstado).toBe('omitido');
    expect(detalleActual.adminEmailError).toBe('enviado por n8n');
    expect(createTransportMock).not.toHaveBeenCalled();
  });

});
