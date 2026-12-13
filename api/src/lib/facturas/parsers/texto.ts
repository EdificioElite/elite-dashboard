import { PDFParse } from 'pdf-parse';

/**
 * Extrae el texto de un PDF y lo normaliza para que los parsers puedan
 * trabajar con expresiones regulares estables: los espacios duros (`\u00A0`)
 * pasan a espacios normales y cualquier secuencia de espacios, tabuladores o
 * saltos de línea se colapsa en un único espacio.
 */
export async function extraerTextoPDF(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    // `pageJoiner` evita que pdf-parse intercale marcas de página (`-- 1/2 --`)
    // en el texto, que romperían los patrones de los parsers.
    const { text } = await parser.getText({ pageJoiner: ' ' });
    return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
  } finally {
    await parser.destroy();
  }
}
