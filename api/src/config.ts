import dotenv from 'dotenv';
dotenv.config();

export type FacturacionFuenteRecibos = 'legacy' | 'nueva';

function validarFuenteRecibosFacturacion(): FacturacionFuenteRecibos {
  const fuente = process.env.FACTURACION_FUENTE_RECIBOS || 'legacy';
  if (fuente !== 'legacy' && fuente !== 'nueva') {
    throw new Error(
      `FACTURACION_FUENTE_RECIBOS inválido: "${fuente}". Valores permitidos: legacy, nueva.`,
    );
  }
  return fuente;
}

// Fallo duro en producción si JWT_SECRET no está bien configurado.
// Se llama explícitamente al arrancar la API (index.ts), NO al importar
// el módulo, para no romper otros consumidores (p. ej. migrate.ts).
export function validateConfig(): void {
  validarFuenteRecibosFacturacion();
  if (process.env.NODE_ENV !== 'production') return;

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      'JWT_SECRET no está definido. Es obligatorio configurarlo en producción.',
    );
  }
  if (secret.length < 32) {
    throw new Error(
      'JWT_SECRET es demasiado corto. Debe tener al menos 32 caracteres en producción.',
    );
  }
  if (!process.env.CONTADORES_INGEST_USER || !process.env.CONTADORES_INGEST_PASSWORD) {
    throw new Error(
      'CONTADORES_INGEST_USER y CONTADORES_INGEST_PASSWORD son obligatorios en producción.',
    );
  }

  const docsSecret = process.env.DOCS_JWT_SECRET;
  if (!docsSecret) {
    throw new Error(
      'DOCS_JWT_SECRET no está definido. Es obligatorio configurarlo en producción.',
    );
  }
  if (docsSecret.length < 32) {
    throw new Error(
      'DOCS_JWT_SECRET es demasiado corto. Debe tener al menos 32 caracteres en producción.',
    );
  }

  if (process.env.SCHEDULER_ENABLED !== 'false') {
    if (!process.env.DATADIS_USER || !process.env.DATADIS_PASSWORD) {
      throw new Error(
        'DATADIS_USER y DATADIS_PASSWORD son obligatorios con el planificador activo en producción.',
      );
    }
    const baseUrl = process.env.DATADIS_BASE_URL || 'https://datadis.es';
    if (baseUrl !== 'https://datadis.es') {
      throw new Error(
        'DATADIS_BASE_URL debe ser https://datadis.es en producción; el mock solo se usa en dev.',
      );
    }
  }
}

export const config = {
  port: +(process.env.PORT || '3001'),
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/elite',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  corsOrigin: process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((o) => {
        const trimmed = o.trim();
        if (trimmed.includes('*')) {
          const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '[^.]+');
          return new RegExp(`^${escaped}$`);
        }
        return trimmed;
      })
    : 'http://localhost:5173',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  adminEmail: process.env.ADMIN_EMAIL || '',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  mockEmail: process.env.MOCK_EMAIL === 'true',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleRefreshToken: process.env.GOOGLE_REFRESH_TOKEN || '',
  googleDriveFolderId: process.env.GOOGLE_DRIVE_FOLDER_ID || '',
  imapHost: process.env.IMAP_HOST || 'imap.gmail.com',
  imapPort: Number(process.env.IMAP_PORT || 993),
  imapSecure: (process.env.IMAP_SECURE || 'true') !== 'false',
  imapUser: process.env.IMAP_USER || process.env.SMTP_USER || '',
  imapPass: process.env.IMAP_PASS || process.env.SMTP_PASS || '',
  // `auto` descubre la carpeta `\All` con LIST (el nombre depende del idioma
  // del buzón: `[Gmail]/All Mail`, `[Gmail]/Todos`, `[Google Mail]/All Mail`...)
  imapFolder: process.env.IMAP_FOLDER || 'auto',
  facturasLookbackDays: Number(process.env.FACTURAS_LOOKBACK_DAYS || 1300),
  facturasMaxPdfMb: Number(process.env.FACTURAS_MAX_PDF_MB || 15),
  facturasParserFallback: process.env.FACTURAS_PARSER_FALLBACK || 'none',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  facturasEmailEnabled: process.env.FACTURAS_EMAIL_ENABLED !== 'false',
  facturacionFuenteRecibos: (process.env.FACTURACION_FUENTE_RECIBOS ||
    'legacy') as FacturacionFuenteRecibos,
  facturacionAdminEmail:
    process.env.FACTURACION_ADMIN_EMAIL || process.env.ADMIN_EMAIL || '',
  facturacionAdminCc: process.env.FACTURACION_ADMIN_CC || '',
  contadoresIngestUser: process.env.CONTADORES_INGEST_USER || '',
  contadoresIngestPassword: process.env.CONTADORES_INGEST_PASSWORD || '',
  contadoresUptimeUrl: process.env.CONTADORES_UPTIME_URL || '',
  contadoresStaleMinutes: +(process.env.CONTADORES_STALE_MINUTES || '120'),
  contadoresMissingMinutes: +(process.env.CONTADORES_MISSING_MINUTES || '15'),
  contadoresStoppedMinutes: +(process.env.CONTADORES_STOPPED_MINUTES || '30'),
  appVersion: process.env.APP_VERSION || 'dev',
  schedulerEnabled: process.env.SCHEDULER_ENABLED !== 'false',
  schedulerTimezone: process.env.SCHEDULER_TIMEZONE || 'Europe/Madrid',
  datadisUser: process.env.DATADIS_USER || '',
  datadisPassword: process.env.DATADIS_PASSWORD || '',
  datadisBaseUrl: process.env.DATADIS_BASE_URL || 'https://datadis.es',
  datadisDistributorCode: process.env.DATADIS_DISTRIBUTOR_CODE || '5',
  datadisPointType: process.env.DATADIS_POINT_TYPE || '4',
  datadisTimeoutMs: +(process.env.DATADIS_TIMEOUT_MS || '30000'),
  docsJwtSecret: process.env.DOCS_JWT_SECRET || 'dev-docs-secret-change-me',
};
