import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('dotenv', () => ({
  default: { config: () => ({ parsed: {} }) },
  config: () => ({ parsed: {} }),
}));

const originalNodeEnv = process.env.NODE_ENV;
const originalJwtSecret = process.env.JWT_SECRET;
const originalContadoresUser = process.env.CONTADORES_INGEST_USER;
const originalContadoresPassword = process.env.CONTADORES_INGEST_PASSWORD;
const originalDocsJwtSecret = process.env.DOCS_JWT_SECRET;

function restoreEnv(name: string, original: string | undefined) {
  if (original === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = original;
  }
}

describe('validateConfig', () => {
  beforeEach(() => {
    vi.resetModules();
    delete process.env.NODE_ENV;
    delete process.env.JWT_SECRET;
    delete process.env.CONTADORES_INGEST_USER;
    delete process.env.CONTADORES_INGEST_PASSWORD;
    delete process.env.DOCS_JWT_SECRET;
  });

  afterEach(() => {
    restoreEnv('NODE_ENV', originalNodeEnv);
    restoreEnv('JWT_SECRET', originalJwtSecret);
    restoreEnv('CONTADORES_INGEST_USER', originalContadoresUser);
    restoreEnv('CONTADORES_INGEST_PASSWORD', originalContadoresPassword);
    restoreEnv('DOCS_JWT_SECRET', originalDocsJwtSecret);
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

  it('no lanza con un JWT_SECRET válido en producción', async () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.CONTADORES_INGEST_USER = 'cme3100user';
    process.env.CONTADORES_INGEST_PASSWORD = 'secret';
    process.env.DOCS_JWT_SECRET = 'd'.repeat(32);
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
});
