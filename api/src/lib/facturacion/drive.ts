import {
  actualizarContenidoArchivoDrive,
  ensureFolderPath,
  subirArchivoDrive,
} from '../googleDrive';

const CARPETA_RAIZ_FACTURACION = 'Facturacion aerotermia';

export const MIME_PDF = 'application/pdf';
export const MIME_EXCEL =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Devuelve (creando si hace falta) la carpeta del periodo en Drive:
 * `<carpetaPadreId o raíz configurada>/Facturacion aerotermia/<numeroFactura>`.
 */
export async function carpetaFacturacionPeriodo(
  numeroFactura: string,
  carpetaPadreId?: string
): Promise<string> {
  return ensureFolderPath(
    [CARPETA_RAIZ_FACTURACION, numeroFactura],
    carpetaPadreId
  );
}

export async function subirPdfRecibo(
  buffer: Buffer,
  nombreArchivo: string,
  carpetaId: string
): Promise<string> {
  return subirArchivoDrive(buffer, nombreArchivo, carpetaId, MIME_PDF);
}

export async function subirExcelResumen(
  buffer: Buffer,
  nombreArchivo: string,
  carpetaId: string
): Promise<string> {
  return subirArchivoDrive(buffer, nombreArchivo, carpetaId, MIME_EXCEL);
}

export async function actualizarPdfRecibo(
  fileId: string,
  buffer: Buffer
): Promise<void> {
  return actualizarContenidoArchivoDrive(fileId, buffer, MIME_PDF);
}

export async function actualizarExcelResumen(
  fileId: string,
  buffer: Buffer
): Promise<void> {
  return actualizarContenidoArchivoDrive(fileId, buffer, MIME_EXCEL);
}
