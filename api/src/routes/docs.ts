import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { config } from '../config';
import { logger } from '../lib/logger';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/roles';
import { rateLimit } from '../middleware/rateLimit';
import { docsTokensTotal } from '../lib/metrics';

const router = Router();

router.post(
  '/docs/token',
  rateLimit(30, 60 * 1000),
  authMiddleware,
  requireRole('directiva', 'admin'),
  (req: Request, res: Response) => {
    try {
      const user = req.user!;
      const token = jwt.sign(
        { role: user.role, scope: 'docs' },
        config.docsJwtSecret,
        {
          subject: String(user.userId),
          audience: 'docs',
          issuer: 'elite-dashboard',
          expiresIn: '60s',
          algorithm: 'HS256',
          jwtid: randomUUID(),
        },
      );

      docsTokensTotal.inc({ outcome: 'success' });
      logger.info({ email: user.email, role: user.role }, 'Docs token issued');
      res.json({ token, expiresIn: 60 });
    } catch (err) {
      docsTokensTotal.inc({ outcome: 'error' });
      logger.error({ err }, 'Docs token error');
      res.status(500).json({ error: 'No se pudo generar el token de documentación' });
    }
  },
);

export default router;
