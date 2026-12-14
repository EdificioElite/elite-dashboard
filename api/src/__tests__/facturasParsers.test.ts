import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { getParser } from '../lib/facturas/parsers';
import { PARSER_NAMES } from '../lib/facturas/parsers/nombres';
import { excomInternet, parseTextoExcom } from '../lib/facturas/parsers/excom';
import { extraerTextoPDF, extraerTextoPDFConOrigen } from '../lib/facturas/parsers/texto';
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

  it('acepta el periodo con guiones de la plantilla antigua', () => {
    const texto =
      'Factura Ventas HELIO NETWORKS cuota 01-08-2025 - 31-08-2025 1 Total Factura 16,53€ 3,47 20,00 €';
    expect(parseTextoExcom(texto, ctx, { ocr: true })).toMatchObject({
      periodoInicio: '2025-08-01',
      periodoFin: '2025-08-31',
      importe: 20,
      confianza: 'media',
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

// La factura real de internet es un PDF solo-imagen: `pdf-parse` solo extrae
// cabecera/texto legal. El texto de este fixture reproduce el OCR real con
// valores falsos (sin datos personales): el periodo va en la línea del
// concepto (`cuota DD/MM/YYYY - DD/MM/YYYY`) y la fila `Total Factura` tiene
// varias columnas; el último importe de la ventana es el total.
describe('parser Excom sobre texto OCR', () => {
  const textoOcr = readFileSync(
    join(process.cwd(), 'src', '__tests__', 'fixtures', 'factura-internet-ocr.txt'),
    'utf8',
  ).replace(/\s+/g, ' ').trim();

  it('extrae periodo y total de la fila Total Factura con confianza media', () => {
    expect(parseTextoExcom(textoOcr, ctx, { ocr: true })).toMatchObject({
      numeroFactura: null,
      referencia: null,
      periodoInicio: '2026-11-01',
      periodoFin: '2026-11-30',
      importe: 20.6,
      consumo: null,
      unidadConsumo: null,
      datos: { ocr: true },
      confianza: 'media',
    });
  });

  it('usa el último importe de la ventana de Total Factura', () => {
    const ventana =
      'Total Factura 10,00 € 12,34 € 56,78 €' + ' relleno'.repeat(60) + ' 99,99 €';
    expect(parseTextoExcom(ventana, ctx, { ocr: true })).toMatchObject({
      importe: 56.78,
    });
  });

  it('deja confianza baja si el OCR no encuentra el total', () => {
    const texto = 'CON -00000 INTERNET cuota 01/11/2026 - 30/11/2026 1 17,02€';
    expect(parseTextoExcom(texto, ctx, { ocr: true })).toMatchObject({
      periodoInicio: '2026-11-01',
      periodoFin: '2026-11-30',
      importe: null,
      confianza: 'baja',
    });
  });

  it('mantiene confianza alta con el texto de pdf-parse', () => {
    const texto =
      'Periodo de facturación: 01/12/2026 - 31/12/2026 Importe total: 59,90 €';
    const datos = parseTextoExcom(texto, ctx);
    expect(datos).toMatchObject({ importe: 59.9, confianza: 'alta' });
    expect(datos.datos).toEqual({});
  });
});

// OCR local real (pdftoppm + tesseract con español) sobre el fixture de imagen
// anonimizado. Se omite si el entorno no tiene las utilidades instaladas.
const hayOcrLocal = (() => {
  try {
    const pdftoppm = spawnSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    if (pdftoppm.status !== 0) return false;
    const langs = spawnSync('tesseract', ['--list-langs'], { encoding: 'utf8' });
    if (langs.status !== 0) return false;
    return /\bspa\b/.test(langs.stdout ?? '');
  } catch {
    return false;
  }
})();

describe('PDF de internet solo imagen con OCR local', () => {
  const rutaPdf = join(
    process.cwd(),
    'src',
    '__tests__',
    'fixtures',
    'factura-internet-imagen.pdf',
  );

  it('pdf-parse solo lee la cabecera (sin OCR)', async () => {
    // Se comprueba el texto de `pdf-parse` sin pasar por el OCR: el PDF no
    // tiene capa de texto y no debe contener la tabla.
    const { default: pdf } = await import('pdf-parse/lib/pdf-parse.js');
    const datos = await pdf(new Uint8Array(readFileSync(rutaPdf)));
    const texto = String(datos.text).replace(/\s+/g, ' ').trim();
    expect(texto.length).toBeLessThan(20);
    expect(texto).not.toContain('Importe total');
  });

  it.skipIf(!hayOcrLocal)(
    'extrae el texto por OCR con origen ocr y el parser da confianza media',
    async () => {
      const pdf = readFileSync(rutaPdf);
      const extraido = await extraerTextoPDFConOrigen(pdf);
      expect(extraido.origen).toBe('ocr');
      expect(extraido.texto).toContain('01/12/2026 - 31/12/2026');
      expect(extraido.texto).toContain('59,90 €');

      const datos = await excomInternet.parse(pdf, ctx);
      expect(datos).toMatchObject({
        periodoInicio: '2026-12-01',
        periodoFin: '2026-12-31',
        importe: 59.9,
        datos: { ocr: true },
        confianza: 'media',
      });
    },
  );

  it('extraerTextoPDF conserva la firma histórica y devuelve el texto', async () => {
    const pdf = readFileSync(rutaPdf);
    const texto = await extraerTextoPDF(pdf);
    if (hayOcrLocal) {
      expect(texto).toContain('Importe total: 59,90 €');
    } else {
      expect(texto.length).toBeLessThan(20);
    }
  });
});
