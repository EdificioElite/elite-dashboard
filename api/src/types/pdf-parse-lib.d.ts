/**
 * Tipos para la entrada interna de `pdf-parse` v1.
 *
 * Importamos `pdf-parse/lib/pdf-parse.js` en vez del paquete raíz porque
 * `index.js` ejecuta un bloque de depuración cuando `module.parent` no existe
 * (por ejemplo bajo Vitest/ESM) e intenta leer un fixture inexistente.
 *
 * El buffer se pasa como `Uint8Array` (copia exacta de los bytes) porque un
 * `Buffer` de Node puede ser una vista sobre el pool compartido.
 */
declare module 'pdf-parse/lib/pdf-parse.js' {
  interface ResultadoPdfParse {
    numpages: number;
    numrender: number;
    info: unknown;
    metadata: unknown;
    version: string;
    text: string;
  }

  function pdf(data: Uint8Array | Buffer): Promise<ResultadoPdfParse>;

  export = pdf;
}
