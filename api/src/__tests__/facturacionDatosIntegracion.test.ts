// Test de integración de solo lectura sobre datos sintéticos.
// Se ejecuta únicamente si existe FACTURACION_TEST_DATABASE_URL (p. ej. el
// Postgres del compose e2e). Inserta fixtures con prefijo TESTFACTT4_ y los
// elimina al terminar; no debe apuntarse a una base con datos reales.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

vi.hoisted(() => {
  if (process.env.FACTURACION_TEST_DATABASE_URL) {
    process.env.DATABASE_URL = process.env.FACTURACION_TEST_DATABASE_URL;
  }
});

import { pool } from '../db';
import { calcularPeriodo } from '../lib/facturacion/calculo';
import {
  cargarLecturasDispositivos,
  ventanaLecturasMadrid,
} from '../lib/facturacion/repositorio';
import type {
  LecturaDispositivo,
  ParametrosFacturacion,
  VecinoFacturacion,
} from '../lib/facturacion/tipos';

const TEST_DATABASE_URL = process.env.FACTURACION_TEST_DATABASE_URL;
const describeIntegracion = TEST_DATABASE_URL ? describe : describe.skip;

const PREFIJO = 'TESTFACTT4_';
const id = (sufijo: string): string => `${PREFIJO}${sufijo}`;

interface FixtureLectura {
  serial: number;
  device: string;
  created: string;
  position: string | null;
  calor: number;
  frio: number;
  acs: number;
}

const SERIAL: Record<string, number> = {
  MAR: 990000000001,
  LIMITE: 990000000002,
  OCT: 990000000003,
  RETIRADO: 990000000004,
  UNA: 990000000005,
  CAMBIO_1: 990000000006,
  CAMBIO_2: 990000000007,
  POSICION: 990000000008,
  FUTURO: 990000000009,
};

const FIXTURES: FixtureLectura[] = [
  // Marzo: ventana [2026-02-28T23:00Z, 2026-03-31T22:00Z].
  // Lectura previa al inicio (excluida) y lecturas dentro cruzando el cambio
  // de hora del 29 de marzo.
  {
    serial: SERIAL.MAR,
    device: id('MAR'),
    created: '2026-02-28T22:59:00.000Z',
    position: 'T4-MAR',
    calor: 999,
    frio: 99,
    acs: 9.9,
  },
  {
    serial: SERIAL.MAR,
    device: id('MAR'),
    created: '2026-02-28T23:05:00.000Z',
    position: 'T4-MAR',
    calor: 1000,
    frio: 500,
    acs: 10.5,
  },
  {
    serial: SERIAL.MAR,
    device: id('MAR'),
    created: '2026-03-29T01:30:00.000Z',
    position: 'T4-MAR',
    calor: 1500,
    frio: 600,
    acs: 11.0,
  },
  {
    serial: SERIAL.MAR,
    device: id('MAR'),
    created: '2026-03-31T21:55:00.000Z',
    position: 'T4-MAR',
    calor: 2000,
    frio: 700,
    acs: 11.5,
  },
  // Lecturas exactamente en los límites cerrados [inicio, fin].
  {
    serial: SERIAL.LIMITE,
    device: id('LIMITE'),
    created: '2026-02-28T23:00:00.000Z',
    position: 'T4-LIMITE',
    calor: 300,
    frio: 30,
    acs: 3.0,
  },
  {
    serial: SERIAL.LIMITE,
    device: id('LIMITE'),
    created: '2026-03-31T22:00:00.000Z',
    position: 'T4-LIMITE',
    calor: 400,
    frio: 40,
    acs: 4.0,
  },
  // Octubre: ventana [2026-09-30T22:00Z, 2026-10-31T23:00Z], cruzando el
  // cambio de hora del 25 de octubre.
  {
    serial: SERIAL.OCT,
    device: id('OCT'),
    created: '2026-10-24T22:30:00.000Z',
    position: 'T4-OCT',
    calor: 500,
    frio: 50,
    acs: 5.0,
  },
  {
    serial: SERIAL.OCT,
    device: id('OCT'),
    created: '2026-10-25T01:30:00.000Z',
    position: 'T4-OCT',
    calor: 700,
    frio: 70,
    acs: 7.0,
  },
  {
    serial: SERIAL.OCT,
    device: id('OCT'),
    created: '2026-10-26T23:30:00.000Z',
    position: 'T4-OCT',
    calor: 900,
    frio: 90,
    acs: 9.0,
  },
  // Contador retirado antes de los periodos: no debe aparecer.
  {
    serial: SERIAL.RETIRADO,
    device: id('RETIRADO'),
    created: '2026-01-15T12:00:00.000Z',
    position: 'T4-RETIRADO',
    calor: 10,
    frio: 5,
    acs: 1.0,
  },
  // Contador con una sola lectura dentro de marzo.
  {
    serial: SERIAL.UNA,
    device: id('UNA'),
    created: '2026-03-10T10:00:00.000Z',
    position: 'T4-UNA',
    calor: 100,
    frio: 200,
    acs: 1.25,
  },
  // Cambio de contador dentro de marzo: dos device_identification en el mismo
  // piso (misma device_position).
  {
    serial: SERIAL.CAMBIO_1,
    device: id('CAMBIO_1'),
    created: '2026-03-01T00:30:00.000Z',
    position: 'T4-CAMBIO',
    calor: 100,
    frio: 10,
    acs: 1.0,
  },
  {
    serial: SERIAL.CAMBIO_1,
    device: id('CAMBIO_1'),
    created: '2026-03-15T12:00:00.000Z',
    position: 'T4-CAMBIO',
    calor: 200,
    frio: 20,
    acs: 2.0,
  },
  {
    serial: SERIAL.CAMBIO_2,
    device: id('CAMBIO_2'),
    created: '2026-03-16T12:00:00.000Z',
    position: 'T4-CAMBIO',
    calor: 300,
    frio: 30,
    acs: 3.0,
  },
  {
    serial: SERIAL.CAMBIO_2,
    device: id('CAMBIO_2'),
    created: '2026-03-31T21:00:00.000Z',
    position: 'T4-CAMBIO',
    calor: 450,
    frio: 45,
    acs: 4.5,
  },
  // Contador que cambia de device_position dentro de marzo.
  {
    serial: SERIAL.POSICION,
    device: id('POSICION'),
    created: '2026-03-02T10:00:00.000Z',
    position: 'T4-PISO-A',
    calor: 100,
    frio: 10,
    acs: 1.0,
  },
  {
    serial: SERIAL.POSICION,
    device: id('POSICION'),
    created: '2026-03-20T10:00:00.000Z',
    position: 'T4-PISO-B',
    calor: 150,
    frio: 12,
    acs: 2.0,
  },
  // Lectura posterior a los periodos: tampoco debe aparecer.
  {
    serial: SERIAL.FUTURO,
    device: id('FUTURO'),
    created: '2026-05-01T12:00:00.000Z',
    position: 'T4-FUTURO',
    calor: 777,
    frio: 77,
    acs: 7.7,
  },
];

async function limpiarFixtures(): Promise<void> {
  await pool.query('DELETE FROM contadores WHERE device_identification LIKE $1', [
    `${PREFIJO}%`,
  ]);
}

async function insertarFixtures(): Promise<void> {
  for (const f of FIXTURES) {
    await pool.query(
      `INSERT INTO contadores (
         serial_number, device_identification, created, device_position,
         energy_wh_inst_value_0_0_0,
         energy_manufacturer_specific_02_wh_inst_value_0_0_0,
         volume_m3_inst_value_0_1_0
       ) VALUES ($1::bigint, $2, $3::timestamptz, $4, $5::bigint, $6::bigint, $7::real)`,
      [f.serial, f.device, f.created, f.position, f.calor, f.frio, f.acs],
    );
  }
}

function porId(lecturas: LecturaDispositivo[]): Map<string, LecturaDispositivo> {
  return new Map(lecturas.map((l) => [l.deviceIdentification, l]));
}

function soloFixtures(lecturas: LecturaDispositivo[]): LecturaDispositivo[] {
  return lecturas.filter((l) => l.deviceIdentification.startsWith(PREFIJO));
}

describeIntegracion('facturación: integración con Postgres real', () => {
  beforeAll(async () => {
    await limpiarFixtures();
    await insertarFixtures();
  });

  afterAll(async () => {
    try {
      await limpiarFixtures();
    } finally {
      await pool.end();
    }
  });

  it('ventanaLecturasMadrid aplica Europe/Madrid en invierno, marzo y octubre', async () => {
    const noviembre = await ventanaLecturasMadrid('2026-11-01', '2026-12-01');
    expect(noviembre.inicio.toISOString()).toBe('2026-10-31T23:00:00.000Z');
    expect(noviembre.fin.toISOString()).toBe('2026-11-30T23:00:00.000Z');

    // Marzo: empieza en CET (UTC+1) y termina en CEST (UTC+2) tras el cambio
    // de hora del 29 de marzo.
    const marzo = await ventanaLecturasMadrid('2026-03-01', '2026-04-01');
    expect(marzo.inicio.toISOString()).toBe('2026-02-28T23:00:00.000Z');
    expect(marzo.fin.toISOString()).toBe('2026-03-31T22:00:00.000Z');

    // Octubre: empieza en CEST (UTC+2) y termina en CET (UTC+1) tras el cambio
    // de hora del 25 de octubre.
    const octubre = await ventanaLecturasMadrid('2026-10-01', '2026-11-01');
    expect(octubre.inicio.toISOString()).toBe('2026-09-30T22:00:00.000Z');
    expect(octubre.fin.toISOString()).toBe('2026-10-31T23:00:00.000Z');
  });

  it('cargarLecturasDispositivos devuelve primera y última lectura dentro de la ventana de marzo', async () => {
    const ventana = await ventanaLecturasMadrid('2026-03-01', '2026-04-01');
    const lecturas = await cargarLecturasDispositivos(ventana.inicio, ventana.fin);
    for (const lectura of lecturas) {
      expect(lectura.lecturaInicio.getTime()).toBeGreaterThanOrEqual(
        ventana.inicio.getTime(),
      );
      expect(lectura.lecturaFin.getTime()).toBeLessThanOrEqual(ventana.fin.getTime());
      expect(lectura.lecturaInicio.getTime()).toBeLessThanOrEqual(
        lectura.lecturaFin.getTime(),
      );
    }
    const mapa = porId(soloFixtures(lecturas));

    expect([...mapa.keys()].sort()).toEqual(
      [
        id('MAR'),
        id('LIMITE'),
        id('UNA'),
        id('CAMBIO_1'),
        id('CAMBIO_2'),
        id('POSICION'),
      ].sort(),
    );
    expect(porId(lecturas).has(id('RETIRADO'))).toBe(false);
    expect(porId(lecturas).has(id('FUTURO'))).toBe(false);

    const mar = mapa.get(id('MAR'));
    expect(mar).toBeDefined();
    expect(mar!.devicePositionIni).toBe('T4-MAR');
    expect(mar!.devicePositionFin).toBe('T4-MAR');
    expect(mar!.lecturaInicio.toISOString()).toBe('2026-02-28T23:05:00.000Z');
    expect(mar!.lecturaFin.toISOString()).toBe('2026-03-31T21:55:00.000Z');
    expect(mar!.energyWhCalorInicial).toBe(1000);
    expect(mar!.energyWhCalorFinal).toBe(2000);
    expect(mar!.energyWhFrioInicial).toBe(500);
    expect(mar!.energyWhFrioFinal).toBe(700);
    expect(mar!.volumeM3AcsInicial).toBeCloseTo(10.5, 5);
    expect(mar!.volumeM3AcsFinal).toBeCloseTo(11.5, 5);

    const limite = mapa.get(id('LIMITE'));
    expect(limite).toBeDefined();
    expect(limite!.lecturaInicio.toISOString()).toBe('2026-02-28T23:00:00.000Z');
    expect(limite!.lecturaFin.toISOString()).toBe('2026-03-31T22:00:00.000Z');

    const una = mapa.get(id('UNA'));
    expect(una).toBeDefined();
    expect(una!.lecturaInicio.toISOString()).toBe('2026-03-10T10:00:00.000Z');
    expect(una!.lecturaFin.toISOString()).toBe('2026-03-10T10:00:00.000Z');
    expect(una!.energyWhCalorInicial).toBe(100);
    expect(una!.energyWhCalorFinal).toBe(100);
    expect(una!.energyWhFrioInicial).toBe(200);
    expect(una!.energyWhFrioFinal).toBe(200);
    expect(una!.volumeM3AcsInicial).toBeCloseTo(1.25, 5);
    expect(una!.volumeM3AcsFinal).toBeCloseTo(1.25, 5);

    const cambio1 = mapa.get(id('CAMBIO_1'));
    const cambio2 = mapa.get(id('CAMBIO_2'));
    expect(cambio1).toBeDefined();
    expect(cambio2).toBeDefined();
    expect(cambio1!.devicePositionIni).toBe('T4-CAMBIO');
    expect(cambio1!.devicePositionFin).toBe('T4-CAMBIO');
    expect(cambio2!.devicePositionIni).toBe('T4-CAMBIO');
    expect(cambio2!.devicePositionFin).toBe('T4-CAMBIO');
    expect(cambio1!.lecturaFin.toISOString()).toBe('2026-03-15T12:00:00.000Z');
    expect(cambio2!.lecturaInicio.toISOString()).toBe('2026-03-16T12:00:00.000Z');
  });

  it('cargarLecturasDispositivos cruza el cambio de hora de octubre', async () => {
    const ventana = await ventanaLecturasMadrid('2026-10-01', '2026-11-01');
    const lecturas = await cargarLecturasDispositivos(ventana.inicio, ventana.fin);
    const mapa = porId(soloFixtures(lecturas));

    expect([...mapa.keys()]).toEqual([id('OCT')]);
    expect(porId(lecturas).has(id('RETIRADO'))).toBe(false);
    expect(porId(lecturas).has(id('FUTURO'))).toBe(false);
    const oct = mapa.get(id('OCT'))!;
    expect(oct.devicePositionIni).toBe('T4-OCT');
    expect(oct.devicePositionFin).toBe('T4-OCT');
    expect(oct.lecturaInicio.toISOString()).toBe('2026-10-24T22:30:00.000Z');
    expect(oct.lecturaFin.toISOString()).toBe('2026-10-26T23:30:00.000Z');
    expect(oct.energyWhCalorInicial).toBe(500);
    expect(oct.energyWhCalorFinal).toBe(900);
    expect(oct.energyWhFrioInicial).toBe(50);
    expect(oct.energyWhFrioFinal).toBe(90);
    expect(oct.volumeM3AcsInicial).toBeCloseTo(5.0, 5);
    expect(oct.volumeM3AcsFinal).toBeCloseTo(9.0, 5);
  });

  it('devuelve devicePositionIni/devicePositionFin distintos si el contador cambia de posición y el cálculo marca contador_cambio_piso', async () => {
    const ventana = await ventanaLecturasMadrid('2026-03-01', '2026-04-01');
    const lecturas = await cargarLecturasDispositivos(ventana.inicio, ventana.fin);
    const posicion = porId(lecturas).get(id('POSICION'));

    expect(posicion).toBeDefined();
    expect(posicion!.devicePositionIni).toBe('T4-PISO-A');
    expect(posicion!.devicePositionFin).toBe('T4-PISO-B');
    expect(posicion!.devicePositionIni).not.toBe(posicion!.devicePositionFin);

    const parametros: ParametrosFacturacion = {
      lineaSuministroId: 1,
      porcentajeFijo: 0.3,
      porcentajeVariable: 0.7,
      kwhM3Acs: 46.5,
      importeM3Acs: 2,
      desplazamientoDiasPeriodo: 1,
      maxDesfaseLecturaMinutos: 720,
      maxIntentosEmail: 0,
      envioEmailActivo: false,
    };
    const vecinos: VecinoFacturacion[] = [
      {
        piso: 'T4-PISO-A',
        nombre: 'Vecino Sintético A',
        email: 'sintetico-a@example.test',
        enviarEmail: false,
        coeficiente: '0.5',
      },
      {
        piso: 'T4-PISO-B',
        nombre: 'Vecino Sintético B',
        email: 'sintetico-b@example.test',
        enviarEmail: false,
        coeficiente: '0.5',
      },
    ];
    const resultado = calcularPeriodo(
      {
        id: 'TESTFACTT4-FACTURA',
        numeroFactura: 'TESTFACTT4-NUM',
        importe: 100,
        periodoInicio: '2026-03-01',
        periodoFin: '2026-04-01',
      },
      parametros,
      [posicion!],
      vecinos,
      ventana,
    );

    expect(resultado.ok).toBe(false);
    if (!resultado.ok) {
      expect(resultado.incidencia.codigo).toBe('contador_cambio_piso');
      expect(resultado.incidencia.detalle).toContain(id('POSICION'));
    }
  });
});
