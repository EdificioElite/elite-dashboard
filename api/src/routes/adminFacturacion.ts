import { Router, Request, Response } from 'express';
import { query } from '../db';
import { authMiddleware } from '../middleware/auth';
import { requireRole, requireAdmin } from '../middleware/roles';
import { rateLimit } from '../middleware/rateLimit';
import { logger } from '../lib/logger';
import { registrarAuditoria, diffCampos } from '../lib/auditoria';
import { facturacionConfigTotal } from '../lib/metrics';
import { validarParametrosFacturacion } from '../lib/facturacion/configuracion';
import {
  cargarConfiguracionFacturacion,
  guardarConfiguracionFacturacion,
  listarEstadoFacturacion,
  obtenerDetalleFacturacion,
  obtenerResumenFacturacion,
  type EstadoFacturacionAdmin,
} from '../lib/facturacion/repositorio';
import type { ParametrosFacturacion } from '../lib/facturacion/tipos';

const router = Router();

const ESTADOS_FACTURACION: ReadonlyArray<EstadoFacturacionAdmin> = [
  'pendiente',
  'calculado',
  'emitido',
  'error',
];

const LIMITE_PERIODOS_MIN = 1;
const LIMITE_PERIODOS_MAX = 500;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Campos de configuración en el orden en que se auditan los cambios.
const CAMPOS_CONFIG: Array<keyof ParametrosFacturacion> = [
  'lineaSuministroId',
  'porcentajeFijo',
  'porcentajeVariable',
  'kwhM3Acs',
  'importeM3Acs',
  'desplazamientoDiasPeriodo',
  'maxDesfaseLecturaMinutos',
  'maxIntentosEmail',
  'envioEmailActivo',
];

// Alias snake_case admitidos para el formulario, además del camelCase que
// devuelve GET /admin/facturacion/config.
const ALIAS_SNAKE: Record<keyof ParametrosFacturacion, string> = {
  lineaSuministroId: 'linea_suministro_id',
  porcentajeFijo: 'porcentaje_fijo',
  porcentajeVariable: 'porcentaje_variable',
  kwhM3Acs: 'kwh_m3_acs',
  importeM3Acs: 'importe_m3_acs',
  desplazamientoDiasPeriodo: 'desplazamiento_dias_periodo',
  maxDesfaseLecturaMinutos: 'max_desfase_lectura_minutos',
  maxIntentosEmail: 'max_intentos_email',
  envioEmailActivo: 'envio_email_activo',
};

/**
 * Normaliza el cuerpo de configuración (camelCase o snake_case) a la forma
 * que espera `validarParametrosFacturacion`. Si el cuerpo no es un objeto se
 * devuelve tal cual para que el validador produzca su error habitual.
 */
function normalizarConfiguracion(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return body;
  }
  const datos = body as Record<string, unknown>;
  const normalizado: Record<string, unknown> = {};
  for (const campo of CAMPOS_CONFIG) {
    const valor =
      datos[campo] !== undefined ? datos[campo] : datos[ALIAS_SNAKE[campo]];
    normalizado[campo] = valor;
  }
  return normalizado;
}

type FilaConEnviadoN8n = { enviadoPorN8n: boolean };

/**
 * El repositorio expone `enviadoPorN8n` en camelCase; la API de administración
 * lo publica como `enviado_por_n8n` (snake_case) para la UI.
 */
function mapearEnviadoN8n<T extends FilaConEnviadoN8n>(
  fila: T,
): Omit<T, 'enviadoPorN8n'> & { enviado_por_n8n: boolean } {
  const { enviadoPorN8n, ...resto } = fila;
  return { ...resto, enviado_por_n8n: enviadoPorN8n };
}

router.get(
  '/admin/facturacion/config',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (_req: Request, res: Response) => {
    try {
      const parametros = await cargarConfiguracionFacturacion();
      const lineaRes = await query(
        'SELECT * FROM lineas_suministro WHERE id = $1',
        [parametros.lineaSuministroId],
      );
      res.json({ ...parametros, linea: lineaRes.rows[0] ?? null });
    } catch (err) {
      logger.error({ err }, 'Admin facturación config lectura error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

router.put(
  '/admin/facturacion/config',
  authMiddleware,
  requireAdmin,
  rateLimit(30, 60 * 1000),
  async (req: Request, res: Response) => {
    try {
      const validacion = validarParametrosFacturacion(
        normalizarConfiguracion(req.body),
      );
      if (!validacion.ok) {
        res.status(400).json({ error: validacion.error });
        return;
      }

      const valores = validacion.valores;
      if (valores.envioEmailActivo) {
        res
          .status(400)
          .json({ error: 'El envío de correos se habilita en la fase 3' });
        return;
      }

      const lineaRes = await query(
        'SELECT id, tipo FROM lineas_suministro WHERE id = $1',
        [valores.lineaSuministroId],
      );
      const linea = lineaRes.rows[0] as { id: number; tipo: string } | undefined;
      if (!linea) {
        res.status(400).json({ error: 'La línea de suministro no existe' });
        return;
      }
      if (linea.tipo !== 'electricidad') {
        res.status(400).json({
          error: 'La línea de suministro debe ser de tipo electricidad',
        });
        return;
      }

      const antes = await cargarConfiguracionFacturacion();
      const despues = await guardarConfiguracionFacturacion(
        valores,
        req.user!.userId,
      );

      const cambios = diffCampos(
        antes as unknown as Record<string, unknown>,
        despues as unknown as Record<string, unknown>,
        CAMPOS_CONFIG.map(String),
      );
      await registrarAuditoria(req, {
        action: 'facturacion.config',
        entityType: 'facturacion',
        entityId: 1,
        details: cambios,
      });

      facturacionConfigTotal.inc({ action: 'actualizar' });
      logger.info(
        {
          actorId: req.user?.userId ?? null,
          role: req.user?.role ?? null,
          resultado: 'config_actualizada',
          campos: cambios.changed,
        },
        'Admin facturación config actualizada',
      );

      res.json(despues);
    } catch (err) {
      logger.error(
        {
          err,
          actorId: req.user?.userId ?? null,
          role: req.user?.role ?? null,
          resultado: 'error',
        },
        'Admin facturación config error',
      );
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

router.get(
  '/admin/facturacion/periodos',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (req: Request, res: Response) => {
    try {
      const estadoRaw = req.query.estado;
      let estado: EstadoFacturacionAdmin | undefined;
      if (estadoRaw !== undefined && estadoRaw !== '') {
        if (
          typeof estadoRaw !== 'string' ||
          !ESTADOS_FACTURACION.includes(estadoRaw as EstadoFacturacionAdmin)
        ) {
          res.status(400).json({
            error: `estado inválido. Valores permitidos: ${ESTADOS_FACTURACION.join(', ')}`,
          });
          return;
        }
        estado = estadoRaw as EstadoFacturacionAdmin;
      }

      const limiteRaw = req.query.limite;
      let limite: number | undefined;
      if (limiteRaw !== undefined && limiteRaw !== '') {
        if (typeof limiteRaw !== 'string' || !/^\d+$/.test(limiteRaw)) {
          res.status(400).json({
            error: `limite debe ser un entero entre ${LIMITE_PERIODOS_MIN} y ${LIMITE_PERIODOS_MAX}`,
          });
          return;
        }
        limite = Number(limiteRaw);
        if (
          !Number.isInteger(limite) ||
          limite < LIMITE_PERIODOS_MIN ||
          limite > LIMITE_PERIODOS_MAX
        ) {
          res.status(400).json({
            error: `limite debe ser un entero entre ${LIMITE_PERIODOS_MIN} y ${LIMITE_PERIODOS_MAX}`,
          });
          return;
        }
      }

      const periodos = await listarEstadoFacturacion({ estado, limite });
      res.json(periodos.map(mapearEnviadoN8n));
    } catch (err) {
      logger.error({ err }, 'Admin facturación periodos error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

router.get(
  '/admin/facturacion/periodos/:id',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!UUID_RE.test(id)) {
        res.status(404).json({ error: 'Periodo no encontrado' });
        return;
      }

      const detalle = await obtenerDetalleFacturacion(id);
      if (!detalle) {
        res.status(404).json({ error: 'Periodo no encontrado' });
        return;
      }

      res.json(mapearEnviadoN8n(detalle));
    } catch (err) {
      logger.error({ err, periodo: String(req.params.id) }, 'Admin facturación detalle error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

router.get(
  '/admin/facturacion/resumen',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (_req: Request, res: Response) => {
    try {
      const resumen = await obtenerResumenFacturacion();
      res.json(resumen);
    } catch (err) {
      logger.error({ err }, 'Admin facturación resumen error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

export default router;
