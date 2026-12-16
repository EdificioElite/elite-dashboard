import { Router, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { query } from '../db';
import { authMiddleware } from '../middleware/auth';
import { requireRole, requireAdmin } from '../middleware/roles';
import { rateLimit } from '../middleware/rateLimit';

import { logger } from '../lib/logger';
import { createEmailToken } from '../lib/tokens';
import { sendInviteEmail } from '../lib/email';
import { clientFromRequest, adminUsersTotal, adminVecinosTotal, invitesTotal } from '../lib/metrics';
import { registrarAuditoria, diffCampos } from '../lib/auditoria';
import { Role } from '../lib/jwt';
import { config } from '../config';
import { listarFacturasVecinoAdmin } from '../lib/facturacion/lectura';

const VALID_ROLES: Role[] = ['usuario', 'directiva', 'admin'];

const router = Router();

router.get('/admin/vecinos', authMiddleware, requireRole('directiva', 'admin'), async (_req: Request, res: Response) => {
  try {
    const result = await query(`
      SELECT DISTINCT ON (v.piso)
              v.piso, v.nombre, u.id as user_id, u.email, v.email as vecino_email, u.role,
             v.coeficiente, v.enviar_email, v.device_identification, v.serial_number
      FROM vecinos v
      LEFT JOIN usuarios u ON u.vecino_piso = v.piso
      ORDER BY v.piso, u.id
    `);
    res.json(result.rows);
  } catch (err) {
    logger.error(err, 'Admin vecinos error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.put('/admin/vecinos/:piso', authMiddleware, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { piso } = req.params;
    const allowedFields = ['nombre', 'email', 'coeficiente', 'enviar_email', 'device_identification', 'serial_number'];
    const updates: string[] = [];
    const values: unknown[] = [];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = $${values.length + 1}`);
        values.push(req.body[field]);
      }
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'Al menos un campo para actualizar es requerido' });
      return;
    }

    const beforeResult = await query(
      'SELECT piso, nombre, email, coeficiente, enviar_email, device_identification, serial_number FROM vecinos WHERE piso = $1',
      [piso]
    );
    if (beforeResult.rows.length === 0) {
      adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'failure' });
      res.status(404).json({ error: 'Vecino no encontrado' });
      return;
    }

    values.push(piso);
    const result = await query(
      `UPDATE vecinos SET ${updates.join(', ')} WHERE piso = $${values.length} RETURNING piso, nombre, email, coeficiente, enviar_email, device_identification, serial_number`,
      values
    );
    if (result.rows.length === 0) {
      adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'failure' });
      res.status(404).json({ error: 'Vecino no encontrado' });
      return;
    }

    adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'success' });
    await registrarAuditoria(req, {
      action: 'vecino.actualizar',
      entityType: 'vecino',
      entityId: String(piso),
      details: diffCampos(beforeResult.rows[0], result.rows[0], allowedFields),
    });
    res.json(result.rows[0]);
  } catch (err) {
    adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'failure' });
    logger.error(err, 'Admin update vecino error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.post('/admin/vecinos', authMiddleware, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { piso, nombre, email, coeficiente, enviar_email, device_identification, serial_number } = req.body;
    if (!piso) {
      adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'create', outcome: 'failure' });
      res.status(400).json({ error: 'Piso requerido' });
      return;
    }
    const result = await query(
      `INSERT INTO vecinos (piso, nombre, email, coeficiente, enviar_email, device_identification, serial_number)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING piso, nombre, email, coeficiente, enviar_email, device_identification, serial_number`,
      [piso, nombre || null, email || null, coeficiente || null, enviar_email || false, device_identification || null, serial_number || null]
    );
    adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'create', outcome: 'success' });
    await registrarAuditoria(req, {
      action: 'vecino.crear',
      entityType: 'vecino',
      entityId: result.rows[0].piso,
      details: { after: result.rows[0] },
    });
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    if (err.code === '23505') {
      res.status(409).json({ error: 'El piso ya existe' });
      return;
    }
    adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'create', outcome: 'failure' });
    logger.error(err, 'Admin create vecino error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.get('/admin/vecinos/:piso', authMiddleware, requireRole('directiva', 'admin'), async (req: Request, res: Response) => {
  try {
    const { piso } = req.params;
    const { desde, hasta } = req.query;

    const MAX_POINTS = 500;

    let whereSql = `WHERE v.piso = $1`;
    const params: unknown[] = [piso];
    if (desde) { params.push(desde); whereSql += ` AND ct.created >= $${params.length}`; }
    if (hasta) { params.push(hasta); whereSql += ` AND ct.created <= $${params.length}`; }

    const sql = `
      WITH counted AS (
        SELECT
          ct.created,
          ct.energy_wh_inst_value_0_0_0,
          ct.energy_manufacturer_specific_02_wh_inst_value_0_0_0,
          ct.volume_m3_inst_value_0_1_0,
          ct.flow_temp_c_inst_value_0_0_0,
          ct.return_temp_c_inst_value_0_0_0,
          ct.power_w_inst_value_0_0_0,
          ROW_NUMBER() OVER (ORDER BY ct.created) AS rn,
          COUNT(*) OVER () AS total
        FROM contadores ct
        JOIN vecinos v ON ct.device_identification = v.device_identification
          AND ct.serial_number::text = v.serial_number
        ${whereSql}
      ),
      sampled AS (
        SELECT * FROM counted
        WHERE total <= ${MAX_POINTS}
           OR rn = 1
           OR rn = total
           OR rn % GREATEST(1, CEIL(total / ${MAX_POINTS}.0)::int) = 1
      ),
      with_deltas AS (
        SELECT
          created AS timestamp,
          ROUND((energy_wh_inst_value_0_0_0 - LAG(energy_wh_inst_value_0_0_0) OVER w) / 1000.0, 3) AS kwh_calor,
          ROUND((energy_manufacturer_specific_02_wh_inst_value_0_0_0 - LAG(energy_manufacturer_specific_02_wh_inst_value_0_0_0) OVER w) / 1000.0, 3) AS kwh_frio,
          ROUND((volume_m3_inst_value_0_1_0 - LAG(volume_m3_inst_value_0_1_0) OVER w)::numeric, 3) AS m3_acs,
          ROUND(((volume_m3_inst_value_0_1_0 - LAG(volume_m3_inst_value_0_1_0) OVER w) * 46.5)::numeric, 3) AS kwh_acs,
          GREATEST(power_w_inst_value_0_0_0, 0) AS power_w_calor,
          ABS(LEAST(power_w_inst_value_0_0_0, 0)) AS power_w_frio,
          ROUND(energy_wh_inst_value_0_0_0 / 1000.0, 1) AS kwh_calor_abs,
          ROUND(energy_manufacturer_specific_02_wh_inst_value_0_0_0 / 1000.0, 1) AS kwh_frio_abs,
          ROUND(volume_m3_inst_value_0_1_0::numeric, 3) AS m3_acs_abs,
          flow_temp_c_inst_value_0_0_0 AS temp_impulsion,
          return_temp_c_inst_value_0_0_0 AS temp_retorno,
          power_w_inst_value_0_0_0 AS power_w
        FROM sampled
        WINDOW w AS (ORDER BY created)
      )
      SELECT * FROM with_deltas WHERE kwh_calor IS NOT NULL
      ORDER BY timestamp ASC
    `;

    const result = await query(sql, params);
    res.json(result.rows);
  } catch (err) {
    logger.error(err, 'Admin vecino consumos error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.delete('/admin/vecinos/:piso', authMiddleware, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { piso } = req.params;

    const beforeResult = await query(
      'SELECT piso, nombre, email, coeficiente, enviar_email, device_identification, serial_number FROM vecinos WHERE piso = $1',
      [piso]
    );
    if (beforeResult.rows.length === 0) {
      adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'delete', outcome: 'failure' });
      res.status(404).json({ error: 'Vecino no encontrado' });
      return;
    }

    await query('UPDATE usuarios SET vecino_piso = NULL WHERE vecino_piso = $1', [piso]);

    await query('DELETE FROM vecinos WHERE piso = $1', [piso]);

    adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'delete', outcome: 'success' });
    await registrarAuditoria(req, {
      action: 'vecino.borrar',
      entityType: 'vecino',
      entityId: String(piso),
      details: { before: beforeResult.rows[0] },
    });
    res.json({ message: 'Vecino eliminado correctamente' });
  } catch (err) {
    adminVecinosTotal.inc({ client: clientFromRequest(req), action: 'delete', outcome: 'failure' });
    logger.error(err, 'Admin delete vecino error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.post('/admin/usuarios', authMiddleware, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { email, vecino_piso } = req.body;

    if (!email) {
      res.status(400).json({ error: 'email es requerido' });
      return;
    }

    if (vecino_piso) {
      const vecino = await query('SELECT piso FROM vecinos WHERE piso = $1', [vecino_piso]);
      if (vecino.rows.length === 0) {
        res.status(400).json({ error: 'El piso indicado no existe en el edificio' });
        return;
      }
    }

    const token = await createEmailToken(email, 'invite', vecino_piso || undefined);
    await sendInviteEmail(email, vecino_piso || null, token);
    invitesTotal.inc({ client: clientFromRequest(req), outcome: 'success' });
    logger.info({ email }, 'Invite sent');
    await registrarAuditoria(req, {
      action: 'usuario.invitar',
      entityType: 'usuario',
      entityId: email,
      details: { email, piso: vecino_piso || null, origen: 'email' },
    });
    res.json({ message: 'Invitación enviada correctamente' });
  } catch (err) {
    invitesTotal.inc({ client: clientFromRequest(req), outcome: 'failure' });
    logger.error({ err, email: req.body?.email ?? null }, 'Admin invite user error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.get('/admin/usuarios', authMiddleware, requireRole('directiva', 'admin'), async (_req: Request, res: Response) => {
  try {
    const result = await query(`
      SELECT id, vecino_piso, email, role, created_at, ultima_conexion, ultima_consulta_ha
      FROM usuarios
      ORDER BY id
    `);
    res.json(result.rows);
  } catch (err) {
    logger.error(err, 'Admin list users error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.put('/admin/usuarios/:id', authMiddleware, requireAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const { email, vecino_piso, role } = req.body;

    if (parseInt(id as string) === req.user!.userId && role !== undefined && role !== 'admin') {
      res.status(400).json({ error: 'No puedes cambiarte tu propio rol' });
      return;
    }

    if (role !== undefined && !VALID_ROLES.includes(role)) {
      res.status(400).json({ error: `role inválido. Valores permitidos: ${VALID_ROLES.join(', ')}` });
      return;
    }

    const updates: string[] = [];
    const values: unknown[] = [];
    let param = 1;

    if (email !== undefined) {
      updates.push(`email = $${param++}`);
      values.push(email);
    }
    if (vecino_piso !== undefined) {
      updates.push(`vecino_piso = $${param++}`);
      values.push(vecino_piso);
    }
    if (role !== undefined) {
      updates.push(`role = $${param++}`);
      values.push(role);
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No hay campos para actualizar' });
      return;
    }

    const beforeResult = await query(
      'SELECT id, email, vecino_piso, role FROM usuarios WHERE id = $1',
      [id]
    );
    if (beforeResult.rows.length === 0) {
      adminUsersTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'failure' });
      res.status(404).json({ error: 'Usuario no encontrado' });
      return;
    }

    values.push(id);
    const result = await query(
      `UPDATE usuarios SET ${updates.join(', ')} WHERE id = $${param} RETURNING id, vecino_piso, email, role, created_at`,
      values
    );
    if (result.rows.length === 0) {
      adminUsersTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'failure' });
      res.status(404).json({ error: 'Usuario no encontrado' });
      return;
    }

    adminUsersTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'success' });
    await registrarAuditoria(req, {
      action: 'usuario.actualizar',
      entityType: 'usuario',
      entityId: String(id),
      details: diffCampos(beforeResult.rows[0], result.rows[0], ['email', 'vecino_piso', 'role']),
    });
    res.json(result.rows[0]);
  } catch (err: any) {
    if (err.code === '23505') {
      const field = err.constraint?.includes('email') ? 'email' : 'vecino_piso';
      adminUsersTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'failure' });
      res.status(409).json({ error: `El ${field} ya está en uso` });
      return;
    }
    adminUsersTotal.inc({ client: clientFromRequest(req), action: 'update', outcome: 'failure' });
    logger.error({ err, id }, 'Admin update user error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.put('/admin/usuarios/:id/password', authMiddleware, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      adminUsersTotal.inc({ client: clientFromRequest(req), action: 'change_password', outcome: 'failure' });
      res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
      return;
    }

    const password_hash = await bcrypt.hash(password, 12);

    const result = await query(
      `UPDATE usuarios SET password_hash = $1 WHERE id = $2 RETURNING id`,
      [password_hash, id]
    );

    if (result.rows.length === 0) {
      adminUsersTotal.inc({ client: clientFromRequest(req), action: 'change_password', outcome: 'failure' });
      res.status(404).json({ error: 'Usuario no encontrado' });
      return;
    }

    adminUsersTotal.inc({ client: clientFromRequest(req), action: 'change_password', outcome: 'success' });
    await registrarAuditoria(req, {
      action: 'usuario.password',
      entityType: 'usuario',
      entityId: String(id),
      details: { changed: true },
    });
    res.json({ message: 'Contraseña actualizada' });
  } catch (err) {
    adminUsersTotal.inc({ client: clientFromRequest(req), action: 'change_password', outcome: 'failure' });
    logger.error(err, 'Admin change password error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.delete('/admin/usuarios/:id', authMiddleware, requireAdmin, async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;

    if (parseInt(id) === req.user!.userId) {
      adminUsersTotal.inc({ client: clientFromRequest(req), action: 'delete', outcome: 'failure' });
      res.status(400).json({ error: 'No puedes eliminar tu propio usuario' });
      return;
    }

    const result = await query(
      `DELETE FROM usuarios WHERE id = $1 RETURNING id, email, vecino_piso, role`,
      [id]
    );

    if (result.rows.length === 0) {
      adminUsersTotal.inc({ client: clientFromRequest(req), action: 'delete', outcome: 'failure' });
      res.status(404).json({ error: 'Usuario no encontrado' });
      return;
    }

    adminUsersTotal.inc({ client: clientFromRequest(req), action: 'delete', outcome: 'success' });
    await registrarAuditoria(req, {
      action: 'usuario.borrar',
      entityType: 'usuario',
      entityId: String(id),
      details: { before: result.rows[0] },
    });
    res.json({ message: 'Usuario eliminado' });
  } catch (err) {
    adminUsersTotal.inc({ client: clientFromRequest(req), action: 'delete', outcome: 'failure' });
    logger.error(err, 'Admin delete user error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.post('/admin/invitar', authMiddleware, requireAdmin, rateLimit(100, 60 * 60 * 1000), async (req: Request, res: Response) => {
  try {
    const { piso } = req.body;
    if (!piso) {
      res.status(400).json({ error: 'Piso requerido' });
      return;
    }
    const vecinoResult = await query('SELECT piso, email FROM vecinos WHERE piso = $1', [piso]);
    if (vecinoResult.rows.length === 0) {
      res.status(400).json({ error: 'El piso indicado no existe' });
      return;
    }
    const vecino = vecinoResult.rows[0];
    if (!vecino.email) {
      res.status(400).json({ error: 'El vecino no tiene email registrado' });
      return;
    }
    const token = await createEmailToken(vecino.email, 'invite', vecino.piso);
    await sendInviteEmail(vecino.email, vecino.piso, token);
    invitesTotal.inc({ client: clientFromRequest(req), outcome: 'success' });
    logger.info({ email: vecino.email, piso: vecino.piso }, 'Invite sent');
    await registrarAuditoria(req, {
      action: 'vecino.invitar',
      entityType: 'vecino',
      entityId: vecino.piso,
      details: { email: vecino.email, piso: vecino.piso },
    });
    res.json({ message: 'Invitación enviada correctamente' });
  } catch (err) {
    invitesTotal.inc({ client: clientFromRequest(req), outcome: 'failure' });
    logger.error({ err }, 'Admin invite error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.get('/admin/vecinos/:piso/facturas', authMiddleware, requireRole('directiva', 'admin'), async (req: Request, res: Response) => {
  try {
    const piso = req.params.piso as string;

    if (config.facturacionFuenteRecibos === 'nueva') {
      res.json(await listarFacturasVecinoAdmin(piso));
      return;
    }

    const result = await query(
      `SELECT
        f.id_factura,
        f.fecha_factura_inicio AS periodo,
        f.importe_vivienda_total AS importe_total,
        f.importe_vivienda_fijo AS importe_fijo,
        f.kwh_vivienda_calor AS kwh_calor,
        f.kwh_vivienda_frio AS kwh_frio,
        f.kwh_vivienda_acs AS kwh_acs,
        f.m3_vivienda_acs AS m3_acs,
        f.importe_vivienda_variable_calor AS importe_calor,
        f.importe_vivienda_variable_frio AS importe_frio,
        f.importe_vivienda_variable_acs AS importe_variable_acs,
        f.importe_vivienda_acs AS importe_acs,
        f.fecha_factura_inicio,
        f.fecha_factura_fin
      FROM facturas f
      WHERE f.piso = $1
      ORDER BY f.fecha_factura_inicio DESC`,
      [piso]
    );

    res.json(result.rows);
  } catch (err) {
    logger.error(err, 'Admin vecino facturas error');
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
