import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
// Se importa la implementación y no el `index.js` del paquete: ese `index.js`
// ejecuta un bloque de depuración cuando no hay `module.parent` (Vitest/ESM) y
// revienta al leer un fixture de su repo que no existe.
import pdf from 'pdf-parse/lib/pdf-parse.js';

const execFileAsync = promisify(execFile);
// Por debajo de este tamaño (o sin etiquetas de factura) el texto extraído no
// parece la factura completa: puede ser un PDF solo-imagen con cabecera legal.
const MIN_TEXTO_PDF = 2500;
const RE_ETIQUETAS_FACTURA = /importe|total|periodo|factura/i;
const OCR_TIMEOUT_MS = 60_000;
const OCR_MAX_BUFFER = 20 * 1024 * 1024;
const OCR_DPI = 200;

/** Normaliza espacios duros, tabuladores y saltos de línea. */
function normalizarTexto(texto: string): string {
  return texto.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Primer intento de lectura local de un PDF: `pdf-parse` v1 (PDF.js en
 * JavaScript puro). La v2 arrastra `@napi-rs/canvas`, cuyo binario nativo
 * tumbaba el proceso en el host.
 */
async function extraerTextoPdfParse(buffer: Buffer): Promise<string> {
  // Copia a `Uint8Array`: pdf-parse v1/pdf.js recibe el `ArrayBuffer` subyacente,
  // y un `Buffer` de Node puede ser una vista sobre el pool compartido (con
  // bytes de más antes y después), lo que descoloca los offsets del xref.
  const data = await pdf(new Uint8Array(buffer));
  return normalizarTexto(data.text);
}

/**
 * Convierte la primera página a PNG con `pdftoppm` y la pasa a texto con
 * `tesseract` (idioma español). Devuelve `null` si falta alguna utilidad o
 * falla: el OCR es un extra que no debe tumbar el parseo.
 */
async function ocrPrimeraPagina(buffer: Buffer): Promise<string | null> {
  let dir: string | null = null;
  try {
    dir = await mkdtemp(join(tmpdir(), 'factura-ocr-'));
    const pdfPath = join(dir, 'factura.pdf');
    const prefijo = join(dir, 'pagina');
    await writeFile(pdfPath, buffer);

    await execFileAsync(
      'pdftoppm',
      [
        '-f',
        '1',
        '-l',
        '1',
        '-r',
        String(OCR_DPI),
        '-png',
        '-singlefile',
        pdfPath,
        prefijo,
      ],
      { timeout: OCR_TIMEOUT_MS },
    );
    const { stdout } = await execFileAsync(
      'tesseract',
      [`${prefijo}.png`, 'stdout', '-l', 'spa'],
      { timeout: OCR_TIMEOUT_MS, maxBuffer: OCR_MAX_BUFFER },
    );
    const texto = normalizarTexto(stdout);
    return texto.length > 0 ? texto : null;
  } catch {
    // `ENOENT` (sin pdftoppm/tesseract), timeout o PDF inválido: se ignora y se
    // conserva el texto de `pdf-parse`.
    return null;
  } finally {
    if (dir) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/** Resultado de extraer el texto de un PDF, indicando de dónde viene. */
export interface TextoPDF {
  texto: string;
  origen: 'pdf' | 'ocr';
}

/**
 * Extrae el texto de un PDF y, si `pdf-parse` devuelve poco texto o no
 * contiene etiquetas de factura (PDF solo-imagen), intenta OCR local de la
 * primera página. Nunca lanza por un fallo de OCR: en ese caso devuelve el
 * texto de `pdf-parse`.
 */
export async function extraerTextoPDFConOrigen(buffer: Buffer): Promise<TextoPDF> {
  const textoPdf = await extraerTextoPdfParse(buffer);
  const necesitaOcr =
    textoPdf.length < MIN_TEXTO_PDF || !RE_ETIQUETAS_FACTURA.test(textoPdf);

  if (necesitaOcr) {
    const textoOcr = await ocrPrimeraPagina(buffer);
    if (textoOcr) return { texto: textoOcr, origen: 'ocr' };
  }

  return { texto: textoPdf, origen: 'pdf' };
}

/**
 * Extrae el texto de un PDF y lo normaliza para que los parsers puedan
 * trabajar con expresiones regulares estables: los espacios duros (`\u00A0`)
 * pasan a espacios normales y cualquier secuencia de espacios, tabuladores o
 * saltos de línea se colapsa en un único espacio. Mantiene la firma histórica:
 * para distinguir PDF de OCR está `extraerTextoPDFConOrigen`.
 */
export async function extraerTextoPDF(buffer: Buffer): Promise<string> {
  const { texto } = await extraerTextoPDFConOrigen(buffer);
  return texto;
}
