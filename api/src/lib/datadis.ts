import { query } from '../db';
import { config } from '../config';
import { logger } from './logger';
import {
  ClienteDatadisDeps,
  ConsumoDatadis,
  getConsumption,
  getSupplies,
  login,
} from './datadisClient';

export interface LineaDatadis {
  cups: string;
  nombre: string;
  color: string;
}

export const LINEAS: LineaDatadis[] = [
  { cups: 'ES0022000001264285YP1P', nombre: 'Socorro', color: '#4A5F7A' },
  { cups: 'ES0022000001333429EZ1P', nombre: 'Garaje', color: '#5D7A4A' },
  { cups: 'ES0022000001333430ES1P', nombre: 'Alumbrado', color: '#C9A87C' },
  { cups: 'ES0022000001333432EV1P', nombre: 'Aerotermia', color: '#A6754B' },
];

const POR_CUPS = new Map(LINEAS.map((linea) => [linea.cups, linea]));

export const VENTANA_CONSULTA_MIN_MS = 60 * 60 * 60 * 1000;

export function lineaDe(cups: string): LineaDatadis {
  return (
    POR_CUPS.get(cups) ?? {
      cups,
      nombre: `CUPS ${cups.slice(-4)}`,
      color: '#8A7A66',
    }
  );
}

export interface FilaConsumo {
  cups: string;
  fecha: string;
  hora: number;
  consumptionKwh: number;
  obtainMethod: string;
  surplusEnergyKwh: number;
  generationEnergyKwh: number;
  selfConsumptionEnergyKwh: number;
}

export function normalizarFila(raw: ConsumoDatadis): FilaConsumo {
  const hora = parseInt(raw.time.slice(0, 2), 10);
  if (!Number.isInteger(hora) || hora < 1 || hora > 24) {
    throw new Error(`Hora de Datadis inválida: ${raw.time}`);
  }

  return {
    cups: raw.cups,
    fecha: raw.date.replace(/\//g, '-'),
    hora,
    consumptionKwh: raw.consumptionKWh,
    obtainMethod: raw.obtainMethod,
    surplusEnergyKwh: raw.surplusEnergyKWh,
    generationEnergyKwh: raw.generationEnergyKWh,
    selfConsumptionEnergyKwh: raw.selfConsumptionEnergyKWh,
  };
}

function mesMadrid(fecha: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(fecha);
  const año = partes.find((p) => p.type === 'year')!.value;
  const mes = partes.find((p) => p.type === 'month')!.value;
  return `${año}-${mes}`;
}

function sumarMeses(mes: string, delta: number): string {
  const [año, m] = mes.split('-').map(Number);
  const fecha = new Date(Date.UTC(año, m - 1 + delta, 1));
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, '0')}`;
}

function mesesEntre(desde: string, hasta: string): number {
  const [añoDesde, mesDesde] = desde.split('-').map(Number);
  const [añoHasta, mesHasta] = hasta.split('-').map(Number);
  return (añoHasta - añoDesde) * 12 + (mesHasta - mesDesde);
}

export function calcularVentana(args: {
  ahora: Date;
  maxFecha: string | null;
  desde?: string;
  maxMeses: number;
}): { desde: string; hasta: string } {
  const hasta = mesMadrid(args.ahora);
  let inicio = args.desde
    ? args.desde.replace('/', '-')
    : args.maxFecha
      ? args.maxFecha.slice(0, 7)
      : sumarMeses(hasta, -(args.maxMeses - 1));

  if (!args.desde) {
    const minimo = sumarMeses(hasta, -(args.maxMeses - 1));
    if (mesesEntre(inicio, hasta) > args.maxMeses - 1) inicio = minimo;
  }

  if (mesesEntre(inicio, hasta) < 0) {
    throw new Error(`Ventana de Datadis inválida: ${inicio} > ${hasta}`);
  }

  return {
    desde: inicio.replace('-', '/'),
    hasta: hasta.replace('-', '/'),
  };
}

export interface ResumenSincronizacion {
  cups: number;
  filas: number;
  desde: string;
  hasta: string;
  errores: Array<{ cups: string; mensaje: string }>;
}

export class ErrorSincronizacionDatadis extends Error {
  constructor(public readonly resumen: ResumenSincronizacion) {
    super(`Datadis: ${resumen.errores.length} CUPS con error`);
    this.name = 'ErrorSincronizacionDatadis';
  }
}

const esperar = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function upsertFilas(
  filas: FilaConsumo[],
  db: typeof query,
): Promise<void> {
  const columnas = 8;
  for (let i = 0; i < filas.length; i += 500) {
    const lote = filas.slice(i, i + 500);
    if (lote.length === 0) continue;

    const valores = lote
      .map((_, fila) => {
        const base = fila * columnas;
        return `(${Array.from({ length: columnas }, (_, c) => `$${base + c + 1}`).join(',')})`;
      })
      .join(',');

    const params = lote.flatMap((f) => [
      f.cups,
      f.fecha,
      f.hora,
      f.consumptionKwh,
      f.obtainMethod,
      f.surplusEnergyKwh,
      f.generationEnergyKwh,
      f.selfConsumptionEnergyKwh,
    ]);

    await db(
      `INSERT INTO consumos_electricos
         (cups, fecha, hora, consumption_kwh, obtain_method,
          surplus_energy_kwh, generation_energy_kwh, self_consumption_energy_kwh)
       VALUES ${valores}
       ON CONFLICT (cups, fecha, hora) DO UPDATE SET
         consumption_kwh = EXCLUDED.consumption_kwh,
         obtain_method = EXCLUDED.obtain_method,
         surplus_energy_kwh = EXCLUDED.surplus_energy_kwh,
         generation_energy_kwh = EXCLUDED.generation_energy_kwh,
         self_consumption_energy_kwh = EXCLUDED.self_consumption_energy_kwh,
         updated_at = NOW()`,
      params,
    );
  }
}

export async function sincronizarConsumoElectrico(opciones: {
  desde?: string;
  maxMeses?: number;
  ahora?: Date;
  fetchImpl?: typeof fetch;
  queryImpl?: typeof query;
  sleep?: (ms: number) => Promise<void>;
} = {}): Promise<ResumenSincronizacion> {
  const db = (opciones.queryImpl ?? query) as typeof query;
  const fetchImpl = opciones.fetchImpl ?? fetch;
  const ahora = opciones.ahora ?? new Date();
  const maxMeses = opciones.maxMeses ?? 12;
  const dormir = opciones.sleep ?? esperar;

  const { rows } = await db(
    "SELECT to_char(MAX(fecha), 'YYYY-MM-DD') AS max FROM consumos_electricos",
  );
  const maxFecha = (rows[0]?.max as string | undefined) ?? null;
  const { desde, hasta } = calcularVentana({
    ahora,
    maxFecha,
    desde: opciones.desde,
    maxMeses,
  });

  const { rows: control } = await db(
    'SELECT ultima_consulta_at FROM datadis_control WHERE id = 1',
  );
  const ultimaConsulta = control[0]?.ultima_consulta_at
    ? new Date(control[0].ultima_consulta_at as string | Date)
    : null;
  if (ultimaConsulta) {
    const transcurridoMs = ahora.getTime() - ultimaConsulta.getTime();
    if (transcurridoMs < VENTANA_CONSULTA_MIN_MS) {
      const horas = Math.floor(transcurridoMs / (60 * 60 * 1000));
      logger.info(
        { ultimaConsultaAt: ultimaConsulta.toISOString(), horas },
        `Sincronización de Datadis omitida: última consulta hace ${horas} h`,
      );
      return { cups: 0, filas: 0, desde, hasta, errores: [] };
    }
  }

  const deps: ClienteDatadisDeps = {
    baseUrl: config.datadisBaseUrl,
    user: config.datadisUser,
    password: config.datadisPassword,
    timeoutMs: config.datadisTimeoutMs,
    distributorCode: config.datadisDistributorCode,
    pointType: config.datadisPointType,
    fetchImpl,
    sleep: dormir,
  };

  logger.info({}, 'Datadis: iniciando login');
  const token = await login(deps);
  logger.info({}, 'Datadis: consultando suministros');
  const supplies = await getSupplies(token, deps);
  const presentes = new Set(supplies.map((s) => s.cups));
  for (const linea of LINEAS) {
    if (!presentes.has(linea.cups)) {
      logger.warn({ cups: linea.cups, nombre: linea.nombre }, 'CUPS del mapa ausente en Datadis');
    }
  }
  for (const supply of supplies) {
    if (!POR_CUPS.has(supply.cups)) {
      logger.warn(
        { cups: supply.cups, nombre: lineaDe(supply.cups).nombre },
        'CUPS desconocido en Datadis; se guarda con nombre de respaldo',
      );
    }
  }

  const resumen: ResumenSincronizacion = {
    cups: 0,
    filas: 0,
    desde,
    hasta,
    errores: [],
  };

  if (supplies.length > 0) {
    await db(
      `INSERT INTO datadis_control (id, ultima_consulta_at)
       VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET ultima_consulta_at = EXCLUDED.ultima_consulta_at`,
      [ahora.toISOString()],
    );
    logger.info(
      { ultimaConsultaAt: ahora.toISOString() },
      'Guard de Datadis actualizado',
    );
  }

  for (let i = 0; i < supplies.length; i++) {
    const supply = supplies[i];
    try {
      const filasRaw = await getConsumption(token, supply.cups, desde, hasta, {
        ...deps,
        distributorCode: supply.distributorCode || deps.distributorCode,
      });
      const filas = filasRaw.map(normalizarFila);
      await upsertFilas(filas, db);
      resumen.cups += 1;
      resumen.filas += filas.length;
    } catch (err) {
      resumen.errores.push({
        cups: supply.cups,
        mensaje: err instanceof Error ? err.message : String(err),
      });
    }

    if (i < supplies.length - 1) await dormir(500);
  }

  if (resumen.errores.length > 0) {
    throw new ErrorSincronizacionDatadis(resumen);
  }

  logger.info(
    { cups: resumen.cups, filas: resumen.filas, desde, hasta },
    'Sincronización de Datadis completada',
  );
  return resumen;
}
