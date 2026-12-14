// Se importa la implementación y no el `index.js` del paquete: ese `index.js`
// ejecuta un bloque de depuración cuando no hay `module.parent` (Vitest/ESM) y
// revienta al leer un fixture de su repo que no existe.
import pdf from 'pdf-parse/lib/pdf-parse.js';

/**
 * Extrae el texto de un PDF y lo normaliza para que los parsers puedan
 * trabajar con expresiones regulares estables: los espacios duros (`\u00A0`)
 * pasan a espacios normales y cualquier secuencia de espacios, tabuladores o
 * saltos de línea se colapsa en un único espacio.
 *
 * Usa `pdf-parse` v1 (PDF.js en JavaScript puro). La v2 arrastra
 * `@napi-rs/canvas`, cuyo binario nativo tumbaba el proceso en el host.
 */
export async function extraerTextoPDF(buffer: Buffer): Promise<string> {
  // Copia a `Uint8Array`: pdf-parse v1/pdf.js recibe el `ArrayBuffer` subyacente,
  // y un `Buffer` de Node puede ser una vista sobre el pool compartido (con
  // bytes de más antes y después), lo que descoloca los offsets del xref.
  const data = await pdf(new Uint8Array(buffer));
  return data.text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}
