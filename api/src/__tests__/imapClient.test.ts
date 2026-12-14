import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockClient = {
  connect: vi.fn(),
  list: vi.fn(),
  getMailboxLock: vi.fn(),
  search: vi.fn(),
  fetch: vi.fn(),
  fetchOne: vi.fn(),
  logout: vi.fn(),
  on: vi.fn(),
  usable: true,
  mailbox: { uidValidity: 1n },
};

vi.mock('imapflow', () => ({
  ImapFlow: vi.fn(function () { return mockClient; }),
}));

vi.mock('../config', () => ({
  config: {
    imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true,
    imapUser: 'u', imapPass: 'p', imapFolder: 'auto',
  },
}));

vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { crearClienteImap } from '../lib/imapClient';
import { logger } from '../lib/logger';

/** Gmail con el buzón en español: All Mail se llama `[Gmail]/Todos`. */
const BUZONES_ES = [
  { path: 'INBOX', specialUse: '\\Inbox' },
  { path: '[Gmail]/Todos', specialUse: '\\All' },
  { path: '[Gmail]/Enviados', specialUse: '\\Sent' },
];

describe('imapClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.usable = true;
    mockClient.getMailboxLock.mockResolvedValue({ release: vi.fn() });
    mockClient.list.mockResolvedValue(BUZONES_ES);
  });

  it('resuelve la carpeta \\All (nombre localizado) y busca por fecha con UIDs', async () => {
    mockClient.getMailboxLock.mockResolvedValue({ release: vi.fn() });
    mockClient.search.mockResolvedValue([10, 11]);
    mockClient.fetch.mockReturnValue((async function* () {
      yield { uid: 10, envelope: { messageId: '<a@b>', from: [{ address: 'f@iberdrola.es' }], subject: 'Factura', date: new Date('2026-12-01') } };
      yield { uid: 11, envelope: { messageId: '<c@d>', from: [{ address: 'f@iberdrola.es' }], subject: 'Factura 2', date: new Date('2026-12-02') } };
    })());

    const cliente = await crearClienteImap();
    const mensajes = await cliente.buscar(new Date('2026-11-01'));

    expect(mockClient.list).toHaveBeenCalledTimes(1);
    expect(mockClient.getMailboxLock).toHaveBeenCalledWith('[Gmail]/Todos', { readOnly: true });
    expect(mockClient.search).toHaveBeenCalledWith({ since: new Date('2026-11-01') }, { uid: true });
    expect(mockClient.fetch).toHaveBeenCalledWith([10, 11], { envelope: true }, { uid: true });
    expect(logger.info).toHaveBeenCalledWith(
      { carpeta: '[Gmail]/Todos', descubierta: true },
      expect.any(String),
    );
    expect(mensajes).toEqual([
      { uid: 10, uidValidity: 1n, carpeta: '[Gmail]/Todos', messageId: '<a@b>', remitente: 'f@iberdrola.es', asunto: 'Factura', fecha: new Date('2026-12-01') },
      { uid: 11, uidValidity: 1n, carpeta: '[Gmail]/Todos', messageId: '<c@d>', remitente: 'f@iberdrola.es', asunto: 'Factura 2', fecha: new Date('2026-12-02') },
    ]);
  });

  it('descarga y parsea un mensaje por UID', async () => {
    const release = vi.fn();
    mockClient.getMailboxLock.mockResolvedValueOnce({ release });
    mockClient.fetchOne.mockResolvedValue({ source: Buffer.from('MIME...') });
    const cliente = await crearClienteImap();
    const mensaje = await cliente.descargar(10);
    expect(mensaje).toHaveProperty('attachments');
    expect(mockClient.getMailboxLock).toHaveBeenCalledWith('[Gmail]/Todos', { readOnly: true });
    expect(mockClient.fetchOne).toHaveBeenCalledWith(10, { source: true }, { uid: true });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('cae a INBOX si ningún buzón lleva el flag \\All', async () => {
    mockClient.list.mockResolvedValue([
      { path: 'INBOX', specialUse: '\\Inbox' },
      { path: '[Gmail]/Enviados', specialUse: '\\Sent' },
    ]);
    mockClient.search.mockResolvedValue([3]);
    mockClient.fetch.mockReturnValue((async function* () {
      yield { uid: 3, envelope: { messageId: '<i@n>', from: [{ address: 'f@excom.es' }], subject: 'Factura', date: new Date('2026-12-05') } };
    })());

    const cliente = await crearClienteImap();
    const mensajes = await cliente.buscar(new Date('2026-11-01'), 'auto');

    expect(mockClient.getMailboxLock).toHaveBeenCalledWith('INBOX', { readOnly: true });
    expect(mensajes[0].carpeta).toBe('INBOX');
    expect(logger.info).toHaveBeenCalledWith(
      { carpeta: 'INBOX', descubierta: false },
      expect.any(String),
    );
  });

  it('resuelve la carpeta auto una sola vez por conexión', async () => {
    mockClient.search.mockResolvedValue([]);

    const cliente = await crearClienteImap();
    await cliente.buscar(new Date('2026-11-01'));
    await cliente.buscar(new Date('2026-11-02'));

    expect(mockClient.list).toHaveBeenCalledTimes(1);
    expect(mockClient.getMailboxLock).toHaveBeenCalledTimes(2);
    expect(mockClient.getMailboxLock).toHaveBeenCalledWith('[Gmail]/Todos', { readOnly: true });
  });

  it('busca y descarga en la carpeta de la regla', async () => {
    const release = vi.fn();
    mockClient.getMailboxLock.mockResolvedValue({ release });
    mockClient.search.mockResolvedValue([4]);
    mockClient.fetch.mockReturnValue((async function* () {
      yield { uid: 4, envelope: { messageId: '<x@y>', from: [{ address: 'f@excom.es' }], subject: 'Factura', date: new Date('2026-12-04') } };
    })());
    mockClient.fetchOne.mockResolvedValue({ source: Buffer.from('MIME...') });

    const cliente = await crearClienteImap();
    const mensajes = await cliente.buscar(new Date('2026-11-01'), 'Facturas');
    await cliente.descargar(4, 'Facturas');

    expect(mockClient.list).not.toHaveBeenCalled();
    expect(mockClient.getMailboxLock).toHaveBeenCalledWith('Facturas', { readOnly: true });
    expect(mensajes[0].carpeta).toBe('Facturas');
    expect(release).toHaveBeenCalledTimes(2);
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
      { uid: 7, uidValidity: 1n, carpeta: '[Gmail]/Todos', messageId: 'imap:1:7', remitente: 'avisos@example.com', asunto: 'Sin id', fecha: new Date('2026-12-03') },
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

  it('registra un listener de error que loguea y no relanza', async () => {
    await crearClienteImap();

    expect(mockClient.on).toHaveBeenCalledWith('error', expect.any(Function));

    const registro = mockClient.on.mock.calls.find((llamada) => llamada[0] === 'error');
    const manejador = registro?.[1] as (err: Error) => void;
    const err = new Error('conexión IMAP perdida');

    expect(() => manejador(err)).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith(
      { err, operacion: 'imap' },
      expect.any(String),
    );
  });

  it('cierra la sesión con logout si la conexión sigue usable', async () => {
    const cliente = await crearClienteImap();
    await cliente.cerrar();
    expect(mockClient.logout).toHaveBeenCalledTimes(1);
  });

  it('no llama a logout si la conexión ya no es usable', async () => {
    mockClient.usable = false;
    const cliente = await crearClienteImap();
    await expect(cliente.cerrar()).resolves.toBeUndefined();
    expect(mockClient.logout).not.toHaveBeenCalled();
  });
});
