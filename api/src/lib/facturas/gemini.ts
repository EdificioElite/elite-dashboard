import { logger } from '../logger';
import type { DatosFactura } from './tipos';

const GEMINI_URL_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MODELO_POR_DEFECTO = 'gemini-flash-lite-latest';
const TIMEOUT_MS = 60_000;

const PROMPT = `Eres un extractor de datos de facturas de suministros (electricidad, agua, internet).
Devuelve SOLO un objeto JSON con exactamente estos campos:
- "numeroFactura": string o null
- "referencia": string o null (contrato, CUPS, número de abonado...)
- "periodoInicio": fecha "YYYY-MM-DD" o null
- "periodoFin": fecha "YYYY-MM-DD" o null
- "fechaEmision": fecha "YYYY-MM-DD" o null
- "importe": número con el total a pagar (con impuestos) o null
- "consumo": número o null
- "unidadConsumo": "kWh", "m3" o null
- "datos": objeto con desgloses legibles (opcional)
No inventes ningún valor: si un dato no consta en la factura, usa null.`;

export interface GeminiOpciones {
  apiKey: string;
  model?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function textoONull(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim();
  return limpio.length > 0 ? limpio : null;
}

function fechaONull(valor: unknown): string | null {
  const texto = textoONull(valor);
  if (!texto) return null;
  const coincidencia = texto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return coincidencia ? texto : null;
}

function numeroONull(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim().replace(/€/g, '').replace(/\s/g, '');
  if (!limpio) return null;
  // Acepta tanto "1234.56" como el formato español "1.234,56".
  const normalizado = /,\d{1,2}$/.test(limpio)
    ? limpio.replace(/\./g, '').replace(',', '.')
    : limpio;
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : null;
}

function unidadONull(valor: unknown): 'kWh' | 'm3' | null {
  const texto = textoONull(valor)?.toLowerCase();
  if (!texto) return null;
  if (texto === 'kwh') return 'kWh';
  if (texto === 'm3' || texto === 'm³') return 'm3';
  return null;
}

/** Extrae el texto de la primera parte de la primera respuesta del modelo. */
function textoRespuesta(cuerpo: unknown): string | null {
  if (!cuerpo || typeof cuerpo !== 'object') return null;
  const candidatos = (cuerpo as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidatos) || candidatos.length === 0) return null;
  const contenido = (candidatos[0] as { content?: { parts?: unknown } })?.content;
  const partes = contenido?.parts;
  if (!Array.isArray(partes)) return null;
  for (const parte of partes) {
    const texto = (parte as { text?: unknown })?.text;
    if (typeof texto === 'string' && texto.trim()) return texto;
  }
  return null;
}

/** Convierte el JSON devuelto por Gemini en `DatosFactura`. */
function mapearDatos(valor: unknown): DatosFactura | null {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  const obj = valor as Record<string, unknown>;
  const datosBase =
    obj.datos && typeof obj.datos === 'object' && !Array.isArray(obj.datos)
      ? (obj.datos as Record<string, unknown>)
      : {};

  return {
    numeroFactura: textoONull(obj.numeroFactura),
    referencia: textoONull(obj.referencia),
    periodoInicio: fechaONull(obj.periodoInicio),
    periodoFin: fechaONull(obj.periodoFin),
    fechaEmision: fechaONull(obj.fechaEmision),
    importe: numeroONull(obj.importe),
    consumo: numeroONull(obj.consumo),
    unidadConsumo: unidadONull(obj.unidadConsumo),
    datos: { ...datosBase, gemini: true },
    confianza: 'media',
  };
}

/**
 * Último recurso de parseo: pide a Gemini que extraiga los datos de la factura
 * a partir del PDF. Solo se llama cuando el parser determinista (y el OCR
 * local) no han dado una factura completa. Nunca lanza: ante cualquier error
 * devuelve `null` para que el pipeline conserve el resultado anterior.
 *
 * No se loguea el PDF, la clave ni el contenido de la respuesta; solo el
 * proveedor y el resultado.
 */
export async function extraerFacturaGemini(
  pdf: Buffer,
  opts: GeminiOpciones,
): Promise<DatosFactura | null> {
  const apiKey = opts.apiKey?.trim();
  if (!apiKey) {
    logger.warn({ proveedor: 'gemini', resultado: 'sin-clave' }, 'Respaldo Gemini sin clave');
    return null;
  }

  const model = opts.model?.trim() || MODELO_POR_DEFECTO;
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const url = `${GEMINI_URL_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), timeoutMs);
  try {
    const respuesta = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controlador.signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                inline_data: {
                  mime_type: 'application/pdf',
                  data: pdf.toString('base64'),
                },
              },
              { text: PROMPT },
            ],
          },
        ],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });

    if (!respuesta.ok) {
      logger.warn(
        { proveedor: 'gemini', resultado: 'error-http', status: respuesta.status },
        'Respaldo Gemini fallido',
      );
      return null;
    }

    const cuerpo = await respuesta.json();
    const texto = textoRespuesta(cuerpo);
    if (!texto) {
      logger.warn(
        { proveedor: 'gemini', resultado: 'sin-contenido' },
        'Respaldo Gemini sin contenido',
      );
      return null;
    }

    let json: unknown;
    try {
      json = JSON.parse(texto);
    } catch {
      logger.warn(
        { proveedor: 'gemini', resultado: 'json-invalido' },
        'Respaldo Gemini con JSON inválido',
      );
      return null;
    }

    const datos = mapearDatos(json);
    if (!datos) {
      logger.warn(
        { proveedor: 'gemini', resultado: 'datos-invalidos' },
        'Respaldo Gemini con datos inválidos',
      );
      return null;
    }

    logger.info({ proveedor: 'gemini', resultado: 'ok' }, 'Respaldo Gemini completado');
    return datos;
  } catch {
    logger.warn({ proveedor: 'gemini', resultado: 'error' }, 'Respaldo Gemini fallido');
    return null;
  } finally {
    clearTimeout(temporizador);
  }
}
