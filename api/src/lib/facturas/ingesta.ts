import { createHash } from 'node:crypto';
import { config } from '../../config';
import {
  ensureFolderPath,
  existeArchivoEnCarpeta,
  uploadFacturaPDF,
} from '../googleDrive';
import { crearClienteImap } from '../imapClient';
import type { ImapClient, MensajeImap } from '../imapClient';
import { logger } from '../logger';
import {
  facturasEmailsTotal,
  facturasIngestasTotal,
  facturasParserErroresTotal,
  facturasPdfsTotal,
} from '../metrics';
import { extraerPDFDeEnlace, extraerPDFsAdjuntos } from './extraccion';
import type { FuncionFetch } from './extraccion';
import { extraerFacturaGemini } from './gemini';
import { getParser } from './parsers';
import { elegirRegla, resolverLineaDesdeDatos } from './reglas';
import {
  actualizarSincronizacion,
  cargarLineas,
  cargarReglas,
  existeEmail,
  marcarEmail,
  obtenerDriveFileId,
  upsertFactura,
} from './repositorio';
import type { EmailProcesado, FilaFactura } from './repositorio';
import type {
  ContextoFactura,
  DatosFactura,
  LineaSuministro,
  MensajeCrudo,
  PDFExtraido,
  ReglaCorreo,
  TipoSuministro,
} from './tipos';

const DIA_MS = 24 * 60 * 60 * 1000;
// Al reanudar desde `ultima_sincronizacion` se retroceden dos días para no
// perder correos que llegaron justo antes de la última pasada (IMAP resuelve
// `since` por día, no por hora).
const DIAS_MARGEN = 2;
const CARPETA_RAIZ = 'Facturas suministros';
const MAX_NOMBRE_ARCHIVO = 150;
const MONEDA = 'EUR';

/** Datos mínimos para componer la clave natural de una factura. */
export interface DatosParaClave {
  tipo: TipoSuministro;
  numeroFactura: string | null;
  referencia: string | null;
  periodoInicio: string | null;
  periodoFin: string | null;
  /**
   * Solo se usan cuando no hay número ni periodo: la clave por mes no
   * identifica la factura, así que se desambigua por correo y nombre del PDF.
   */
  messageId?: string | null;
  nombrePdf?: string | null;
}

/** Datos mínimos para nombrar el PDF de una factura. */
export interface DatosParaNombre {
  periodoInicio: string | null;
  periodoFin: string | null;
  tipo?: TipoSuministro;
  messageId?: string;
}

export interface IngestaDeps {
  cargarReglas: () => Promise<ReglaCorreo[]>;
  cargarLineas: () => Promise<LineaSuministro[]>;
  crearImap: () => Promise<ImapClient>;
  extraerPDFs: (
    regla: ReglaCorreo,
    mensajeCrudo: MensajeCrudo,
    remitente: string,
  ) => Promise<PDFExtraido[]>;
  subirPDF: (
    contenido: Buffer,
    nombreArchivo: string,
    carpeta: string,
  ) => Promise<string>;
  /** `true` si ya hay un archivo con ese nombre en la carpeta de Drive. */
  existeArchivo: (carpeta: string, nombreArchivo: string) => Promise<boolean>;
  upsertFactura: (fila: FilaFactura) => Promise<void>;
  obtenerDriveFileId: (clave: string) => Promise<string | null>;
  marcarEmail: (fila: EmailProcesado) => Promise<void>;
  actualizarSincronizacion: (reglaId: number, fecha: Date) => Promise<void>;
  existeEmail: (messageId: string) => Promise<boolean>;
  ahora?: () => Date;
  lookbackDays?: number;
  maxPdfMb?: number;
  fetchFn?: FuncionFetch;
  /**
   * Último recurso tras el parser determinista/OCR: solo se llama si el
   * resultado tiene confianza `baja` o le falta importe o periodo.
   */
  geminiFallback?: (pdf: Buffer, ctx: ContextoFactura) => Promise<DatosFactura | null>;
}

/** Contadores de una pasada de ingesta. */
export interface ResultadoIngesta {
  /** Reglas activas cargadas. */
  reglas: number;
  /** Correos devueltos por IMAP (antes de descartar los ya procesados). */
  correos: number;
  /** Facturas registradas (una por PDF subido y parseado). */
  facturas: number;
  /** Correos que fallaron; no abortan la pasada. */
  errores: number;
}

/** Devuelve `YYYY-MM` si `fecha` es una fecha ISO (`YYYY-MM-DD`). */
function mesDe(fecha: string | null): string | null {
  const valor = fecha?.trim() ?? '';
  return /^\d{4}-\d{2}/.test(valor) ? valor.slice(0, 7) : null;
}

/** Quita del nombre los caracteres que no admiten los sistemas de archivos. */
function sanearNombre(nombre: string): string {
  return nombre
    .replace(/[<>]/g, '')
    .replace(/[/\\:"|?*\u0000-\u001f\u007f]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Recorta el nombre sin perder la extensión `.pdf`. */
function limitarNombre(nombre: string): string {
  if (nombre.length <= MAX_NOMBRE_ARCHIVO) return nombre;
  const base = nombre.toLowerCase().endsWith('.pdf') ? nombre.slice(0, -4) : nombre;
  return `${base.slice(0, MAX_NOMBRE_ARCHIVO - 4)}.pdf`;
}

/**
 * Compone la clave natural de la factura:
 * `tipo:numero_factura` o, si el parser no lo leyó, `tipo:[referencia:]YYYY-MM`
 * con el mes de `periodo_inicio` (o de `periodo_fin` si falta el inicio).
 *
 * Sin número ni periodo la clave por sí sola no identifica la factura (dos
 * correos ilegibles acabarían en la misma fila), así que se añade el
 * `messageId` y el nombre del PDF. `clave` es UNIQUE: sin ese sufijo, la
 * segunda factura ilegible sobrescribía la primera y su PDF se perdía.
 */
export function construirClave(datos: DatosParaClave): string {
  const numeroFactura = datos.numeroFactura?.trim();
  if (numeroFactura) return `${datos.tipo}:${numeroFactura}`;

  const periodo = mesDe(datos.periodoInicio) ?? mesDe(datos.periodoFin);
  const referencia = datos.referencia?.trim();
  const base = [datos.tipo, referencia, periodo]
    .filter((parte): parte is string => Boolean(parte))
    .join(':');

  if (periodo) return base;

  const email = sanearClave(datos.messageId) || 'sin-id';
  const pdf = sanearClave(datos.nombrePdf) || 'factura';
  return `${base}:email:${email}:${pdf}`;
}

/** Quita de la clave los caracteres que solo aportan ruido (`<`, `/`, espacios). */
function sanearClave(valor: string | null | undefined): string {
  return (valor ?? '')
    .trim()
    .replace(/[^A-Za-z0-9@._+-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Solo se reutiliza el `drive_file_id` cuando la clave identifica la factura
 * por sí sola: número de factura o referencia + periodo. Con una clave débil
 * (solo tipo y mes) el archivo ya archivado puede ser de otra factura, así que
 * siempre se sube el PDF de este correo.
 */
export function claveReutilizable(datos: DatosParaClave): boolean {
  if (datos.numeroFactura?.trim()) return true;
  const periodo = mesDe(datos.periodoInicio) ?? mesDe(datos.periodoFin);
  return Boolean(periodo && datos.referencia?.trim());
}

/** Sufijo corto y estable para desambiguar nombres y claves de un mismo mes. */
function sufijoArchivo(datos: DatosFactura, pdf: PDFExtraido, mensaje: MensajeImap): string {
  const numero = datos.numeroFactura?.trim();
  if (numero) return numero;

  return createHash('sha1')
    .update(`${mensaje.messageId}|${pdf.nombre}`)
    .digest('hex')
    .slice(0, 8);
}

/** Añade un sufijo a `YYYY-MM.pdf` → `YYYY-MM_<sufijo>.pdf` (spec §11.2). */
export function nombreEnColision(nombre: string, sufijo: string): string {
  const base = nombre.toLowerCase().endsWith('.pdf') ? nombre.slice(0, -4) : nombre;
  const limpio = sanearNombre(sufijo).replace(/\s+/g, '-') || 'duplicado';
  return limitarNombre(`${base}_${limpio}.pdf`);
}

/**
 * Compone el nombre del PDF: mismo mes `YYYY-MM.pdf`, periodo a caballo entre
 * meses `YYYY-MM-DD_YYYY-MM-DD.pdf` y, sin fechas, `tipo-<messageId>.pdf`.
 */
export function construirNombreArchivo(datos: DatosParaNombre): string {
  const inicio = datos.periodoInicio?.trim() || null;
  const fin = datos.periodoFin?.trim() || null;

  if (inicio && fin) {
    const mesInicio = mesDe(inicio);
    const mesFin = mesDe(fin);
    const nombre =
      mesInicio && mesInicio === mesFin ? `${mesInicio}.pdf` : `${inicio}_${fin}.pdf`;
    return limitarNombre(sanearNombre(nombre));
  }

  const mes = mesDe(inicio ?? fin);
  if (mes) return `${mes}.pdf`;

  const base = [datos.tipo ?? 'factura', datos.messageId]
    .filter((parte): parte is string => Boolean(parte))
    .join('-');
  return limitarNombre(`${sanearNombre(base) || 'factura'}.pdf`);
}

/** Dominio del remitente como base para resolver los enlaces relativos. */
function baseDeRemitente(remitente: string): string | null {
  const arroba = remitente.lastIndexOf('@');
  if (arroba < 0) return null;

  const dominio = remitente.slice(arroba + 1).trim();
  const esDominio = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
  return esDominio.test(dominio) ? `https://${dominio}` : null;
}

async function extraerPDFsPorDefecto(
  regla: ReglaCorreo,
  crudo: MensajeCrudo,
  remitente: string,
  maxPdfMb: number,
  fetchFn: FuncionFetch,
): Promise<PDFExtraido[]> {
  if (regla.modo === 'adjunto') {
    return extraerPDFsAdjuntos(crudo.attachments, regla.adjuntoPatron, maxPdfMb);
  }
  if (!crudo.html) return [];

  const pdf = await extraerPDFDeEnlace(
    crudo.html,
    regla.enlaceSelector,
    baseDeRemitente(remitente),
    fetchFn,
    maxPdfMb,
  );
  return pdf ? [pdf] : [];
}

async function subirPDFPorDefecto(
  contenido: Buffer,
  nombreArchivo: string,
  carpeta: string,
): Promise<string> {
  const carpetaId = await ensureFolderPath([CARPETA_RAIZ, ...tramosCarpeta(carpeta)]);
  return uploadFacturaPDF(contenido, nombreArchivo, carpetaId);
}

function tramosCarpeta(carpeta: string): string[] {
  return carpeta
    .split('/')
    .map((tramo) => tramo.trim())
    .filter(Boolean);
}

async function existeArchivoPorDefecto(
  carpeta: string,
  nombreArchivo: string,
): Promise<boolean> {
  const carpetaId = await ensureFolderPath([CARPETA_RAIZ, ...tramosCarpeta(carpeta)]);
  return existeArchivoEnCarpeta(nombreArchivo, carpetaId);
}

const fetchPorDefecto: FuncionFetch = (url, init) => fetch(url, init);

function depsPorDefecto(over: Partial<IngestaDeps>): IngestaDeps {
  const lookbackDays = over.lookbackDays ?? config.facturasLookbackDays;
  const maxPdfMb = over.maxPdfMb ?? config.facturasMaxPdfMb;
  const fetchFn = over.fetchFn ?? fetchPorDefecto;
  // Gemini solo se construye cuando está explícitamente activado y hay clave;
  // el parser determinista y el OCR local siempre van primero.
  const geminiFallback =
    config.facturasParserFallback === 'gemini' && config.geminiApiKey.trim()
      ? (pdf: Buffer, ctx: ContextoFactura) =>
          extraerFacturaGemini(pdf, { apiKey: config.geminiApiKey, fetchFn: fetchFn as typeof fetch })
      : undefined;

  return {
    cargarReglas,
    cargarLineas,
    crearImap: crearClienteImap,
    extraerPDFs: (regla, crudo, remitente) =>
      extraerPDFsPorDefecto(regla, crudo, remitente, maxPdfMb, fetchFn),
    subirPDF: subirPDFPorDefecto,
    existeArchivo: existeArchivoPorDefecto,
    upsertFactura,
    obtenerDriveFileId,
    marcarEmail,
    actualizarSincronizacion,
    existeEmail,
    ahora: () => new Date(),
    lookbackDays,
    maxPdfMb,
    fetchFn,
    geminiFallback,
    ...over,
  };
}

/**
 * Punto de partida de la búsqueda: el mínimo entre `ultima_sincronizacion - 2
 * días` de cada regla y, para las que nunca se han sincronizado, `ahora -
 * lookbackDays`.
 */
function calcularDesde(
  reglas: ReglaCorreo[],
  ahora: Date,
  lookbackDays: number,
): Date {
  const porDefecto = ahora.getTime() - lookbackDays * DIA_MS;
  if (reglas.length === 0) return new Date(porDefecto);

  const marcas = reglas.map((regla) =>
    regla.ultimaSincronizacion
      ? regla.ultimaSincronizacion.getTime() - DIAS_MARGEN * DIA_MS
      : porDefecto,
  );
  return new Date(Math.min(...marcas));
}

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Si dos PDFs del mismo correo producen la misma clave (dos facturas del mismo
 * mes sin número), la clave se desambigua con el nombre del PDF para que la
 * segunda no sobrescriba a la primera. Con número de factura se deja igual: es
 * la misma factura y el upsert es idempotente.
 */
function desambiguarClave(
  clave: string,
  datos: DatosFactura,
  pdf: PDFExtraido,
  clavesEnCorreo: Set<string>,
): string {
  if (datos.numeroFactura?.trim()) {
    clavesEnCorreo.add(clave);
    return clave;
  }

  let unica = clave;
  if (clavesEnCorreo.has(clave)) {
    const pdfSaneado = sanearClave(pdf.nombre) || 'pdf';
    unica = `${clave}:pdf:${pdfSaneado}`;
    let repeticion = 2;
    while (clavesEnCorreo.has(unica)) {
      unica = `${clave}:pdf:${pdfSaneado}:${repeticion++}`;
    }
  }

  clavesEnCorreo.add(unica);
  return unica;
}

/** Parsea un PDF, lo sube a Drive y registra la factura. */
async function procesarPDF(
  deps: IngestaDeps,
  lineas: LineaSuministro[],
  regla: ReglaCorreo,
  mensaje: MensajeImap,
  pdf: PDFExtraido,
  clavesEnCorreo: Set<string>,
): Promise<void> {
  const parser = getParser(regla.parser);
  if (!parser) {
    facturasParserErroresTotal.inc({ tipo: regla.tipo, parser: regla.parser });
    throw new Error(`Parser desconocido: ${regla.parser}`);
  }

  // El parser necesita el contexto antes de leer las fechas del PDF, así que
  // el nombre provisional es el de respaldo (`tipo-<messageId>.pdf`); el
  // definitivo se compone después con el periodo ya extraído.
  const contexto: ContextoFactura = {
    regla,
    linea: null,
    email: mensaje,
    nombreArchivo: construirNombreArchivo({
      periodoInicio: null,
      periodoFin: null,
      tipo: regla.tipo,
      messageId: mensaje.messageId,
    }),
  };
  let datos: DatosFactura;
  try {
    datos = await parser.parse(pdf.contenido, contexto);
  } catch (error) {
    facturasParserErroresTotal.inc({ tipo: regla.tipo, parser: regla.parser });
    throw error;
  }

  // Respaldo Gemini (opt-in) como último recurso: solo después del parser
  // determinista/OCR y solo si el resultado no está completo. Si el respaldo
  // devuelve datos se usa con confianza `media`, que deja la factura en
  // `revisar`.
  const necesitaRespaldo =
    datos.confianza === 'baja' ||
    datos.importe === null ||
    !datos.periodoInicio ||
    !datos.periodoFin;
  if (necesitaRespaldo && deps.geminiFallback) {
    try {
      const respaldo = await deps.geminiFallback(pdf.contenido, contexto);
      if (respaldo) {
        datos = { ...respaldo, confianza: 'media' };
      }
    } catch (error) {
      logger.warn(
        {
          tipo: regla.tipo,
          parser: regla.parser,
          proveedor: 'gemini',
          resultado: 'error',
          motivo: mensajeDeError(error),
        },
        'Falló el respaldo de Gemini; se conserva el resultado del parser',
      );
    }
  }

  // Un cargo puntual (por ejemplo, cambio de potencia) no trae periodo de
  // facturación ni consumo. Se marca como `especial` para que la futura
  // facturación no lo reparta como una factura de consumo normal.
  const sinPeriodo = !datos.periodoInicio && !datos.periodoFin;
  const claseFactura =
    regla.tipo === 'electricidad' && sinPeriodo && datos.consumo === null
      ? 'especial'
      : 'consumo';

  // Cargos puntuales (por ejemplo, cambio de potencia) no traen periodo de
  // facturación; se usa la fecha de emisión para que aparezcan en su mes.
  if (
    datos.fechaEmision &&
    (!datos.periodoInicio || !datos.periodoFin)
  ) {
    datos = {
      ...datos,
      periodoInicio: datos.periodoInicio ?? datos.fechaEmision,
      periodoFin: datos.periodoFin ?? datos.fechaEmision,
    };
  }

  const linea = resolverLineaDesdeDatos(lineas, regla.tipo, datos);
  const datosClave: DatosParaClave = {
    tipo: regla.tipo,
    numeroFactura: datos.numeroFactura,
    referencia: datos.referencia,
    periodoInicio: datos.periodoInicio,
    periodoFin: datos.periodoFin,
    messageId: mensaje.messageId,
    nombrePdf: pdf.nombre,
  };
  const clave = desambiguarClave(construirClave(datosClave), datos, pdf, clavesEnCorreo);
  const carpeta = linea?.carpetaDrive ?? regla.tipo;
  // Reutiliza el PDF ya archivado si esta factura se registró en una pasada
  // anterior: un correo reintentado no debe duplicar ficheros en Drive. Solo
  // con una clave que identifique la factura: con una clave débil el archivo
  // archivado puede ser de otra factura distinta.
  const driveExistente = claveReutilizable(datosClave)
    ? await deps.obtenerDriveFileId(clave)
    : null;

  let nombreArchivo = construirNombreArchivo({
    periodoInicio: datos.periodoInicio,
    periodoFin: datos.periodoFin,
    tipo: regla.tipo,
    messageId: mensaje.messageId,
  });
  // `YYYY-MM.pdf` se repite en cuanto hay dos facturas del mismo mes (una
  // normal y una rectificativa). Si el nombre ya existe en la carpeta, se
  // añade `_<numero_factura>` (spec §11.2). Al reutilizar el PDF el nombre ya
  // es del archivo archivado: no se toca.
  if (!driveExistente && (await deps.existeArchivo(carpeta, nombreArchivo))) {
    nombreArchivo = nombreEnColision(nombreArchivo, sufijoArchivo(datos, pdf, mensaje));
  }

  let driveFileId: string;
  if (driveExistente) {
    driveFileId = driveExistente;
    facturasPdfsTotal.inc({ resultado: 'reutilizado' });
  } else {
    try {
      driveFileId = await deps.subirPDF(pdf.contenido, nombreArchivo, carpeta);
      facturasPdfsTotal.inc({ resultado: 'subido' });
    } catch (error) {
      facturasPdfsTotal.inc({ resultado: 'error' });
      throw error;
    }
  }

  const estado =
    datos.confianza === 'alta' && linea !== null ? 'procesada' : 'revisar';
  const motivoEstado =
    estado === 'revisar'
      ? linea
        ? 'campos incompletos'
        : 'línea no identificada'
      : null;

  await deps.upsertFactura({
    clave,
    tipo: regla.tipo,
    proveedor: regla.proveedor,
    lineaId: linea?.id ?? null,
    numeroFactura: datos.numeroFactura,
    referencia: datos.referencia,
    periodoInicio: datos.periodoInicio,
    periodoFin: datos.periodoFin,
    fechaEmision: datos.fechaEmision,
    importe: datos.importe,
    moneda: MONEDA,
    consumo: datos.consumo,
    unidadConsumo: datos.unidadConsumo,
    driveFileId,
    nombreArchivo,
    emailMessageId: mensaje.messageId,
    estado,
    motivoEstado,
    claseFactura,
    datos: datos.datos,
  });
  facturasIngestasTotal.inc({ tipo: regla.tipo });
}

/** Agrupa las reglas por carpeta IMAP; `carpeta_imap = NULL` usa la de config. */
function agruparPorCarpeta(
  reglas: ReglaCorreo[],
  carpetaPorDefecto: string,
): Map<string, ReglaCorreo[]> {
  const grupos = new Map<string, ReglaCorreo[]>();

  for (const regla of reglas) {
    const carpeta = regla.carpetaImap?.trim() || carpetaPorDefecto;
    const grupo = grupos.get(carpeta) ?? [];
    grupo.push(regla);
    grupos.set(carpeta, grupo);
  }

  return grupos;
}

/**
 * Procesa un correo con las reglas de su carpeta. Un fallo al comprobar si ya
 * estaba procesado (`existeEmail`) no marca el correo ni consume intentos: una
 * caída de Postgres no debe acabar descartando la factura.
 */
async function procesarMensaje(
  deps: IngestaDeps,
  imap: ImapClient,
  lineas: LineaSuministro[],
  reglas: ReglaCorreo[],
  mensaje: MensajeImap,
  ahora: Date,
  resultado: ResultadoIngesta,
): Promise<void> {
  let regla: ReglaCorreo | null = null;

  // Primero la regla, que es pura y no toca la base de datos. Un correo
  // personal que no casa con ninguna regla se descarta sin guardar su
  // remitente, asunto ni fecha: con una ventana de 1300 días serían miles de
  // filas con metadatos que no hacen falta para la ingesta.
  regla = elegirRegla(reglas, mensaje);
  if (!regla) {
    logger.debug(
      { messageId: mensaje.messageId, resultado: 'sin regla' },
      'Correo sin regla de facturas',
    );
    return;
  }

  try {
    let yaProcesado: boolean;
    try {
      yaProcesado = await deps.existeEmail(mensaje.messageId);
    } catch (error) {
      resultado.errores += 1;
      facturasEmailsTotal.inc({ resultado: 'error' });
      logger.error(
        {
          messageId: mensaje.messageId,
          resultado: 'error',
          motivo: mensajeDeError(error),
        },
        'No se pudo comprobar si el correo de facturas ya estaba procesado',
      );
      return;
    }

    if (yaProcesado) {
      logger.debug(
        { messageId: mensaje.messageId, resultado: 'saltado' },
        'Correo de facturas ya procesado',
      );
      return;
    }

    const crudo = await imap.descargar(mensaje.uid, mensaje.carpeta);
    const pdfs = await deps.extraerPDFs(regla, crudo, mensaje.remitente);

    if (pdfs.length === 0) {
      await deps.marcarEmail({
        messageId: mensaje.messageId,
        reglaId: regla.id,
        fechaCorreo: mensaje.fecha,
        remitente: mensaje.remitente,
        asunto: mensaje.asunto,
        estado: 'ignorado',
        motivo: 'sin PDF',
      });
      logger.info(
        {
          messageId: mensaje.messageId,
          reglaId: regla.id,
          proveedor: regla.proveedor,
          resultado: 'ignorado',
        },
        'Correo de facturas sin PDF',
      );
      facturasEmailsTotal.inc({ resultado: 'ignorado' });
      return;
    }

    const clavesEnCorreo = new Set<string>();
    for (const pdf of pdfs) {
      await procesarPDF(deps, lineas, regla, mensaje, pdf, clavesEnCorreo);
      resultado.facturas += 1;
    }

    await deps.marcarEmail({
      messageId: mensaje.messageId,
      reglaId: regla.id,
      fechaCorreo: mensaje.fecha,
      remitente: mensaje.remitente,
      asunto: mensaje.asunto,
      estado: 'procesado',
    });
    await deps.actualizarSincronizacion(regla.id, ahora);
    logger.info(
      {
        messageId: mensaje.messageId,
        reglaId: regla.id,
        proveedor: regla.proveedor,
        resultado: 'procesado',
      },
      'Correo de facturas procesado',
    );
    facturasEmailsTotal.inc({ resultado: 'procesado' });
  } catch (error) {
    resultado.errores += 1;
    facturasEmailsTotal.inc({ resultado: 'error' });
    const motivo = mensajeDeError(error);
    logger.error(
      {
        messageId: mensaje.messageId,
        reglaId: regla?.id ?? null,
        proveedor: regla?.proveedor,
        resultado: 'error',
        motivo,
      },
      'Error al procesar un correo de facturas',
    );

    try {
      await deps.marcarEmail({
        messageId: mensaje.messageId,
        reglaId: regla?.id ?? null,
        fechaCorreo: mensaje.fecha,
        remitente: mensaje.remitente,
        asunto: mensaje.asunto,
        estado: 'error',
        motivo,
      });
    } catch (marcadoError) {
      logger.error(
        {
          messageId: mensaje.messageId,
          resultado: 'error',
          motivo: mensajeDeError(marcadoError),
        },
        'No se pudo marcar el correo de facturas como error',
      );
    }
  }
}

/**
 * Recorre los correos de facturas pendientes: elige regla, extrae los PDFs,
 * los archiva en Drive y registra cada factura en `facturas_suministro`.
 * La idempotencia la lleva `emails_procesados.message_id`; un correo que falla
 * se marca `error` y la pasada sigue con el siguiente. `existeEmail` solo da
 * por resuelto un `error` que agotó sus reintentos, y antes de subir se
 * reutiliza el `drive_file_id` ya archivado para la misma clave.
 *
 * Las reglas se agrupan por `carpeta_imap` (NULL = `IMAP_FOLDER`): cada
 * carpeta se abre y se busca una sola vez y solo se evalúan sus reglas.
 *
 * Todos los colaboradores (IMAP, Drive, Postgres) son inyectables para poder
 * probar el pipeline sin conexiones reales.
 */
export async function ingestarFacturas(
  overrides: Partial<IngestaDeps> = {},
): Promise<ResultadoIngesta> {
  const deps = depsPorDefecto(overrides);
  const ahora = deps.ahora?.() ?? new Date();
  const reglas = await deps.cargarReglas();
  const lineas = await deps.cargarLineas();
  const imap = await deps.crearImap();

  const resultado: ResultadoIngesta = {
    reglas: reglas.length,
    correos: 0,
    facturas: 0,
    errores: 0,
  };

  try {
    const grupos = agruparPorCarpeta(reglas, config.imapFolder);

    for (const [carpeta, reglasCarpeta] of grupos) {
      const desde = calcularDesde(
        reglasCarpeta,
        ahora,
        deps.lookbackDays ?? config.facturasLookbackDays,
      );
      const mensajes = await imap.buscar(desde, carpeta);
      resultado.correos += mensajes.length;

      for (const mensaje of mensajes) {
        await procesarMensaje(deps, imap, lineas, reglasCarpeta, mensaje, ahora, resultado);
      }
    }
  } finally {
    await imap.cerrar();
  }

  return resultado;
}
