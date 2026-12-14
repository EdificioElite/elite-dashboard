import * as cheerio from 'cheerio';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { AdjuntoCorreo, PDFExtraido } from './tipos';

const BYTES_POR_MB = 1024 * 1024;
const TIMEOUT_DESCARGA_MS = 30_000;
const NOMBRE_PDF_POR_DEFECTO = 'factura.pdf';
const FIRMA_PDF = '%PDF';
const MAX_REDIRECCIONES = 5;

/** Tope de PDFs que se procesan de un solo correo (spec §10.3). */
export const MAX_PDFS_POR_CORREO = 10;

export type FuncionFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Resuelve un nombre de host a sus direcciones. Inyectable para poder probar
 * el filtro SSRF sin depender del DNS real.
 */
export type ResolverDNS = (host: string) => Promise<string[]>;

const resolverPorDefecto: ResolverDNS = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((entrada) => entrada.address);

function esPDF(adjunto: AdjuntoCorreo): boolean {
  const tipo = (adjunto.tipo ?? '').toLowerCase();
  return tipo === 'application/pdf' || adjunto.nombre.toLowerCase().endsWith('.pdf');
}

/**
 * Devuelve los adjuntos que son PDF y casan con el patrón de nombre (si lo
 * hay), descartando los que superan `maxMb`. Como mucho se devuelven
 * `MAX_PDFS_POR_CORREO`: el resto se ignora para no encadenar cientos de
 * parseos y subidas con el lock de la tarea tomado.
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
    .slice(0, MAX_PDFS_POR_CORREO)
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

function ipv4Publica(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return false;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false; // link-local
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a >= 224) return false; // multicast y reservado
  return true;
}

function ipv6Publica(ip: string): boolean {
  const normalizada = ip.toLowerCase();
  if (normalizada === '::' || normalizada === '::1') return false;

  // IPv4 mapeada en IPv6 (`::ffff:192.168.20.50`).
  const mapeada = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalizada);
  if (mapeada) return ipv4Publica(mapeada[1]);

  const primerGrupo = Number.parseInt(normalizada.split(':')[0] || '0', 16);
  if ((primerGrupo & 0xfe00) === 0xfc00) return false; // fc00::/7 (ULA)
  if ((primerGrupo & 0xffc0) === 0xfe80) return false; // fe80::/10 (link-local)
  if ((primerGrupo & 0xff00) === 0xff00) return false; // ff00::/8 (multicast)
  return true;
}

/** `true` si `ip` es una dirección enrutable pública (ni privada ni reservada). */
export function esDireccionPublica(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return ipv4Publica(ip);
  if (version === 6) return ipv6Publica(ip);
  return false;
}

/**
 * `true` si la URL es `http(s)` y todos sus nombres resuelven a direcciones
 * públicas. Cierra el SSRF por enlace: un remitente malicioso no puede hacer
 * que la API pida un host interno.
 */
export async function urlPermitida(
  url: URL,
  resolver: ResolverDNS = resolverPorDefecto,
): Promise<boolean> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (isIP(host)) return esDireccionPublica(host);

  let direcciones: string[];
  try {
    direcciones = await resolver(host);
  } catch {
    return false;
  }

  return direcciones.length > 0 && direcciones.every(esDireccionPublica);
}

function esRedireccion(respuesta: Response): boolean {
  return [301, 302, 303, 307, 308].includes(respuesta.status);
}

/**
 * Descarga la URL validando cada salto: las redirecciones también tienen que
 * apuntar a `http(s)` público, si no un enlace público podría rebotar a la red
 * interna.
 */
async function descargarSeguro(
  url: URL,
  fetchFn: FuncionFetch,
  resolver: ResolverDNS,
): Promise<Response | null> {
  let actual = url;

  for (let salto = 0; salto <= MAX_REDIRECCIONES; salto++) {
    if (!(await urlPermitida(actual, resolver))) return null;

    const respuesta = await fetchFn(actual.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_DESCARGA_MS),
    });

    if (!esRedireccion(respuesta)) return respuesta;

    const destino = respuesta.headers.get('location');
    if (!destino) return null;
    actual = new URL(destino, actual);
  }

  return null;
}

/**
 * Sigue el primer enlace que casa con `selector`, lo descarga y comprueba que
 * es un PDF real (content-type compatible y firma `%PDF`). Devuelve `null` si
 * no hay enlace, si la URL/esquema no está permitido, si la descarga falla o
 * si lo descargado no es un PDF.
 */
export async function extraerPDFDeEnlace(
  html: string,
  selector: string | null,
  baseUrl: string | null | undefined,
  fetchFn: FuncionFetch,
  maxMb: number,
  resolver: ResolverDNS = resolverPorDefecto,
): Promise<PDFExtraido | null> {
  if (!selector) return null;

  try {
    const $ = cheerio.load(html);
    const href = $(selector).first().attr('href');
    if (!href) return null;

    const url = new URL(href, baseUrl ?? undefined);
    const respuesta = await descargarSeguro(url, fetchFn, resolver);
    if (!respuesta || !respuesta.ok || !esRespuestaPDF(respuesta)) return null;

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
