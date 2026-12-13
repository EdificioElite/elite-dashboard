import { describe, it, expect, vi } from 'vitest';
import { extraerPDFsAdjuntos, extraerPDFDeEnlace } from '../lib/facturas/extraccion';

const pdf = Buffer.from('%PDF-1.4 contenido');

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
});

describe('extraerPDFDeEnlace', () => {
  it('extrae el href, lo descarga y comprueba la firma PDF', async () => {
    const html = '<a title="Ver Factura" href="/factura/1">Ver</a>';
    const fetchFn = vi.fn().mockResolvedValue(new Response(pdf, { headers: { 'content-type': 'application/pdf' } }));
    const salida = await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 15);
    expect(salida?.nombre).toBe('factura.pdf');
    expect(fetchFn).toHaveBeenCalledWith('https://excom.es/factura/1', expect.anything());
  });

  it('rechaza una respuesta HTML aunque el enlace exista', async () => {
    const html = '<a title="Ver Factura" href="/login">Ver</a>';
    const fetchFn = vi.fn().mockResolvedValue(new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }));
    expect(await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 15)).toBeNull();
  });

  it('devuelve null si no hay enlace', async () => {
    expect(await extraerPDFDeEnlace('<p>sin enlace</p>', 'a', undefined, vi.fn() as any, 15)).toBeNull();
  });
});
