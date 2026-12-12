import { Router, Request, Response } from 'express';
import { query } from '../db';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/roles';
import { logger } from '../lib/logger';

const router = Router();

const ENTITY_TYPES = ['usuario', 'vecino', 'junta'];

function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' ? valor : undefined;
}

function fecha(valor: string | undefined): string | undefined {
  if (!valor) return undefined;
  const ms = Date.parse(valor);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

router.get(
  '/admin/auditoria',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (req: Request, res: Response) => {
    try {
      const limitRaw = texto(req.query.limit);
      const offsetRaw = texto(req.query.offset);
      const limit = limitRaw === undefined ? 50 : Number(limitRaw);
      const offset = offsetRaw === undefined ? 0 : Number(offsetRaw);

      if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        res.status(400).json({ error: 'limit debe ser un entero entre 1 y 200' });
        return;
      }
      if (!Number.isSafeInteger(offset) || offset < 0) {
        res.status(400).json({ error: 'offset debe ser un entero mayor o igual que 0' });
        return;
      }

      const action = texto(req.query.action)?.trim() || undefined;
      const entityType = texto(req.query.entity_type)?.trim() || undefined;
      const actor = texto(req.query.actor)?.trim() || undefined;
      const desdeRaw = texto(req.query.desde);
      const hastaRaw = texto(req.query.hasta);
      const desde = fecha(desdeRaw);
      const hasta = fecha(hastaRaw);

      if (desdeRaw && !desde) {
        res.status(400).json({ error: 'desde no es una fecha válida' });
        return;
      }
      if (hastaRaw && !hasta) {
        res.status(400).json({ error: 'hasta no es una fecha válida' });
        return;
      }
      if (entityType && !ENTITY_TYPES.includes(entityType)) {
        res.status(400).json({ error: `entity_type inválido. Valores: ${ENTITY_TYPES.join(', ')}` });
        return;
      }
      if (desde && hasta && new Date(desde).getTime() > new Date(hasta).getTime()) {
        res.status(400).json({ error: 'desde no puede ser posterior a hasta' });
        return;
      }

      const where: string[] = [];
      const params: unknown[] = [];

      if (action) {
        params.push(action);
        where.push(`action = $${params.length}`);
      }
      if (entityType) {
        params.push(entityType);
        where.push(`entity_type = $${params.length}`);
      }
      if (actor) {
        const escapado = actor.replace(/[\\%_]/g, '\\$&');
        params.push(`%${escapado}%`);
        where.push(`actor_email ILIKE $${params.length}`);
      }
      if (desde) {
        params.push(desde);
        where.push(`created_at >= $${params.length}`);
      }
      if (hasta) {
        params.push(hasta);
        where.push(`created_at <= $${params.length}`);
      }

      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const totalResult = await query(
        `SELECT COUNT(*)::int AS total FROM auditoria ${whereSql}`,
        params,
      );
      const entriesResult = await query(
        `SELECT id, created_at, actor_user_id, actor_email, actor_role, action,
                entity_type, entity_id, details, ip
         FROM auditoria
         ${whereSql}
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      );

      res.json({
        total: totalResult.rows[0]?.total ?? 0,
        limit,
        offset,
        entries: entriesResult.rows,
      });
    } catch (err) {
      logger.error({ err }, 'Auditoría: error al listar');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  },
);

export default router;
