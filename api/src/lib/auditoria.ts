import { Request } from 'express';
import { query } from '../db';
import { logger } from './logger';

export type AuditEntityType =
  | 'usuario'
  | 'vecino'
  | 'junta'
  | 'tarea'
  | 'regla'
  | 'linea'
  | 'facturacion';

export interface EntradaAuditoria {
  action: string;
  entityType: AuditEntityType;
  entityId: string | number | null;
  details?: Record<string, unknown> | null;
}

export async function registrarAuditoria(req: Request, entrada: EntradaAuditoria): Promise<void> {
  if (!req.user) {
    logger.warn({ action: entrada.action }, 'Auditoría: sin usuario autenticado');
    return;
  }

  try {
    const entityId = entrada.entityId === null || entrada.entityId === undefined
      ? null
      : String(entrada.entityId);
    const details = entrada.details ? JSON.stringify(entrada.details) : null;

    await query(
      `INSERT INTO auditoria
         (actor_user_id, actor_email, actor_role, action, entity_type, entity_id, details, ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        req.user.userId,
        req.user.email,
        req.user.role,
        entrada.action,
        entrada.entityType,
        entityId,
        details,
        req.ip ?? null,
      ],
    );
  } catch (err) {
    logger.error(
      { err, action: entrada.action, entityType: entrada.entityType },
      'Auditoría: fallo al registrar',
    );
  }
}

export function diffCampos(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  campos: string[],
): { before: Record<string, unknown>; after: Record<string, unknown>; changed: string[] } {
  const mismoValor = (a: unknown, b: unknown) =>
    (a === null || a === undefined) && (b === null || b === undefined) ? true : a === b;

  const changed = campos.filter((campo) => !mismoValor(before[campo], after[campo]));
  const pick = (origen: Record<string, unknown>) =>
    Object.fromEntries(changed.map((campo) => [campo, origen[campo] ?? null]));

  return { before: pick(before), after: pick(after), changed };
}
