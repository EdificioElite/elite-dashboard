import { Router, Request, Response } from 'express';
import { query } from '../db';
import { authMiddleware } from '../middleware/auth';
import { logger } from '../lib/logger';
import { LINEAS, LineaDatadis, lineaDe } from '../lib/datadis';

const router = Router();

const RANGOS = { '30d': 30, '90d': 90, '365d': 365 } as const;
type Rango = keyof typeof RANGOS;

function restarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

function restarMeses(fecha: string, meses: number): string {
  const [año, mes] = fecha.split('-').map(Number);
  const d = new Date(Date.UTC(año, mes - 1 - meses, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function generarDias(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  const d = new Date(`${desde}T00:00:00Z`);
  const fin = new Date(`${hasta}T00:00:00Z`);
  while (d <= fin) {
    dias.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return dias;
}

function generarHoras(desde: string, hasta: string): string[] {
  const horas: string[] = [];
  const d = new Date(`${desde}T00:00:00Z`);
  const fin = new Date(`${hasta}T00:00:00Z`);
  while (d <= fin) {
    const fecha = d.toISOString().slice(0, 10);
    for (let hora = 1; hora <= 24; hora++) {
      horas.push(`${fecha}T${String(hora).padStart(2, '0')}:00`);
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return horas;
}

function generarMeses(desde: string, hasta: string): string[] {
  const meses: string[] = [];
  let [año, mes] = desde.slice(0, 7).split('-').map(Number);
  const [añoFin, mesFin] = hasta.slice(0, 7).split('-').map(Number);
  while (año < añoFin || (año === añoFin && mes <= mesFin)) {
    meses.push(`${año}-${String(mes).padStart(2, '0')}`);
    mes += 1;
    if (mes > 12) {
      mes = 1;
      año += 1;
    }
  }
  return meses;
}

function lineasConDatos(cupsConDatos: Set<string>): LineaDatadis[] {
  const conocidos = new Set(LINEAS.map((l) => l.cups));
  const extras = [...cupsConDatos]
    .filter((cups) => !conocidos.has(cups))
    .sort()
    .map(lineaDe);
  return [...LINEAS, ...extras];
}

function esFechaValida(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const d = new Date(`${fecha}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === fecha;
}

function diasEntre(desde: string, hasta: string): number {
  const inicio = new Date(`${desde}T00:00:00Z`).getTime();
  const fin = new Date(`${hasta}T00:00:00Z`).getTime();
  return Math.floor((fin - inicio) / 86_400_000) + 1;
}

async function consultarSeries(
  desde: string,
  hasta: string,
  agregacion: 'hora' | 'dia' | 'mes',
) {
  const datosResult = agregacion === 'hora'
    ? await query(
      `SELECT cups,
              to_char(fecha, 'YYYY-MM-DD') AS fecha,
              hora,
              consumption_kwh AS kwh
       FROM consumos_electricos
       WHERE fecha BETWEEN $1 AND $2
       ORDER BY cups, fecha, hora`,
      [desde, hasta],
    )
    : agregacion === 'mes'
      ? await query(
        `SELECT cups,
                to_char(date_trunc('month', fecha), 'YYYY-MM') AS fecha,
                SUM(consumption_kwh) AS kwh
         FROM consumos_electricos
         WHERE fecha BETWEEN $1 AND $2
         GROUP BY cups, date_trunc('month', fecha)
         ORDER BY cups, fecha`,
        [desde, hasta],
      )
      : await query(
        `SELECT cups,
                to_char(fecha, 'YYYY-MM-DD') AS fecha,
                SUM(consumption_kwh) AS kwh
         FROM consumos_electricos
         WHERE fecha BETWEEN $1 AND $2
         GROUP BY cups, fecha
         ORDER BY cups, fecha`,
        [desde, hasta],
      );

  const filas = datosResult.rows as Array<{
    cups: string;
    fecha: string;
    hora?: number;
    kwh: number;
  }>;
  const porCups = new Map<string, Map<string, number>>();
  for (const fila of filas) {
    const clave =
      agregacion === 'hora'
        ? `${fila.fecha}T${String(fila.hora).padStart(2, '0')}:00`
        : fila.fecha;
    if (!porCups.has(fila.cups)) porCups.set(fila.cups, new Map());
    porCups.get(fila.cups)!.set(clave, fila.kwh);
  }

  const fechas = agregacion === 'hora'
    ? generarHoras(desde, hasta)
    : agregacion === 'mes'
      ? generarMeses(desde, hasta)
      : generarDias(desde, hasta);

  return lineasConDatos(new Set(porCups.keys())).map((linea) => {
    const valores = porCups.get(linea.cups);
    return {
      cups: linea.cups,
      nombre: linea.nombre,
      color: linea.color,
      datos: fechas.map((fecha) => ({
        fecha,
        kwh: valores?.get(fecha) ?? null,
      })),
    };
  });
}

router.get('/electricidad/resumen', authMiddleware, async (_req: Request, res: Response) => {
  try {
    const ultimoResult = await query(
      "SELECT to_char(MAX(fecha), 'YYYY-MM-DD') AS ultimo FROM consumos_electricos",
    );
    const ultimo = (ultimoResult.rows[0]?.ultimo as string | null) ?? null;

    const diasResult = await query(`
      WITH ranked AS (
        SELECT cups, fecha, consumption_kwh, obtain_method,
               DENSE_RANK() OVER (PARTITION BY cups ORDER BY fecha DESC) AS r
        FROM consumos_electricos
      )
      SELECT cups,
             to_char(fecha, 'YYYY-MM-DD') AS fecha,
             SUM(consumption_kwh) AS kwh,
             COUNT(*) FILTER (WHERE obtain_method = 'Estimada')::int AS estimadas
      FROM ranked
      WHERE r <= 2
      GROUP BY cups, fecha
    `);

    const mesResult = await query(`
      WITH ultimo AS (SELECT MAX(fecha) AS f FROM consumos_electricos)
      SELECT cups,
             SUM(consumption_kwh) FILTER (
               WHERE fecha >= date_trunc('month', ultimo.f)
             ) AS mes,
             SUM(consumption_kwh) FILTER (
               WHERE fecha >= date_trunc('month', ultimo.f) - interval '1 month'
                 AND fecha < date_trunc('month', ultimo.f)
             ) AS mes_anterior
      FROM consumos_electricos, ultimo
      GROUP BY cups
    `);

    const dias = diasResult.rows as Array<{
      cups: string;
      fecha: string;
      kwh: number;
      estimadas: number;
    }>;
    const meses = new Map(
      (mesResult.rows as Array<{ cups: string; mes: number | null; mes_anterior: number | null }>)
        .map((row) => [row.cups, row]),
    );

    const cupsConDatos = new Set<string>([
      ...dias.map((d) => d.cups),
      ...meses.keys(),
    ]);

    const lineas = lineasConDatos(cupsConDatos).map((linea) => {
      const propios = dias
        .filter((d) => d.cups === linea.cups)
        .sort((a, b) => b.fecha.localeCompare(a.fecha));
      const ultimoDia = propios[0] ?? null;
      const mes = meses.get(linea.cups);

      return {
        cups: linea.cups,
        nombre: linea.nombre,
        color: linea.color,
        ultimoDia: ultimoDia?.fecha ?? null,
        kwhUltimoDia: ultimoDia?.kwh ?? null,
        kwhDiaAnterior: propios[1]?.kwh ?? null,
        kwhMes: mes?.mes ?? null,
        kwhMesAnterior: mes?.mes_anterior ?? null,
        metodo: ultimoDia ? (ultimoDia.estimadas > 0 ? 'Estimada' : 'Real') : null,
        horasEstimadas: ultimoDia?.estimadas ?? 0,
      };
    });

    res.json({
      generadoEn: new Date().toISOString(),
      ultimoDato: ultimo,
      lineas,
    });
  } catch (err) {
    logger.error(err, 'Resumen electricidad error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.get('/electricidad/series', authMiddleware, async (req: Request, res: Response) => {
  try {
    const desdeQuery = req.query.desde;
    const hastaQuery = req.query.hasta;
    const rangoQuery = req.query.rango;
    const agregacionQuery = req.query.agregacion;

    if (
      agregacionQuery !== undefined &&
      !['hora', 'dia', 'mes'].includes(String(agregacionQuery))
    ) {
      res.status(400).json({ error: 'La agregación debe ser hora, dia o mes' });
      return;
    }
    const agregacionPedida =
      agregacionQuery === undefined
        ? null
        : (String(agregacionQuery) as 'hora' | 'dia' | 'mes');

    if (desdeQuery !== undefined || hastaQuery !== undefined) {
      if (typeof desdeQuery !== 'string' || typeof hastaQuery !== 'string') {
        res.status(400).json({ error: 'Desde y hasta deben ser fechas' });
        return;
      }
      const desde = desdeQuery.slice(0, 10);
      const hasta = hastaQuery.slice(0, 10);
      if (!esFechaValida(desde) || !esFechaValida(hasta) || desde > hasta) {
        res.status(400).json({ error: 'Rango de fechas no válido' });
        return;
      }

      const dias = diasEntre(desde, hasta);
      const agregacion =
        agregacionPedida ?? (dias <= 3 ? 'hora' : dias > 120 ? 'mes' : 'dia');
      if (agregacion === 'hora' && dias > 8) {
        res.status(400).json({ error: 'La agregación por hora solo admite hasta 7 días' });
        return;
      }
      const lineas = await consultarSeries(desde, hasta, agregacion);
      res.json({ rango: null, desde, hasta, agregacion, lineas });
      return;
    }

    const rango = String(rangoQuery ?? '30d') as Rango;
    if (!Object.hasOwn(RANGOS, rango)) {
      res.status(400).json({ error: 'Rango no válido' });
      return;
    }

    const ultimoResult = await query(
      "SELECT to_char(MAX(fecha), 'YYYY-MM-DD') AS ultimo FROM consumos_electricos",
    );
    const ultimo = (ultimoResult.rows[0]?.ultimo as string | null) ?? null;

    if (!ultimo) {
      res.json({
        rango,
        desde: null,
        hasta: null,
        agregacion: rango === '365d' ? 'mes' : 'dia',
        lineas: LINEAS.map((linea) => ({ ...linea, datos: [] })),
      });
      return;
    }

    const agregacion = rango === '365d' ? 'mes' : 'dia';
    const desde = rango === '365d'
      ? restarMeses(ultimo, 11)
      : restarDias(ultimo, RANGOS[rango] - 1);
    const lineas = await consultarSeries(desde, ultimo, agregacion);

    res.json({ rango, desde, hasta: ultimo, agregacion, lineas });
  } catch (err) {
    logger.error(err, 'Series electricidad error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
