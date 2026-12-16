import { config } from '../../config';
import { enviarCorreoConAdjuntos } from '../email';
import type { PeriodoCalculado, ReciboCalculado } from './tipos';

const MIME_PDF = 'application/pdf';
const MIME_EXCEL =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const correoStyles = `<style>
  body { font-family: Arial, sans-serif; color: #333; background-color: #f9f9f9; padding: 20px; }
  .container { background-color: #ffffff; border-radius: 8px; padding: 20px; max-width: 600px; margin: auto; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1); }
  h2 { color: #005eaa; }
  p { font-size: 16px; line-height: 1.5; }
  .footer { margin-top: 30px; font-size: 14px; color: #888; }
</style>`;

function sanitizarNombreArchivo(nombre: string): string {
  return nombre.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
}

function escaparHtml(valor: string): string {
  return valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Equivalente a `formatFecha` de n8n: `yyyy-MM-dd` -> `dd/MM/yyyy`. */
function formatFecha(fecha: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : fecha;
}

function envolverHtml(contenido: string): string {
  return `<!DOCTYPE html>
<html>
  <head>
    ${correoStyles}
  </head>
  <body>
    <div class="container">
      <h2></h2>
      ${contenido}
    </div>
  </body>
</html>`;
}

function destinatarioAdmin(): string {
  return config.facturacionAdminEmail || config.adminEmail || '';
}

/**
 * Dirección de respuesta de los correos de facturación. Se usa
 * `FACTURACION_ADMIN_CC` si está configurada (buzón de facturación), y si no
 * `FACTURACION_ADMIN_EMAIL` con fallback a `ADMIN_EMAIL`.
 */
function replyToFacturacion(): string | undefined {
  return (
    config.facturacionAdminCc ||
    config.facturacionAdminEmail ||
    config.adminEmail ||
    undefined
  );
}

function nombrePdfRecibo(recibo: ReciboCalculado): string {
  return `${sanitizarNombreArchivo(recibo.idFactura)}.pdf`;
}

function nombreExcelResumen(periodo: PeriodoCalculado): string {
  return `resumen-${sanitizarNombreArchivo(periodo.numeroFactura)}.xlsx`;
}

export async function enviarReciboVecino(
  recibo: ReciboCalculado,
  pdf: Buffer,
  periodo: PeriodoCalculado,
): Promise<void> {
  if (!recibo.email || !recibo.enviarEmail) return;

  const inicio = formatFecha(periodo.periodoInicio);
  const fin = formatFecha(periodo.periodoFin);
  const piso = escaparHtml(recibo.piso);

  const html = envolverHtml(`<p>Hola vecino,</p>
      <p>
        Adjuntamos el recibo de la aerotermia correspondiente al periodo del <strong>${inicio} - ${fin}</strong> en el piso <strong>${piso}</strong> del Edificio Élite.
      </p>
      <p>Un saludo,</p>
      <p><strong>CP Edificio Elite</strong></p>
      <div class="footer">
        Este es un mensaje automático. Cualquier duda o sugerencia, responda a este email directamente.
      </div>`);

  const text = `Hola vecino,

Adjuntamos el recibo de la aerotermia correspondiente al periodo del ${inicio} - ${fin} en el piso ${recibo.piso} del Edificio Élite.

Un saludo,

CP Edificio Elite

Este es un mensaje automático. Cualquier duda o sugerencia, responda a este email directamente.`;

  await enviarCorreoConAdjuntos({
    to: recibo.email,
    subject: `Recibo Aerotermia ${periodo.numeroFactura} del piso ${recibo.piso}`,
    text,
    html,
    replyTo: replyToFacturacion(),
    attachments: [
      {
        filename: nombrePdfRecibo(recibo),
        content: pdf,
        contentType: MIME_PDF,
      },
    ],
  });
}

export async function enviarResumenAdmin(
  periodo: PeriodoCalculado,
  excel: Buffer,
): Promise<void> {
  const to = destinatarioAdmin();
  if (!to) {
    throw new Error(
      'No hay destinatario administrativo de facturación configurado (FACTURACION_ADMIN_EMAIL o ADMIN_EMAIL)',
    );
  }

  const inicio = formatFecha(periodo.periodoInicio);
  const fin = formatFecha(periodo.periodoFin);
  const numeroFactura = escaparHtml(periodo.numeroFactura);

  const html = envolverHtml(`<p>Hola,</p>
      <p>
        Adjuntamos el documento con todos los consumos e importes por vecino de la aerotermia durante el periodo <strong>${inicio} - ${fin}</strong> del Edificio Élite. Son los recibos correspondientes a la factura electrica <strong>${numeroFactura}</strong>
      </p>
      <p>Un saludo,</p>
      <p><strong>CP Edificio Elite</strong></p>
      <div class="footer">
        Este es un mensaje automático. Cualquier duda o queja, responda a este email directamente.
      </div>`);

  const text = `Hola,

Adjuntamos el documento con todos los consumos e importes por vecino de la aerotermia durante el periodo ${inicio} - ${fin} del Edificio Élite. Son los recibos correspondientes a la factura electrica ${periodo.numeroFactura}.

Un saludo,

CP Edificio Elite

Este es un mensaje automático. Cualquier duda o queja, responda a este email directamente.`;

  const cc = config.facturacionAdminCc || undefined;

  await enviarCorreoConAdjuntos({
    to,
    subject: `Recibos Aerotermia - ${periodo.numeroFactura}`,
    text,
    html,
    ...(cc ? { cc } : {}),
    replyTo: replyToFacturacion(),
    attachments: [
      {
        filename: nombreExcelResumen(periodo),
        content: excel,
        contentType: MIME_EXCEL,
      },
    ],
  });
}
