import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { getParser } from '../lib/facturas/parsers';
import { PARSER_NAMES } from '../lib/facturas/parsers/nombres';
import { parseTextoExcom } from '../lib/facturas/parsers/excom';
import { extraerTextoPDF } from '../lib/facturas/parsers/texto';
import type { ContextoFactura } from '../lib/facturas/tipos';

const ctx = {
  regla: { parser: 'excom-internet' },
  linea: { nombre: 'Internet' },
  email: { messageId: '<a@b>', fecha: new Date('2026-12-02'), asunto: 'Factura', remitente: 'facturas@excom.es' },
  nombreArchivo: 'factura.pdf',
} as unknown as ContextoFactura;

// PDF mínimo de una página con tres líneas de texto (Helvetica/WinAnsi, el `€`
// va como escape octal `\200`). Generado a mano; no depende de ningún fixture
// binario del repo.
const PDF_EXCOM_BASE64 =
  'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIg' +
  'MCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBv' +
  'YmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA1OTUgODQyXSAvUmVz' +
  'b3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2Jq' +
  'CjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNh' +
  'IC9FbmNvZGluZyAvV2luQW5zaUVuY29kaW5nID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggMTU4' +
  'ID4+CnN0cmVhbQpCVAovRjEgMTIgVGYKNDAgNzYwIFRkCihGYWN0dXJhIGRlIGludGVybmV0IEV4Y29t' +
  'KSBUagowIC0yNCBUZAooUGVyaW9kbyBkZSBmYWN0dXJhY2lvbjogMDEvMTIvMjAyNiAtIDMxLzEyLzIw' +
  'MjYpIFRqCjAgLTI0IFRkCihJbXBvcnRlIHRvdGFsOiA1OSw5MCBcMjAwKSBUagpFVAplbmRzdHJlYW0K' +
  'ZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAw' +
  'MDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMTUgMDAwMDAgbiAKMDAwMDAwMDI0MSAwMDAwMCBuIAowMDAw' +
  'MDAwMzM4IDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgNiAvUm9vdCAxIDAgUiA+PgpzdGFydHhyZWYK' +
  'NTQ3CiUlRU9GCg==';

describe('parser Excom', () => {
  it('extrae periodo e importe del texto', () => {
    const texto = `
      Factura de internet
      Periodo de facturación: 01/12/2026 - 31/12/2026
      Importe total: 59,90 €
    `;
    expect(parseTextoExcom(texto, ctx)).toMatchObject({
      periodoInicio: '2026-12-01',
      periodoFin: '2026-12-31',
      importe: 59.9,
      unidadConsumo: null,
      confianza: 'alta',
    });
  });

  it('marca revisar si falta el importe', () => {
    const texto = 'Periodo de facturación: 01/12/2026 - 31/12/2026';
    expect(parseTextoExcom(texto, ctx)).toMatchObject({ importe: null, confianza: 'baja' });
  });

  it('acepta texto entre "importe total" y los dos puntos', () => {
    const texto =
      'Periodo de facturación: 01/12/2026 - 31/12/2026 Importe total factura: 1.234,56 €';
    expect(parseTextoExcom(texto, ctx)).toMatchObject({
      importe: 1234.56,
      confianza: 'alta',
    });
  });

  it('no inventa consumo en internet', () => {
    const texto =
      'Periodo de facturación: 01/12/2026 - 31/12/2026 Importe total: 59,90 € Consumo: 123 kWh';
    expect(parseTextoExcom(texto, ctx)).toMatchObject({
      consumo: null,
      unidadConsumo: null,
    });
  });

  it('registra el parser por nombre', () => {
    expect(getParser('excom-internet')?.nombre).toBe('excom-internet');
    expect(getParser('no-existe')).toBeNull();
  });

  it('no devuelve propiedades heredadas del prototipo', () => {
    for (const nombre of ['constructor', '__proto__', 'toString']) {
      expect(getParser(nombre)).toBeNull();
    }
  });
});

describe('nombres de parser', () => {
  it('PARSER_NAMES coincide con el registro', () => {
    for (const nombre of PARSER_NAMES) {
      expect(getParser(nombre)?.nombre).toBe(nombre);
    }
    expect(PARSER_NAMES).toHaveLength(3);
  });
});

describe('extraerTextoPDF', () => {
  it('extrae y normaliza el texto de un PDF real', async () => {
    const texto = await extraerTextoPDF(Buffer.from(PDF_EXCOM_BASE64, 'base64'));

    expect(texto).toContain('Periodo de facturacion: 01/12/2026 - 31/12/2026');
    expect(texto).toContain('Importe total: 59,90 €');
    expect(texto).not.toMatch(/\s{2,}/);
    expect(parseTextoExcom(texto, ctx)).toMatchObject({ importe: 59.9, confianza: 'alta' });
  });
});

// La factura real de internet llega como PDF solo-imagen: `pdf-parse` no lee
// la tabla y el cuerpo del correo no trae importe. Este fixture reproduce esa
// limitación con datos falsos (la tabla está dibujada como imagen) para dejar
// documentado el caso `revisar` sin depender de OCR.
describe('PDF de internet solo imagen', () => {
  it('no extrae la tabla y deja la factura en revisión', async () => {
    const pdf = readFileSync(
      join(process.cwd(), 'src', '__tests__', 'fixtures', 'factura-internet-imagen.pdf')
    );
    const texto = await extraerTextoPDF(pdf);

    expect(texto.length).toBeLessThan(20);
    expect(texto).not.toContain('Periodo de facturación');
    expect(texto).not.toContain('Importe total');
    expect(parseTextoExcom(texto, ctx)).toMatchObject({
      periodoInicio: null,
      periodoFin: null,
      importe: null,
      confianza: 'baja',
    });
  });
});
