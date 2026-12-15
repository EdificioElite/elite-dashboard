import { Router, Request, Response } from 'express';
import { query } from '../db';
import { config } from '../config';
import { logger } from '../lib/logger';
import { authMiddleware } from '../middleware/auth';
import { requireAdmin, requireRole } from '../middleware/roles';
import { rateLimit } from '../middleware/rateLimit';
import { registrarAuditoria } from '../lib/auditoria';
import { detectarResets, LecturaPrevia } from '../lib/contadoresIngest';
import { planificador, EstadoTarea } from '../lib/scheduler';
import { fusionarUltimasEjecuciones } from '../lib/estadoTareas';
import { obtenerUltimaEjecucion, obtenerUltimasPorTarea } from '../lib/tareasEjecuciones';

const router = Router();

type Estado = 'faltante' | 'desactualizado' | 'reset';
type CampoReset = 'calor' | 'frio' | 'volumen' | 'acs';

interface FilaEstado {
  piso: string;
  device_identification: string;
  serial_number: string;
  created: Date | string | null;
  desfase_min: string | number | null;
  reloj_contador: string | null;
  energy_wh_inst_value_0_0_0: string | number | null;
  energy_manufacturer_specific_02_wh_inst_value_0_0_0: string | number | null;
  volume_m3_inst_value_0_0_0: string | number | null;
  volume_m3_inst_value_0_1_0: string | number | null;
}

interface EstadoContador {
  piso: string;
  device_identification: string;
  serial_number: string;
  ultimaLectura: string | null;
  desfaseRelojMin: number | null;
  relojContador: string | null;
  estados: Estado[];
  resets: Array<{ campo: CampoReset }>;
}

const CAMPO_RESET: Record<string, CampoReset> = {
  energy_wh_inst_value_0_0_0: 'calor',
  energy_manufacturer_specific_02_wh_inst_value_0_0_0: 'frio',
  volume_m3_inst_value_0_0_0: 'volumen',
  volume_m3_inst_value_0_1_0: 'acs',
};

function fecha(v: Date | string | null | undefined): Date | null {
  if (v === null || v === undefined) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

router.get(
  '/admin/estado',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (_req: Request, res: Response) => {
    try {
      const ultimaRes = await query('SELECT MAX(created) AS ultima_ingesta FROM contadores');
      const filasRes = await query(`
        SELECT v.piso, v.device_identification, v.serial_number,
               c.created,
               EXTRACT(EPOCH FROM ((c.created AT TIME ZONE 'Europe/Madrid') - c.datetime_inst_value_0_0_0)) / 60 AS desfase_min,
               to_char(c.datetime_inst_value_0_0_0, 'YYYY-MM-DD"T"HH24:MI:SS') AS reloj_contador,
               c.energy_wh_inst_value_0_0_0,
               c.energy_manufacturer_specific_02_wh_inst_value_0_0_0,
               c.volume_m3_inst_value_0_0_0,
               c.volume_m3_inst_value_0_1_0
        FROM vecinos v
        LEFT JOIN LATERAL (
          SELECT created, datetime_inst_value_0_0_0,
                 energy_wh_inst_value_0_0_0,
                 energy_manufacturer_specific_02_wh_inst_value_0_0_0,
                 volume_m3_inst_value_0_0_0,
                 volume_m3_inst_value_0_1_0
          FROM contadores c
          WHERE c.device_identification = v.device_identification
            AND c.serial_number::text = v.serial_number
          ORDER BY c.created DESC
          LIMIT 2
        ) c ON true
        WHERE v.device_identification IS NOT NULL
          AND v.serial_number IS NOT NULL
        ORDER BY v.piso, c.created DESC NULLS LAST
      `);

      const ultimaIngesta = fecha(ultimaRes.rows[0]?.ultima_ingesta);
      const ingestaParada =
        ultimaIngesta === null ||
        Date.now() - ultimaIngesta.getTime() > config.contadoresStoppedMinutes * 60_000;

      const porPiso = new Map<string, FilaEstado[]>();
      for (const fila of filasRes.rows as FilaEstado[]) {
        const actuales = porPiso.get(fila.piso) ?? [];
        actuales.push(fila);
        porPiso.set(fila.piso, actuales);
      }

      const contadores: EstadoContador[] = [];
      for (const [piso, filas] of porPiso) {
        const lecturas = filas
          .filter((f) => fecha(f.created) !== null)
          .sort((a, b) => fecha(b.created)!.getTime() - fecha(a.created)!.getTime());
        const ultima = lecturas[0];
        const anterior = lecturas[1];
        const ultimaFecha = ultima ? fecha(ultima.created) : null;

        const faltante =
          ultimaFecha === null ||
          ultimaIngesta === null ||
          ultimaIngesta.getTime() - ultimaFecha.getTime() > config.contadoresMissingMinutes * 60_000;

        const desfaseRaw = ultima?.desfase_min;
        const desfaseMin =
          desfaseRaw === null || desfaseRaw === undefined ? null : Number(desfaseRaw);
        const desfaseRelojMin = desfaseMin === null ? null : Math.round(desfaseMin);
        const desactualizado =
          desfaseMin !== null && desfaseMin >= config.contadoresStaleMinutes;

        const resets = ultima && anterior
          ? detectarResets(
              [ultima as unknown as LecturaPrevia],
              [anterior as unknown as LecturaPrevia],
            )
              .map((r) => CAMPO_RESET[r.campo])
              .filter((campo): campo is CampoReset => campo !== undefined)
              .map((campo) => ({ campo }))
          : [];

        const estados: Estado[] = [];
        if (faltante) estados.push('faltante');
        if (desactualizado) estados.push('desactualizado');
        if (resets.length > 0) estados.push('reset');

        const base = filas[0];
        contadores.push({
          piso,
          device_identification: base.device_identification,
          serial_number: base.serial_number,
          ultimaLectura: ultimaFecha ? ultimaFecha.toISOString() : null,
          desfaseRelojMin,
          relojContador: ultima?.reloj_contador ?? null,
          estados,
          resets,
        });
      }

      contadores.sort((a, b) => {
        const problema = (c: EstadoContador) => (c.estados.length > 0 ? 0 : 1);
        return problema(a) - problema(b) || a.piso.localeCompare(b.piso);
      });

      const faltantes = contadores.filter((c) => c.estados.includes('faltante')).length;
      const desactualizados = contadores.filter((c) => c.estados.includes('desactualizado')).length;
      const resets = contadores.filter((c) => c.estados.includes('reset')).length;

      const tareas = planificador.estado();
      fusionarUltimasEjecuciones(tareas, await obtenerUltimasPorTarea());

      res.json({
        generadoEn: new Date().toISOString(),
        version: config.appVersion,
        ultimaIngesta: ultimaIngesta ? ultimaIngesta.toISOString() : null,
        ingestaParada,
        umbrales: {
          faltanteMin: config.contadoresMissingMinutes,
          desactualizadoMin: config.contadoresStaleMinutes,
          paradaMin: config.contadoresStoppedMinutes,
        },
        resumen: {
          esperados: contadores.length,
          conLectura: contadores.length - faltantes,
          faltantes,
          desactualizados,
          resets,
        },
        contadores,
        tareas,
        scheduler: {
          enabled: config.schedulerEnabled,
          timezone: config.schedulerTimezone,
        },
      });
    } catch (err) {
      logger.error({ err }, 'Estado sistema error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

router.get(
  '/admin/tareas/:nombre/ejecuciones/ultima',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (req: Request, res: Response) => {
    try {
      const nombre = String(req.params.nombre);
      const existe = planificador.tareas().some((t) => t.nombre === nombre);
      if (!existe) {
        res.status(404).json({ error: 'Tarea no encontrada' });
        return;
      }

      const ejecucion = await obtenerUltimaEjecucion(nombre);
      if (!ejecucion) {
        res.status(404).json({ error: 'No hay ejecuciones registradas para esta tarea' });
        return;
      }

      res.json(ejecucion);
    } catch (err) {
      logger.error({ err, tarea: String(req.params.nombre) }, 'Última ejecución tarea error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

router.post(
  '/admin/tareas/:nombre/ejecutar',
  authMiddleware,
  requireAdmin,
  rateLimit(6, 5 * 60 * 1000),
  async (req: Request, res: Response) => {
    try {
      const tarea = planificador.tareas().find((t) => t.nombre === req.params.nombre);
      if (!tarea) {
        res.status(404).json({ error: 'Tarea no encontrada' });
        return;
      }

      await registrarAuditoria(req, {
        action: 'tarea.ejecutar',
        entityType: 'tarea',
        entityId: tarea.nombre,
        details: { expresion: tarea.expresion },
      });

      void planificador.ejecutar(tarea).catch((err) => {
        logger.error({ err, job: tarea.nombre }, 'Tarea manual fallida');
      });

      res.status(202).json({ status: 'encolada', nombre: tarea.nombre });
    } catch (err) {
      logger.error({ err }, 'Ejecutar tarea error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

export default router;
