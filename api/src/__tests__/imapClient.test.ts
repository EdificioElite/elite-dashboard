import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockClient = {
  connect: vi.fn(),
  getMailboxLock: vi.fn(),
  search: vi.fn(),
  fetch: vi.fn(),
  fetchOne: vi.fn(),
  logout: vi.fn(),
  mailbox: { uidValidity: 1n },
};

vi.mock('imapflow', () => ({
  ImapFlow: vi.fn(function () { return mockClient; }),
}));

vi.mock('../config', () => ({
  config: {
    imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true,
    imapUser: 'u', imapPass: 'p', imapFolder: '[Gmail]/All Mail',
  },
}));

import { crearClienteImap } from '../lib/imapClient';

describe('imapClient', () => {
  beforeEach(() => vi.clearAllMocks());

  it('abre el buzón en solo lectura y busca por fecha', async () => {
    mockClient.getMailboxLock.mockResolvedValue({ release: vi.fn() });
    mockClient.search.mockResolvedValue([10, 11]);
    mockClient.fetch.mockReturnValue((async function* () {
      yield { uid: 10, envelope: { messageId: '<a@b>', from: [{ address: 'f@iberdrola.es' }], subject: 'Factura', date: new Date('2026-12-01') } };
      yield { uid: 11, envelope: { messageId: '<c@d>', from: [{ address: 'f@iberdrola.es' }], subject: 'Factura 2', date: new Date('2026-12-02') } };
    })());

    const cliente = await crearClienteImap();
    const mensajes = await cliente.buscar(new Date('2026-11-01'));

    expect(mockClient.getMailboxLock).toHaveBeenCalledWith('[Gmail]/All Mail', { readOnly: true });
    expect(mockClient.search).toHaveBeenCalledWith({ since: new Date('2026-11-01') });
    expect(mensajes).toEqual([
      { uid: 10, uidValidity: 1n, carpeta: '[Gmail]/All Mail', messageId: '<a@b>', remitente: 'f@iberdrola.es', asunto: 'Factura', fecha: new Date('2026-12-01') },
      { uid: 11, uidValidity: 1n, carpeta: '[Gmail]/All Mail', messageId: '<c@d>', remitente: 'f@iberdrola.es', asunto: 'Factura 2', fecha: new Date('2026-12-02') },
    ]);
  });

  it('descarga y parsea un mensaje', async () => {
    mockClient.fetchOne.mockResolvedValue({ source: Buffer.from('MIME...') });
    const cliente = await crearClienteImap();
    const mensaje = await cliente.descargar(10);
    expect(mensaje).toHaveProperty('attachments');
    expect(mockClient.fetchOne).toHaveBeenCalledWith(10, { source: true });
  });

  it('usa imap:<uidValidity>:<uid> cuando el mensaje no trae Message-ID', async () => {
    mockClient.getMailboxLock.mockResolvedValue({ release: vi.fn() });
    mockClient.search.mockResolvedValue([7]);
    mockClient.fetch.mockReturnValue((async function* () {
      yield { uid: 7, envelope: { from: [{ address: 'avisos@example.com' }], subject: 'Sin id', date: new Date('2026-12-03') } };
    })());

    const cliente = await crearClienteImap();
    const mensajes = await cliente.buscar(new Date('2026-11-01'));

    expect(mensajes).toEqual([
      { uid: 7, uidValidity: 1n, carpeta: '[Gmail]/All Mail', messageId: 'imap:1:7', remitente: 'avisos@example.com', asunto: 'Sin id', fecha: new Date('2026-12-03') },
    ]);
  });

  it('normaliza los adjuntos de mailparser a AdjuntoCorreo', async () => {
    const mime = [
      'From: avisos@example.com',
      'To: comunidad@example.com',
      'Subject: Factura',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="BOUND"',
      '',
      '--BOUND',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Adjuntamos su factura.',
      '--BOUND',
      'Content-Type: application/pdf; name="factura.pdf"',
      'Content-Disposition: attachment; filename="factura.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('%PDF-1.4').toString('base64'),
      '--BOUND--',
      '',
    ].join('\r\n');
    mockClient.fetchOne.mockResolvedValue({ source: Buffer.from(mime) });

    const cliente = await crearClienteImap();
    const mensaje = await cliente.descargar(1);

    expect(mensaje.text).toContain('Adjuntamos su factura.');
    expect(mensaje.attachments).toEqual([
      { nombre: 'factura.pdf', tipo: 'application/pdf', contenido: Buffer.from('%PDF-1.4') },
    ]);
  });
});
