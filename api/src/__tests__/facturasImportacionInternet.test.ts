import { describe, it, expect, vi } from 'vitest';
import { importarFacturasInternet } from '../lib/facturas/importarInternet';
import type { DatosFactura, LineaSuministro } from '../lib/facturas/tipos';

const LINEA: LineaSuministro = {
  id: 7,
  tipo: 'internet',
  referencia: '',
  nombre: 'Internet',
  carpetaDrive: 'Internet',
  color: null,
  activa: true,
};

const AHORA = new Date('2026-12-14T20:00:00.000Z');

function datos(
  periodoInicio: string | null,
  periodoFin: string | null,
  importe: number | null = 20.6,
  confianza: DatosFactura['confianza'] = 'media',
): DatosFactura {
  return {
    numeroFactura: null,
    referencia: null,
    periodoInicio,
    periodoFin,
    fechaEmision: null,
    importe,
    consumo: null,
    unidadConsumo: null,
    datos: { ocr: true },
    confianza,
  };
}

function deps(over: Record<string, unknown> = {}) {
  return {
    listar: async () => [{ id: 'drive-1', nombre: '2025-08.pdf' }],
    descargar: vi.fn(async () => Buffer.from('%PDF-1.4')),
    existeDriveFileId: vi.fn(async () => false),
    existeClave: vi.fn(async () => false),
    parsear: vi.fn(async () => datos('2025-08-01', '2025-08-31')),
    upsert: vi.fn(async () => undefined),
    linea: LINEA,
    ahora: () => AHORA,
    ...over,
  };
}

describe('importarFacturasInternet', () => {
  it('salta un PDF que ya está registrado por drive_file_id', async () => {
    const d = deps({ existeDriveFileId: vi.fn(async () => true) });
    const resultado = await importarFacturasInternet('carpeta', d);

    expect(resultado).toEqual({ encontrados: 1, importados: 0, saltados: 1, errores: 0 });
    expect(d.descargar).not.toHaveBeenCalled();
    expect(d.upsert).not.toHaveBeenCalled();
  });

  it('salta un PDF cuya clave ya existe (por ejemplo, registrada desde el correo)', async () => {
    const d = deps({ existeClave: vi.fn(async () => true) });
    const resultado = await importarFacturasInternet('carpeta', d);

    expect(resultado).toEqual({ encontrados: 1, importados: 0, saltados: 1, errores: 0 });
    expect(d.upsert).not.toHaveBeenCalled();
  });

  it('importa un PDF nuevo con la línea, el fileId y los datos de origen', async () => {
    const d = deps();
    const resultado = await importarFacturasInternet('carpeta', d);

    expect(resultado).toEqual({ encontrados: 1, importados: 1, saltados: 0, errores: 0 });
    expect(d.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        clave: 'internet:2025-08',
        tipo: 'internet',
        proveedor: 'excom',
        lineaId: 7,
        periodoInicio: '2025-08-01',
        periodoFin: '2025-08-31',
        importe: 20.6,
        moneda: 'EUR',
        driveFileId: 'drive-1',
        nombreArchivo: '2025-08.pdf',
        emailMessageId: null,
        estado: 'revisar',
        motivoEstado: 'importado desde Drive',
        claseFactura: 'consumo',
        datos: {
          ocr: true,
          importado: 'n8n',
          importadoEn: '2026-12-14T20:00:00.000Z',
        },
      }),
    );
  });

  it('usa Gemini como respaldo si al parser le falta el periodo', async () => {
    const geminiFallback = vi.fn(async () => datos('2025-08-01', '2025-08-31'));
    const d = deps({
      parsear: vi.fn(async () => datos(null, null, 20, 'baja')),
      geminiFallback,
    });

    const resultado = await importarFacturasInternet('carpeta', d);

    expect(resultado).toEqual({ encontrados: 1, importados: 1, saltados: 0, errores: 0 });
    expect(geminiFallback).toHaveBeenCalledTimes(1);
    expect(d.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        clave: 'internet:2025-08',
        periodoInicio: '2025-08-01',
        periodoFin: '2025-08-31',
      }),
    );
  });

  it('no importa filas incompletas si Gemini tampoco devuelve los campos', async () => {
    const d = deps({
      parsear: vi.fn(async () => datos(null, null, 20, 'baja')),
      geminiFallback: vi.fn(async () => null),
    });

    const resultado = await importarFacturasInternet('carpeta', d);

    expect(resultado).toEqual({ encontrados: 1, importados: 0, saltados: 0, errores: 1 });
    expect(d.upsert).not.toHaveBeenCalled();
  });

  it('no llama a Gemini si el parser ya trae periodo e importe', async () => {
    const geminiFallback = vi.fn();
    const d = deps({ geminiFallback });

    await importarFacturasInternet('carpeta', d);

    expect(geminiFallback).not.toHaveBeenCalled();
  });

  it('loguea solo el motivo del fallo, sin el error completo', async () => {
    const logger = { warn: vi.fn() };
    const d = deps({
      parsear: vi.fn(async () => {
        throw new Error('token secreto');
      }),
      logger,
    });

    const resultado = await importarFacturasInternet('carpeta', d);

    expect(resultado).toEqual({ encontrados: 1, importados: 0, saltados: 0, errores: 1 });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ motivo: 'token secreto', archivo: '2025-08.pdf' }),
      expect.any(String),
    );
    expect(logger.warn.mock.calls[0][0]).not.toHaveProperty('err');
  });

  it('continúa con el siguiente PDF si uno falla al parsear', async () => {
    const d = deps({
      listar: async () => [
        { id: 'drive-1', nombre: '2025-08.pdf' },
        { id: 'drive-2', nombre: '2025-09.pdf' },
      ],
      parsear: vi
        .fn()
        .mockRejectedValueOnce(new Error('PDF roto'))
        .mockResolvedValueOnce(datos('2025-09-01', '2025-09-30')),
    });

    const resultado = await importarFacturasInternet('carpeta', d);

    expect(resultado).toEqual({ encontrados: 2, importados: 1, saltados: 0, errores: 1 });
    expect(d.upsert).toHaveBeenCalledTimes(1);
  });

  it('añade .pdf al nombre de la fila si el archivo de Drive no lo trae', async () => {
    const d = deps({
      listar: async () => [{ id: 'drive-1', nombre: '2026-05' }],
      parsear: vi.fn(async () => datos('2026-05-01', '2026-05-31')),
    });

    await importarFacturasInternet('carpeta', d);

    expect(d.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        clave: 'internet:2026-05',
        nombreArchivo: '2026-05.pdf',
      }),
    );
  });
});
