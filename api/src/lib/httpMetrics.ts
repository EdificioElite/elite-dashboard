import promBundle from 'express-prom-bundle';
import { clientFromRequest } from './metrics';

// @prometheus-io/client registra las métricas en un registro global: crear el middleware
// dos veces en el mismo proceso lanza "metric already registered". Se cachea
// para que createApp() se pueda usar varias veces (tests, arranque, etc.).
let httpMetrics: ReturnType<typeof promBundle> | null = null;

export function createHttpMetrics() {
  if (httpMetrics) return httpMetrics;
  httpMetrics = promBundle({
    includeMethod: true,
    includePath: true,
    includeStatusCode: true,
    includeUp: true,
    metricsPath: '/metrics',
    normalizePath: [
      [/^\/api\/admin\/vecinos\/[^/]+$/, '/api/admin/vecinos/:piso'],
      [/^\/api\/admin\/vecinos\/[^/]+\/facturas$/, '/api/admin/vecinos/:piso/facturas'],
      [/^\/api\/admin\/usuarios\/\d+$/, '/api/admin/usuarios/:id'],
      [/^\/api\/admin\/usuarios\/\d+\/password$/, '/api/admin/usuarios/:id/password'],
      [/^\/api\/admin\/aerotermia\/consumos$/, '/api/admin/aerotermia/consumos'],
      [/^\/api\/admin\/aerotermia\/facturas$/, '/api/admin/aerotermia/facturas'],
      [/^\/api\/admin\/aerotermia\/facturas\/[^/]+\/descargar$/, '/api/admin/aerotermia/facturas/:id_factura/descargar'],
      [/^\/api\/facturas\/[^/]+\/descargar$/, '/api/facturas/:id_factura/descargar'],
      [/^\/api\/admin\/aerotermia\/cop$/, '/api/admin/aerotermia/cop'],
      [/^\/api\/juntas\/\d+$/, '/api/juntas/:id'],
      [/^\/api\/admin\/juntas\/\d+$/, '/api/admin/juntas/:id'],
      [/^\/api\/electricidad\/resumen$/, '/api/electricidad/resumen'],
      [/^\/api\/electricidad\/series$/, '/api/electricidad/series'],
    ],
    customLabels: { client: '' },
    transformLabels: (labels, req) => {
      labels.client = clientFromRequest(req);
    },
    autoregister: true,
  });
  return httpMetrics;
}
