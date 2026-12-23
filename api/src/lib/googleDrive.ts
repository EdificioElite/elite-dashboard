import { google } from 'googleapis';
import { Readable } from 'stream';
import { config } from '../config';
import { logger } from './logger';

function getAuth() {
  const oauth2Client = new google.auth.OAuth2(
    config.googleClientId,
    config.googleClientSecret,
  );
  oauth2Client.setCredentials({
    refresh_token: config.googleRefreshToken,
  });
  return oauth2Client;
}

function getDrive() {
  return google.drive({ version: 'v3', auth: getAuth() });
}

let juntasFolderId: string | null = null;

export async function ensureJuntasFolder(): Promise<string> {
  if (juntasFolderId) return juntasFolderId;

  const drive = getDrive();

  // search for existing "Juntas" folder inside the configured parent
  const existing = await drive.files.list({
    q: `name='Juntas' and '${config.googleDriveFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: 'files(id)',
  });

  if (existing.data.files && existing.data.files.length > 0) {
    juntasFolderId = existing.data.files[0].id!;
    logger.info({ juntasFolderId }, 'Juntas folder found');
    return juntasFolderId;
  }

  // create it
  const created = await drive.files.create({
    requestBody: {
      name: 'Juntas',
      parents: [config.googleDriveFolderId],
      mimeType: 'application/vnd.google-apps.folder',
    },
  });

  juntasFolderId = created.data.id!;
  logger.info({ juntasFolderId }, 'Juntas folder created');
  return juntasFolderId;
}

export async function uploadPDF(
  buffer: Buffer,
  fileName: string
): Promise<string> {
  const folderId = await ensureJuntasFolder();
  return uploadPDFToFolder(buffer, fileName, folderId);
}

const folderPathCache = new Map<string, string>();

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Busca (o crea) cada tramo de `ruta` colgando de `carpetaPadreId` o, si no se
 * indica, de `config.googleDriveFolderId`. Devuelve el id de la carpeta final y
 * cachea cada tramo resuelto.
 */
export async function ensureFolderPath(
  ruta: string[],
  carpetaPadreId?: string
): Promise<string> {
  const drive = getDrive();
  const tramos = ruta.map((tramo) => tramo.trim()).filter((tramo) => tramo);
  const raizId = carpetaPadreId ?? config.googleDriveFolderId;
  let parentId = raizId;

  for (let i = 0; i < tramos.length; i++) {
    const nombre = tramos[i];
    const cacheKey = `${raizId}:${tramos.slice(0, i + 1).join('/')}`;

    const cached = folderPathCache.get(cacheKey);
    if (cached) {
      parentId = cached;
      continue;
    }

    const existing = await drive.files.list({
      q: `name='${escapeDriveQueryValue(nombre)}' and '${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: 'files(id)',
    });

    const foundId = existing.data.files?.[0]?.id;
    if (foundId) {
      parentId = foundId;
    } else {
      const created = await drive.files.create({
        requestBody: {
          name: nombre,
          parents: [parentId],
          mimeType: 'application/vnd.google-apps.folder',
        },
      });
      const createdId = created.data.id;
      if (!createdId) {
        throw new Error('Google Drive no devolvio ID de carpeta');
      }
      parentId = createdId;
      logger.info(
        { folderId: createdId, name: nombre },
        'Drive folder created'
      );
    }

    folderPathCache.set(cacheKey, parentId);
  }

  return parentId;
}

/**
 * Indica si ya hay un archivo con ese nombre en la carpeta. Sirve para aplicar
 * la regla de colisión de nombres de la spec §11.2 antes de subir.
 */
export async function existeArchivoEnCarpeta(
  nombre: string,
  carpetaId: string
): Promise<boolean> {
  const drive = getDrive();
  const existing = await drive.files.list({
    q: `name='${escapeDriveQueryValue(nombre)}' and '${carpetaId}' in parents and trashed=false`,
    fields: 'files(id)',
    pageSize: 1,
  });
  return (existing.data.files?.length ?? 0) > 0;
}

/**
 * Sube un archivo a una carpeta de Drive con el MIME indicado y devuelve su id.
 */
export async function subirArchivoDrive(
  buffer: Buffer,
  nombre: string,
  carpetaId: string,
  mimeType: string
): Promise<string> {
  const drive = getDrive();
  const response = await drive.files.create({
    requestBody: {
      name: nombre,
      parents: [carpetaId],
    },
    media: {
      mimeType,
      body: Readable.from(buffer),
    },
  });
  const fileId = response.data.id;
  if (!fileId) {
    throw new Error('Google Drive no devolvio ID de archivo');
  }
  logger.info(
    { fileId, nombre, carpetaId, mimeType },
    'File uploaded to Google Drive'
  );
  return fileId;
}

/**
 * Devuelve el id del primer archivo con ese nombre en la carpeta, o null.
 */
export async function buscarArchivoEnCarpeta(
  nombre: string,
  carpetaId: string
): Promise<string | null> {
  const drive = getDrive();
  const existing = await drive.files.list({
    q: `name='${escapeDriveQueryValue(nombre)}' and '${escapeDriveQueryValue(carpetaId)}' in parents and trashed=false`,
    fields: 'files(id)',
    pageSize: 1,
  });
  return existing.data.files?.[0]?.id ?? null;
}

/**
 * Sustituye el contenido binario de un archivo existente de Drive.
 */
export async function actualizarContenidoArchivoDrive(
  fileId: string,
  buffer: Buffer,
  mimeType: string
): Promise<void> {
  const drive = getDrive();
  await drive.files.update({
    fileId,
    media: {
      mimeType,
      body: Readable.from(buffer),
    },
  });
  logger.info({ fileId, mimeType }, 'File content updated in Google Drive');
}

async function uploadPDFToFolder(
  buffer: Buffer,
  fileName: string,
  folderId: string
): Promise<string> {
  return subirArchivoDrive(buffer, fileName, folderId, 'application/pdf');
}

export async function uploadFacturaPDF(
  buffer: Buffer,
  nombre: string,
  carpetaId: string
): Promise<string> {
  return uploadPDFToFolder(buffer, nombre, carpetaId);
}

export interface ArchivoDrive {
  id: string;
  nombre: string;
}

/**
 * Lista los PDFs de una carpeta de Drive, paginando. No descarga su contenido.
 * Se usa para importar el histórico de Internet que archivó n8n.
 */
export async function listarArchivosEnCarpeta(
  folderId: string,
): Promise<ArchivoDrive[]> {
  const drive = getDrive();
  const archivos: ArchivoDrive[] = [];
  let pageToken: string | undefined;

  do {
    const response = await drive.files.list({
      q: `'${escapeDriveQueryValue(folderId)}' in parents and mimeType='application/pdf' and trashed=false`,
      fields: 'nextPageToken, files(id,name)',
      pageSize: 1000,
      pageToken,
    });

    for (const archivo of response.data.files ?? []) {
      if (archivo.id && archivo.name) {
        archivos.push({ id: archivo.id, nombre: archivo.name });
      }
    }
    pageToken = response.data.nextPageToken ?? undefined;
  } while (pageToken);

  return archivos;
}

/** Descarga un archivo de Drive como `Buffer` (para reprocesar facturas). */
export async function descargarArchivo(fileId: string): Promise<Buffer> {
  const drive = getDrive();
  const response = await drive.files.get(
    { fileId, alt: 'media' },
    { responseType: 'arraybuffer' },
  );
  const data = response.data;
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  throw new Error('Google Drive no devolvio el archivo');
}

export async function getPDFStream(fileId: string): Promise<Readable> {
  const drive = getDrive();
  const response = await drive.files.get(
    { fileId, alt: 'media' },
    { responseType: 'stream' }
  );
  return response.data as unknown as Readable;
}

export async function deleteFile(fileId: string): Promise<void> {
  const drive = getDrive();
  await drive.files.delete({ fileId });
  logger.info({ fileId }, 'File deleted from Google Drive');
}

export async function renameFile(
  fileId: string,
  newName: string
): Promise<void> {
  const drive = getDrive();
  await drive.files.update({
    fileId,
    requestBody: { name: newName },
  });
  logger.info({ fileId, newName }, 'File renamed in Google Drive');
}
