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

/**
 * Expande una IPv6 a sus 8 grupos de 16 bits. Acepta corchetes, `%zona` y la
 * forma con IPv4 al final (`::ffff:192.168.20.50`). Devuelve `null` si no es
 * una IPv6 válida.
 *
 * Sin expandir no se puede saber qué hay realmente detrás de una dirección:
 * `::ffff:192.168.20.50` y `[::ffff:c0a8:1432]` (como la normaliza la URL) son
 * la misma IPv4 privada escrita de dos maneras.
 */
function expandirIPv6(ip: string): number[] | null {
  let texto = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zona = texto.indexOf('%');
  if (zona !== -1) texto = texto.slice(0, zona);
  if (texto === '') return null;

  // IPv4 al final: se convierte en sus dos grupos de 16 bits.
  if (texto.includes('.')) {
    const separador = texto.lastIndexOf(':');
    if (separador === -1) return null;

    const octetos = texto.slice(separador + 1).split('.');
    if (octetos.length !== 4) return null;
    if (!octetos.every((octeto) => /^\d{1,3}$/.test(octeto) && Number(octeto) <= 255)) return null;

    const [a, b, c, d] = octetos.map(Number);
    const alto = ((a << 8) | b).toString(16);
    const bajo = ((c << 8) | d).toString(16);
    texto = `${texto.slice(0, separador)}:${alto}:${bajo}`;
  }

  const partes = texto.split('::');
  if (partes.length > 2) return null;

  const leerGrupos = (parte: string): number[] | null => {
    if (parte === '') return [];
    const grupos: number[] = [];
    for (const grupo of parte.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(grupo)) return null;
      grupos.push(Number.parseInt(grupo, 16));
    }
    return grupos;
  };

  const cabeza = leerGrupos(partes[0]);
  const cola = partes.length === 2 ? leerGrupos(partes[1]) : [];
  if (!cabeza || !cola) return null;

  if (partes.length === 1) return cabeza.length === 8 ? cabeza : null;

  const relleno = 8 - cabeza.length - cola.length;
  if (relleno < 1) return null;
  return [...cabeza, ...new Array<number>(relleno).fill(0), ...cola];
}

function ipv6Publica(ip: string): boolean {
  const grupos = expandirIPv6(ip);
  if (!grupos) return false;

  const [g0, g1, g2, g3, g4, g5, g6, g7] = grupos;
  const primerosCincoCero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;

  // `::` (sin especificar) y `::1` (loopback), también en forma expandida.
  if (primerosCincoCero && grupos.slice(5).every((grupo) => grupo === 0)) return false;
  if (primerosCincoCero && g5 === 0 && g6 === 0 && g7 === 1) return false;

  const ipv4Embebida = `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;

  // IPv4 mapeada (`::ffff:0:0/96`): el destino real es la IPv4 de los últimos
  // 32 bits, así que se valida como IPv4. Sin esto, `::ffff:192.168.20.50`
  // pasaría el filtro y la API pediría un host interno.
  if (primerosCincoCero && g5 === 0xffff) return ipv4Publica(ipv4Embebida);

  // IPv4 compatible (`::/96`, ya descartados `::` y `::1` arriba).
  if (primerosCincoCero && g5 === 0) return ipv4Publica(ipv4Embebida);

  if ((g0 & 0xfe00) === 0xfc00) return false; // fc00::/7 (ULA)
  if ((g0 & 0xffc0) === 0xfe80) return false; // fe80::/10 (link-local)
  if ((g0 & 0xff00) === 0xff00) return false; // ff00::/8 (multicast)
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
