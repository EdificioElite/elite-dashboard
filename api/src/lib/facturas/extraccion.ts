import * as cheerio from 'cheerio';
import type { AdjuntoCorreo, PDFExtraido } from './tipos';

const BYTES_POR_MB = 1024 * 1024;
const TIMEOUT_DESCARGA_MS = 30_000;
const NOMBRE_PDF_POR_DEFECTO = 'factura.pdf';
const FIRMA_PDF = '%PDF';

export type FuncionFetch = (url: string, init: RequestInit) => Promise<Response>;

function esPDF(adjunto: AdjuntoCorreo): boolean {
  const tipo = (adjunto.tipo ?? '').toLowerCase();
  return tipo === 'application/pdf' || adjunto.nombre.toLowerCase().endsWith('.pdf');
}

/**
 * Devuelve todos los adjuntos que son PDF y casan con el patrón de nombre
 * (si lo hay), descartando los que superan `maxMb`.
 */
export function extraerPDFsAdjuntos(
  adjuntos: AdjuntoCorreo[],
  patron: string | null,
  maxMb: number,
): PDFExtraido[] {
  const regex = patron ? new RegExp(patron, 'i') : null;
  const limite = maxMb * BYTES_POR_MB;

  return adjuntos
    .filter(esPDF)
    .filter((adjunto) => regex === null || regex.test(adjunto.nombre))
    .filter((adjunto) => adjunto.contenido.length <= limite)
    .map((adjunto) => ({ nombre: adjunto.nombre, contenido: adjunto.contenido }));
}

function nombreDesdeUrl(url: URL): string {
  const ultimo = url.pathname.split('/').filter(Boolean).pop() ?? '';
  const nombre = decodeURIComponent(ultimo);
  return nombre.toLowerCase().endsWith('.pdf') ? nombre : NOMBRE_PDF_POR_DEFECTO;
}

function esRespuestaPDF(respuesta: Response): boolean {
  const tipo = (respuesta.headers.get('content-type') ?? '').toLowerCase();
  return tipo === '' || tipo.includes('pdf') || tipo.includes('octet-stream');
}

function longitudDeclarada(respuesta: Response): number | null {
  const cabecera = respuesta.headers.get('content-length');
  if (cabecera === null) return null;
  const longitud = Number.parseInt(cabecera, 10);
  return Number.isFinite(longitud) && longitud >= 0 ? longitud : null;
}

/**
 * Sigue el primer enlace que casa con `selector`, lo descarga y comprueba que
 * es un PDF real (content-type compatible y firma `%PDF`). Devuelve `null` si
 * no hay enlace, si la descarga falla o si lo descargado no es un PDF.
 */
export async function extraerPDFDeEnlace(
  html: string,
  selector: string | null,
  baseUrl: string | null | undefined,
  fetchFn: FuncionFetch,
  maxMb: number,
): Promise<PDFExtraido | null> {
  if (!selector) return null;

  try {
    const $ = cheerio.load(html);
    const href = $(selector).first().attr('href');
    if (!href) return null;

    const url = new URL(href, baseUrl ?? undefined);
    const respuesta = await fetchFn(url.toString(), {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_DESCARGA_MS),
    });
    if (!respuesta.ok || !esRespuestaPDF(respuesta)) return null;

    const limite = maxMb * BYTES_POR_MB;
    const declarada = longitudDeclarada(respuesta);
    if (declarada !== null && declarada > limite) return null;

    const contenido = Buffer.from(await respuesta.arrayBuffer());
    if (contenido.length === 0 || contenido.length > limite) return null;
    if (contenido.subarray(0, FIRMA_PDF.length).toString('latin1') !== FIRMA_PDF) return null;

    return { nombre: nombreDesdeUrl(url), contenido };
  } catch {
    return null;
  }
}
