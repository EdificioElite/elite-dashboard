import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('dotenv', () => ({
  default: { config: () => ({ parsed: {} }) },
  config: () => ({ parsed: {} }),
}));

const original = {
  NODE_ENV: process.env.NODE_ENV,
  JWT_SECRET: process.env.JWT_SECRET,
  CONTADORES_INGEST_USER: process.env.CONTADORES_INGEST_USER,
  CONTADORES_INGEST_PASSWORD: process.env.CONTADORES_INGEST_PASSWORD,
  DOCS_JWT_SECRET: process.env.DOCS_JWT_SECRET,
  SCHEDULER_ENABLED: process.env.SCHEDULER_ENABLED,
  DATADIS_USER: process.env.DATADIS_USER,
  DATADIS_PASSWORD: process.env.DATADIS_PASSWORD,
  DATADIS_BASE_URL: process.env.DATADIS_BASE_URL,
};

function restoreEnv(name: keyof typeof original, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function baseProduccion() {
  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = 'a'.repeat(32);
  process.env.CONTADORES_INGEST_USER = 'cme3100user';
  process.env.CONTADORES_INGEST_PASSWORD = 'secret';
  process.env.DOCS_JWT_SECRET = 'd'.repeat(32);
  process.env.SCHEDULER_ENABLED = 'true';
  process.env.DATADIS_USER = 'usuario';
  process.env.DATADIS_PASSWORD = 'secreto';
  process.env.DATADIS_BASE_URL = 'https://datadis.es';
}

describe('validateConfig', () => {
  beforeEach(() => {
    vi.resetModules();
    for (const name of Object.keys(original) as Array<keyof typeof original>) {
      delete process.env[name];
    }
  });

  afterEach(() => {
    for (const name of Object.keys(original) as Array<keyof typeof original>) {
      restoreEnv(name, original[name]);
    }
    vi.resetModules();
  });

  it('no lanza fuera de producción sin JWT_SECRET', async () => {
    process.env.NODE_ENV = 'development';
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).not.toThrow();
  });

  it('lanza error si falta JWT_SECRET en producción', async () => {
    process.env.NODE_ENV = 'production';
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).toThrow(/JWT_SECRET/);
  });

  it('lanza error si JWT_SECRET es demasiado corto en producción', async () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'corto';
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).toThrow(/al menos 32 caracteres/);
  });

  it('no lanza con una configuración de producción válida', async () => {
    baseProduccion();
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).not.toThrow();
  });

  it('lanza error si falta DOCS_JWT_SECRET en producción', async () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.CONTADORES_INGEST_USER = 'cme3100user';
    process.env.CONTADORES_INGEST_PASSWORD = 'secret';
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).toThrow(/DOCS_JWT_SECRET/);
  });

  it('lanza error si DOCS_JWT_SECRET es demasiado corto en producción', async () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.CONTADORES_INGEST_USER = 'cme3100user';
    process.env.CONTADORES_INGEST_PASSWORD = 'secret';
    process.env.DOCS_JWT_SECRET = 'corto';
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).toThrow(/al menos 32 caracteres/);
  });

  it('lanza error si faltan credenciales de contadores en producción', async () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a'.repeat(32);
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).toThrow(/CONTADORES_INGEST_USER/);
  });

  it('rechaza un DATADIS_BASE_URL que no es Datadis en producción', async () => {
    baseProduccion();
    process.env.DATADIS_BASE_URL = 'http://mock-datadis:4010';
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).toThrow(/DATADIS_BASE_URL/);
  });

  it('exige credenciales de Datadis con el planificador activo', async () => {
    baseProduccion();
    delete process.env.DATADIS_USER;
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).toThrow(/DATADIS_USER/);
  });
});

describe('config IMAP', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('IMAP_HOST', undefined);
    vi.stubEnv('IMAP_PORT', undefined);
    vi.stubEnv('IMAP_SECURE', undefined);
    vi.stubEnv('IMAP_USER', undefined);
    vi.stubEnv('IMAP_PASS', undefined);
    vi.stubEnv('IMAP_FOLDER', undefined);
    vi.stubEnv('SMTP_USER', undefined);
    vi.stubEnv('SMTP_PASS', undefined);
    vi.stubEnv('FACTURAS_LOOKBACK_DAYS', undefined);
    vi.stubEnv('FACTURAS_MAX_PDF_MB', undefined);
    vi.stubEnv('FACTURAS_PARSER_FALLBACK', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('usa Gmail y la carpeta auto por defecto', async () => {
    const { config } = await import('../config');
    expect(config.imapHost).toBe('imap.gmail.com');
    expect(config.imapPort).toBe(993);
    expect(config.imapSecure).toBe(true);
    expect(config.imapFolder).toBe('auto');
    expect(config.facturasLookbackDays).toBe(1300);
    expect(config.facturasMaxPdfMb).toBe(15);
    expect(config.facturasParserFallback).toBe('none');
  });

  it('hereda usuario y contraseña del SMTP si no hay IMAP_*', async () => {
    vi.stubEnv('SMTP_USER', 'comunidad@example.com');
    vi.stubEnv('SMTP_PASS', 'app-password');
    const { config } = await import('../config');
    expect(config.imapUser).toBe('comunidad@example.com');
    expect(config.imapPass).toBe('app-password');
  });

  it('prioriza IMAP_USER e IMAP_PASS sobre el SMTP', async () => {
    vi.stubEnv('SMTP_USER', 'smtp@example.com');
    vi.stubEnv('SMTP_PASS', 'smtp-pass');
    vi.stubEnv('IMAP_USER', 'imap@example.com');
    vi.stubEnv('IMAP_PASS', 'imap-pass');
    const { config } = await import('../config');
    expect(config.imapUser).toBe('imap@example.com');
    expect(config.imapPass).toBe('imap-pass');
  });

  it('respeta los overrides de IMAP y facturas', async () => {
    vi.stubEnv('IMAP_HOST', 'imap.example.com');
    vi.stubEnv('IMAP_PORT', '1993');
    vi.stubEnv('IMAP_SECURE', 'false');
    vi.stubEnv('IMAP_FOLDER', 'Facturas');
    vi.stubEnv('FACTURAS_LOOKBACK_DAYS', '30');
    vi.stubEnv('FACTURAS_MAX_PDF_MB', '5');
    vi.stubEnv('FACTURAS_PARSER_FALLBACK', 'iberdrola');
    const { config } = await import('../config');
    expect(config.imapHost).toBe('imap.example.com');
    expect(config.imapPort).toBe(1993);
    expect(config.imapSecure).toBe(false);
    expect(config.imapFolder).toBe('Facturas');
    expect(config.facturasLookbackDays).toBe(30);
    expect(config.facturasMaxPdfMb).toBe(5);
    expect(config.facturasParserFallback).toBe('iberdrola');
  });
});

describe('config de facturación de aerotermia', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('FACTURACION_FUENTE_RECIBOS', undefined);
    vi.stubEnv('FACTURACION_ADMIN_EMAIL', undefined);
    vi.stubEnv('FACTURACION_ADMIN_CC', undefined);
    vi.stubEnv('ADMIN_EMAIL', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('usa legacy por defecto y sin destinatario administrativo', async () => {
    const { config } = await import('../config');
    expect(config.facturacionFuenteRecibos).toBe('legacy');
    expect(config.facturacionAdminEmail).toBe('');
    expect(config.facturacionAdminCc).toBe('');
  });

  it('lee fuente nueva, admin email y cc desde variables propias', async () => {
    vi.stubEnv('FACTURACION_FUENTE_RECIBOS', 'nueva');
    vi.stubEnv('FACTURACION_ADMIN_EMAIL', 'facturacion@example.com');
    vi.stubEnv('FACTURACION_ADMIN_CC', 'cc@example.com');
    const { config } = await import('../config');
    expect(config.facturacionFuenteRecibos).toBe('nueva');
    expect(config.facturacionAdminEmail).toBe('facturacion@example.com');
    expect(config.facturacionAdminCc).toBe('cc@example.com');
  });

  it('usa ADMIN_EMAIL como fallback del destinatario administrativo', async () => {
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.com');
    const { config } = await import('../config');
    expect(config.facturacionAdminEmail).toBe('admin@example.com');
  });

  it('prioriza FACTURACION_ADMIN_EMAIL sobre ADMIN_EMAIL', async () => {
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.com');
    vi.stubEnv('FACTURACION_ADMIN_EMAIL', 'facturacion@example.com');
    const { config } = await import('../config');
    expect(config.facturacionAdminEmail).toBe('facturacion@example.com');
  });

  it('falla en validateConfig si FACTURACION_FUENTE_RECIBOS no es legacy ni nueva', async () => {
    vi.stubEnv('FACTURACION_FUENTE_RECIBOS', 'otra');
    const { validateConfig } = await import('../config');
    expect(() => validateConfig()).toThrow(/FACTURACION_FUENTE_RECIBOS/);
  });

  it('acepta legacy y nueva en validateConfig', async () => {
    const modulo = await import('../config');
    expect(() => modulo.validateConfig()).not.toThrow();
    vi.stubEnv('FACTURACION_FUENTE_RECIBOS', 'nueva');
    vi.resetModules();
    const recargado = await import('../config');
    expect(() => recargado.validateConfig()).not.toThrow();
  });
});
