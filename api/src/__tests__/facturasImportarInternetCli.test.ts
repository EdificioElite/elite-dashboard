import { describe, it, expect, vi } from 'vitest';
import {
  ejecutarImportacionCli,
  parseArgs,
} from '../scripts/facturasImportarInternet';
import type { LineaSuministro } from '../lib/facturas/tipos';

const LOGGER = { info: vi.fn(), error: vi.fn() };

const LINEA: LineaSuministro = {
  id: 7,
  tipo: 'internet',
  referencia: '',
  nombre: 'Internet',
  carpetaDrive: 'Internet',
  color: null,
  activa: true,
};

describe('parseArgs', () => {
  it('lee la carpeta y desactiva dry-run por defecto', () => {
    expect(parseArgs(['--carpeta', 'abc'])).toEqual({ carpeta: 'abc', dryRun: false });
  });

  it('reconoce --dry-run en cualquier posición', () => {
    expect(parseArgs(['--dry-run', '--carpeta', 'abc'])).toEqual({
      carpeta: 'abc',
      dryRun: true,
    });
  });

  it('devuelve carpeta null si no se indica', () => {
    expect(parseArgs([])).toEqual({ carpeta: null, dryRun: false });
  });

  it('no consume la siguiente opción como carpeta y conserva dry-run', () => {
    expect(parseArgs(['--carpeta', '--dry-run', '--carpeta', 'abc'])).toEqual({
      carpeta: 'abc',
      dryRun: true,
    });
  });
});

describe('ejecutarImportacionCli', () => {
  it('en dry-run lista pero no importa ni toca la base', async () => {
    const listar = vi.fn(async () => [
      { id: '1', nombre: '2025-08.pdf' },
      { id: '2', nombre: '2025-09.pdf' },
    ]);
    const importar = vi.fn();
    const cargarLineas = vi.fn();

    const codigo = await ejecutarImportacionCli(
      ['--carpeta', 'carpeta', '--dry-run'],
      { listar, importar, cargarLineas, logger: LOGGER },
    );

    expect(codigo).toBe(0);
    expect(listar).toHaveBeenCalledWith('carpeta');
    expect(importar).not.toHaveBeenCalled();
    expect(cargarLineas).not.toHaveBeenCalled();
  });

  it('devuelve 1 y no llama a Drive si falta --carpeta', async () => {
    const listar = vi.fn();

    const codigo = await ejecutarImportacionCli([], { listar, logger: LOGGER });

    expect(codigo).toBe(1);
    expect(listar).not.toHaveBeenCalled();
  });

  it('importa con la línea de Internet activa y devuelve 0', async () => {
    const importar = vi.fn(async () => ({
      encontrados: 1,
      importados: 1,
      saltados: 0,
      errores: 0,
    }));
    const cargarLineas = vi.fn(async () => [
      { ...LINEA, id: 6, activa: false },
      LINEA,
    ]);

    const codigo = await ejecutarImportacionCli(['--carpeta', 'carpeta'], {
      cargarLineas,
      importar,
      logger: LOGGER,
    });

    expect(codigo).toBe(0);
    expect(importar).toHaveBeenCalledWith('carpeta', { linea: LINEA });
  });
});
