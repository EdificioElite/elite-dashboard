import { describe, it, expect, vi, beforeEach } from 'vitest';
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

import {
  emitirPeriodo,
  type DepsEmision,
} from '../lib/facturacion/emision';
import {
  facturacionConfigTotal,
  facturacionIncidenciasTotal,
  facturacionPeriodosTotal,
  facturacionRecibosTotal,
  facturacionReemisionesTotal,
} from '../lib/metrics';
import type { DetalleFacturacionAdmin, PeriodoGuardado, ReciboGuardado } from '../lib/facturacion/repositorio';
import type {
  ParametrosFacturacion,
  PeriodoCalculado,
  ReciboCalculado,
} from '../lib/facturacion/tipos';
import { etiquetasDe } from './etiquetas';

const FI = new Date('2026-11-01T00:00:00.000Z');
const FF = new Date('2026-12-01T00:00:00.000Z');

const PARAMETROS: ParametrosFacturacion = {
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

function periodoGuardado(overrides: Partial<PeriodoGuardado> = {}): PeriodoGuardado {
  return {
    id: 'periodo-1',
    facturaSuministroId: 'factura-1',
    numeroFacturaElectrica: 'F-2026-001',
    periodoImpresoInicio: '2026-10-31',
    periodoImpresoFin: '2026-11-30',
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
    parametros: PARAMETROS,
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

function detalleCon(
  recibos: ReciboGuardado[],
  overrides: Partial<DetalleFacturacionAdmin> = {},
): DetalleFacturacionAdmin {
  return {
    ...periodoGuardado(),
    enviadoPorN8n: false,
    recibos,
    ...overrides,
  };
}

function recibosPorDefecto(): ReciboGuardado[] {
  return [
    reciboGuardado(),
    reciboGuardado({
      id: 'recibo-2',
      idFactura: 'F-2026-001-2B',
      piso: '2B',
      email: null,
      enviarEmail: false,
    }),
    reciboGuardado({
      id: 'recibo-3',
      idFactura: 'F-2026-001-3C',
      piso: '3C',
      email: 'otro@example.com',
      enviarEmail: false,
    }),
  ];
}

function crearDeps(
  detalle: DetalleFacturacionAdmin | null = detalleCon(recibosPorDefecto()),
  overrides: Partial<DepsEmision> = {},
): Required<DepsEmision> {
  return {
    adminConfigurado: false,
    obtenerPeriodo: vi.fn(async () => detalle),
    generarPdfRecibo: vi.fn(async () => Buffer.from('%PDF')),
    generarExcelResumen: vi.fn(async () => Buffer.from('XLSX')),
    carpetaFacturacionPeriodo: vi.fn(async () => 'carpeta-1'),
    buscarArchivoEnCarpeta: vi.fn(async () => null),
    subirPdfRecibo: vi.fn(async (_buffer: Buffer, nombre: string) => `pdf-${nombre}`),
    subirExcelResumen: vi.fn(async () => 'excel-1'),
    guardarDrivePeriodo: vi.fn(async () => undefined),
    guardarPdfRecibo: vi.fn(async () => undefined),
    marcarPeriodoEmitido: vi.fn(async () => undefined),
    marcarPeriodoErrorEmision: vi.fn(async () => undefined),
    marcarCorreosOmitidosPeriodo: vi.fn(async () => undefined),
    correos: {
      enviarReciboVecino: vi.fn(async () => undefined),
      enviarResumenAdmin: vi.fn(async () => undefined),
    },
    facturaYaFacturadaPorN8n: vi.fn(async () => false),
    actualizarEmailRecibo: vi.fn(async () => undefined),
    actualizarEmailAdminPeriodo: vi.fn(async () => undefined),
    ...overrides,
  };
}

async function valorMetrica(
  contador: { get(): Promise<{ values: Array<{ value: number | string; labels: unknown }> }> },
  etiquetas: Record<string, string>,
): Promise<number> {
  const { values } = await contador.get();
  const encontrado = values.find((valor) => {
    const labels = etiquetasDe(valor);
    return Object.entries(etiquetas).every(([clave, esperado]) => labels[clave] === esperado);
  });
  return typeof encontrado?.value === 'number' ? encontrado.value : 0;
}

beforeEach(() => {
  vi.resetAllMocks();
  register.resetMetrics();
  createTransportMock.mockReset();
});

describe('emitirPeriodo', () => {
  it('emite un periodo calculado: genera Excel y PDFs, guarda IDs y marca emitido', async () => {
    const detalle = detalleCon(recibosPorDefecto());
    const deps = crearDeps(detalle);

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.obtenerPeriodo).toHaveBeenCalledWith('periodo-1');
    expect(deps.carpetaFacturacionPeriodo).toHaveBeenCalledWith('F-2026-001');
    expect(deps.generarExcelResumen).toHaveBeenCalledTimes(1);
    expect(deps.generarExcelResumen).toHaveBeenCalledWith(
      expect.objectContaining({
        numeroFactura: 'F-2026-001',
        fechaInicio: '2026-11-01',
        fechaFin: '2026-12-01',
        importeFacturaElectrica: 123.45,
        importeTotalFijo: 37.04,
        importeTotalVariable: 86.41,
        importeKwh: 0.123456,
        parametros: PARAMETROS,
      }),
    );
    expect(deps.subirExcelResumen).toHaveBeenCalledWith(
      Buffer.from('XLSX'),
      'resumen-F-2026-001.xlsx',
      'carpeta-1',
    );
    expect(deps.guardarDrivePeriodo).toHaveBeenCalledWith('periodo-1', 'carpeta-1', 'excel-1');

    expect(deps.generarPdfRecibo).toHaveBeenCalledTimes(3);
    expect(deps.buscarArchivoEnCarpeta).toHaveBeenCalledWith(
      'F-2026-001-1A.pdf',
      'carpeta-1',
    );
    expect(deps.buscarArchivoEnCarpeta).toHaveBeenCalledWith(
      'F-2026-001-2B.pdf',
      'carpeta-1',
    );
    expect(deps.buscarArchivoEnCarpeta).toHaveBeenCalledWith(
      'F-2026-001-3C.pdf',
      'carpeta-1',
    );
    expect(deps.subirPdfRecibo).toHaveBeenCalledWith(
      Buffer.from('%PDF'),
      'F-2026-001-1A.pdf',
      'carpeta-1',
    );
    expect(deps.guardarPdfRecibo).toHaveBeenCalledWith(
      'recibo-1',
      'pdf-F-2026-001-1A.pdf',
      'F-2026-001-1A.pdf',
    );
    expect(deps.guardarPdfRecibo).toHaveBeenCalledWith(
      'recibo-2',
      'pdf-F-2026-001-2B.pdf',
      'F-2026-001-2B.pdf',
    );
    expect(deps.guardarPdfRecibo).toHaveBeenCalledWith(
      'recibo-3',
      'pdf-F-2026-001-3C.pdf',
      'F-2026-001-3C.pdf',
    );

    expect(deps.marcarCorreosOmitidosPeriodo).toHaveBeenCalledWith('periodo-1', false);
    expect(deps.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
    expect(deps.marcarPeriodoErrorEmision).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();

    expect(await valorMetrica(facturacionPeriodosTotal, { outcome: 'emitido' })).toBe(1);
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'pdf' })).toBe(3);
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'email_omitido' })).toBe(1);
  });

  it('con envío desactivado deja elegibles en omitido, no elegibles en no_aplica y admin según configuración, sin SMTP', async () => {
    const aplicarEstados = async (
      adminConfigurado: boolean,
    ): Promise<{ recibos: Record<string, string>; admin: string }> => {
      const recibos = recibosPorDefecto();
      const estadoRecibos: Record<string, string> = {};
      const deps = crearDeps(detalleCon(recibos), {
        adminConfigurado,
        marcarCorreosOmitidosPeriodo: vi.fn(async (_periodoId: string, admin: boolean) => {
          for (const recibo of recibos) {
            estadoRecibos[recibo.idFactura] =
              recibo.email !== null && recibo.enviarEmail ? 'omitido' : 'no_aplica';
          }
          estadoRecibos.admin = admin ? 'omitido' : 'no_aplica';
        }),
      });

      const resultado = await emitirPeriodo('periodo-1', deps);
      expect(resultado).toEqual({ ok: true });
      expect(deps.marcarCorreosOmitidosPeriodo).toHaveBeenCalledWith('periodo-1', adminConfigurado);
      return { recibos: estadoRecibos, admin: estadoRecibos.admin };
    };

    const sinAdmin = await aplicarEstados(false);
    expect(sinAdmin.recibos['F-2026-001-1A']).toBe('omitido');
    expect(sinAdmin.recibos['F-2026-001-2B']).toBe('no_aplica');
    expect(sinAdmin.recibos['F-2026-001-3C']).toBe('no_aplica');
    expect(sinAdmin.admin).toBe('no_aplica');

    const conAdmin = await aplicarEstados(true);
    expect(conAdmin.recibos['F-2026-001-1A']).toBe('omitido');
    expect(conAdmin.recibos['F-2026-001-2B']).toBe('no_aplica');
    expect(conAdmin.recibos['F-2026-001-3C']).toBe('no_aplica');
    expect(conAdmin.admin).toBe('omitido');

    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('reintento con PDFs ya subidos no vuelve a subirlos ni a regenerar el Excel', async () => {
    const recibos = [
      reciboGuardado({
        id: 'recibo-1',
        idFactura: 'F-2026-001-1A',
        driveFileId: 'pdf-previo-1A',
        nombreArchivo: 'F-2026-001-1A.pdf',
      }),
      reciboGuardado({
        id: 'recibo-2',
        idFactura: 'F-2026-001-2B',
        piso: '2B',
        email: null,
        enviarEmail: false,
      }),
    ];
    const detalle = detalleCon(recibos, {
      estado: 'error',
      driveFolderId: 'carpeta-prev',
      driveExcelFileId: 'excel-prev',
    });
    const deps = crearDeps(detalle);

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.carpetaFacturacionPeriodo).not.toHaveBeenCalled();
    expect(deps.generarExcelResumen).not.toHaveBeenCalled();
    expect(deps.subirExcelResumen).not.toHaveBeenCalled();
    expect(deps.guardarDrivePeriodo).not.toHaveBeenCalled();

    expect(deps.buscarArchivoEnCarpeta).toHaveBeenCalledTimes(1);
    expect(deps.buscarArchivoEnCarpeta).toHaveBeenCalledWith(
      'F-2026-001-2B.pdf',
      'carpeta-prev',
    );
    expect(deps.generarPdfRecibo).toHaveBeenCalledTimes(1);
    expect(deps.subirPdfRecibo).toHaveBeenCalledTimes(1);
    expect(deps.guardarPdfRecibo).toHaveBeenCalledTimes(1);
    expect(deps.guardarPdfRecibo).toHaveBeenCalledWith(
      'recibo-2',
      'pdf-F-2026-001-2B.pdf',
      'F-2026-001-2B.pdf',
    );
    expect(deps.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
    expect(deps.marcarPeriodoErrorEmision).not.toHaveBeenCalled();
  });

  it('reutiliza archivos ya existentes en Drive con el nombre determinista sin volver a subirlos', async () => {
    const recibos = [
      reciboGuardado({
        id: 'recibo-1',
        idFactura: 'F-2026-001-1A',
      }),
    ];
    const deps = crearDeps(detalleCon(recibos), {
      buscarArchivoEnCarpeta: vi.fn(async (nombre: string) =>
        nombre.endsWith('.xlsx') ? 'excel-existente' : 'pdf-existente',
      ),
    });

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.generarExcelResumen).not.toHaveBeenCalled();
    expect(deps.subirExcelResumen).not.toHaveBeenCalled();
    expect(deps.guardarDrivePeriodo).toHaveBeenCalledWith(
      'periodo-1',
      'carpeta-1',
      'excel-existente',
    );
    expect(deps.generarPdfRecibo).not.toHaveBeenCalled();
    expect(deps.subirPdfRecibo).not.toHaveBeenCalled();
    expect(deps.guardarPdfRecibo).toHaveBeenCalledWith(
      'recibo-1',
      'pdf-existente',
      'F-2026-001-1A.pdf',
    );
    expect(deps.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
  });

  it('fallo de Drive en un recibo deja el periodo en error, no marca emitido ni borra PDFs existentes', async () => {
    const recibos = [
      reciboGuardado({
        id: 'recibo-1',
        idFactura: 'F-2026-001-1A',
        driveFileId: 'pdf-existente-1A',
      }),
      reciboGuardado({
        id: 'recibo-2',
        idFactura: 'F-2026-001-2B',
        piso: '2B',
        email: null,
        enviarEmail: false,
      }),
      reciboGuardado({
        id: 'recibo-3',
        idFactura: 'F-2026-001-3C',
        piso: '3C',
        email: null,
        enviarEmail: false,
      }),
    ];
    const deps = crearDeps(detalleCon(recibos), {
      subirPdfRecibo: vi.fn(async (_buffer: Buffer, nombre: string) => {
        if (nombre === 'F-2026-001-3C.pdf') {
          throw new Error('drive caido');
        }
        return `pdf-${nombre}`;
      }),
    });

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: false, error: 'drive caido' });
    expect(deps.marcarPeriodoEmitido).not.toHaveBeenCalled();
    expect(deps.marcarPeriodoErrorEmision).toHaveBeenCalledWith('periodo-1', 'drive caido');
    expect(deps.marcarCorreosOmitidosPeriodo).not.toHaveBeenCalled();
    expect(deps.guardarPdfRecibo).not.toHaveBeenCalledWith(
      'recibo-1',
      expect.anything(),
      expect.anything(),
    );
    expect(deps.guardarPdfRecibo).toHaveBeenCalledWith(
      'recibo-2',
      'pdf-F-2026-001-2B.pdf',
      'F-2026-001-2B.pdf',
    );
    expect(deps.guardarPdfRecibo).not.toHaveBeenCalledWith(
      'recibo-3',
      expect.anything(),
      expect.anything(),
    );

    expect(await valorMetrica(facturacionPeriodosTotal, { outcome: 'error' })).toBe(1);
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'error' })).toBe(1);
  });

  it('los totales e importes guardados no se recalculan al reintentar', async () => {
    const recibos = [
      reciboGuardado({
        importeFijo: 111.11,
        importeVariableCalor: 222.22,
        importeVariableFrio: 33.33,
        importeVariableAcs: 44.44,
        importeAcs: 55.55,
        importeTotal: 466.65,
      }),
    ];
    const guardado = periodoGuardado({
      estado: 'error',
      importeFacturaElectrica: 987.65,
      importeTotalFijo: 296.3,
      importeTotalVariable: 691.35,
      kwhTotalCalor: 1234,
      kwhTotalFrio: 567,
      kwhTotalAcs: 890,
      kwhTotalViviendas: 2691,
      importeKwh: 0.256987,
    });

    const generarPdfRecibo = vi.fn(
      async (_periodo: PeriodoCalculado, _recibo: ReciboCalculado) => Buffer.from('%PDF'),
    );
    const generarExcelResumen = vi.fn(
      async (_periodo: PeriodoCalculado) => Buffer.from('XLSX'),
    );
    const deps = crearDeps(detalleCon(recibos, guardado), {
      generarPdfRecibo,
      generarExcelResumen,
      subirPdfRecibo: vi.fn(async () => {
        throw new Error('fallo temporal');
      }),
    });

    const primerIntento = await emitirPeriodo('periodo-1', deps);
    expect(primerIntento).toEqual({ ok: false, error: 'fallo temporal' });

    deps.subirPdfRecibo = vi.fn(async (_buffer: Buffer, nombre: string) => `pdf-${nombre}`);
    const segundoIntento = await emitirPeriodo('periodo-1', deps);

    expect(segundoIntento).toEqual({ ok: true });
    expect(generarExcelResumen).toHaveBeenCalledTimes(2);
    expect(generarPdfRecibo).toHaveBeenCalledTimes(2);

    for (const [periodo] of generarExcelResumen.mock.calls) {
      expect(periodo).toMatchObject({
        importeFacturaElectrica: 987.65,
        importeTotalFijo: 296.3,
        importeTotalVariable: 691.35,
        kwhTotalCalor: 1234,
        kwhTotalFrio: 567,
        kwhTotalAcs: 890,
        kwhTotalViviendas: 2691,
        importeKwh: 0.256987,
      });
    }
    for (const [, recibo] of generarPdfRecibo.mock.calls) {
      expect(recibo.importeFijo).toBe(111.11);
      expect(recibo.importeTotal).toBe(466.65);
    }
    expect(deps.marcarPeriodoErrorEmision).toHaveBeenCalledWith('periodo-1', 'fallo temporal');
    expect(deps.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
  });

  it('si el periodo ya está emitido no vuelve a generar ni tocar Drive', async () => {
    const detalle = detalleCon(recibosPorDefecto(), {
      estado: 'emitido',
      emitidoEn: FF,
      driveFolderId: 'carpeta-1',
      driveExcelFileId: 'excel-1',
    });
    const deps = crearDeps(detalle);

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.obtenerPeriodo).toHaveBeenCalledWith('periodo-1');
    expect(deps.carpetaFacturacionPeriodo).not.toHaveBeenCalled();
    expect(deps.generarExcelResumen).not.toHaveBeenCalled();
    expect(deps.subirExcelResumen).not.toHaveBeenCalled();
    expect(deps.generarPdfRecibo).not.toHaveBeenCalled();
    expect(deps.subirPdfRecibo).not.toHaveBeenCalled();
    expect(deps.guardarDrivePeriodo).not.toHaveBeenCalled();
    expect(deps.guardarPdfRecibo).not.toHaveBeenCalled();
    expect(deps.marcarPeriodoEmitido).not.toHaveBeenCalled();
    expect(deps.marcarPeriodoErrorEmision).not.toHaveBeenCalled();
    expect(deps.marcarCorreosOmitidosPeriodo).not.toHaveBeenCalled();
  });

  it('limita a 4 las subidas de PDF concurrentes', async () => {
    const recibos = Array.from({ length: 6 }, (_, indice) =>
      reciboGuardado({
        id: `recibo-${indice + 1}`,
        idFactura: `F-2026-001-P${indice + 1}`,
        piso: `P${indice + 1}`,
        email: null,
        enviarEmail: false,
      }),
    );

    let activas = 0;
    let maxActivas = 0;
    const liberar: Array<() => void> = [];
    const deps = crearDeps(detalleCon(recibos), {
      subirPdfRecibo: vi.fn((_buffer: Buffer, nombre: string) => {
        activas += 1;
        maxActivas = Math.max(maxActivas, activas);
        return new Promise<string>((resolve) => {
          liberar.push(() => {
            activas -= 1;
            resolve(`pdf-${nombre}`);
          });
        });
      }),
    });

    const promesa = emitirPeriodo('periodo-1', deps);
    await new Promise((resolve) => setImmediate(resolve));

    expect(maxActivas).toBe(4);
    expect(liberar).toHaveLength(4);

    while (liberar.length > 0) {
      const siguiente = liberar.shift();
      siguiente?.();
      await new Promise((resolve) => setImmediate(resolve));
    }

    const resultado = await promesa;
    expect(resultado).toEqual({ ok: true });
    expect(maxActivas).toBeLessThanOrEqual(4);
    expect(deps.subirPdfRecibo).toHaveBeenCalledTimes(6);
  });

  it('devuelve error sin marcar nada si el periodo no existe', async () => {
    const deps = crearDeps(null);

    const resultado = await emitirPeriodo('periodo-inexistente', deps);

    expect(resultado.ok).toBe(false);
    expect(resultado.error).toContain('periodo-inexistente');
    expect(deps.marcarPeriodoEmitido).not.toHaveBeenCalled();
    expect(deps.marcarPeriodoErrorEmision).not.toHaveBeenCalled();
    expect(await valorMetrica(facturacionPeriodosTotal, { outcome: 'error' })).toBe(1);
  });

  it('con envío activo envía a elegibles y resumen admin, actualiza enviado e intentos', async () => {
    const detalle = detalleCon(recibosPorDefecto(), {
      parametros: { ...PARAMETROS, envioEmailActivo: true },
    });
    const deps = crearDeps(detalle, { adminConfigurado: true });

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.marcarCorreosOmitidosPeriodo).not.toHaveBeenCalled();
    expect(deps.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
    expect(deps.correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    const [reciboEnviado, pdfAdjunto, periodoEnviado] = vi
      .mocked(deps.correos.enviarReciboVecino)
      .mock.calls[0] as [ReciboCalculado, Buffer, PeriodoCalculado];
    expect(reciboEnviado).toMatchObject({
      idFactura: 'F-2026-001-1A',
      email: 'vecino@example.com',
      piso: '1A',
    });
    expect(pdfAdjunto).toEqual(Buffer.from('%PDF'));
    expect(periodoEnviado.numeroFactura).toBe('F-2026-001');
    expect(deps.actualizarEmailRecibo).toHaveBeenCalledWith('recibo-1', 'pendiente', 0, null);
    expect(deps.actualizarEmailRecibo).toHaveBeenLastCalledWith('recibo-1', 'enviado', 1, null);
    expect(deps.actualizarEmailRecibo).not.toHaveBeenCalledWith(
      'recibo-2',
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    expect(deps.actualizarEmailRecibo).not.toHaveBeenCalledWith(
      'recibo-3',
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );

    expect(deps.correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(deps.correos.enviarResumenAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ numeroFactura: 'F-2026-001' }),
      Buffer.from('XLSX'),
    );
    expect(deps.actualizarEmailAdminPeriodo).toHaveBeenCalledWith('periodo-1', 'pendiente', 0, null);
    expect(deps.actualizarEmailAdminPeriodo).toHaveBeenLastCalledWith(
      'periodo-1',
      'enviado',
      1,
      null,
    );
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'email_enviado' })).toBe(1);
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'email_error' })).toBe(0);
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('un fallo de correo no revierte PDFs ni otros recibos y el periodo queda emitido', async () => {
    const recibos = [
      reciboGuardado(),
      reciboGuardado({
        id: 'recibo-2',
        idFactura: 'F-2026-001-2B',
        piso: '2B',
        email: 'otro@example.com',
        enviarEmail: true,
      }),
    ];
    const detalle = detalleCon(recibos, {
      parametros: { ...PARAMETROS, envioEmailActivo: true },
    });
    const deps = crearDeps(detalle, {
      adminConfigurado: true,
      correos: {
        enviarReciboVecino: vi.fn(async (recibo: ReciboCalculado) => {
          if (recibo.idFactura === 'F-2026-001-1A') {
            throw new Error('smtp caido');
          }
        }),
        enviarResumenAdmin: vi.fn(async () => undefined),
      },
    });

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
    expect(deps.marcarPeriodoErrorEmision).not.toHaveBeenCalled();
    expect(deps.subirPdfRecibo).toHaveBeenCalledTimes(2);
    expect(deps.guardarPdfRecibo).toHaveBeenCalledTimes(2);
    expect(deps.actualizarEmailRecibo).toHaveBeenCalledWith('recibo-1', 'error', 1, 'smtp caido');
    expect(deps.actualizarEmailRecibo).toHaveBeenCalledWith('recibo-2', 'enviado', 1, null);
    expect(deps.correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(deps.actualizarEmailAdminPeriodo).toHaveBeenLastCalledWith(
      'periodo-1',
      'enviado',
      1,
      null,
    );
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'email_enviado' })).toBe(1);
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'email_error' })).toBe(1);
  });

  it('un fallo del resumen admin no invalida PDFs ni recibos de vecinos', async () => {
    const detalle = detalleCon([reciboGuardado()], {
      parametros: { ...PARAMETROS, envioEmailActivo: true },
    });
    const deps = crearDeps(detalle, {
      adminConfigurado: true,
      correos: {
        enviarReciboVecino: vi.fn(async () => undefined),
        enviarResumenAdmin: vi.fn(async () => {
          throw new Error('admin caido');
        }),
      },
    });

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
    expect(deps.subirPdfRecibo).toHaveBeenCalledTimes(1);
    expect(deps.actualizarEmailRecibo).toHaveBeenLastCalledWith('recibo-1', 'enviado', 1, null);
    expect(deps.actualizarEmailAdminPeriodo).toHaveBeenCalledWith(
      'periodo-1',
      'error',
      1,
      'admin caido',
    );
  });

  it('reintenta pendiente/error de un periodo emitido hasta maxIntentosEmail sin subir PDFs ni Excel', async () => {
    const recibos = [
      reciboGuardado({ emailEstado: 'error', emailIntentos: 2 }),
      reciboGuardado({
        id: 'recibo-2',
        idFactura: 'F-2026-001-2B',
        piso: '2B',
        email: 'otro@example.com',
        emailEstado: 'enviado',
        emailIntentos: 1,
      }),
      reciboGuardado({
        id: 'recibo-3',
        idFactura: 'F-2026-001-3C',
        piso: '3C',
        email: 'om@example.com',
        emailEstado: 'omitido',
        emailIntentos: 0,
      }),
    ];
    const detalle = detalleCon(recibos, {
      estado: 'emitido',
      parametros: { ...PARAMETROS, envioEmailActivo: true },
      adminEmailEstado: 'error',
      adminEmailIntentos: 2,
      driveFolderId: 'carpeta-1',
      driveExcelFileId: 'excel-1',
    });
    const deps = crearDeps(detalle, {
      adminConfigurado: true,
      correos: {
        enviarReciboVecino: vi.fn(async () => {
          throw new Error('smtp caido');
        }),
        enviarResumenAdmin: vi.fn(async () => {
          throw new Error('admin caido');
        }),
      },
    });

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(deps.correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(deps.actualizarEmailRecibo).toHaveBeenCalledTimes(1);
    expect(deps.actualizarEmailRecibo).toHaveBeenCalledWith('recibo-1', 'error', 3, 'smtp caido');
    expect(deps.actualizarEmailAdminPeriodo).toHaveBeenCalledWith(
      'periodo-1',
      'error',
      3,
      'admin caido',
    );
    expect(deps.carpetaFacturacionPeriodo).not.toHaveBeenCalled();
    expect(deps.buscarArchivoEnCarpeta).not.toHaveBeenCalled();
    expect(deps.subirPdfRecibo).not.toHaveBeenCalled();
    expect(deps.subirExcelResumen).not.toHaveBeenCalled();
    expect(deps.guardarDrivePeriodo).not.toHaveBeenCalled();
    expect(deps.guardarPdfRecibo).not.toHaveBeenCalled();
    expect(deps.marcarPeriodoEmitido).not.toHaveBeenCalled();
    expect(deps.marcarPeriodoErrorEmision).not.toHaveBeenCalled();

    const agotados = detalleCon(
      [
        reciboGuardado({ emailEstado: 'error', emailIntentos: 3 }),
        recibos[1],
        recibos[2],
      ],
      {
        estado: 'emitido',
        parametros: { ...PARAMETROS, envioEmailActivo: true },
        adminEmailEstado: 'error',
        adminEmailIntentos: 3,
        driveFolderId: 'carpeta-1',
        driveExcelFileId: 'excel-1',
      },
    );
    const depsAgotados = crearDeps(agotados, { adminConfigurado: true });

    const segundo = await emitirPeriodo('periodo-1', depsAgotados);

    expect(segundo).toEqual({ ok: true });
    expect(depsAgotados.correos.enviarReciboVecino).not.toHaveBeenCalled();
    expect(depsAgotados.correos.enviarResumenAdmin).not.toHaveBeenCalled();
    expect(depsAgotados.actualizarEmailRecibo).not.toHaveBeenCalled();
    expect(depsAgotados.actualizarEmailAdminPeriodo).not.toHaveBeenCalled();
  });

  it('retoma un envío pendiente de una pasada interrumpida y no reenvía enviado/omitido', async () => {
    const pendiente = detalleCon(
      [
        reciboGuardado({ emailEstado: 'pendiente', emailIntentos: 0 }),
        reciboGuardado({
          id: 'recibo-2',
          idFactura: 'F-2026-001-2B',
          piso: '2B',
          email: 'otro@example.com',
          emailEstado: 'enviado',
          emailIntentos: 1,
        }),
        reciboGuardado({
          id: 'recibo-3',
          idFactura: 'F-2026-001-3C',
          piso: '3C',
          email: 'om@example.com',
          emailEstado: 'omitido',
          emailIntentos: 0,
        }),
      ],
      {
        estado: 'emitido',
        parametros: { ...PARAMETROS, envioEmailActivo: true },
        adminEmailEstado: 'pendiente',
        adminEmailIntentos: 0,
        driveFolderId: 'carpeta-1',
        driveExcelFileId: 'excel-1',
      },
    );
    const deps = crearDeps(pendiente, { adminConfigurado: true });

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(deps.correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(deps.actualizarEmailRecibo).toHaveBeenCalledWith('recibo-1', 'enviado', 1, null);
    expect(deps.actualizarEmailAdminPeriodo).toHaveBeenCalledWith('periodo-1', 'enviado', 1, null);

    const soloOtrosEstados = detalleCon(
      [
        reciboGuardado({ emailEstado: 'enviado', emailIntentos: 1 }),
        reciboGuardado({
          id: 'recibo-3',
          idFactura: 'F-2026-001-3C',
          piso: '3C',
          email: 'om@example.com',
          emailEstado: 'omitido',
          emailIntentos: 0,
        }),
      ],
      {
        estado: 'emitido',
        parametros: { ...PARAMETROS, envioEmailActivo: true },
        adminEmailEstado: 'omitido',
        adminEmailIntentos: 0,
      },
    );
    const depsOtros = crearDeps(soloOtrosEstados, { adminConfigurado: true });

    const segundo = await emitirPeriodo('periodo-1', depsOtros);

    expect(segundo).toEqual({ ok: true });
    expect(depsOtros.correos.enviarReciboVecino).not.toHaveBeenCalled();
    expect(depsOtros.correos.enviarResumenAdmin).not.toHaveBeenCalled();
    expect(depsOtros.actualizarEmailRecibo).not.toHaveBeenCalled();
    expect(depsOtros.actualizarEmailAdminPeriodo).not.toHaveBeenCalled();
    expect(depsOtros.carpetaFacturacionPeriodo).not.toHaveBeenCalled();
    expect(depsOtros.buscarArchivoEnCarpeta).not.toHaveBeenCalled();
  });

  it('R1.a: con facturada=true no envía, marca omitido enviado por n8n; con false o forzado sí envía', async () => {
    const detalle = detalleCon([reciboGuardado()], {
      parametros: { ...PARAMETROS, envioEmailActivo: true },
    });

    const depsN8n = crearDeps(detalle, {
      adminConfigurado: true,
      facturaYaFacturadaPorN8n: vi.fn(async () => true),
    });
    const resultadoN8n = await emitirPeriodo('periodo-1', depsN8n);

    expect(resultadoN8n).toEqual({ ok: true });
    expect(depsN8n.facturaYaFacturadaPorN8n).toHaveBeenCalledWith('F-2026-001');
    expect(depsN8n.correos.enviarReciboVecino).not.toHaveBeenCalled();
    expect(depsN8n.correos.enviarResumenAdmin).not.toHaveBeenCalled();
    expect(depsN8n.actualizarEmailRecibo).toHaveBeenCalledWith(
      'recibo-1',
      'omitido',
      0,
      'enviado por n8n',
    );
    expect(depsN8n.actualizarEmailAdminPeriodo).toHaveBeenCalledWith(
      'periodo-1',
      'omitido',
      0,
      'enviado por n8n',
    );
    expect(depsN8n.subirPdfRecibo).toHaveBeenCalledTimes(1);
    expect(depsN8n.marcarPeriodoEmitido).toHaveBeenCalledWith('periodo-1');
    expect(await valorMetrica(facturacionRecibosTotal, { outcome: 'email_omitido' })).toBe(1);
    expect(createTransportMock).not.toHaveBeenCalled();

    const depsNoFacturada = crearDeps(detalle, {
      adminConfigurado: true,
      facturaYaFacturadaPorN8n: vi.fn(async () => false),
    });
    await emitirPeriodo('periodo-1', depsNoFacturada);

    expect(depsNoFacturada.correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(depsNoFacturada.correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(depsNoFacturada.actualizarEmailRecibo).toHaveBeenLastCalledWith(
      'recibo-1',
      'enviado',
      1,
      null,
    );

    const depsForzado = crearDeps(detalle, {
      adminConfigurado: true,
      facturaYaFacturadaPorN8n: vi.fn(async () => true),
    });
    await emitirPeriodo('periodo-1', depsForzado, { forzarEnvioN8n: true });

    expect(depsForzado.correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(depsForzado.correos.enviarResumenAdmin).toHaveBeenCalledTimes(1);
    expect(depsForzado.actualizarEmailRecibo).toHaveBeenLastCalledWith(
      'recibo-1',
      'enviado',
      1,
      null,
    );
  });

  it('con envío activo y sin admin configurado no envía resumen de administración', async () => {
    const detalle = detalleCon([reciboGuardado()], {
      parametros: { ...PARAMETROS, envioEmailActivo: true },
    });
    const deps = crearDeps(detalle, { adminConfigurado: false });

    const resultado = await emitirPeriodo('periodo-1', deps);

    expect(resultado).toEqual({ ok: true });
    expect(deps.correos.enviarReciboVecino).toHaveBeenCalledTimes(1);
    expect(deps.correos.enviarResumenAdmin).not.toHaveBeenCalled();
    expect(deps.actualizarEmailAdminPeriodo).not.toHaveBeenCalled();
  });

  it('los contadores de facturación están registrados con los nombres esperados', () => {
    expect(register.getSingleMetric('dashboard_facturacion_periodos_total')).toBeDefined();
    expect(register.getSingleMetric('dashboard_facturacion_incidencias_total')).toBeDefined();
    expect(register.getSingleMetric('dashboard_facturacion_recibos_total')).toBeDefined();
    expect(register.getSingleMetric('dashboard_facturacion_reemisiones_total')).toBeDefined();
    expect(register.getSingleMetric('dashboard_facturacion_config_total')).toBeDefined();
    expect(facturacionIncidenciasTotal).toBeDefined();
    expect(facturacionReemisionesTotal).toBeDefined();
    expect(facturacionConfigTotal).toBeDefined();
  });
});
