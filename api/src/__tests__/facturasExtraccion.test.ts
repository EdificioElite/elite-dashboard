import { describe, it, expect, vi } from 'vitest';
import {
  esDireccionPublica,
  extraerPDFsAdjuntos,
  extraerPDFDeEnlace,
  MAX_PDFS_POR_CORREO,
} from '../lib/facturas/extraccion';

const pdf = Buffer.from('%PDF-1.4 contenido');

/** Resolver DNS falso: todo nombre resuelve a una IP pública. */
const resolverPublico = vi.fn(async () => ['93.184.216.34']);

describe('extraerPDFsAdjuntos', () => {
  it('procesa todos los PDFs que casan, no solo el primero', () => {
    const adjuntos = [
      { nombre: 'a.pdf', tipo: 'application/pdf', contenido: pdf },
      { nombre: 'b.pdf', tipo: 'application/pdf', contenido: pdf },
      { nombre: 'foto.jpg', tipo: 'image/jpeg', contenido: Buffer.from('x') },
    ];
    expect(extraerPDFsAdjuntos(adjuntos, '\\.pdf$', 15)).toHaveLength(2);
  });

  it('aplica el patrón de nombre', () => {
    const adjuntos = [
      { nombre: 'factura.pdf', tipo: 'application/pdf', contenido: pdf },
      { nombre: 'otro.pdf', tipo: 'application/pdf', contenido: pdf },
    ];
    expect(extraerPDFsAdjuntos(adjuntos, '^factura', 15).map((p) => p.nombre)).toEqual(['factura.pdf']);
  });

  it('descarta los que superan el límite', () => {
    const grande = Buffer.alloc(2 * 1024 * 1024, 1);
    expect(extraerPDFsAdjuntos([{ nombre: 'a.pdf', tipo: 'application/pdf', contenido: grande }], null, 1)).toEqual([]);
  });

  it('se queda con un máximo de 10 PDFs por correo', () => {
    const adjuntos = Array.from({ length: 12 }, (_, i) => ({
      nombre: `factura-${i}.pdf`,
      tipo: 'application/pdf',
      contenido: pdf,
    }));

    const salida = extraerPDFsAdjuntos(adjuntos, null, 15);

    expect(MAX_PDFS_POR_CORREO).toBe(10);
    expect(salida).toHaveLength(10);
    expect(salida.map((p) => p.nombre)).toEqual(
      Array.from({ length: 10 }, (_, i) => `factura-${i}.pdf`),
    );
  });
});

describe('extraerPDFDeEnlace', () => {
  it('extrae el href, lo descarga y comprueba la firma PDF', async () => {
    const html = '<a title="Ver Factura" href="/factura/1">Ver</a>';
    const fetchFn = vi.fn().mockResolvedValue(new Response(pdf, { headers: { 'content-type': 'application/pdf' } }));
    const salida = await extraerPDFDeEnlace(
      html,
      'a[title="Ver Factura"]',
      'https://excom.es',
      fetchFn as any,
      15,
      resolverPublico,
    );
    expect(salida?.nombre).toBe('factura.pdf');
    expect(fetchFn).toHaveBeenCalledWith('https://excom.es/factura/1', expect.anything());
  });

  it('rechaza una respuesta HTML aunque el enlace exista', async () => {
    const html = '<a title="Ver Factura" href="/login">Ver</a>';
    const fetchFn = vi.fn().mockResolvedValue(new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }));
    expect(await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 15, resolverPublico)).toBeNull();
  });

  it('devuelve null si no hay enlace', async () => {
    expect(await extraerPDFDeEnlace('<p>sin enlace</p>', 'a', undefined, vi.fn() as any, 15)).toBeNull();
  });

  it('devuelve null si la respuesta no es 2xx', async () => {
    const html = '<a title="Ver Factura" href="/factura/1">Ver</a>';
    const fetchFn = vi.fn().mockResolvedValue(
      new Response('error', { status: 500, headers: { 'content-type': 'application/pdf' } }),
    );
    expect(await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 15, resolverPublico)).toBeNull();
  });

  it('descarta por content-length sin llegar a leer el cuerpo', async () => {
    const html = '<a title="Ver Factura" href="/factura/grande.pdf">Ver</a>';
    const arrayBuffer = vi.fn();
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({
        'content-type': 'application/pdf',
        'content-length': String(2 * 1024 * 1024),
      }),
      arrayBuffer,
    });
    expect(await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 1, resolverPublico)).toBeNull();
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it('descarta una descarga grande aunque no declare content-length', async () => {
    const html = '<a title="Ver Factura" href="/factura/grande.pdf">Ver</a>';
    const grande = Buffer.alloc(2 * 1024 * 1024, 1);
    const fetchFn = vi.fn().mockResolvedValue(new Response(grande, { headers: { 'content-type': 'application/pdf' } }));
    expect(await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 1, resolverPublico)).toBeNull();
  });

  it('rechaza por firma un cuerpo HTML sin content-type', async () => {
    const html = '<a title="Ver Factura" href="/factura/1">Ver</a>';
    const fetchFn = vi.fn().mockResolvedValue(new Response(Buffer.from('<html>login</html>')));
    expect(await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 15, resolverPublico)).toBeNull();
  });
});

describe('extraerPDFDeEnlace: SSRF', () => {
  const html = '<a title="Ver Factura" href="URL">Ver</a>';

  it.each([
    ['loopback', 'http://127.0.0.1/factura.pdf'],
    ['red privada 10/8', 'http://10.1.2.3/factura.pdf'],
    ['red privada 192.168/16', 'http://192.168.20.50:3001/factura.pdf'],
    ['red privada 172.16/12', 'http://172.16.0.9/factura.pdf'],
    ['link-local', 'http://169.254.169.254/latest/meta-data'],
    ['IPv6 loopback', 'http://[::1]/factura.pdf'],
    ['IPv4 mapeada en IPv6 (red privada)', 'http://[::ffff:192.168.20.50]:3001/x'],
    ['IPv4 mapeada en IPv6 (link-local)', 'http://[::ffff:a9fe:a9fe]/latest/meta-data'],
    ['IPv4 mapeada en IPv6 (loopback)', 'http://[::ffff:7f00:1]/factura.pdf'],
    ['IPv4-compatible expandida', 'http://[0:0:0:0:0:ffff:127.0.0.1]/factura.pdf'],
    ['IPv6 expandida (loopback)', 'http://[0:0:0:0:0:0:0:1]/factura.pdf'],
    ['esquema file', 'file:///etc/passwd'],
  ])('rechaza %s sin hacer la petición', async (_caso, url) => {
    const fetchFn = vi.fn();
    const salida = await extraerPDFDeEnlace(
      html.replace('URL', url),
      'a',
      'https://excom.es',
      fetchFn as any,
      15,
      resolverPublico,
    );

    expect(salida).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('rechaza un enlace a una IPv4 mapeada en IPv6 interna sin descargarla', async () => {
    const fetchFn = vi.fn();

    const salida = await extraerPDFDeEnlace(
      html.replace('URL', 'http://[::ffff:192.168.20.50]:3001/x'),
      'a',
      undefined,
      fetchFn as any,
      15,
      resolverPublico,
    );

    expect(salida).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('rechaza un host público que resuelve a una IP privada', async () => {
    const fetchFn = vi.fn();
    const resolverPrivado = vi.fn(async () => ['10.0.0.5']);

    const salida = await extraerPDFDeEnlace(
      html.replace('URL', 'https://facturas.excom.es/x.pdf'),
      'a',
      undefined,
      fetchFn as any,
      15,
      resolverPrivado,
    );

    expect(salida).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(resolverPrivado).toHaveBeenCalledWith('facturas.excom.es');
  });

  it('rechaza una redirección a la red interna', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } }),
      );

    const salida = await extraerPDFDeEnlace(
      html.replace('URL', 'https://publico.es/factura.pdf'),
      'a',
      undefined,
      fetchFn as any,
      15,
      resolverPublico,
    );

    expect(salida).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('sigue una redirección pública hasta el PDF', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: 'https://cdn.publico.es/factura.pdf' } }),
      )
      .mockResolvedValueOnce(
        new Response(pdf, { headers: { 'content-type': 'application/pdf' } }),
      );

    const salida = await extraerPDFDeEnlace(
      html.replace('URL', 'https://publico.es/factura.pdf'),
      'a',
      undefined,
      fetchFn as any,
      15,
      resolverPublico,
    );

    expect(salida?.nombre).toBe('factura.pdf');
    expect(fetchFn).toHaveBeenLastCalledWith('https://cdn.publico.es/factura.pdf', expect.anything());
  });
});

describe('esDireccionPublica', () => {
  it.each([
    ['127.0.0.1', false],
    ['10.0.0.1', false],
    ['172.16.5.4', false],
    ['192.168.20.50', false],
    ['169.254.169.254', false],
    ['100.64.0.1', false],
    ['224.0.0.1', false],
    ['0.0.0.0', false],
    ['::1', false],
    ['::', false],
    ['fe80::1', false],
    ['fc00::1', false],
    ['ff02::1', false],
    ['::ffff:192.168.20.50', false],
    ['::ffff:7f00:1', false],
    ['::ffff:a9fe:a9fe', false],
    ['::ffff:c0a8:1432', false],
    ['0:0:0:0:0:ffff:127.0.0.1', false],
    ['0:0:0:0:0:0:0:1', false],
    ['0:0:0:0:0:0:0:0', false],
    ['fe80::1%en0', false],
    ['[::1]', false],
    ['::10.1.2.3', false],
    ['93.184.216.34', true],
    ['8.8.8.8', true],
    ['::ffff:8.8.8.8', true],
    ['::ffff:0808:0808', true],
    ['2001:4860:4860::8888', true],
    ['2a02:2e02::1', true],
    ['no-es-una-ip', false],
  ])('%s → %s', (ip, esperado) => {
    expect(esDireccionPublica(ip)).toBe(esperado);
  });
});
