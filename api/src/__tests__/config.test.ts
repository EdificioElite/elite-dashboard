import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateConfig } from '../config';

afterEach(() => vi.unstubAllEnvs());

function produccion() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
  vi.stubEnv('CONTADORES_INGEST_USER', 'u');
  vi.stubEnv('CONTADORES_INGEST_PASSWORD', 'p');
  vi.stubEnv('DOCS_JWT_SECRET', 'y'.repeat(32));
  vi.stubEnv('DATADIS_USER', 'du');
  vi.stubEnv('DATADIS_PASSWORD', 'dp');
  vi.stubEnv('DATADIS_BASE_URL', 'https://datadis.es');
  vi.stubEnv('SCHEDULER_ENABLED', 'true');
}

describe('validateConfig y Datadis', () => {
  it('rechaza un base URL que no es Datadis en producción', () => {
    produccion();
    vi.stubEnv('DATADIS_BASE_URL', 'http://mock-datadis:4010');
    expect(() => validateConfig()).toThrow(/DATADIS_BASE_URL/);
  });

  it('exige credenciales si el planificador está activo', () => {
    produccion();
    vi.stubEnv('DATADIS_USER', '');
    expect(() => validateConfig()).toThrow(/DATADIS_USER/);
  });
});
