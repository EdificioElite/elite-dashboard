import { describe, it, expect, vi } from 'vitest';

vi.mock('../db', () => ({ query: vi.fn() }));

import { calcularPeriodo, roundN, roundUp } from '../lib/facturacion/calculo';
import type { FacturaHistorica, FacturaElectricaHistorica } from '../lib/facturacion/repositorio';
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
  validarHistoricoFacturacion,
  type DepsValidacion,
} from '../lib/facturacion/validacion';

const parametros: ParametrosFacturacion = {
  lineaSuministroId: 1,
  porcentajeFijo: 0.3,
  porcentajeVariable: 0.7,
  kwhM3Acs: 46.5,
  importeM3Acs: 2,
  desplazamientoDiasPeriodo: 1,
  maxDesfaseLecturaMinutos: 720,
  maxIntentosEmail: 3,
  envioEmailActivo: false,
};

const factura: FacturaSuministroFacturable = {
  id: 'fs-1',
  numeroFactura: 'F-2026-001',
  importe: 100,
  periodoInicio: '2026-10-31',
  periodoFin: '2026-11-30',
};

const ventana: VentanaLecturas = {
  inicio: new Date('2026-10-31T23:00:00.000Z'),
  fin: new Date('2026-11-30T23:00:00.000Z'),
};

const vecinos: VecinoFacturacion[] = [
  {
    piso: '6D',
    nombre: 'Vecino Ejemplo 6D',
    email: 'vecino6d@example.com',
    enviarEmail: true,
    coeficiente: '0.5',
  },
  {
    piso: '7D',
    nombre: 'Vecino Ejemplo 7D',
    email: 'vecino7d@example.com',
    enviarEmail: false,
    coeficiente: '0.5',
  },
];

function lecturasBase(): LecturaDispositivo[] {
  return [
    {
      deviceIdentification: 'dev-6d',
      devicePositionIni: '6D',
      devicePositionFin: '6D',
      lecturaInicio: new Date('2026-10-31T23:10:00.000Z'),
      lecturaFin: new Date('2026-11-30T22:50:00.000Z'),
      energyWhCalorInicial: 10_000_000,
      energyWhCalorFinal: 11_000_000,
      energyWhFrioInicial: 2_000_000,
      energyWhFrioFinal: 2_500_000,
      volumeM3AcsInicial: 100.1234,
      volumeM3AcsFinal: 130.5678,
    },
    {
      deviceIdentification: 'dev-7d',
      devicePositionIni: '7D',
      devicePositionFin: '7D',
      lecturaInicio: new Date('2026-10-31T23:05:00.000Z'),
      lecturaFin: new Date('2026-11-30T22:55:00.000Z'),
      energyWhCalorInicial: 5_000_000,
      energyWhCalorFinal: 5_500_000,
      energyWhFrioInicial: 1_000_000,
      energyWhFrioFinal: 1_200_000,
      volumeM3AcsInicial: 50.5,
      volumeM3AcsFinal: 60.75,
    },
  ];
}

const resultadoBase = calcularPeriodo(factura, parametros, lecturasBase(), vecinos, ventana);
if (!resultadoBase.ok) {
  throw new Error('Fixture base inválida');
}
const periodoBase: PeriodoCalculado = resultadoBase.periodo;

function fechaUtc(fecha: string): Date {
  return new Date(`${fecha}T00:00:00.000Z`);
}

function historicaDesdeRecibo(
  periodo: PeriodoCalculado,
  recibo: ReciboCalculado,
  overrides: Partial<FacturaHistorica> = {},
): FacturaHistorica {
  return {
    idFactura: recibo.idFactura,
    piso: recibo.piso,
    nombre: recibo.nombre,
    email: recibo.email,
    devicePositionIni: recibo.devicePositionIni,
    devicePositionFin: recibo.devicePositionFin,
    deviceIdentification: recibo.deviceIdentifications[0] ?? null,
    fechaFacturaCreacion: new Date('2026-12-02T00:00:00.000Z'),
    fechaFacturaInicio: fechaUtc(periodo.fechaInicio),
    fechaFacturaFin: fechaUtc(periodo.fechaFin),
    fechaLecturaInicio: recibo.lecturaInicio,
    fechaLecturaFin: recibo.lecturaFin,
    importeViviendaTotal: recibo.importeTotal,
    importeViviendaFijo: recibo.importeFijo,
    importeViviendaVariableCalor: recibo.importeVariableCalor,
    importeViviendaVariableFrio: recibo.importeVariableFrio,
    importeViviendaVariableAcs: recibo.importeVariableAcs,
    importeViviendaAcs: recibo.importeAcs,
    coeficienteVivienda: recibo.coeficienteVivienda,
    porcentajeCoeficienteVivienda: recibo.porcentajeCoeficienteVivienda,
    m3ViviendaAcsInicial: recibo.m3AcsInicial,
    m3ViviendaAcsFinal: recibo.m3AcsFinal,
    m3ViviendaAcs: recibo.m3Acs,
    kwhViviendaAcs: recibo.kwhAcs,
    importeFacturaElectrica: periodo.importeFacturaElectrica,
    importeTotalFijo: periodo.importeTotalFijo,
    importeTotalVariable: periodo.importeTotalVariable,
    importeKwh: periodo.importeKwh,
    importeM3Acs: parametros.importeM3Acs,
    kwhViviendaCalorInicial: recibo.kwhCalorInicial,
    kwhViviendaCalorFinal: recibo.kwhCalorFinal,
    kwhViviendaFrioInicial: recibo.kwhFrioInicial,
    kwhViviendaFrioFinal: recibo.kwhFrioFinal,
    kwhViviendaCalor: recibo.kwhCalor,
    kwhViviendaFrio: recibo.kwhFrio,
    kwhTotalViviendas: periodo.kwhTotalViviendas,
    enviarEmail: recibo.enviarEmail,
    idFacturaElectrica: periodo.numeroFactura,
    driveFileId: 'pdf-base',
    kwhM3CalentarAcs: parametros.kwhM3Acs,
    ...overrides,
  };
}

function historicasBase(): FacturaHistorica[] {
  return periodoBase.recibos.map((r) => historicaDesdeRecibo(periodoBase, r));
}

function electricaBase(
  overrides: Partial<FacturaElectricaHistorica> = {},
): FacturaElectricaHistorica {
  return {
    id: factura.numeroFactura,
    startDate: periodoBase.fechaInicio,
    endDate: periodoBase.fechaFin,
    amount: factura.importe,
    facturada: true,
    kwhElectricos: 450,
    facturaSuministroId: factura.id,
    suministroPeriodoInicio: factura.periodoInicio,
    suministroPeriodoFin: factura.periodoFin,
    suministroImporte: factura.importe,
    suministroConsumo: 450,
    suministroUnidadConsumo: 'kWh',
    suministroEstado: 'procesada',
    suministroClaseFactura: 'consumo',
    ...overrides,
  };
}

function depsBase(overrides: Partial<DepsValidacion> = {}): DepsValidacion {
  return {
    ventanaLecturasMadrid: vi.fn().mockResolvedValue(ventana),
    listarFacturasFacturables: vi.fn().mockResolvedValue([factura]),
    cargarVecinosFacturacion: vi.fn().mockResolvedValue(vecinos),
    cargarLecturasDispositivos: vi.fn().mockResolvedValue(lecturasBase()),
    cargarFacturasHistoricas: vi.fn().mockResolvedValue(historicasBase()),
    cargarFacturaelectricaHistorica: vi.fn().mockResolvedValue([electricaBase()]),
    ...overrides,
  };
}

describe('validarHistoricoFacturacion', () => {
  it('acepta factura cubierta con resultado idéntico', async () => {
    const informe = await validarHistoricoFacturacion(parametros, depsBase());

    expect(informe.totalFacturas).toBe(1);
    expect(informe.bloqueantes).toBe(0);
    expect(informe.esperadas).toBe(0);
    expect(informe.diferencias).toEqual([]);
    expect(informe.incidencias).toEqual([]);
    expect(informe.ok).toBe(true);
  });

  it('bloquea si falta factura de facturas_suministro respecto a facturaelectrica/facturas', async () => {
    const historicaExtra = historicaDesdeRecibo(periodoBase, periodoBase.recibos[0], {
      idFactura: 'F-2026-002-6D',
      idFacturaElectrica: 'F-2026-002',
    });
    const deps = depsBase({
      cargarFacturaelectricaHistorica: vi
        .fn()
        .mockResolvedValue([
          electricaBase(),
          electricaBase({
            id: 'F-2026-002',
            facturaSuministroId: null,
            suministroPeriodoInicio: null,
            suministroPeriodoFin: null,
            suministroImporte: null,
            suministroConsumo: null,
            suministroUnidadConsumo: null,
            suministroEstado: null,
            suministroClaseFactura: null,
          }),
        ]),
      cargarFacturasHistoricas: vi
        .fn()
        .mockResolvedValue([...historicasBase(), historicaExtra]),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.bloqueantes).toBe(1);
    expect(informe.diferencias).toContainEqual(
      expect.objectContaining({
        tipo: 'bloqueante',
        campo: 'cobertura_facturas_suministro',
        factura: 'F-2026-002',
      }),
    );
  });

  it('bloquea si numero_factura de facturaelectrica no coincide con factura_suministro', async () => {
    const deps = depsBase({
      cargarFacturaelectricaHistorica: vi
        .fn()
        .mockResolvedValue([electricaBase({ id: 'F-2026-999' })]),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.diferencias).toContainEqual(
      expect.objectContaining({
        tipo: 'bloqueante',
        campo: 'cobertura_facturas_suministro',
        factura: 'F-2026-999',
      }),
    );
    expect(informe.diferencias).toContainEqual(
      expect.objectContaining({
        tipo: 'bloqueante',
        campo: 'numero_factura',
        factura: 'F-2026-001',
      }),
    );
  });

  it('bloquea si el id_factura histórico no tiene formato <numero_factura>-<piso>', async () => {
    const historicas = periodoBase.recibos.map((r) =>
      historicaDesdeRecibo(periodoBase, r, {
        idFactura: `${factura.numeroFactura}_${r.piso}`,
      }),
    );
    const deps = depsBase({
      cargarFacturasHistoricas: vi.fn().mockResolvedValue(historicas),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.diferencias).toContainEqual(
      expect.objectContaining({
        tipo: 'bloqueante',
        campo: 'formato_id_factura',
        factura: factura.numeroFactura,
        piso: '6D',
      }),
    );
  });

  it('clasifica como esperada_por_vecino una diferencia por coeficiente histórico distinto', async () => {
    const recibo6D = periodoBase.recibos.find((r) => r.piso === '6D');
    if (!recibo6D) throw new Error('Falta recibo 6D en la fixture');

    const coeficienteAnterior = 0.25;
    const importeFijoAnterior = roundN(coeficienteAnterior * periodoBase.importeTotalFijo, 2);
    const variableTotal = roundUp(
      recibo6D.importeVariableCalor +
        recibo6D.importeVariableFrio +
        recibo6D.importeVariableAcs,
      2,
    );
    const importeTotalAnterior = roundUp(
      importeFijoAnterior + variableTotal + recibo6D.importeAcs,
      2,
    );

    const historicas = periodoBase.recibos.map((r) =>
      r.piso === '6D'
        ? historicaDesdeRecibo(periodoBase, r, {
            coeficienteVivienda: coeficienteAnterior,
            porcentajeCoeficienteVivienda: roundN(coeficienteAnterior * 100, 2),
            importeViviendaFijo: importeFijoAnterior,
            importeViviendaTotal: importeTotalAnterior,
          })
        : historicaDesdeRecibo(periodoBase, r),
    );
    const deps = depsBase({
      cargarFacturasHistoricas: vi.fn().mockResolvedValue(historicas),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(true);
    expect(informe.bloqueantes).toBe(0);
    expect(informe.esperadas).toBeGreaterThan(0);
    expect(informe.diferencias.every((d) => d.tipo === 'esperada_por_vecino')).toBe(true);
    expect(informe.diferencias.map((d) => d.campo)).toEqual(
      expect.arrayContaining([
        'coeficiente_vivienda',
        'porcentaje_coeficiente_vivienda',
        'importe_vivienda_fijo',
        'importe_vivienda_total',
      ]),
    );
  });

  it('bloquea una diferencia de importe con el mismo coeficiente', async () => {
    const recibo6D = periodoBase.recibos.find((r) => r.piso === '6D');
    if (!recibo6D) throw new Error('Falta recibo 6D en la fixture');

    const historicas = periodoBase.recibos.map((r) =>
      r.piso === '6D'
        ? historicaDesdeRecibo(periodoBase, r, {
            importeViviendaTotal: recibo6D.importeTotal + 0.01,
          })
        : historicaDesdeRecibo(periodoBase, r),
    );
    const deps = depsBase({
      cargarFacturasHistoricas: vi.fn().mockResolvedValue(historicas),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.esperadas).toBe(0);
    expect(informe.bloqueantes).toBe(1);
    expect(informe.diferencias[0]).toMatchObject({
      tipo: 'bloqueante',
      campo: 'importe_vivienda_total',
      factura: factura.numeroFactura,
      piso: '6D',
    });
  });

  it('bloquea si las fechas de facturaelectrica no coinciden con las derivadas', async () => {
    const deps = depsBase({
      cargarFacturaelectricaHistorica: vi
        .fn()
        .mockResolvedValue([electricaBase({ startDate: '2026-10-31' })]),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.diferencias).toContainEqual(
      expect.objectContaining({
        tipo: 'bloqueante',
        campo: 'facturaelectrica_startdate',
        factura: factura.numeroFactura,
      }),
    );
  });

  it('bloquea si las fechas de facturas no coinciden con las derivadas', async () => {
    const historicas = periodoBase.recibos.map((r) =>
      historicaDesdeRecibo(periodoBase, r, {
        fechaFacturaInicio: fechaUtc('2026-10-31'),
      }),
    );
    const deps = depsBase({
      cargarFacturasHistoricas: vi.fn().mockResolvedValue(historicas),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.bloqueantes).toBeGreaterThanOrEqual(1);
    expect(informe.diferencias).toContainEqual(
      expect.objectContaining({
        tipo: 'bloqueante',
        campo: 'fecha_factura_inicio',
        factura: factura.numeroFactura,
        piso: '6D',
      }),
    );
  });

  it('bloquea si las marcas de lectura no coinciden', async () => {
    const historicas = periodoBase.recibos.map((r) =>
      r.piso === '6D'
        ? historicaDesdeRecibo(periodoBase, r, {
            fechaLecturaInicio: new Date(r.lecturaInicio.getTime() + 60_000),
          })
        : historicaDesdeRecibo(periodoBase, r),
    );
    const deps = depsBase({
      cargarFacturasHistoricas: vi.fn().mockResolvedValue(historicas),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.bloqueantes).toBe(1);
    expect(informe.diferencias[0]).toMatchObject({
      tipo: 'bloqueante',
      campo: 'fecha_lectura_inicio',
      factura: factura.numeroFactura,
      piso: '6D',
    });
  });

  it('incluye las incidencias de cálculo y bloquea el informe', async () => {
    const lecturas = lecturasBase().map((l, i) =>
      i === 0 ? { ...l, lecturaFin: l.lecturaInicio } : l,
    );
    const deps = depsBase({
      cargarLecturasDispositivos: vi.fn().mockResolvedValue(lecturas),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.incidencias).toHaveLength(1);
    expect(informe.incidencias[0]).toMatchObject({
      factura: factura.numeroFactura,
      codigo: 'lecturas_incompletas',
    });
    expect(informe.incidencias[0].detalle).toContain('dev-6d');
  });

  it('incluye contador_sin_vecino como incidencia bloqueante', async () => {
    const lecturas = lecturasBase().map((l, i) =>
      i === 0 ? { ...l, devicePositionIni: '9Z', devicePositionFin: '9Z' } : l,
    );
    const deps = depsBase({
      cargarLecturasDispositivos: vi.fn().mockResolvedValue(lecturas),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(false);
    expect(informe.incidencias).toHaveLength(1);
    expect(informe.incidencias[0]).toMatchObject({
      factura: factura.numeroFactura,
      codigo: 'contador_sin_vecino',
    });
  });

  it('reporta sin bloquear la diferencia entre facturas_suministro.consumo y facturaelectrica.kwh_electricos', async () => {
    const deps = depsBase({
      cargarFacturaelectricaHistorica: vi
        .fn()
        .mockResolvedValue([
          electricaBase({ suministroConsumo: 430, kwhElectricos: 450 }),
        ]),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(true);
    expect(informe.bloqueantes).toBe(0);
    expect(informe.diferencias).toEqual([]);
    expect(informe.avisos).toContainEqual(
      expect.objectContaining({
        campo: 'consumo_factura_suministro',
        factura: factura.numeroFactura,
        historico: 430,
        calculado: 450,
      }),
    );
  });

  it('reporta sin bloquear la ausencia de facturaelectrica.kwh_electricos', async () => {
    const deps = depsBase({
      cargarFacturaelectricaHistorica: vi
        .fn()
        .mockResolvedValue([
          electricaBase({ suministroConsumo: 450, kwhElectricos: null }),
        ]),
    });

    const informe = await validarHistoricoFacturacion(parametros, deps);

    expect(informe.ok).toBe(true);
    expect(informe.bloqueantes).toBe(0);
    expect(informe.diferencias).toEqual([]);
    expect(informe.avisos).toContainEqual(
      expect.objectContaining({
        campo: 'consumo_factura_suministro',
        factura: factura.numeroFactura,
        historico: 450,
        calculado: null,
      }),
    );
  });
});
