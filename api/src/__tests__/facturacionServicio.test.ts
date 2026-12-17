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
import { calcularPeriodo } from '../lib/facturacion/calculo';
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
  listarPeriodosConCorreosPendientes: ReturnType<typeof vi.fn>;
  emitirPeriodo: ReturnType<typeof vi.fn>;
  listarPeriodosReemisionPendiente: ReturnType<typeof vi.fn>;
  procesarPeriodoReemision: ReturnType<typeof vi.fn>;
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
    listarPeriodosConCorreosPendientes: vi.fn(async () => []),
    emitirPeriodo: vi.fn(async () => ({ ok: true })),
    listarPeriodosReemisionPendiente: vi.fn(async () => []),
    procesarPeriodoReemision: vi.fn(async () => ({ ok: true })),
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

  it('sin lecturas guarda incidencia lecturas_incompletas y no crea periodo', async () => {
    const deps = crearDeps({
      cargarLecturasDispositivos: vi.fn(async () => []),
      calcularPeriodo: vi.fn(calcularPeriodo),
    });

    const { error, resumen } = await errorResumen(
      procesarFacturacionAerotermia(deps as unknown as DepsServicioFacturacion),
    );

    expect(error).toBeInstanceOf(Error);
    expect(resumen).toMatchObject({
      facturasFacturables: 1,
      periodosCreados: 0,
      incidencias: 1,
      ok: false,
    });
    expect(deps.guardarIncidencia).toHaveBeenCalledWith(
      FACTURA.id,
      'lecturas_incompletas',
      'Sin lecturas para el periodo',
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

  it('con envío activo procesa los correos pendientes de periodos ya emitidos sin reemitir ni tocar Drive', async () => {
    const pendiente = periodoGuardado({
      id: 'periodo-1',
      estado: 'emitido',
      parametros: { ...CONFIG, envioEmailActivo: true },
      adminEmailEstado: 'pendiente',
    });
    const deps = crearDeps({
      cargarConfiguracion: vi.fn(async () => ({ ...CONFIG, envioEmailActivo: true })),
      listarFacturasFacturables: vi.fn(async () => []),
      listarPeriodosConCorreosPendientes: vi.fn(async () => [pendiente]),
    });

    const resumen = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );

    expect(deps.listarPeriodosConCorreosPendientes).toHaveBeenCalledWith(CONFIG.maxIntentosEmail);
    expect(deps.emitirPeriodo).toHaveBeenCalledTimes(1);
    expect(deps.emitirPeriodo).toHaveBeenCalledWith('periodo-1', {
      adminConfigurado: false,
    });
    expect(resumen).toMatchObject({
      periodosEmitidos: 0,
      erroresEmision: 0,
      ok: true,
    });
  });

  it('con envío desactivado no consulta ni procesa correos pendientes', async () => {
    const deps = crearDeps({
      listarFacturasFacturables: vi.fn(async () => []),
      listarPeriodosConCorreosPendientes: vi.fn(async () => [
        periodoGuardado({ id: 'periodo-1', estado: 'emitido' }),
      ]),
    });

    const resumen = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );

    expect(deps.listarPeriodosConCorreosPendientes).not.toHaveBeenCalled();
    expect(deps.emitirPeriodo).not.toHaveBeenCalled();
    expect(resumen).toMatchObject({ periodosEmitidos: 0, ok: true });
  });

  it('no reprocesa correos en la misma pasada de un periodo recién emitido', async () => {
    const nuevo = periodoGuardado({ id: 'periodo-1', estado: 'calculado' });
    const deps = crearDeps({
      cargarConfiguracion: vi.fn(async () => ({ ...CONFIG, envioEmailActivo: true })),
      listarFacturasFacturables: vi.fn(async () => []),
      listarPeriodosPendientesEmision: vi.fn(async () => [nuevo]),
      listarPeriodosConCorreosPendientes: vi.fn(async () => [
        periodoGuardado({ id: 'periodo-1', estado: 'emitido' }),
      ]),
    });

    const resumen = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );

    expect(deps.emitirPeriodo).toHaveBeenCalledTimes(1);
    expect(resumen).toMatchObject({ periodosEmitidos: 1, ok: true });
  });

  it('P5: histórico emitido con envío desactivado no envía al activarlo y un periodo nuevo sí se envía', async () => {
    config.facturacionAdminEmail = 'admin@example.com';
    const CONFIG_INACTIVA: ParametrosFacturacion = { ...CONFIG, envioEmailActivo: false };
    const CONFIG_ACTIVA: ParametrosFacturacion = { ...CONFIG, envioEmailActivo: true };
    let configuracionActual = CONFIG_INACTIVA;

    const periodos = new Map<string, DetalleFacturacionAdmin>();
    const facturas: FacturaSuministroFacturable[] = [FACTURA];
    let secuencia = 0;

    const detalles = (): DetalleFacturacionAdmin[] => Array.from(periodos.values());
    const buscarDetalle = (id: string): DetalleFacturacionAdmin | null =>
      detalles().find((periodo) => periodo.id === id) ?? null;
    const buscarRecibo = (reciboId: string): ReciboGuardado | null => {
      for (const periodo of detalles()) {
        const recibo = periodo.recibos.find((candidato) => candidato.id === reciboId);
        if (recibo) return recibo;
      }
      return null;
    };

    const correos = {
      enviarReciboVecino: vi.fn(async () => undefined),
      enviarResumenAdmin: vi.fn(async () => undefined),
    };

    const depsEmision = {
      obtenerPeriodo: vi.fn(async (id: string) => {
        const periodo = buscarDetalle(id);
        return periodo ? { ...periodo, recibos: [...periodo.recibos] } : null;
      }),
      generarPdfRecibo: vi.fn(async () => Buffer.from('%PDF')),
      generarExcelResumen: vi.fn(async () => Buffer.from('XLSX')),
      carpetaFacturacionPeriodo: vi.fn(async (numeroFactura: string) => `carpeta-${numeroFactura}`),
      buscarArchivoEnCarpeta: vi.fn(async () => null),
      subirPdfRecibo: vi.fn(async (_buffer: Buffer, nombre: string) => `pdf-${nombre}`),
      subirExcelResumen: vi.fn(async (_buffer: Buffer, nombre: string) => `excel-${nombre}`),
      guardarDrivePeriodo: vi.fn(async (id: string, carpetaId: string, excelId: string) => {
        const periodo = buscarDetalle(id);
        if (periodo) {
          periodo.driveFolderId = carpetaId;
          periodo.driveExcelFileId = excelId;
        }
      }),
      guardarPdfRecibo: vi.fn(async (reciboId: string, fileId: string, nombre: string) => {
        const recibo = buscarRecibo(reciboId);
        if (recibo) {
          recibo.driveFileId = fileId;
          recibo.nombreArchivo = nombre;
        }
      }),
      marcarPeriodoEmitido: vi.fn(async (id: string) => {
        const periodo = buscarDetalle(id);
        if (periodo) periodo.estado = 'emitido';
      }),
      marcarPeriodoErrorEmision: vi.fn(async (id: string, error: string) => {
        const periodo = buscarDetalle(id);
        if (periodo) {
          periodo.estado = 'error';
          periodo.errorUltimo = error;
        }
      }),
      marcarCorreosOmitidosPeriodo: vi.fn(async (id: string, adminConfigurado: boolean) => {
        const periodo = buscarDetalle(id);
        if (!periodo) return;
        for (const recibo of periodo.recibos) {
          const elegible = recibo.email !== null && recibo.email.trim() !== '' && recibo.enviarEmail;
          recibo.emailEstado = elegible ? 'omitido' : 'no_aplica';
          recibo.emailError = null;
        }
        periodo.adminEmailEstado = adminConfigurado ? 'omitido' : 'no_aplica';
        periodo.adminEmailError = null;
      }),
      facturaYaFacturadaPorN8n: vi.fn(async () => false),
      actualizarEmailRecibo: vi.fn(
        async (id: string, estado: ReciboGuardado['emailEstado'], intentos: number, error: string | null) => {
          const recibo = buscarRecibo(id);
          if (recibo) {
            recibo.emailEstado = estado;
            recibo.emailIntentos = intentos;
            recibo.emailError = error;
          }
        },
      ),
      actualizarEmailAdminPeriodo: vi.fn(
        async (
          id: string,
          estado: PeriodoGuardado['adminEmailEstado'],
          intentos: number,
          error: string | null,
        ) => {
          const periodo = buscarDetalle(id);
          if (periodo) {
            periodo.adminEmailEstado = estado;
            periodo.adminEmailIntentos = intentos;
            periodo.adminEmailError = error;
          }
        },
      ),
      correos,
    };

    const deps = crearDeps({
      cargarConfiguracion: vi.fn(async () => ({ ...configuracionActual })),
      listarFacturasFacturables: vi.fn(async () => [...facturas]),
      obtenerPeriodoPorFactura: vi.fn(async (facturaId: string) =>
        detalles().find((periodo) => periodo.facturaSuministroId === facturaId) ?? null,
      ),
      calcularPeriodo: vi.fn((factura: FacturaSuministroFacturable, parametros: ParametrosFacturacion) => ({
        ok: true as const,
        periodo: {
          ...PERIODO_CALCULADO,
          numeroFactura: factura.numeroFactura,
          parametros,
        },
      })),
      guardarPeriodoCalculado: vi.fn(
        async (periodoCalculado: PeriodoCalculado, opciones?: { facturaSuministroId?: string; parametros?: ParametrosFacturacion }) => {
          secuencia += 1;
          const id = `periodo-${secuencia}`;
          const facturaId = opciones?.facturaSuministroId ?? FACTURA.id;
          const parametros = opciones?.parametros ?? configuracionActual;
          const detalle: DetalleFacturacionAdmin = {
            ...periodoGuardado({
              id,
              facturaSuministroId: facturaId,
              numeroFacturaElectrica: periodoCalculado.numeroFactura,
              parametros,
              estado: 'calculado',
            }),
            enviadoPorN8n: false,
            recibos: [
              reciboGuardado({
                id: `recibo-${secuencia}`,
                periodoId: id,
                idFactura: `${periodoCalculado.numeroFactura}-1A`,
                emailEstado: 'no_aplica',
                emailIntentos: 0,
              }),
            ],
          };
          periodos.set(facturaId, detalle);
          return id;
        },
      ),
      listarPeriodosPendientesEmision: vi.fn(async () =>
        detalles()
          .filter((periodo) => periodo.estado === 'calculado' || periodo.estado === 'error')
          .map(({ recibos: _recibos, enviadoPorN8n: _enviadoPorN8n, ...periodo }) => periodo),
      ),
      listarPeriodosConCorreosPendientes: vi.fn(async (maxIntentos: number) =>
        detalles()
          .filter((periodo) => {
            const adminPendiente =
              (periodo.adminEmailEstado === 'pendiente' || periodo.adminEmailEstado === 'error') &&
              periodo.adminEmailIntentos < maxIntentos;
            const reciboPendiente = periodo.recibos.some(
              (recibo) =>
                (recibo.emailEstado === 'pendiente' || recibo.emailEstado === 'error') &&
                recibo.emailIntentos < maxIntentos,
            );
            return adminPendiente || reciboPendiente;
          })
          .map(({ recibos: _recibos, enviadoPorN8n: _enviadoPorN8n, ...periodo }) => periodo),
      ),
      emitirPeriodo: undefined,
      depsEmision,
    });

    const primeraPasada = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );
    expect(primeraPasada).toMatchObject({ periodosCreados: 1, periodosEmitidos: 1, ok: true });
    const historico = buscarDetalle('periodo-1');
    expect(historico?.estado).toBe('emitido');
    expect(historico?.recibos[0].emailEstado).toBe('omitido');
    expect(historico?.adminEmailEstado).toBe('omitido');
    expect(correos.enviarReciboVecino).not.toHaveBeenCalled();
    expect(correos.enviarResumenAdmin).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();

    correos.enviarReciboVecino.mockClear();
    correos.enviarResumenAdmin.mockClear();
    depsEmision.actualizarEmailRecibo.mockClear();
    depsEmision.actualizarEmailAdminPeriodo.mockClear();
    depsEmision.generarPdfRecibo.mockClear();
    depsEmision.generarExcelResumen.mockClear();
    depsEmision.subirPdfRecibo.mockClear();
    depsEmision.subirExcelResumen.mockClear();

    configuracionActual = CONFIG_ACTIVA;
    const segundaPasada = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );
    expect(segundaPasada).toMatchObject({
      periodosCreados: 0,
      periodosExistentes: 1,
      periodosEmitidos: 0,
      ok: true,
    });
    expect(deps.listarPeriodosConCorreosPendientes).toHaveBeenCalledWith(CONFIG.maxIntentosEmail);
    expect(correos.enviarReciboVecino).not.toHaveBeenCalled();
    expect(correos.enviarResumenAdmin).not.toHaveBeenCalled();
    expect(depsEmision.actualizarEmailRecibo).not.toHaveBeenCalled();
    expect(depsEmision.actualizarEmailAdminPeriodo).not.toHaveBeenCalled();
    expect(depsEmision.facturaYaFacturadaPorN8n).not.toHaveBeenCalled();
    expect(historico?.recibos[0].emailEstado).toBe('omitido');
    expect(historico?.adminEmailEstado).toBe('omitido');

    facturas.push({
      ...FACTURA,
      id: 'factura-2',
      numeroFactura: 'F-2026-002',
      periodoInicio: '2026-12-01',
      periodoFin: '2026-12-31',
    });
    const terceraPasada = await procesarFacturacionAerotermia(
      deps as unknown as DepsServicioFacturacion,
    );
    expect(terceraPasada).toMatchObject({
      facturasFacturables: 2,
      periodosCreados: 1,
      periodosExistentes: 1,
      periodosEmitidos: 1,
      ok: true,
    });
    expect(correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(correos.enviarReciboVecino).toHaveBeenCalledWith(
      expect.objectContaining({ idFactura: 'F-2026-002-1A', email: 'vecino@example.com' }),
      Buffer.from('%PDF'),
      expect.objectContaining({ numeroFactura: 'F-2026-002' }),
    );
    expect(correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(correos.enviarResumenAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ numeroFactura: 'F-2026-002' }),
      Buffer.from('XLSX'),
    );
    const nuevo = buscarDetalle('periodo-2');
    expect(nuevo?.recibos[0].emailEstado).toBe('enviado');
    expect(nuevo?.recibos[0].emailIntentos).toBe(1);
    expect(nuevo?.adminEmailEstado).toBe('enviado');
    expect(nuevo?.adminEmailIntentos).toBe(1);
    expect(historico?.recibos[0].emailEstado).toBe('omitido');
    expect(historico?.adminEmailEstado).toBe('omitido');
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
