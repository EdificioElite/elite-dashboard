import { beforeEach, describe, it, expect, vi } from 'vitest';

// El test inyecta `extraerPDFs`, así que el contenido del PDF es un stub
// (`%PDF`) que `pdf-parse` no sabe leer. Igual que IMAP, Drive y Postgres, el
// registro de parsers se sustituye por un fake para probar solo el pipeline.
const parserFake = vi.hoisted(() => ({
  datos: {
    numeroFactura: null as string | null,
    referencia: null as string | null,
    periodoInicio: '2026-12-01' as string | null,
    periodoFin: '2026-12-31' as string | null,
    fechaEmision: null as string | null,
    importe: 59.9 as number | null,
    consumo: null as number | null,
    unidadConsumo: null as 'kWh' | 'm3' | null,
    datos: {} as Record<string, unknown>,
    confianza: 'alta' as 'alta' | 'media' | 'baja',
  },
}));

vi.mock('../lib/facturas/parsers', () => ({
  getParser: () => ({
    nombre: 'fake',
    parse: async () => ({ ...parserFake.datos }),
  }),
}));

import { construirClave, construirNombreArchivo, ingestarFacturas } from '../lib/facturas/ingesta';

const regla = {
  id: 1, nombre: 'Internet Excom', activa: true, tipo: 'internet', proveedor: 'excom',
  remitente: 'excom', asunto: 'factura', carpetaImap: null, modo: 'enlace',
  adjuntoPatron: null, enlaceSelector: 'a', parser: 'excom-internet', prioridad: 20,
  ultimaSincronizacion: null,
} as const;

const deps = (over: any = {}) => ({
  cargarReglas: vi.fn(async () => [regla]),
  cargarLineas: vi.fn(async () => [{ id: 5, tipo: 'internet', referencia: '', nombre: 'Internet', carpetaDrive: 'Internet', color: null, activa: true }]),
  crearImap: vi.fn(async () => ({
    buscar: vi.fn(async () => [{ uid: 1, messageId: '<a@b>', remitente: 'facturas@excom.es', asunto: 'Factura', fecha: new Date('2026-12-02'), uidValidity: 1n, carpeta: 'INBOX' }]),
    descargar: vi.fn(async () => ({ text: 'Periodo de facturación: 01/12/2026 - 31/12/2026\nImporte total: 59,90 €', html: null, attachments: [] })),
    cerrar: vi.fn(async () => {}),
  })),
  extraerPDFs: vi.fn(async () => [{ nombre: 'factura.pdf', contenido: Buffer.from('%PDF') }]),
  subirPDF: vi.fn(async () => 'pdf-1'),
  upsertFactura: vi.fn(async () => {}),
  marcarEmail: vi.fn(async () => {}),
  actualizarSincronizacion: vi.fn(async () => {}),
  existeEmail: vi.fn(async () => false),
  ahora: () => new Date('2026-12-13T10:00:00Z'),
  ...over,
});

beforeEach(() => {
  parserFake.datos = {
    numeroFactura: null,
    referencia: null,
    periodoInicio: '2026-12-01',
    periodoFin: '2026-12-31',
    fechaEmision: null,
    importe: 59.9,
    consumo: null,
    unidadConsumo: null,
    datos: {},
    confianza: 'alta',
  };
});

describe('ingestarFacturas', () => {
  it('procesa un correo y registra la factura', async () => {
    const d = deps();
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(1);
    expect(d.subirPDF).toHaveBeenCalledWith(expect.any(Buffer), '2026-12.pdf', 'Internet');
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      clave: 'internet:2026-12', tipo: 'internet', importe: 59.9, estado: 'procesada',
    }));
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ messageId: '<a@b>', estado: 'procesado' }));
  });

  it('salta un correo ya procesado', async () => {
    const d = deps({ existeEmail: vi.fn(async () => true) });
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(0);
    expect(d.subirPDF).not.toHaveBeenCalled();
  });

  it('procesa todos los PDFs de un correo', async () => {
    const d = deps({
      extraerPDFs: vi.fn(async () => [
        { nombre: 'a.pdf', contenido: Buffer.from('%PDF') },
        { nombre: 'b.pdf', contenido: Buffer.from('%PDF') },
      ]),
    });
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(2);
    expect(d.subirPDF).toHaveBeenCalledTimes(2);
  });

  it('no aborta si un correo falla; lo marca error', async () => {
    const d = deps({ subirPDF: vi.fn(async () => { throw new Error('Drive caído'); }) });
    const res = await ingestarFacturas(d);
    expect(res.errores).toBe(1);
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ estado: 'error' }));
  });

  it('construye la clave y el nombre del PDF', () => {
    expect(construirClave({
      tipo: 'internet', numeroFactura: null, referencia: null,
      periodoInicio: '2026-12-01', periodoFin: '2026-12-31',
    } as any)).toBe('internet:2026-12');
    expect(construirClave({
      tipo: 'electricidad', numeroFactura: 'FE-1', referencia: '898418392',
      periodoInicio: '2026-10-01', periodoFin: '2026-10-31',
    } as any)).toBe('electricidad:FE-1');
    expect(construirNombreArchivo({
      periodoInicio: '2026-10-01', periodoFin: '2026-11-30',
    } as any)).toBe('2026-10-01_2026-11-30.pdf');
  });
});

describe('ingestarFacturas: estados y limpieza', () => {
  it('marca revisar con motivo si la confianza no es alta', async () => {
    parserFake.datos.confianza = 'media';
    parserFake.datos.importe = null;
    const d = deps();
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(1);
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      estado: 'revisar', motivoEstado: 'campos incompletos',
    }));
  });

  it('marca revisar si no hay línea para la referencia', async () => {
    parserFake.datos.referencia = '999';
    const d = deps();
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(1);
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      estado: 'revisar', motivoEstado: 'línea no identificada', lineaId: null,
    }));
  });

  it('ignora el correo sin regla y cierra IMAP al terminar', async () => {
    const cerrar = vi.fn(async () => {});
    const d = deps({
      cargarReglas: vi.fn(async () => []),
      crearImap: vi.fn(async () => ({
        buscar: vi.fn(async () => [{ uid: 1, messageId: '<a@b>', remitente: 'otro@x.es', asunto: 'Nada', fecha: new Date('2026-12-02'), uidValidity: 1n, carpeta: 'INBOX' }]),
        descargar: vi.fn(),
        cerrar,
      })),
    });
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(0);
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ estado: 'ignorado' }));
    expect(cerrar).toHaveBeenCalledTimes(1);
  });

  it('ignora el correo sin PDF', async () => {
    const d = deps({ extraerPDFs: vi.fn(async () => []) });
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(0);
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({
      estado: 'ignorado', motivo: 'sin PDF',
    }));
  });

  it('usa el nombre de respaldo sin fechas y sanea el messageId', () => {
    expect(construirNombreArchivo({
      periodoInicio: null, periodoFin: null, tipo: 'internet', messageId: '<a/b@c>',
    })).toBe('internet-a-b@c.pdf');
  });
});
