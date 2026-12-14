import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { config } from '../config';
import { logger } from './logger';
import type { AdjuntoCorreo, MensajeCrudo } from './facturas/tipos';

export interface MensajeImap {
  uid: number;
  uidValidity: bigint;
  carpeta: string;
  messageId: string;
  remitente: string;
  asunto: string;
  fecha: Date;
}

export interface ImapClient {
  /**
   * Busca los mensajes desde `desde` en `carpeta` (por defecto, `IMAP_FOLDER`).
   * Con `auto` la carpeta se descubre con el flag especial-use `\All`.
   */
  buscar(desde: Date, carpeta?: string): Promise<MensajeImap[]>;
  /** Igual que `buscar`: `auto` resuelve la carpeta `\All` antes de abrirla. */
  descargar(uid: number, carpeta?: string): Promise<MensajeCrudo>;
  cerrar(): Promise<void>;
}

/** Valor de `IMAP_FOLDER`/`carpeta_imap` que significa "descubre la carpeta". */
const CARPETA_AUTO = 'auto';

/**
 * `undefined`, la cadena vacía y `auto` piden descubrir la carpeta; cualquier
 * otro valor es una ruta IMAP real y se usa tal cual.
 */
function esCarpetaAuto(carpeta: string | undefined): boolean {
  return !carpeta || carpeta === CARPETA_AUTO;
}

function normalizarFecha(valor: Date | string | undefined): Date {
  if (valor instanceof Date) return valor;
  if (typeof valor === 'string') return new Date(valor);
  return new Date(0);
}

function normalizarAdjunto(adjunto: {
  filename?: string;
  contentType: string;
  content: Buffer;
}): AdjuntoCorreo {
  return {
    nombre: adjunto.filename ?? '',
    tipo: adjunto.contentType,
    contenido: adjunto.content,
  };
}

/**
 * Cliente IMAP de solo lectura sobre el buzón de la comunidad.
 *
 * Nunca marca mensajes como leídos ni cambia flags: el buzón se abre con
 * `readOnly: true` y solo se usan `search`/`fetch`.
 */
export async function crearClienteImap(): Promise<ImapClient> {
  const cliente = new ImapFlow({
    host: config.imapHost,
    port: config.imapPort,
    secure: config.imapSecure,
    auth: { user: config.imapUser, pass: config.imapPass },
    logger: false,
  });

  // ImapFlow emite 'error' ante fallos posteriores al connect; sin listener,
  // un evento 'error' lanzaría ERR_UNHANDLED_ERROR y tumbaría el proceso.
  cliente.on('error', (err: Error) => {
    logger.error({ err, operacion: 'imap' }, 'Error en la conexión IMAP');
  });

  await cliente.connect();

  // Con `auto` la carpeta se resuelve una sola vez por conexión: `list()` es una
  // llamada de red y Gmail expone All Mail con el nombre del idioma del buzón.
  let carpetaDescubierta: string | undefined;

  async function resolverCarpeta(solicitada?: string): Promise<string> {
    const carpeta = solicitada ?? config.imapFolder;
    if (!esCarpetaAuto(carpeta)) return carpeta;
    if (carpetaDescubierta) return carpetaDescubierta;

    const buzones = await cliente.list();
    const todos = buzones.find((buzon) => buzon.specialUse === '\\All');
    carpetaDescubierta = todos?.path ?? 'INBOX';
    logger.info(
      { carpeta: carpetaDescubierta, descubierta: Boolean(todos) },
      todos
        ? 'Carpeta IMAP "auto" resuelta por el flag \\All'
        : 'Carpeta IMAP "auto" sin \\All: se usa INBOX',
    );
    return carpetaDescubierta;
  }

  return {
    async buscar(desde: Date, carpeta?: string): Promise<MensajeImap[]> {
      const carpetaResuelta = await resolverCarpeta(carpeta);
      const lock = await cliente.getMailboxLock(carpetaResuelta, {
        readOnly: true,
      });

      try {
        const uidValidity = cliente.mailbox ? cliente.mailbox.uidValidity : 0n;
        // `uid: true` es imprescindible: sin él search/fetch devuelven y
        // aceptan números de secuencia, no UIDs, y `MensajeImap.uid` es un UID.
        const uids = await cliente.search({ since: desde }, { uid: true });
        if (!uids || uids.length === 0) return [];

        const mensajes: MensajeImap[] = [];
        for await (const mensaje of cliente.fetch(
          uids,
          { envelope: true },
          { uid: true },
        )) {
          const envelope = mensaje.envelope;
          mensajes.push({
            uid: mensaje.uid,
            uidValidity,
            carpeta: carpetaResuelta,
            messageId:
              envelope?.messageId || `imap:${uidValidity}:${mensaje.uid}`,
            remitente: envelope?.from?.[0]?.address || '',
            asunto: envelope?.subject || '',
            fecha: normalizarFecha(envelope?.date ?? mensaje.internalDate),
          });
        }
        return mensajes;
      } finally {
        lock.release();
      }
    },

    async descargar(uid: number, carpeta?: string): Promise<MensajeCrudo> {
      // Cada regla puede apuntar a una carpeta distinta, así que se selecciona
      // la carpeta del mensaje antes de pedirlo por UID.
      const carpetaResuelta = await resolverCarpeta(carpeta);
      const lock = await cliente.getMailboxLock(carpetaResuelta, { readOnly: true });
      let mensaje;
      try {
        mensaje = await cliente.fetchOne(uid, { source: true }, { uid: true });
      } finally {
        lock.release();
      }
      if (!mensaje || !mensaje.source) {
        throw new Error(`No se pudo descargar el mensaje IMAP ${uid}`);
      }

      const parseado = await simpleParser(mensaje.source);
      return {
        text: parseado.text ?? null,
        html: parseado.html || null,
        attachments: parseado.attachments.map(normalizarAdjunto),
      };
    },

    async cerrar(): Promise<void> {
      // Si la conexión ya se cayó, logout() rechaza con NoConnection y taparía
      // el error original de quien nos llama (Task 8 lo invoca en `finally`).
      if (!cliente.usable) return;
      await cliente.logout();
    },
  };
}
