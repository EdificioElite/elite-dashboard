import { beforeEach, describe, it, expect, vi } from 'vitest';

// El test inyecta `extraerPDFs`, así que el contenido del PDF es un stub
// (`%PDF`) que `pdf-parse` no sabe leer. Igual que IMAP, Drive y Postgres, el
// registro de parsers se sustituye por un fake configurable para probar solo
// el pipeline (incluidos parser desconocido y parser que lanza).
const parserFake = vi.hoisted(() => ({
  modo: 'ok' as 'ok' | 'desconocido' | 'error',
  llamadas: [] as string[],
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
  getParser: vi.fn((nombre: string) => {
    parserFake.llamadas.push(nombre);
    if (parserFake.modo === 'desconocido') return null;
    return {
      nombre,
      parse: async () => {
        if (parserFake.modo === 'error') throw new Error('PDF roto');
        return { ...parserFake.datos };
      },
    };
  }),
}));

import { getParser } from '../lib/facturas/parsers';
import {
  construirClave,
  construirNombreArchivo,
  ingestarFacturas,
  nombreEnColision,
} from '../lib/facturas/ingesta';
import { config } from '../config';
import { register } from '@prometheus-io/client';
import {
  facturasEmailsTotal,
  facturasIngestasTotal,
  facturasParserErroresTotal,
  facturasPdfsTotal,
} from '../lib/metrics';
import { etiquetasDe } from './etiquetas';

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
  existeArchivo: vi.fn(async () => false),
  upsertFactura: vi.fn(async () => {}),
  obtenerDriveFileId: vi.fn(async () => null),
  marcarEmail: vi.fn(async () => {}),
  actualizarSincronizacion: vi.fn(async () => {}),
  existeEmail: vi.fn(async () => false),
  ahora: () => new Date('2026-12-13T10:00:00Z'),
  // Desactivado por defecto en los tests para no depender de la config ni de
  // la red; los tests del respaldo inyectan su propio fake.
  geminiFallback: undefined,
  ...over,
});

beforeEach(() => {
  parserFake.modo = 'ok';
  parserFake.llamadas = [];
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
      claseFactura: 'consumo',
    }));
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ messageId: '<a@b>', estado: 'procesado' }));
    expect(getParser).toHaveBeenCalledWith('excom-internet');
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

  it('no aborta la pasada si falla un correo y sigue con el siguiente', async () => {
    const cerrar = vi.fn(async () => {});
    const d = deps({
      crearImap: vi.fn(async () => ({
        buscar: vi.fn(async () => [
          { uid: 1, messageId: '<a@b>', remitente: 'facturas@excom.es', asunto: 'Factura', fecha: new Date('2026-12-02'), uidValidity: 1n, carpeta: 'INBOX' },
          { uid: 2, messageId: '<c@d>', remitente: 'facturas@excom.es', asunto: 'Factura', fecha: new Date('2026-12-03'), uidValidity: 1n, carpeta: 'INBOX' },
        ]),
        descargar: vi.fn(async () => ({ text: null, html: null, attachments: [] })),
        cerrar,
      })),
      existeEmail: vi.fn(async (messageId: string) => {
        if (messageId === '<a@b>') throw new Error('DB caída');
        return false;
      }),
    });

    const res = await ingestarFacturas(d);

    expect(res.errores).toBe(1);
    expect(res.facturas).toBe(1);
    // El correo cuyo `existeEmail` falló no se marca: no consume intentos y se
    // reintenta en la siguiente pasada sin perder la factura.
    expect(d.marcarEmail).toHaveBeenCalledTimes(1);
    expect(d.marcarEmail).not.toHaveBeenCalledWith(expect.objectContaining({ messageId: '<a@b>' }));
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ messageId: '<c@d>', estado: 'procesado' }));
    expect(cerrar).toHaveBeenCalledTimes(1);
  });

  it('reutiliza el PDF ya archivado y no lo vuelve a subir a Drive', async () => {
    parserFake.datos.numeroFactura = 'FE-1';
    const d = deps({ obtenerDriveFileId: vi.fn(async () => 'pdf-existente') });
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(1);
    expect(d.obtenerDriveFileId).toHaveBeenCalledWith('internet:FE-1');
    expect(d.subirPDF).not.toHaveBeenCalled();
    // Al reutilizar no se comprueba el nombre: el archivo ya está archivado.
    expect(d.existeArchivo).not.toHaveBeenCalled();
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      clave: 'internet:FE-1', driveFileId: 'pdf-existente',
    }));
  });

  it('no reutiliza el PDF si la clave no identifica la factura (solo tipo y mes)', async () => {
    const d = deps({ obtenerDriveFileId: vi.fn(async () => 'pdf-de-otra-factura') });
    const res = await ingestarFacturas(d);

    expect(res.facturas).toBe(1);
    expect(d.obtenerDriveFileId).not.toHaveBeenCalled();
    expect(d.subirPDF).toHaveBeenCalledTimes(1);
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      clave: 'internet:2026-12', driveFileId: 'pdf-1',
    }));
  });

  it('registra dos facturas ilegibles de correos distintos sin pisarse ni perder PDFs', async () => {
    parserFake.datos.periodoInicio = null;
    parserFake.datos.periodoFin = null;
    parserFake.datos.confianza = 'baja';

    const filas = new Map<string, any>();
    let subida = 0;
    const d = deps({
      crearImap: vi.fn(async () => ({
        buscar: vi.fn(async () => [
          { uid: 1, messageId: '<ilegible-1@excom.es>', remitente: 'facturas@excom.es', asunto: 'Factura', fecha: new Date('2026-12-02'), uidValidity: 1n, carpeta: 'INBOX' },
          { uid: 2, messageId: '<ilegible-2@excom.es>', remitente: 'facturas@excom.es', asunto: 'Factura', fecha: new Date('2026-12-03'), uidValidity: 1n, carpeta: 'INBOX' },
        ]),
        descargar: vi.fn(async () => ({ text: null, html: null, attachments: [] })),
        cerrar: vi.fn(async () => {}),
      })),
      subirPDF: vi.fn(async () => `pdf-${++subida}`),
      upsertFactura: vi.fn(async (fila: any) => { filas.set(fila.clave, fila); }),
    });

    const res = await ingestarFacturas(d);

    expect(res.facturas).toBe(2);
    expect(d.subirPDF).toHaveBeenCalledTimes(2);
    expect(d.obtenerDriveFileId).not.toHaveBeenCalled();
    expect(filas.size).toBe(2);

    const claves = [...filas.keys()];
    expect(claves).toHaveLength(2);
    expect(new Set(claves).size).toBe(2);
    expect(claves).toEqual([
      'internet:email:ilegible-1@excom.es:factura.pdf',
      'internet:email:ilegible-2@excom.es:factura.pdf',
    ]);

    const driveIds = [...filas.values()].map((fila) => fila.driveFileId);
    expect(new Set(driveIds).size).toBe(2);
  });

  it('añade el número de factura al nombre del PDF si ya existe en la carpeta', async () => {
    parserFake.datos.numeroFactura = 'FE-2';
    const d = deps({ existeArchivo: vi.fn(async () => true) });

    await ingestarFacturas(d);

    expect(d.existeArchivo).toHaveBeenCalledWith('Internet', '2026-12.pdf');
    expect(d.subirPDF).toHaveBeenCalledWith(expect.any(Buffer), '2026-12_FE-2.pdf', 'Internet');
  });

  it('desambigua nombre y clave de dos facturas del mismo mes en un correo', async () => {
    const subidos = new Set<string>();
    const claves: string[] = [];
    const d = deps({
      extraerPDFs: vi.fn(async () => [
        { nombre: 'a.pdf', contenido: Buffer.from('%PDF') },
        { nombre: 'b.pdf', contenido: Buffer.from('%PDF') },
      ]),
      existeArchivo: vi.fn(async (_carpeta: string, nombre: string) => subidos.has(nombre)),
      subirPDF: vi.fn(async (_contenido: Buffer, nombre: string) => {
        subidos.add(nombre);
        return `id-${subidos.size}`;
      }),
      upsertFactura: vi.fn(async (fila: any) => { claves.push(fila.clave); }),
    });

    const res = await ingestarFacturas(d);

    expect(res.facturas).toBe(2);
    expect(subidos.size).toBe(2);
    expect(claves).toHaveLength(2);
    expect(claves[0]).not.toBe(claves[1]);

    const nombres = d.subirPDF.mock.calls.map((llamada: any[]) => llamada[1]);
    expect(nombres[0]).toBe('2026-12.pdf');
    expect(nombres[1]).toMatch(/^2026-12_[0-9a-f]{8}\.pdf$/);
  });

  it('abre la carpeta de cada regla y aplica solo sus reglas', async () => {
    const mensajeA = { uid: 1, messageId: '<a@b>', remitente: 'facturas@excom.es', asunto: 'Factura', fecha: new Date('2026-12-02'), uidValidity: 1n, carpeta: 'Facturas' };
    const mensajeB = { uid: 2, messageId: '<c@d>', remitente: 'facturas@excom.es', asunto: 'Factura', fecha: new Date('2026-12-03'), uidValidity: 1n, carpeta: config.imapFolder };
    const buscar = vi.fn(async (_desde: Date, carpeta: string) =>
      carpeta === 'Facturas' ? [mensajeA] : [mensajeB]);

    const d = deps({
      cargarReglas: vi.fn(async () => [
        { ...regla, id: 1, nombre: 'Internet Excom', carpetaImap: 'Facturas' },
        { ...regla, id: 2, nombre: 'Internet Inbox', carpetaImap: null, prioridad: 30 },
      ]),
      crearImap: vi.fn(async () => ({
        buscar,
        descargar: vi.fn(async () => ({ text: null, html: null, attachments: [] })),
        cerrar: vi.fn(async () => {}),
      })),
    });

    const res = await ingestarFacturas(d);

    expect(res.correos).toBe(2);
    expect(buscar).toHaveBeenCalledWith(expect.any(Date), 'Facturas');
    expect(buscar).toHaveBeenCalledWith(expect.any(Date), config.imapFolder);
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ messageId: '<a@b>', reglaId: 1 }));
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ messageId: '<c@d>', reglaId: 2 }));
  });

  it('marca error si la regla apunta a un parser desconocido', async () => {
    parserFake.modo = 'desconocido';
    const d = deps();
    const res = await ingestarFacturas(d);
    expect(res.errores).toBe(1);
    expect(res.facturas).toBe(0);
    expect(d.subirPDF).not.toHaveBeenCalled();
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({
      estado: 'error', motivo: 'Parser desconocido: excom-internet',
    }));
    expect(getParser).toHaveBeenCalledWith('excom-internet');
  });

  it('marca error si el parser no puede leer el PDF', async () => {
    parserFake.modo = 'error';
    const d = deps();
    const res = await ingestarFacturas(d);
    expect(res.errores).toBe(1);
    expect(res.facturas).toBe(0);
    expect(d.subirPDF).not.toHaveBeenCalled();
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({
      estado: 'error', motivo: 'PDF roto',
    }));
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

  it('hace única la clave cuando no hay número ni periodo', () => {
    const sinPeriodo = {
      tipo: 'internet' as const, numeroFactura: null, referencia: null,
      periodoInicio: null, periodoFin: null,
    };

    expect(construirClave({ ...sinPeriodo, messageId: '<a/b@c>', nombrePdf: 'factura 1.pdf' }))
      .toBe('internet:email:a-b@c:factura-1.pdf');
    expect(construirClave({ ...sinPeriodo, messageId: '<a/b@c>', nombrePdf: 'factura 1.pdf' }))
      .toBe('internet:email:a-b@c:factura-1.pdf');
    // Mismo correo, otro PDF: clave distinta.
    expect(construirClave({ ...sinPeriodo, messageId: '<a/b@c>', nombrePdf: 'factura 2.pdf' }))
      .toBe('internet:email:a-b@c:factura-2.pdf');
    // Otro correo con el mismo nombre: clave distinta.
    expect(construirClave({ ...sinPeriodo, messageId: '<d@e>', nombrePdf: 'factura 1.pdf' }))
      .toBe('internet:email:d@e:factura-1.pdf');
    // Sin messageId no se genera una clave vacía ni degenerada.
    expect(construirClave(sinPeriodo)).toBe('internet:email:sin-id:factura');
  });

  it('sufija el nombre para resolver colisiones (spec §11.2)', () => {
    expect(nombreEnColision('2026-12.pdf', 'FE-2')).toBe('2026-12_FE-2.pdf');
    expect(nombreEnColision('2026-10-01_2026-11-30.pdf', 'a/b c'))
      .toBe('2026-10-01_2026-11-30_a-b-c.pdf');
    expect(nombreEnColision('2026-12.pdf', '')).toBe('2026-12_duplicado.pdf');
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

  it('usa el respaldo Gemini si el parser da confianza baja y deja la factura en revisar', async () => {
    parserFake.datos.confianza = 'baja';
    parserFake.datos.importe = null;
    parserFake.datos.datos = { ocr: true };
    const geminiFallback = vi.fn(async () => ({
      numeroFactura: null,
      referencia: null,
      periodoInicio: '2026-11-01',
      periodoFin: '2026-11-30',
      fechaEmision: null,
      importe: 20.6,
      consumo: null,
      unidadConsumo: null,
      datos: { gemini: true },
      confianza: 'media' as const,
    }));
    const d = deps({ geminiFallback });

    const res = await ingestarFacturas(d);

    expect(res.facturas).toBe(1);
    expect(geminiFallback).toHaveBeenCalledTimes(1);
    expect(geminiFallback).toHaveBeenCalledWith(expect.any(Buffer), expect.objectContaining({ regla }));
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      periodoInicio: '2026-11-01',
      periodoFin: '2026-11-30',
      importe: 20.6,
      datos: { gemini: true },
      estado: 'revisar',
      motivoEstado: 'campos incompletos',
    }));
  });

  it('no llama al respaldo Gemini si el parser ya da confianza alta', async () => {
    const geminiFallback = vi.fn(async () => null);
    const d = deps({ geminiFallback });

    await ingestarFacturas(d);

    expect(geminiFallback).not.toHaveBeenCalled();
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({ estado: 'procesada' }));
  });

  it('llama al respaldo si falta el importe aunque la confianza no sea baja', async () => {
    parserFake.datos.confianza = 'alta';
    parserFake.datos.importe = null;
    const geminiFallback = vi.fn(async () => ({
      numeroFactura: null,
      referencia: null,
      periodoInicio: '2026-12-01',
      periodoFin: '2026-12-31',
      fechaEmision: null,
      importe: 59.9,
      consumo: null,
      unidadConsumo: null,
      datos: { gemini: true },
      confianza: 'alta' as const,
    }));
    const d = deps({ geminiFallback });

    await ingestarFacturas(d);

    expect(geminiFallback).toHaveBeenCalledTimes(1);
    // El respaldo siempre deja confianza media -> revisar.
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      importe: 59.9,
      estado: 'revisar',
    }));
  });

  it('conserva el resultado del parser si el respaldo devuelve null o lanza', async () => {
    parserFake.datos.confianza = 'baja';
    parserFake.datos.importe = null;

    const dNull = deps({ geminiFallback: vi.fn(async () => null) });
    const resNull = await ingestarFacturas(dNull);
    expect(resNull.errores).toBe(0);
    expect(dNull.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      datos: {},
      estado: 'revisar',
    }));

    const dError = deps({
      geminiFallback: vi.fn(async () => {
        throw new Error('Gemini caído');
      }),
    });
    const resError = await ingestarFacturas(dError);
    expect(resError.errores).toBe(0);
    expect(resError.facturas).toBe(1);
    expect(dError.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      importe: null,
      estado: 'revisar',
    }));
    expect(dError.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({
      estado: 'procesado',
    }));
  });

  it('resuelve la línea por datos.contrato si la referencia es el CUPS', async () => {
    parserFake.datos.referencia = 'ES 0022 0000 0133 3432 EV';
    parserFake.datos.datos = { contrato: '898418392' };
    const d = deps({
      cargarReglas: vi.fn(async () => [
        { ...regla, tipo: 'electricidad', proveedor: 'iberdrola', parser: 'iberdrola-electricidad' },
      ]),
      cargarLineas: vi.fn(async () => [
        { id: 1, tipo: 'electricidad', referencia: '898418392', nombre: 'Aerotermia', carpetaDrive: 'Electricidad/Aerotermia', color: null, activa: true },
      ]),
    });

    await ingestarFacturas(d);

    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({ lineaId: 1 }));
  });

  it('usa la fecha de emisión como periodo si la factura no trae periodo', async () => {
    parserFake.datos.referencia = '898418392';
    parserFake.datos.periodoInicio = null;
    parserFake.datos.periodoFin = null;
    parserFake.datos.fechaEmision = '2025-11-03';
    const d = deps({
      cargarReglas: vi.fn(async () => [
        { ...regla, tipo: 'electricidad', proveedor: 'iberdrola', parser: 'iberdrola-electricidad' },
      ]),
      cargarLineas: vi.fn(async () => [
        { id: 1, tipo: 'electricidad', referencia: '898418392', nombre: 'Aerotermia', carpetaDrive: 'Electricidad/Aerotermia', color: null, activa: true },
      ]),
    });

    await ingestarFacturas(d);

    expect(d.upsertFactura).toHaveBeenCalledWith(
      expect.objectContaining({
        periodoInicio: '2025-11-03',
        periodoFin: '2025-11-03',
        nombreArchivo: '2025-11.pdf',
        claseFactura: 'especial',
      }),
    );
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

  it('descarta el correo sin regla sin guardar metadatos y cierra IMAP', async () => {
    const cerrar = vi.fn(async () => {});
    const d = deps({
      cargarReglas: vi.fn(async () => [{ ...regla, remitente: 'iberdrola' }]),
      crearImap: vi.fn(async () => ({
        buscar: vi.fn(async () => [{ uid: 1, messageId: '<a@b>', remitente: 'otro@x.es', asunto: 'Nada', fecha: new Date('2026-12-02'), uidValidity: 1n, carpeta: 'INBOX' }]),
        descargar: vi.fn(),
        cerrar,
      })),
    });
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(0);
    expect(d.marcarEmail).not.toHaveBeenCalled();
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

describe('ingestarFacturas: métricas', () => {
  beforeEach(() => register.resetMetrics());

  it('cuenta el correo procesado, la factura y el PDF subido', async () => {
    const d = deps();
    await ingestarFacturas(d);

    const emails = (await facturasEmailsTotal.get()).values;
    expect(emails.find((v) => v.labels.resultado === 'procesado')?.value).toBe(1);

    const ingestas = (await facturasIngestasTotal.get()).values;
    expect(ingestas.find((v) => v.labels.tipo === 'internet')?.value).toBe(1);

    const pdfs = (await facturasPdfsTotal.get()).values;
    expect(pdfs.find((v) => v.labels.resultado === 'subido')?.value).toBe(1);
  });

  it('cuenta el PDF reutilizado y no cuenta el correo sin regla', async () => {
    parserFake.datos.numeroFactura = 'FE-1';
    await ingestarFacturas(deps({ obtenerDriveFileId: vi.fn(async () => 'pdf-existente') }));

    const pdfs = (await facturasPdfsTotal.get()).values;
    expect(pdfs.find((v) => v.labels.resultado === 'reutilizado')?.value).toBe(1);

    register.resetMetrics();
    await ingestarFacturas(deps({
      cargarReglas: vi.fn(async () => [{ ...regla, remitente: 'iberdrola' }]),
      crearImap: vi.fn(async () => ({
        buscar: vi.fn(async () => [{ uid: 1, messageId: '<a@b>', remitente: 'otro@x.es', asunto: 'Nada', fecha: new Date('2026-12-02'), uidValidity: 1n, carpeta: 'INBOX' }]),
        descargar: vi.fn(),
        cerrar: vi.fn(async () => {}),
      })),
    }));
    const emails = (await facturasEmailsTotal.get()).values;
    expect(emails.find((v) => v.labels.resultado === 'ignorado')).toBeUndefined();
  });

  it('cuenta el error de parser y el correo con error', async () => {
    parserFake.modo = 'error';
    await ingestarFacturas(deps());

    const errores = (await facturasParserErroresTotal.get()).values;
    expect(
      errores.find(
        (v) => etiquetasDe(v).tipo === 'internet' && etiquetasDe(v).parser === 'excom-internet',
      )?.value,
    ).toBe(1);

    const emails = (await facturasEmailsTotal.get()).values;
    expect(emails.find((v) => v.labels.resultado === 'error')?.value).toBe(1);
  });
});
