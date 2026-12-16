import { Counter, Gauge, register } from '@prometheus-io/client';
import type { Request } from 'express';

export function clientFromRequest(req: Request): string {
  const ua = String(req.headers['user-agent'] ?? '');
  return ua.startsWith('HomeAssistant/') ? 'home-assistant' : 'dashboard';
}

export const loginsTotal = new Counter({
  name: 'dashboard_logins_total',
  help: 'Total de intentos de login',
  labelNames: ['client', 'outcome', 'reason'],
});

export const registrationsTotal = new Counter({
  name: 'dashboard_registrations_total',
  help: 'Total de registros de usuarios',
  labelNames: ['client', 'outcome'],
});

export const passwordResetRequestsTotal = new Counter({
  name: 'dashboard_password_reset_requests_total',
  help: 'Total de solicitudes de reset de contraseña',
  labelNames: ['client', 'email_found'],
});

export const passwordResetsTotal = new Counter({
  name: 'dashboard_password_resets_total',
  help: 'Total de resets de contraseña completados',
  labelNames: ['client', 'outcome', 'reason'],
});

export const refreshTokensTotal = new Counter({
  name: 'dashboard_refresh_tokens_total',
  help: 'Total de refrescos de token',
  labelNames: ['client', 'outcome'],
});

export const logoutsTotal = new Counter({
  name: 'dashboard_logouts_total',
  help: 'Total de cierres de sesión',
  labelNames: ['client'],
});

export const verifyTokensTotal = new Counter({
  name: 'dashboard_verify_tokens_total',
  help: 'Total de verificaciones de token de email',
  labelNames: ['client', 'outcome'],
});

export const invitesTotal = new Counter({
  name: 'dashboard_invites_total',
  help: 'Total de invitaciones enviadas',
  labelNames: ['client', 'outcome'],
});

export const adminUsersTotal = new Counter({
  name: 'dashboard_admin_users_total',
  help: 'Total de acciones de admin sobre usuarios',
  labelNames: ['client', 'action', 'outcome'],
});

export const adminVecinosTotal = new Counter({
  name: 'dashboard_admin_vecinos_total',
  help: 'Total de acciones de admin sobre vecinos',
  labelNames: ['client', 'action', 'outcome'],
});

export const juntasTotal = new Counter({
  name: 'dashboard_juntas_total',
  help: 'Total de acciones sobre actas de juntas',
  labelNames: ['client', 'action', 'outcome'],
});

export const facturasDescargasTotal = new Counter({
  name: 'dashboard_facturas_descargas_total',
  help: 'Total de descargas de facturas',
  labelNames: ['client', 'scope'],
});

export const juntasDescargasTotal = new Counter({
  name: 'dashboard_juntas_descargas_total',
  help: 'Total de descargas de actas de juntas',
  labelNames: ['client'],
});

export const contadoresIngestTotal = new Counter({
  name: 'dashboard_contadores_ingest_total',
  help: 'Total de ingestas de contadores procesadas',
  labelNames: ['outcome'],
});

export const facturasEmailsTotal = new Counter({
  name: 'dashboard_facturas_emails_total',
  help: 'Correos de facturas procesados',
  labelNames: ['resultado'],
});

export const facturasIngestasTotal = new Counter({
  name: 'dashboard_facturas_ingestas_total',
  help: 'Facturas registradas',
  labelNames: ['tipo'],
});

export const facturasParserErroresTotal = new Counter({
  name: 'dashboard_facturas_parser_errores_total',
  help: 'Errores de parser al leer un PDF de factura',
  labelNames: ['tipo', 'parser'],
});

export const facturasPdfsTotal = new Counter({
  name: 'dashboard_facturas_pdfs_total',
  help: 'PDFs de facturas subidos o reutilizados',
  labelNames: ['resultado'],
});

export const facturasSuministrosDescargasTotal = new Counter({
  name: 'dashboard_facturas_suministros_descargas_total',
  help: 'Total de descargas de PDFs de facturas de suministros',
  labelNames: ['client'],
});

/** Valor puntual de un contador de ingesta exportado por el proceso hijo. */
export interface ContadorFacturasSnapshot {
  name: string;
  labels: Record<string, string>;
  value: number;
}

const CONTADORES_FACTURAS: ReadonlyArray<{
  name: string;
  labels: readonly string[];
  contador: Counter<string>;
}> = [
  {
    name: 'dashboard_facturas_emails_total',
    labels: ['resultado'],
    contador: facturasEmailsTotal,
  },
  {
    name: 'dashboard_facturas_ingestas_total',
    labels: ['tipo'],
    contador: facturasIngestasTotal,
  },
  {
    name: 'dashboard_facturas_parser_errores_total',
    labels: ['tipo', 'parser'],
    contador: facturasParserErroresTotal,
  },
  {
    name: 'dashboard_facturas_pdfs_total',
    labels: ['resultado'],
    contador: facturasPdfsTotal,
  },
];

/**
 * Exporta los cuatro contadores que se incrementan en el proceso hijo de
 * ingesta de facturas. El resto de métricas se quedan fuera a propósito.
 */
export async function exportarContadoresFacturas(): Promise<ContadorFacturasSnapshot[]> {
  const snapshot: ContadorFacturasSnapshot[] = [];

  for (const { name, contador } of CONTADORES_FACTURAS) {
    const metrica = await contador.get();
    for (const { labels, value } of metrica.values) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const etiquetas: Record<string, string> = {};
      for (const [clave, valor] of Object.entries(labels)) {
        if (typeof valor === 'string') etiquetas[clave] = valor;
        else if (typeof valor === 'number') etiquetas[clave] = String(valor);
      }
      snapshot.push({ name, labels: etiquetas, value });
    }
  }

  return snapshot;
}

function etiquetasValidas(
  labels: unknown,
  esperadas: readonly string[],
): Record<string, string> | null {
  if (typeof labels !== 'object' || labels === null || Array.isArray(labels)) return null;

  const entrada = labels as Record<string, unknown>;
  const claves = Object.keys(entrada);
  if (claves.length !== esperadas.length) return null;

  const etiquetas: Record<string, string> = {};
  for (const clave of esperadas) {
    const valor = entrada[clave];
    if (typeof valor !== 'string') return null;
    etiquetas[clave] = valor;
  }
  return etiquetas;
}

/**
 * Vuelca en los contadores del proceso padre el snapshot recibido por IPC.
 * Ignora silenciosamente nombres desconocidos, valores no válidos y etiquetas
 * que no coinciden con las del contador.
 */
export function aplicarContadoresFacturas(snapshot: unknown): void {
  if (!Array.isArray(snapshot)) return;

  for (const entrada of snapshot) {
    if (typeof entrada !== 'object' || entrada === null) continue;
    const { name, labels, value } = entrada as Record<string, unknown>;

    if (typeof name !== 'string') continue;
    const definicion = CONTADORES_FACTURAS.find((c) => c.name === name);
    if (!definicion) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;

    const etiquetas = etiquetasValidas(labels, definicion.labels);
    if (!etiquetas) continue;

    try {
      definicion.contador.inc(etiquetas, value);
    } catch {
      // Un snapshot corrupto nunca debe tumbar la tarea en el padre.
    }
  }
}

export const adminReglasTotal = new Counter({
  name: 'dashboard_admin_reglas_total',
  help: 'Total de acciones de admin sobre reglas de correo',
  labelNames: ['action'],
});

export const contadoresFaltantes = new Gauge({
  name: 'dashboard_contadores_faltantes',
  help: 'Contador esperado ausente en la última ingesta (1 = falta)',
  labelNames: ['device_identification'],
});

export const contadoresDesactualizados = new Gauge({
  name: 'dashboard_contadores_desactualizados',
  help: 'Contador con reloj desactualizado (1 = desactualizado)',
  labelNames: ['device_identification'],
});

export const contadoresResetsTotal = new Counter({
  name: 'dashboard_contadores_resets_total',
  help: 'Total de resets/anomalías de acumulado detectados',
  labelNames: ['device_identification'],
});

export const contadoresUltimaIngestaTimestamp = new Gauge({
  name: 'dashboard_contadores_ultima_ingesta_timestamp_seconds',
  help: 'Epoch (segundos) de la última ingesta de contadores exitosa',
});

export const facturacionPeriodosTotal = new Counter({
  name: 'dashboard_facturacion_periodos_total',
  help: 'Total de periodos de facturación emitidos o fallidos',
  labelNames: ['outcome'],
});

export const facturacionIncidenciasTotal = new Counter({
  name: 'dashboard_facturacion_incidencias_total',
  help: 'Total de incidencias de cálculo de facturación registradas',
  labelNames: ['codigo'],
});

export const facturacionRecibosTotal = new Counter({
  name: 'dashboard_facturacion_recibos_total',
  help: 'Total de recibos de facturación procesados',
  labelNames: ['outcome'],
});

export const facturacionReemisionesTotal = new Counter({
  name: 'dashboard_facturacion_reemisiones_total',
  help: 'Total de reemisiones de facturación procesadas',
  labelNames: ['outcome'],
});

export const facturacionConfigTotal = new Counter({
  name: 'dashboard_facturacion_config_total',
  help: 'Total de acciones sobre la configuración de facturación',
  labelNames: ['action'],
});

export const docsTokensTotal = new Counter({
  name: 'dashboard_docs_tokens_total',
  help: 'Total de tokens de documentación emitidos',
  labelNames: ['outcome'],
});

export const tareasEjecucionesTotal = new Counter({
  name: 'dashboard_tareas_ejecuciones_total',
  help: 'Total de ejecuciones de tareas programadas',
  labelNames: ['job', 'outcome'],
});

export const tareasUltimaEjecucionTimestamp = new Gauge({
  name: 'dashboard_tareas_ultima_ejecucion_timestamp_seconds',
  help: 'Epoch (segundos) de la última ejecución de la tarea',
  labelNames: ['job'],
});

export const tareasDuracionSegundos = new Gauge({
  name: 'dashboard_tareas_duracion_segundos',
  help: 'Duración de la última ejecución de la tarea',
  labelNames: ['job'],
});

export const tareasEnCurso = new Gauge({
  name: 'dashboard_tareas_en_curso',
  help: '1 mientras la tarea está en ejecución',
  labelNames: ['job'],
});

export { register };
