import { describe, it, expect, vi } from 'vitest';
import { repararConsumosPendientes } from '../lib/facturas/reparacion';
import type { FacturaSinConsumo } from '../lib/facturas/repositorio';
import type { DatosFactura, ParserFactura } from '../lib/facturas/tipos';

const FACTURA: FacturaSinConsumo = {
  id: 'factura-1',
  proveedor: 'iberdrola',
  driveFileId: 'drive-1',
  datos: { ivaPorcentaje: 21 },
};

function datosFactura(consumo: number | null): DatosFactura {
  return {
    numeroFactura: 'FE-1',
    referencia: '123',
    periodoInicio: '2026-06-01',
    periodoFin: '2026-06-30',
    fechaEmision: '2026-07-01',
    importe: 1744.77,
    consumo,
    unidadConsumo: consumo === null ? null : 'kWh',
    datos: { diasFacturados: 30 },
    confianza: 'alta',
  };
}

function parserCon(datos: DatosFactura): ParserFactura {
  return {
    nombre: 'iberdrola-electricidad',
    parse: vi.fn(async () => datos),
  } as unknown as ParserFactura;
}

describe('repararConsumosPendientes', () => {
  it('rellena el consumo y marca la fila como revisada', async () => {
    const actualizar = vi.fn(async () => undefined);
    const resultado = await repararConsumosPendientes({
      cargarPendientes: async () => [FACTURA],
      descargarPDF: async () => Buffer.from('%PDF-1.4'),
      obtenerParser: () => parserCon(datosFactura(12525)),
      actualizar,
    });

    expect(resultado).toEqual({ pendientes: 1, reparadas: 1, revisadas: 0, errores: 0 });
    expect(actualizar).toHaveBeenCalledWith('factura-1', 12525, 'kWh', {
      ivaPorcentaje: 21,
      diasFacturados: 30,
      consumoRevisado: true,
    });
  });

  it('marca como revisada si el parser no encuentra consumo', async () => {
    const actualizar = vi.fn(async () => undefined);
    const resultado = await repararConsumosPendientes({
      cargarPendientes: async () => [FACTURA],
      descargarPDF: async () => Buffer.from('%PDF-1.4'),
      obtenerParser: () => parserCon(datosFactura(null)),
      actualizar,
    });

    expect(resultado).toEqual({ pendientes: 1, reparadas: 0, revisadas: 1, errores: 0 });
    expect(actualizar).toHaveBeenCalledWith('factura-1', null, null, {
      ivaPorcentaje: 21,
      diasFacturados: 30,
      consumoRevisado: true,
    });
  });

  it('no actualiza ni marca si falla la descarga de Drive', async () => {
    const actualizar = vi.fn(async () => undefined);
    const resultado = await repararConsumosPendientes({
      cargarPendientes: async () => [FACTURA],
      descargarPDF: async () => {
        throw new Error('Drive caído');
      },
      obtenerParser: () => parserCon(datosFactura(12525)),
      actualizar,
    });

    expect(resultado).toEqual({ pendientes: 1, reparadas: 0, revisadas: 0, errores: 1 });
    expect(actualizar).not.toHaveBeenCalled();
  });

  it('cuenta error si no hay parser para el proveedor', async () => {
    const actualizar = vi.fn(async () => undefined);
    const descargarPDF = vi.fn(async () => Buffer.from('%PDF-1.4'));
    const resultado = await repararConsumosPendientes({
      cargarPendientes: async () => [FACTURA],
      descargarPDF,
      obtenerParser: () => null,
      actualizar,
    });

    expect(resultado).toEqual({ pendientes: 1, reparadas: 0, revisadas: 0, errores: 1 });
    expect(descargarPDF).not.toHaveBeenCalled();
    expect(actualizar).not.toHaveBeenCalled();
  });

  it('no lanza si falla la consulta de pendientes', async () => {
    const resultado = await repararConsumosPendientes({
      cargarPendientes: async () => {
        throw new Error('DB caída');
      },
    });

    expect(resultado).toEqual({ pendientes: 0, reparadas: 0, revisadas: 0, errores: 1 });
  });
});
