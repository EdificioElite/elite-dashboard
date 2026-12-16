import express from 'express';
import cors from 'cors';
import pinoHttp from 'pino-http';
import { config } from './config';
import { logger } from './lib/logger';
import { createHttpMetrics } from './lib/httpMetrics';
import authRoutes from './routes/auth';
import consumosRoutes from './routes/consumos';
import facturasRoutes from './routes/facturas';
import facturasSuministrosRoutes from './routes/facturasSuministros';
import adminRoutes from './routes/admin';
import adminAerotermiaRoutes from './routes/adminAerotermia';
import adminReglasCorreoRoutes from './routes/adminReglasCorreo';
import adminFacturacionRoutes from './routes/adminFacturacion';
import auditoriaRoutes from './routes/auditoria';
import juntasRoutes from './routes/juntas';
import contadoresRoutes from './routes/contadores';
import estadoRoutes from './routes/estado';
import electricidadRoutes from './routes/electricidad';
import docsRoutes from './routes/docs';
import testRoutes from './routes/test';

export function createApp() {
  const app = express();

  // Cloudflare/cloudflared y NPM son dos proxies: el XFF que llega es
  // "<IP real>, <peer de NPM>". Con 2 saltos req.ip es la IP del vecino.
  // Un salto de menos da por bueno un XFF del cliente; uno de más devuelve la
  // IP del proxy y vuelve a compartir el límite. Si cambia la topología, hay
  // que ajustar este número.
  app.set('trust proxy', 2);

  app.use(pinoHttp({
    logger,
    autoLogging: {
      ignore: (req) => req.method === 'OPTIONS',
    },
    redact: ['req.headers.authorization', 'req.headers.cookie'],
  }));

  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json());

  app.use(createHttpMetrics());

  app.use('/api', authRoutes);
  app.use('/api', consumosRoutes);
  app.use('/api', facturasRoutes);
  app.use('/api', facturasSuministrosRoutes);
  app.use('/api', adminRoutes);
  app.use('/api', adminAerotermiaRoutes);
  app.use('/api', adminReglasCorreoRoutes);
  app.use('/api', adminFacturacionRoutes);
  app.use('/api', auditoriaRoutes);
  app.use('/api', juntasRoutes);
  app.use('/api', contadoresRoutes);
  app.use('/api', estadoRoutes);
  app.use('/api', electricidadRoutes);
  app.use('/api', docsRoutes);
  if (config.mockEmail) {
    app.use('/api', testRoutes);
  }

  return app;
}
