import { describe, it, expect } from 'vitest';
import {
  calcularPeriodo,
  derivarFechasPeriodo,
  roundN,
  roundUp,
} from '../lib/facturacion/calculo';
import type {
  FacturaSuministroFacturable,
  LecturaDispositivo,
  ParametrosFacturacion,
  VecinoFacturacion,
  VentanaLecturas,
} from '../lib/facturacion/tipos';
import {
  calculosGeneralesN8n,
  calculosVecinosN8n,
  type ConsumoN8n,
} from './fixtures/calculoN8n';

const configBase: ParametrosFacturacion = {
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

const facturaBase: FacturaSuministroFacturable = {
  id: 'factura-1',
  numeroFactura: 'F-2026-001',
  importe: 100,
  periodoInicio: '2026-10-31',
  periodoFin: '2026-11-30',
};

const ventanaBase: VentanaLecturas = {
  inicio: new Date('2026-11-01T00:00:00.000Z'),
  fin: new Date('2026-12-01T00:00:00.000Z'),
};

const vecinoBase: VecinoFacturacion = {
  piso: '6D',
  nombre: 'Vecino Ejemplo',
  email: 'vecino@example.com',
  enviarEmail: true,
  coeficiente: '0.25',
};

function lectura(overrides: Partial<LecturaDispositivo> = {}): LecturaDispositivo {
  return {
    deviceIdentification: 'dev-1',
    devicePositionIni: '6D',
    devicePositionFin: '6D',
    lecturaInicio: new Date('2026-11-01T00:10:00.000Z'),
    lecturaFin: new Date('2026-11-30T23:50:00.000Z'),
    energyWhCalorInicial: 10_000_000,
    energyWhCalorFinal: 11_000_000,
    energyWhFrioInicial: 2_000_000,
    energyWhFrioFinal: 2_500_000,
    volumeM3AcsInicial: 100.1234,
    volumeM3AcsFinal: 130.5678,
    ...overrides,
  };
}

describe('derivarFechasPeriodo', () => {
  it('suma el desplazamiento en días de calendario', () => {
    expect(derivarFechasPeriodo('2026-10-31', '2026-11-30', 1)).toEqual({
      fechaInicio: '2026-11-01',
      fechaFin: '2026-12-01',
    });
  });

  it('cruza años y respeta años bisiestos con desplazamiento 0', () => {
    expect(derivarFechasPeriodo('2026-12-31', '2027-01-31', 1)).toEqual({
      fechaInicio: '2027-01-01',
      fechaFin: '2027-02-01',
    });
    expect(derivarFechasPeriodo('2028-02-28', '2028-03-31', 0)).toEqual({
      fechaInicio: '2028-02-28',
      fechaFin: '2028-03-31',
    });
  });
});

describe('aritmética n8n', () => {
  it('roundN redondea al más cercano y roundUp hacia arriba', () => {
    expect(roundN(1.001, 2)).toBe(1);
    expect(roundUp(1.001, 2)).toBe(1.01);
  });

  it('0.1 + 0.2 conserva los efectos de coma flotante de toFixed/Math.ceil', () => {
    const suma = 0.1 + 0.2;
    expect(suma).not.toBe(0.3);
    expect(roundN(suma, 2)).toBe(0.3);
    expect(roundUp(suma, 2)).toBe(0.31);
    expect(roundUp(suma, 0)).toBe(1);
  });
});

describe('calcularPeriodo: caso conocido', () => {
  it('calcula consumos, importes y totales con el orden exacto de n8n', () => {
    const res = calcularPeriodo(facturaBase, configBase, [lectura()], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const { periodo } = res;
    expect(periodo.fechaInicio).toBe('2026-11-01');
    expect(periodo.fechaFin).toBe('2026-12-01');
    expect(periodo.importeTotalFijo).toBe(30);
    expect(periodo.importeTotalVariable).toBe(70);
    expect(periodo.importeKwh).toBe(0.024008);
    expect(periodo.m3TotalAcs).toBe(30.444);
    expect(periodo.kwhTotalCalor).toBe(1000);
    expect(periodo.kwhTotalFrio).toBe(500);
    expect(periodo.kwhTotalAcs).toBe(1416);
    expect(periodo.kwhTotalViviendas).toBe(2916);

    expect(periodo.recibos).toHaveLength(1);
    const r = periodo.recibos[0];
    expect(r.piso).toBe('6D');
    expect(r.idFactura).toBe('F-2026-001-6D');
    expect(r.nombre).toBe('Vecino Ejemplo');
    expect(r.email).toBe('vecino@example.com');
    expect(r.enviarEmail).toBe(true);
    expect(r.coeficienteVivienda).toBe(0.25);
    expect(r.porcentajeCoeficienteVivienda).toBe(25);
    expect(r.deviceIdentifications).toEqual(['dev-1']);
    expect(r.devicePositionIni).toBe('6D');
    expect(r.devicePositionFin).toBe('6D');
    expect(r.lecturaInicio).toEqual(lectura().lecturaInicio);
    expect(r.lecturaFin).toEqual(lectura().lecturaFin);
    expect(r.kwhCalorInicial).toBe(10000);
    expect(r.kwhCalorFinal).toBe(11000);
    expect(r.kwhFrioInicial).toBe(2000);
    expect(r.kwhFrioFinal).toBe(2500);
    expect(r.m3AcsInicial).toBe(100.123);
    expect(r.m3AcsFinal).toBe(130.568);
    expect(r.kwhCalor).toBe(1000);
    expect(r.kwhFrio).toBe(500);
    expect(r.m3Acs).toBe(30.445);
    expect(r.kwhAcs).toBe(1416);
    expect(r.importeFijo).toBe(7.5);
    expect(r.importeVariableCalor).toBe(24.01);
    expect(r.importeVariableFrio).toBe(12.01);
    expect(r.importeVariableAcs).toBe(34);
    expect(r.importeAcs).toBe(60.89);
    expect(r.importeTotal).toBe(138.43);
  });

  it('el importe fijo usa redondeo normal, no roundUp', () => {
    const vecino = { ...vecinoBase, coeficiente: '0,1234' };
    const res = calcularPeriodo(facturaBase, configBase, [lectura()], [vecino], ventanaBase);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.periodo.recibos[0].coeficienteVivienda).toBe(0.1234);
    // 0.1234 * 30 = 3.702 -> redondeo normal 3.70 (roundUp daría 3.71)
    expect(res.periodo.recibos[0].importeFijo).toBe(3.7);
  });

  it('sin consumo total deja importeKwh a 0 y no reparte variable', () => {
    const sinConsumo = lectura({
      energyWhCalorFinal: 10_000_000,
      energyWhFrioFinal: 2_000_000,
      volumeM3AcsFinal: 100.1234,
    });
    const res = calcularPeriodo(facturaBase, configBase, [sinConsumo], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.periodo.kwhTotalViviendas).toBe(0);
    expect(res.periodo.importeKwh).toBe(0);
    expect(res.periodo.recibos[0].importeFijo).toBe(7.5);
    expect(res.periodo.recibos[0].importeVariableCalor).toBe(0);
    expect(res.periodo.recibos[0].importeVariableFrio).toBe(0);
    expect(res.periodo.recibos[0].importeVariableAcs).toBe(0);
    expect(res.periodo.recibos[0].importeAcs).toBe(0);
    expect(res.periodo.recibos[0].importeTotal).toBe(7.5);
  });
});

describe('calcularPeriodo: diferencial contra n8n', () => {
  function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('coincide campo por campo en 800 casos aleatorios con semilla fija', () => {
    const rnd = mulberry32(20261216);
    const int = (min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min;
    const dec = (min: number, max: number, decimals: number) => {
      const f = 10 ** decimals;
      return (Math.floor(rnd() * (max - min + 1) * f) + min * f) / f;
    };
    const porcentajes: Array<[number, number]> = [
      [0.3, 0.7],
      [0.4, 0.6],
      [0.25, 0.75],
      [0.5, 0.5],
      [0.33, 0.67],
      [0.1, 0.9],
      [0, 1],
      [0.15, 0.85],
    ];
    const kwhM3Opciones = [0.5, 12.345, 46.5, 46.8, 80];
    const impM3Opciones = [0, 1.5, 2, 2.25, 3.1];

    for (let caso = 0; caso < 800; caso++) {
      const [porcentajeFijo, porcentajeVariable] = porcentajes[int(0, porcentajes.length - 1)];
      const config: ParametrosFacturacion = {
        ...configBase,
        porcentajeFijo,
        porcentajeVariable,
        kwhM3Acs: kwhM3Opciones[int(0, kwhM3Opciones.length - 1)],
        importeM3Acs: impM3Opciones[int(0, impM3Opciones.length - 1)],
      };
      const importe = dec(0, 500, 2);
      const factura: FacturaSuministroFacturable = {
        ...facturaBase,
        id: `f-${caso}`,
        numeroFactura: `N-${caso}`,
        importe,
      };
      const numPisos = int(1, 6);
      const lecturas: LecturaDispositivo[] = [];
      const vecinos: VecinoFacturacion[] = [];
      const consumos: ConsumoN8n[] = [];

      for (let i = 0; i < numPisos; i++) {
        const piso = `${i + 1}A`;
        const coeficiente = rnd() < 0.15 ? 0 : dec(0, 1, 6);
        const vecino: VecinoFacturacion = {
          piso,
          nombre: rnd() < 0.2 ? null : `Vecino ${i}`,
          email: rnd() < 0.2 ? null : `v${i}@example.com`,
          enviarEmail: rnd() < 0.5,
          coeficiente: rnd() < 0.2 ? String(coeficiente) : coeficiente,
        };
        vecinos.push(vecino);

        const cero = rnd() < 0.12;
        const calorIni = cero ? 0 : int(0, 5_000_000);
        const calorFin = cero ? calorIni : calorIni + int(0, 2_000_000);
        const frioIni = cero ? 0 : int(0, 2_000_000);
        const frioFin = cero ? frioIni : frioIni + int(0, 1_000_000);
        const m3Ini = cero ? 0 : dec(0, 5000, 4);
        const m3Fin = cero ? m3Ini : m3Ini + dec(0, 200, 4);

        // Wh con desvío < 0.5 kWh para comprobar ROUND(wh / 1000)
        lecturas.push({
          deviceIdentification: `dev-${piso}`,
          devicePositionIni: piso,
          devicePositionFin: piso,
          lecturaInicio: new Date(ventanaBase.inicio.getTime() + int(0, 10) * 60_000),
          lecturaFin: new Date(ventanaBase.fin.getTime() - int(0, 10) * 60_000),
          energyWhCalorInicial: calorIni * 1000 + int(0, 499),
          energyWhCalorFinal: calorFin * 1000 + int(0, 499),
          energyWhFrioInicial: frioIni * 1000 + int(0, 499),
          energyWhFrioFinal: frioFin * 1000 + int(0, 499),
          volumeM3AcsInicial: m3Ini,
          volumeM3AcsFinal: m3Fin,
        });

        consumos.push({
          piso,
          nombre: vecino.nombre,
          email: vecino.email,
          enviar_email: vecino.enviarEmail,
          coeficiente: vecino.coeficiente,
          device_identification: `dev-${piso}`,
          device_position_ini: piso,
          device_position_fin: piso,
          kwh_vivienda_calor_inicial: calorIni,
          kwh_vivienda_calor_final: calorFin,
          kwh_vivienda_frio_inicial: frioIni,
          kwh_vivienda_frio_final: frioFin,
          m3_vivienda_acs_inicial: m3Ini,
          m3_vivienda_acs_final: m3Fin,
        });
      }

      const res = calcularPeriodo(factura, config, lecturas, vecinos, ventanaBase);
      expect(res.ok, `caso ${caso}`).toBe(true);
      if (!res.ok) continue;

      const general = calculosGeneralesN8n(
        { id: factura.numeroFactura, amount: factura.importe },
        {
          porcentaje_fijo: config.porcentajeFijo,
          porcentaje_variable: config.porcentajeVariable,
          kwh_m3_calentar_acs: config.kwhM3Acs,
          importe_m3_acs: config.importeM3Acs,
        },
        consumos,
      );
      const esperados = calculosVecinosN8n(
        general,
        {
          porcentaje_fijo: config.porcentajeFijo,
          porcentaje_variable: config.porcentajeVariable,
          kwh_m3_calentar_acs: config.kwhM3Acs,
          importe_m3_acs: config.importeM3Acs,
        },
        consumos,
      );

      const p = res.periodo;
      const ref0 = esperados[0];
      expect(p.importeTotalFijo, `caso ${caso} fijo`).toBe(ref0.importe_total_fijo);
      expect(p.importeTotalVariable, `caso ${caso} variable`).toBe(ref0.importe_total_variable);
      expect(p.importeKwh, `caso ${caso} importeKwh`).toBe(ref0.importe_kwh);
      expect(p.m3TotalAcs, `caso ${caso} m3Total`).toBe(general.m3_total_acs);
      expect(p.kwhTotalCalor, `caso ${caso} calorTotal`).toBe(general.kwh_total_calor);
      expect(p.kwhTotalFrio, `caso ${caso} frioTotal`).toBe(general.kwh_total_frio);
      expect(p.kwhTotalAcs, `caso ${caso} acsTotal`).toBe(general.kwh_total_acs);
      expect(p.kwhTotalViviendas, `caso ${caso} viviendasTotal`).toBe(general.kwh_total_viviendas);
      expect(p.recibos).toHaveLength(esperados.length);

      for (let i = 0; i < esperados.length; i++) {
        const r = p.recibos[i];
        const e = esperados[i];
        const ctx = `caso ${caso} piso ${e.piso}`;
        expect(r.piso, ctx).toBe(e.piso);
        expect(r.idFactura, ctx).toBe(e.id_factura);
        expect(r.nombre, ctx).toBe(e.nombre);
        expect(r.email, ctx).toBe(e.email);
        expect(r.enviarEmail, ctx).toBe(e.enviar_email);
        expect(r.coeficienteVivienda, `${ctx} coef`).toBe(e.coeficiente_vivienda);
        expect(r.porcentajeCoeficienteVivienda, `${ctx} pct`).toBe(e.porcentaje_coeficiente_vivienda);
        expect(r.m3AcsInicial, `${ctx} m3ini`).toBe(e.m3_vivienda_acs_inicial);
        expect(r.m3AcsFinal, `${ctx} m3fin`).toBe(e.m3_vivienda_acs_final);
        expect(r.kwhCalorInicial, `${ctx} calini`).toBe(e.kwh_vivienda_calor_inicial);
        expect(r.kwhCalorFinal, `${ctx} calfin`).toBe(e.kwh_vivienda_calor_final);
        expect(r.kwhFrioInicial, `${ctx} frioini`).toBe(e.kwh_vivienda_frio_inicial);
        expect(r.kwhFrioFinal, `${ctx} friofin`).toBe(e.kwh_vivienda_frio_final);
        expect(r.m3Acs, `${ctx} m3`).toBe(e.m3_vivienda_acs);
        expect(r.kwhCalor, `${ctx} calor`).toBe(e.kwh_vivienda_calor);
        expect(r.kwhFrio, `${ctx} frio`).toBe(e.kwh_vivienda_frio);
        expect(r.kwhAcs, `${ctx} kwhAcs`).toBe(e.kwh_vivienda_acs);
        expect(r.importeFijo, `${ctx} impFijo`).toBe(e.importe_vivienda_fijo);
        expect(r.importeVariableCalor, `${ctx} varCalor`).toBe(e.importe_vivienda_variable_calor);
        expect(r.importeVariableFrio, `${ctx} varFrio`).toBe(e.importe_vivienda_variable_frio);
        expect(r.importeVariableAcs, `${ctx} varAcs`).toBe(e.importe_vivienda_variable_acs);
        expect(r.importeAcs, `${ctx} impAcs`).toBe(e.importe_vivienda_acs);
        expect(r.importeTotal, `${ctx} total`).toBe(e.importe_vivienda_total);
      }
    }
  });
});

describe('calcularPeriodo: validaciones e incidencias', () => {
  it('suma dos contadores del mismo piso si la cobertura es completa', () => {
    const viejo = lectura({
      deviceIdentification: 'dev-viejo',
      lecturaInicio: new Date('2026-11-01T00:05:00.000Z'),
      lecturaFin: new Date('2026-11-15T12:00:00.000Z'),
      energyWhCalorInicial: 1_000_000,
      energyWhCalorFinal: 1_150_000,
      energyWhFrioInicial: 0,
      energyWhFrioFinal: 10_000,
      volumeM3AcsInicial: 10,
      volumeM3AcsFinal: 12,
    });
    const nuevo = lectura({
      deviceIdentification: 'dev-nuevo',
      lecturaInicio: new Date('2026-11-15T12:05:00.000Z'),
      lecturaFin: new Date('2026-11-30T23:55:00.000Z'),
      energyWhCalorInicial: 0,
      energyWhCalorFinal: 20_000,
      energyWhFrioInicial: 0,
      energyWhFrioFinal: 5_000,
      volumeM3AcsInicial: 0,
      volumeM3AcsFinal: 4,
    });
    const res = calcularPeriodo(facturaBase, configBase, [nuevo, viejo], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.periodo.recibos).toHaveLength(1);
    const r = res.periodo.recibos[0];
    expect(r.deviceIdentifications).toEqual(['dev-nuevo', 'dev-viejo']);
    expect(r.kwhCalor).toBe(170);
    expect(r.kwhFrio).toBe(15);
    expect(r.m3Acs).toBe(6);
    expect(r.lecturaInicio).toEqual(viejo.lecturaInicio);
    expect(r.lecturaFin).toEqual(nuevo.lecturaFin);
    expect(res.periodo.kwhTotalCalor).toBe(170);
  });

  it('sin lecturas produce lecturas_incompletas con detalle explícito', () => {
    const res = calcularPeriodo(facturaBase, configBase, [], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.incidencia).toEqual({
      codigo: 'lecturas_incompletas',
      detalle: 'Sin lecturas para el periodo',
    });
  });

  it('contador con una sola marca produce lecturas_incompletas', () => {
    const unaMarca = lectura({
      lecturaFin: new Date('2026-11-01T00:10:00.000Z'),
    });
    const res = calcularPeriodo(facturaBase, configBase, [unaMarca], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.incidencia.codigo).toBe('lecturas_incompletas');
    expect(res.incidencia.detalle).toContain('dev-1');
  });

  it('primera lectura del piso posterior a inicio + margen produce lecturas_desfasadas', () => {
    const tarde = lectura({
      lecturaInicio: new Date('2026-11-01T12:00:01.000Z'),
    });
    const res = calcularPeriodo(facturaBase, configBase, [tarde], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.incidencia.codigo).toBe('lecturas_desfasadas');
    expect(res.incidencia.detalle).toContain('6D');
  });

  it('última lectura del piso anterior a fin - margen produce lecturas_desfasadas', () => {
    const pronto = lectura({
      lecturaFin: new Date('2026-11-30T11:59:59.000Z'),
    });
    const res = calcularPeriodo(facturaBase, configBase, [pronto], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.incidencia.codigo).toBe('lecturas_desfasadas');
  });

  it('acepta exactamente el margen máximo (no produce incidencia)', () => {
    const limite = lectura({
      lecturaInicio: new Date('2026-11-01T12:00:00.000Z'),
      lecturaFin: new Date('2026-11-30T12:00:00.000Z'),
    });
    const res = calcularPeriodo(facturaBase, configBase, [limite], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(true);
  });

  it('device_position nulo produce contador_sin_vecino', () => {
    const sinPosicion = lectura({
      devicePositionIni: null,
      devicePositionFin: null,
    });
    const res = calcularPeriodo(facturaBase, configBase, [sinPosicion], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.incidencia.codigo).toBe('contador_sin_vecino');
  });

  it('posición sin vecino correspondiente produce contador_sin_vecino', () => {
    const sinVecino = lectura({
      devicePositionIni: '9Z',
      devicePositionFin: '9Z',
    });
    const res = calcularPeriodo(facturaBase, configBase, [sinVecino], [vecinoBase], ventanaBase);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.incidencia.codigo).toBe('contador_sin_vecino');
    expect(res.incidencia.detalle).toContain('9Z');
  });

  it('devicePositionIni distinto de devicePositionFin produce contador_cambio_piso', () => {
    const cambio = lectura({
      devicePositionIni: '6D',
      devicePositionFin: '7A',
    });
    const vecinos = [vecinoBase, { ...vecinoBase, piso: '7A' }];
    const res = calcularPeriodo(facturaBase, configBase, [cambio], vecinos, ventanaBase);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.incidencia.codigo).toBe('contador_cambio_piso');
    expect(res.incidencia.detalle).toContain('6D');
    expect(res.incidencia.detalle).toContain('7A');
  });
});

describe('calcularPeriodo: ventanas con cambio de hora de Madrid', () => {
  it('acepta la ventana UTC de marzo (invierno→verano) con marcas próximas', () => {
    const ventanaMarzo: VentanaLecturas = {
      inicio: new Date('2026-02-28T23:00:00.000Z'), // 2026-03-01 00:00 CET
      fin: new Date('2026-03-31T22:00:00.000Z'), // 2026-04-01 00:00 CEST
    };
    const l = lectura({
      lecturaInicio: new Date('2026-02-28T23:30:00.000Z'),
      lecturaFin: new Date('2026-03-31T21:30:00.000Z'),
    });
    const res = calcularPeriodo(
      { ...facturaBase, periodoInicio: '2026-02-28', periodoFin: '2026-03-31' },
      configBase,
      [l],
      [vecinoBase],
      ventanaMarzo,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.periodo.fechaInicio).toBe('2026-03-01');
      expect(res.periodo.fechaFin).toBe('2026-04-01');
    }
  });

  it('acepta la ventana UTC de octubre (verano→invierno) y rechaza marcas desfasadas', () => {
    const ventanaOctubre: VentanaLecturas = {
      inicio: new Date('2026-09-30T22:00:00.000Z'), // 2026-10-01 00:00 CEST
      fin: new Date('2026-10-31T23:00:00.000Z'), // 2026-11-01 00:00 CET
    };
    const facturaOct = {
      ...facturaBase,
      periodoInicio: '2026-09-30',
      periodoFin: '2026-10-31',
    };
    const l = lectura({
      lecturaInicio: new Date('2026-09-30T22:20:00.000Z'),
      lecturaFin: new Date('2026-10-31T22:40:00.000Z'),
    });
    expect(calcularPeriodo(facturaOct, configBase, [l], [vecinoBase], ventanaOctubre).ok).toBe(true);

    const desfasada = lectura({
      lecturaInicio: new Date('2026-10-01T10:00:01.000Z'),
      lecturaFin: new Date('2026-10-31T22:40:00.000Z'),
    });
    const res = calcularPeriodo(facturaOct, configBase, [desfasada], [vecinoBase], ventanaOctubre);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.incidencia.codigo).toBe('lecturas_desfasadas');
  });
});
