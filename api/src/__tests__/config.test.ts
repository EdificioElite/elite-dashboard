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
