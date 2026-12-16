import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { register } from '@prometheus-io/client';

const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));

vi.mock('nodemailer', () => ({
  default: { createTransport: createTransportMock },
}));

vi.mock('../db', () => ({
  query: vi.fn(),
  pool: { connect: vi.fn(), end: vi.fn() },
}));

vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { config } from '../config';
import {
  procesarFacturacionAerotermia,
  type DepsServicioFacturacion,
  type ResumenFacturacion,
} from '../lib/facturacion/servicio';
import type {
  DetalleFacturacionAdmin,
  PeriodoGuardado,
  ReciboGuardado,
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
  envioEmailActivo: false,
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
  importeFacturaElectrica: 123.45,
  importeTotalFijo: 37.04,
  importeTotalVariable: 86.41,
  importeKwh: 0.123456,
  kwhTotalCalor: 400,
  kwhTotalFrio: 100,
  kwhTotalAcs: 46,
  kwhTotalViviendas: 546,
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
    estado: 'calculado',
    errorUltimo: null,
    adminEmailEstado: 'no_aplica',
    adminEmailIntentos: 0,
    adminEmailEnviadoAt: null,
    adminEmailError: null,
    reemisionPendiente: false,
    reemisionReenviarEmail: false,
    reemisionMotivo: null,
    reemisionSolicitadaAt: null,
    reemitidoAt: null,
    reemisiones: 0,
    reemisionError: null,
    driveFolderId: null,
    driveExcelFileId: null,
    calculadoEn: FI,
    emitidoEn: null,
    updatedAt: FF,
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
    driveFileId: null,
    nombreArchivo: null,
    emailEstado: 'no_aplica',
    emailIntentos: 0,
    emailEnviadoAt: null,
    emailError: null,
    createdAt: FI,
    updatedAt: FF,
    ...overrides,
  };
}

interface DepsMock {
  cargarConfiguracion: ReturnType<typeof vi.fn>;
  listarFacturasFacturables: ReturnType<typeof vi.fn>;
  obtenerPeriodoPorFactura: ReturnType<typeof vi.fn>;
  ventanaLecturasMadrid: ReturnType<typeof vi.fn>;
  cargarVecinosFacturacion: ReturnType<typeof vi.fn>;
  cargarLecturasDispositivos: ReturnType<typeof vi.fn>;
  calcularPeriodo: ReturnType<typeof vi.fn>;
  guardarPeriodoCalculado: ReturnType<typeof vi.fn>;
  guardarIncidencia: ReturnType<typeof vi.fn>;
  eliminarIncidencia: ReturnType<typeof vi.fn>;
  listarPeriodosPendientesEmision: ReturnType<typeof vi.fn>;
  emitirPeriodo: ReturnType<typeof vi.fn>;
  depsEmision?: Record<string, unknown>;
}

function crearDeps(overrides: Partial<DepsMock> = {}): DepsMock {
  return {
    cargarConfiguracion: vi.fn(async () => ({ ...CONFIG })),
    listarFacturasFacturables: vi.fn(async () => [FACTURA]),
    obtenerPeriodoPorFactura: vi.fn(async () => null),
    ventanaLecturasMadrid: vi.fn(async () => VENTANA),
    cargarVecinosFacturacion: vi.fn(async () => [VECINO]),
    cargarLecturasDispositivos: vi.fn(async () => [LECTURA]),
    calcularPeriodo: vi.fn(() => ({ ok: true, periodo: PERIODO_CALCULADO })),
    guardarPeriodoCalculado: vi.fn(async () => 'periodo-1'),
    guardarIncidencia: vi.fn(async () => undefined),
    eliminarIncidencia: vi.fn(async () => undefined),
    listarPeriodosPendientesEmision: vi.fn(async () => []),
    emitirPeriodo: vi.fn(async () => ({ ok: true })),
    ...overrides,
  };
}

async function errorResumen(promesa: Promise<unknown>): Promise<{
  error: Error & { resumen?: ResumenFacturacion };
  resumen?: ResumenFacturacion;
}> {
  try {
    await promesa;
  } catch (err) {
    const error = err as Error & { resumen?: ResumenFacturacion };
    return { error, resumen: error.resumen };
  }
  throw new Error('Se esperaba que la promesa fallase');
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

describe('procesarFacturacionAerotermia', () => {
  it('calcula una factura válida, guarda periodo/recibos y borra la incidencia', async () => {
    const deps = crearDeps();

    const resumen = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );

    expect(resumen).toMatchObject({
      facturasFacturables: 1,
      periodosCreados: 1,
      periodosExistentes: 0,
      incidencias: 0,
      periodosEmitidos: 0,
      erroresEmision: 0,
      erroresCalculo: 0,
      ok: true,
    });
    expect(deps.cargarConfiguracion).toHaveBeenCalledTimes(1);
    expect(deps.listarFacturasFacturables).toHaveBeenCalledWith(CONFIG.lineaSuministroId);
    expect(deps.obtenerPeriodoPorFactura).toHaveBeenCalledWith(FACTURA.id);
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
    expect(deps.guardarPeriodoCalculado).toHaveBeenCalledWith(PERIODO_CALCULADO, {
      facturaSuministroId: FACTURA.id,
      parametros: CONFIG,
    });
    expect(deps.eliminarIncidencia).toHaveBeenCalledWith(FACTURA.id);
    expect(deps.guardarIncidencia).not.toHaveBeenCalled();
    expect(deps.listarPeriodosPendientesEmision).toHaveBeenCalledTimes(1);
  });

  it('guarda la incidencia de una factura bloqueada sin crear periodo y termina en error', async () => {
    const deps = crearDeps({
      calcularPeriodo: vi.fn(() => ({
        ok: false,
        incidencia: {
          codigo: 'lecturas_incompletas',
          detalle: 'Contador con una sola marca',
        },
      })),
    });

    const { error } = await errorResumen(
      procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(/incidencias=1/);
    expect(deps.guardarIncidencia).toHaveBeenCalledWith(
      FACTURA.id,
      'lecturas_incompletas',
      'Contador con una sola marca',
    );
    expect(deps.guardarPeriodoCalculado).not.toHaveBeenCalled();
    expect(deps.eliminarIncidencia).not.toHaveBeenCalled();
  });

  it('no aborta el resto de facturas ante una incidencia y agrega el error al final', async () => {
    const factura2: FacturaSuministroFacturable = {
      ...FACTURA,
      id: 'factura-2',
      numeroFactura: 'F-2026-002',
    };
    const deps = crearDeps({
      listarFacturasFacturables: vi.fn(async () => [FACTURA, factura2]),
      calcularPeriodo: vi
        .fn()
        .mockReturnValueOnce({
          ok: false,
          incidencia: { codigo: 'contador_sin_vecino', detalle: 'Sin vecino' },
        })
        .mockReturnValueOnce({ ok: true, periodo: PERIODO_CALCULADO }),
    });

    const { error, resumen } = await errorResumen(
      procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion),
    );

    expect(error.message).toMatch(/incidencias=1/);
    expect(resumen).toMatchObject({
      facturasFacturables: 2,
      periodosCreados: 1,
      incidencias: 1,
      ok: false,
    });
    expect(deps.guardarIncidencia).toHaveBeenCalledTimes(1);
    expect(deps.guardarPeriodoCalculado).toHaveBeenCalledTimes(1);
    expect(deps.guardarPeriodoCalculado).toHaveBeenCalledWith(PERIODO_CALCULADO, {
      facturaSuministroId: factura2.id,
      parametros: CONFIG,
    });
  });

  it('no recalcula un periodo existente y no lo trata como incidencia', async () => {
    const existente = periodoGuardado({ estado: 'emitido' });
    const deps = crearDeps({
      obtenerPeriodoPorFactura: vi.fn(async () => existente),
    });

    const resumen = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );

    expect(resumen).toMatchObject({
      facturasFacturables: 1,
      periodosCreados: 0,
      periodosExistentes: 1,
      ok: true,
    });
    expect(deps.calcularPeriodo).not.toHaveBeenCalled();
    expect(deps.cargarLecturasDispositivos).not.toHaveBeenCalled();
    expect(deps.guardarPeriodoCalculado).not.toHaveBeenCalled();
    expect(deps.eliminarIncidencia).not.toHaveBeenCalled();
  });

  it('continúa con el resto tras un error de emisión y termina en error', async () => {
    const depError = periodoGuardado({ id: 'periodo-1', estado: 'error' });
    const depOk = periodoGuardado({ id: 'periodo-2', estado: 'calculado' });
    const deps = crearDeps({
      listarFacturasFacturables: vi.fn(async () => []),
      listarPeriodosPendientesEmision: vi.fn(async () => [depError, depOk]),
      emitirPeriodo: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, error: 'Drive caído' })
        .mockResolvedValueOnce({ ok: true }),
    });

    const { error, resumen } = await errorResumen(
      procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion),
    );

    expect(error.message).toMatch(/erroresEmision=1/);
    expect(resumen).toMatchObject({
      periodosEmitidos: 1,
      erroresEmision: 1,
      ok: false,
    });
    expect(deps.emitirPeriodo).toHaveBeenCalledTimes(2);
    expect(deps.emitirPeriodo).toHaveBeenNthCalledWith(1, 'periodo-1', {
      adminConfigurado: false,
    });
    expect(deps.emitirPeriodo).toHaveBeenNthCalledWith(2, 'periodo-2', {
      adminConfigurado: false,
    });
  });

  it('sigue con la emisión aunque un periodo lance una excepción', async () => {
    const depError = periodoGuardado({ id: 'periodo-1', estado: 'error' });
    const depOk = periodoGuardado({ id: 'periodo-2', estado: 'calculado' });
    const deps = crearDeps({
      listarFacturasFacturables: vi.fn(async () => []),
      listarPeriodosPendientesEmision: vi.fn(async () => [depError, depOk]),
      emitirPeriodo: vi
        .fn()
        .mockRejectedValueOnce(new Error('fallo inesperado'))
        .mockResolvedValueOnce({ ok: true }),
    });

    const { error, resumen } = await errorResumen(
      procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion),
    );

    expect(error.message).toMatch(/erroresEmision=1/);
    expect(resumen).toMatchObject({ periodosEmitidos: 1, erroresEmision: 1 });
    expect(deps.emitirPeriodo).toHaveBeenCalledTimes(2);
  });

  it('inyecta adminConfigurado al emisor según el destinatario administrativo', async () => {
    const pendiente = periodoGuardado({ id: 'periodo-1', estado: 'calculado' });
    const deps = crearDeps({
      listarFacturasFacturables: vi.fn(async () => []),
      listarPeriodosPendientesEmision: vi.fn(async () => [pendiente]),
    });

    config.facturacionAdminEmail = 'admin@example.com';
    await procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion);
    expect(deps.emitirPeriodo).toHaveBeenLastCalledWith('periodo-1', {
      adminConfigurado: true,
    });

    config.facturacionAdminEmail = '';
    config.facturacionAdminCc = 'cc@example.com';
    await procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion);
    expect(deps.emitirPeriodo).toHaveBeenLastCalledWith('periodo-1', {
      adminConfigurado: true,
    });

    config.facturacionAdminCc = '';
    await procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion);
    expect(deps.emitirPeriodo).toHaveBeenLastCalledWith('periodo-1', {
      adminConfigurado: false,
    });
  });

  it('conserva las dependencias de emisión inyectadas sin añadir cliente SMTP', async () => {
    const pendiente = periodoGuardado({ id: 'periodo-1', estado: 'calculado' });
    const depsEmision = {
      generarPdfRecibo: vi.fn(),
      generarExcelResumen: vi.fn(),
    };
    const deps = crearDeps({
      listarFacturasFacturables: vi.fn(async () => []),
      listarPeriodosPendientesEmision: vi.fn(async () => [pendiente]),
      depsEmision,
    });

    await procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion);

    expect(deps.emitirPeriodo).toHaveBeenCalledWith('periodo-1', {
      ...depsEmision,
      adminConfigurado: false,
    });
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('con envío desactivado emite sin llamar a SMTP y deja los correos omitidos', async () => {
    const pendiente = periodoGuardado({
      id: 'periodo-1',
      estado: 'calculado',
      parametros: { ...CONFIG, envioEmailActivo: false },
    });
    const detalle: DetalleFacturacionAdmin = {
      ...pendiente,
      enviadoPorN8n: false,
      recibos: [reciboGuardado()],
    };
    const depsEmision = {
      obtenerPeriodo: vi.fn(async () => detalle),
      generarPdfRecibo: vi.fn(async () => Buffer.from('%PDF')),
      generarExcelResumen: vi.fn(async () => Buffer.from('XLSX')),
      carpetaFacturacionPeriodo: vi.fn(async () => 'carpeta-1'),
      buscarArchivoEnCarpeta: vi.fn(async () => null),
      subirPdfRecibo: vi.fn(async () => 'pdf-1'),
      subirExcelResumen: vi.fn(async () => 'excel-1'),
      guardarDrivePeriodo: vi.fn(async () => undefined),
      guardarPdfRecibo: vi.fn(async () => undefined),
      marcarPeriodoEmitido: vi.fn(async () => undefined),
      marcarPeriodoErrorEmision: vi.fn(async () => undefined),
      marcarCorreosOmitidosPeriodo: vi.fn(async () => undefined),
    };
    const deps = crearDeps({
      listarFacturasFacturables: vi.fn(async () => []),
      listarPeriodosPendientesEmision: vi.fn(async () => [pendiente]),
      emitirPeriodo: undefined,
      depsEmision,
    });

    const resumen = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );

    expect(resumen).toMatchObject({ periodosEmitidos: 1, erroresEmision: 0, ok: true });
    expect(depsEmision.marcarCorreosOmitidosPeriodo).toHaveBeenCalledWith('periodo-1', false);
    expect(depsEmision.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('valida la configuración antes de listar facturas y falla si no es válida', async () => {
    const deps = crearDeps({
      cargarConfiguracion: vi.fn(async () => ({ ...CONFIG, porcentajeFijo: 2 })),
    });

    await expect(
      procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion),
    ).rejects.toThrow(/porcentajeFijo/);
    expect(deps.listarFacturasFacturables).not.toHaveBeenCalled();
    expect(deps.guardarPeriodoCalculado).not.toHaveBeenCalled();
  });

  it('continúa con otras facturas si una lanza un error técnico al guardar', async () => {
    const factura2: FacturaSuministroFacturable = {
      ...FACTURA,
      id: 'factura-2',
      numeroFactura: 'F-2026-002',
    };
    const deps = crearDeps({
      listarFacturasFacturables: vi.fn(async () => [FACTURA, factura2]),
      guardarPeriodoCalculado: vi
        .fn()
        .mockRejectedValueOnce(new Error('fallo de base de datos'))
        .mockResolvedValueOnce('periodo-2'),
    });

    const { error, resumen } = await errorResumen(
      procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion),
    );

    expect(error.message).toMatch(/erroresCalculo=1/);
    expect(resumen).toMatchObject({
      periodosCreados: 1,
      erroresCalculo: 1,
      ok: false,
    });
    expect(deps.guardarPeriodoCalculado).toHaveBeenCalledTimes(2);
  });
});
