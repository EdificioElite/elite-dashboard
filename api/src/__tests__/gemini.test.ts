import { describe, it, expect, vi } from 'vitest';
import { extraerFacturaGemini } from '../lib/facturas/gemini';

const pdf = Buffer.from('%PDF-1.4 factura de prueba');

function respuestaGemini(contenido: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [{ text: typeof contenido === 'string' ? contenido : JSON.stringify(contenido) }],
          },
        },
      ],
    }),
  } as unknown as Response;
}

describe('extraerFacturaGemini', () => {
  it('envía el PDF inline y mapea el JSON a DatosFactura', async () => {
    const fetchFn = vi.fn(async () =>
      respuestaGemini({
        numeroFactura: 'FE-2026-001',
        referencia: 'CONTRATO-1',
        periodoInicio: '2026-11-01',
        periodoFin: '2026-11-30',
        fechaEmision: '2026-11-01',
        importe: 20.6,
        consumo: null,
        unidadConsumo: null,
        datos: { proveedor: 'Excom' },
      }),
    );

    const datos = await extraerFacturaGemini(pdf, {
      apiKey: 'clave-de-prueba',
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    expect(datos).toEqual({
      numeroFactura: 'FE-2026-001',
      referencia: 'CONTRATO-1',
      periodoInicio: '2026-11-01',
      periodoFin: '2026-11-30',
      fechaEmision: '2026-11-01',
      importe: 20.6,
      consumo: null,
      unidadConsumo: null,
      datos: { proveedor: 'Excom', gemini: true },
      confianza: 'media',
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('gemini-flash-lite-latest:generateContent');
    expect(url).toContain('key=clave-de-prueba');
    expect(init.method).toBe('POST');
    const cuerpo = JSON.parse(String(init.body));
    expect(cuerpo.generationConfig).toEqual({ responseMimeType: 'application/json' });
    const partes = cuerpo.contents[0].parts;
    expect(partes[0].inline_data).toEqual({
      mime_type: 'application/pdf',
      data: pdf.toString('base64'),
    });
    expect(partes[1].text).toContain('numeroFactura');
  });

  it('respeta el modelo indicado y normaliza importes y unidades', async () => {
    const fetchFn = vi.fn(async () =>
      respuestaGemini({
        importe: '1.234,56',
        consumo: '12,5',
        unidadConsumo: 'm3',
        periodoInicio: 'no-es-fecha',
        datos: 'no-es-objeto',
      }),
    );

    const datos = await extraerFacturaGemini(pdf, {
      apiKey: 'clave-de-prueba',
      model: 'gemini-2.5-flash-lite',
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    expect(datos).toMatchObject({
      importe: 1234.56,
      consumo: 12.5,
      unidadConsumo: 'm3',
      periodoInicio: null,
      datos: { gemini: true },
      confianza: 'media',
    });
    const [url] = fetchFn.mock.calls[0] as unknown as [string];
    expect(url).toContain('gemini-2.5-flash-lite:generateContent');
  });

  it('devuelve null sin clave y no llama a la API', async () => {
    const fetchFn = vi.fn();
    const datos = await extraerFacturaGemini(pdf, {
      apiKey: '',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(datos).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('devuelve null si la API responde con error HTTP', async () => {
    const fetchFn = vi.fn(async () => respuestaGemini({}, false, 429));
    const datos = await extraerFacturaGemini(pdf, {
      apiKey: 'clave-de-prueba',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(datos).toBeNull();
  });

  it('devuelve null si la respuesta no es JSON válido o no trae datos', async () => {
    const fetchFn = vi.fn(async () => respuestaGemini('esto no es json'));
    expect(
      await extraerFacturaGemini(pdf, {
        apiKey: 'clave-de-prueba',
        fetchFn: fetchFn as unknown as typeof fetch,
      }),
    ).toBeNull();

    const sinCandidatos = vi.fn(async () =>
      ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response,
    );
    expect(
      await extraerFacturaGemini(pdf, {
        apiKey: 'clave-de-prueba',
        fetchFn: sinCandidatos as unknown as typeof fetch,
      }),
    ).toBeNull();
  });

  it('devuelve null si fetch lanza (nunca propaga el error)', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('red caída');
    });
    expect(
      await extraerFacturaGemini(pdf, {
        apiKey: 'clave-de-prueba',
        fetchFn: fetchFn as unknown as typeof fetch,
      }),
    ).toBeNull();
  });
});
