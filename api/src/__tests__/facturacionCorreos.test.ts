import { describe, it, expect, vi, beforeEach } from 'vitest';

const { createTransportMock, sendMailMock } = vi.hoisted(() => {
  const sendMailMock = vi.fn();
  const createTransportMock = vi.fn(() => ({ sendMail: sendMailMock }));
  return { createTransportMock, sendMailMock };
});

vi.mock('nodemailer', () => ({
  default: { createTransport: createTransportMock },
}));

vi.mock('../config', () => ({
  config: {
    smtpUser: 'smtp@test.example',
    smtpPass: 'pass-test',
    adminEmail: 'admin@test.example',
    frontendUrl: 'https://app.test.example',
    mockEmail: false,
    facturacionAdminEmail: 'facturacion-admin@test.example',
    facturacionAdminCc: 'facturacion-cc@test.example',
  },
}));

import { config } from '../config';
import { sentEmails, enviarCorreoConAdjuntos } from '../lib/email';
import { enviarReciboVecino, enviarResumenAdmin } from '../lib/facturacion/correos';
import type {
  ParametrosFacturacion,
  PeriodoCalculado,
  ReciboCalculado,
} from '../lib/facturacion/tipos';

const parametros: ParametrosFacturacion = {
  lineaSuministroId: 1,
  porcentajeFijo: 0.3,
  porcentajeVariable: 0.7,
  kwhM3Acs: 46.5,
  importeM3Acs: 2,
  desplazamientoDiasPeriodo: 1,
  maxDesfaseLecturaMinutos: 720,
  maxIntentosEmail: 3,
  envioEmailActivo: true,
};

function crearRecibo(overrides: Partial<ReciboCalculado> = {}): ReciboCalculado {
  return {
    idFactura: 'FACT-2026-0001-6D',
    piso: '6D',
    nombre: 'Vecino Ejemplo',
    email: 'vecino@example.com',
    enviarEmail: true,
    coeficienteVivienda: 0.0263,
    porcentajeCoeficienteVivienda: 2.63,
    deviceIdentifications: ['CONT-0001'],
    devicePositionIni: '6D',
    devicePositionFin: '6D',
    lecturaInicio: new Date('2026-04-01T22:00:00.000Z'),
    lecturaFin: new Date('2026-05-01T22:00:00.000Z'),
    kwhCalorInicial: 5000,
    kwhCalorFinal: 6000,
    kwhFrioInicial: 1000,
    kwhFrioFinal: 1500,
    m3AcsInicial: 10,
    m3AcsFinal: 14,
    kwhCalor: 1000,
    kwhFrio: 500,
    m3Acs: 4,
    kwhAcs: 186,
    importeFijo: 11.51,
    importeVariableCalor: 95.39,
    importeVariableFrio: 47.69,
    importeVariableAcs: 19.85,
    importeAcs: 8.96,
    importeTotal: 183.4,
    ...overrides,
  };
}

function crearPeriodo(recibos: ReciboCalculado[] = [crearRecibo()]): PeriodoCalculado {
  return {
    numeroFactura: 'FACT-2026-0001',
    periodoInicio: '2026-04-01',
    periodoFin: '2026-05-01',
    fechaInicio: '2026-04-02',
    fechaFin: '2026-05-02',
    importeFacturaElectrica: 1458.59,
    importeTotalFijo: 437.58,
    importeTotalVariable: 1021.02,
    importeKwh: 0.095386,
    kwhTotalCalor: 8000,
    kwhTotalFrio: 1000,
    kwhTotalAcs: 1704,
    kwhTotalViviendas: 10704,
    m3TotalAcs: 36.645,
    parametros,
    recibos,
  };
}

const PDF_AUTENTICO = Buffer.from('%PDF-1.4 contenido');
const EXCEL_AUTENTICO = Buffer.from('PK\u0003\u0004contenido');

describe('enviarCorreoConAdjuntos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sentEmails.length = 0;
    config.mockEmail = false;
    config.facturacionAdminCc = 'facturacion-cc@test.example';
    config.facturacionAdminEmail = 'facturacion-admin@test.example';
    config.adminEmail = 'admin@test.example';
  });

  it('con mockEmail=true registra metadata en sentEmails sin llamar a SMTP', async () => {
    config.mockEmail = true;

    await enviarCorreoConAdjuntos({
      to: 'vecino@example.com',
      subject: 'Asunto de prueba',
      text: 'Texto plano',
      html: '<p>HTML</p>',
      cc: 'copia@example.com',
      replyTo: 'respuesta@example.com',
      attachments: [
        {
          filename: 'recibo.pdf',
          content: PDF_AUTENTICO,
          contentType: 'application/pdf',
        },
      ],
    });

    expect(sendMailMock).not.toHaveBeenCalled();
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]).toMatchObject({
      to: 'vecino@example.com',
      subject: 'Asunto de prueba',
      text: 'Texto plano',
      html: '<p>HTML</p>',
      cc: 'copia@example.com',
      replyTo: 'respuesta@example.com',
    });
    expect(sentEmails[0].attachments).toEqual([
      {
        filename: 'recibo.pdf',
        contentType: 'application/pdf',
        size: PDF_AUTENTICO.length,
      },
    ]);
    expect(sentEmails[0].sentAt).toBeInstanceOf(Date);
  });

  it('sin mock envía por SMTP con adjuntos, cc y replyTo', async () => {
    await enviarCorreoConAdjuntos({
      to: 'vecino@example.com',
      subject: 'Asunto de prueba',
      text: 'Texto plano',
      html: '<p>HTML</p>',
      cc: 'copia@example.com',
      replyTo: 'respuesta@example.com',
      attachments: [
        {
          filename: 'recibo.pdf',
          content: PDF_AUTENTICO,
          contentType: 'application/pdf',
        },
      ],
    });

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sentEmails).toHaveLength(0);
    const mensaje = sendMailMock.mock.calls[0][0];
    expect(mensaje).toMatchObject({
      from: '"Edificio Elite" <smtp@test.example>',
      to: 'vecino@example.com',
      cc: 'copia@example.com',
      replyTo: 'respuesta@example.com',
      subject: 'Asunto de prueba',
      text: 'Texto plano',
      html: '<p>HTML</p>',
    });
    expect(mensaje.attachments).toEqual([
      {
        filename: 'recibo.pdf',
        content: PDF_AUTENTICO,
        contentType: 'application/pdf',
      },
    ]);
  });
});

describe('enviarReciboVecino', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sentEmails.length = 0;
    config.mockEmail = false;
    config.facturacionAdminCc = 'facturacion-cc@test.example';
    config.facturacionAdminEmail = 'facturacion-admin@test.example';
    config.adminEmail = 'admin@test.example';
  });

  it('envía el recibo al vecino con asunto, cuerpo y PDF adjunto', async () => {
    const recibo = crearRecibo();
    const periodo = crearPeriodo([recibo]);

    await enviarReciboVecino(recibo, PDF_AUTENTICO, periodo);

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mensaje = sendMailMock.mock.calls[0][0];
    expect(mensaje.to).toBe('vecino@example.com');
    expect(mensaje.subject).toBe('Recibo Aerotermia FACT-2026-0001 del piso 6D');
    expect(mensaje.cc).toBeUndefined();
    expect(mensaje.replyTo).toBe('facturacion-cc@test.example');
    expect(mensaje.html).toContain('01/04/2026 - 01/05/2026');
    expect(mensaje.html).toContain('<strong>6D</strong>');
    expect(mensaje.html).toContain('Edificio Élite');
    expect(mensaje.text).toContain('01/04/2026 - 01/05/2026');
    expect(mensaje.text).toContain('6D');
    expect(mensaje.attachments).toEqual([
      {
        filename: 'FACT-2026-0001-6D.pdf',
        content: PDF_AUTENTICO,
        contentType: 'application/pdf',
      },
    ]);
  });

  it('no envía si el recibo no tiene email', async () => {
    const recibo = crearRecibo({ email: null });
    await enviarReciboVecino(recibo, PDF_AUTENTICO, crearPeriodo([recibo]));
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(sentEmails).toHaveLength(0);
  });

  it('no envía si enviarEmail=false', async () => {
    const recibo = crearRecibo({ enviarEmail: false });
    await enviarReciboVecino(recibo, PDF_AUTENTICO, crearPeriodo([recibo]));
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(sentEmails).toHaveLength(0);
  });

  it('usa facturacionAdminEmail como replyTo si no hay facturacionAdminCc', async () => {
    config.facturacionAdminCc = '';
    const recibo = crearRecibo();
    await enviarReciboVecino(recibo, PDF_AUTENTICO, crearPeriodo([recibo]));
    const mensaje = sendMailMock.mock.calls[0][0];
    expect(mensaje.replyTo).toBe('facturacion-admin@test.example');
  });
});

describe('enviarResumenAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sentEmails.length = 0;
    config.mockEmail = false;
    config.facturacionAdminCc = 'facturacion-cc@test.example';
    config.facturacionAdminEmail = 'facturacion-admin@test.example';
    config.adminEmail = 'admin@test.example';
  });

  it('envía el resumen al admin con asunto, cc, replyTo y Excel adjunto', async () => {
    const periodo = crearPeriodo();
    await enviarResumenAdmin(periodo, EXCEL_AUTENTICO);

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mensaje = sendMailMock.mock.calls[0][0];
    expect(mensaje.to).toBe('facturacion-admin@test.example');
    expect(mensaje.cc).toBe('facturacion-cc@test.example');
    expect(mensaje.replyTo).toBe('facturacion-cc@test.example');
    expect(mensaje.subject).toBe('Recibos Aerotermia - FACT-2026-0001');
    expect(mensaje.html).toContain('01/04/2026 - 01/05/2026');
    expect(mensaje.html).toContain('FACT-2026-0001');
    expect(mensaje.text).toContain('01/04/2026 - 01/05/2026');
    expect(mensaje.attachments).toEqual([
      {
        filename: 'resumen-FACT-2026-0001.xlsx',
        content: EXCEL_AUTENTICO,
        contentType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
    ]);
  });

  it('omite cc si facturacionAdminCc está vacío y usa fallback a adminEmail', async () => {
    config.facturacionAdminCc = '';
    config.facturacionAdminEmail = '';
    const periodo = crearPeriodo();
    await enviarResumenAdmin(periodo, EXCEL_AUTENTICO);
    const mensaje = sendMailMock.mock.calls[0][0];
    expect(mensaje.to).toBe('admin@test.example');
    expect(mensaje.cc).toBeUndefined();
    expect(mensaje.replyTo).toBe('admin@test.example');
  });

  it('falla con un error claro si no hay destinatario administrativo configurado', async () => {
    config.facturacionAdminEmail = '';
    config.adminEmail = '';
    await expect(
      enviarResumenAdmin(crearPeriodo(), EXCEL_AUTENTICO),
    ).rejects.toThrow(/FACTURACION_ADMIN_EMAIL|ADMIN_EMAIL/);
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it('en modo mock registra el resumen con adjunto sin llamar a SMTP', async () => {
    config.mockEmail = true;
    await enviarResumenAdmin(crearPeriodo(), EXCEL_AUTENTICO);
    expect(sendMailMock).not.toHaveBeenCalled();
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].subject).toBe('Recibos Aerotermia - FACT-2026-0001');
    expect(sentEmails[0].attachments?.[0].filename).toBe(
      'resumen-FACT-2026-0001.xlsx',
    );
  });
});
