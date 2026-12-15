import { AsyncLocalStorage } from 'node:async_hooks';

export type NivelLog = 'info' | 'warn' | 'error';

export interface EntradaLog {
  ts: string;
  nivel: NivelLog;
  mensaje: string;
  contexto: Record<string, unknown>;
}

export interface CapturaLog {
  readonly entradas: EntradaLog[];
  agregar(entrada: EntradaLog): void;
  agregarLinea(linea: string): void;
}

export const MAX_ENTRADAS_LOG = 200;
export const MAX_BYTES_LOG = 64 * 1024;
export const MAX_BYTES_CONTEXTO = 8 * 1024;

const almacen = new AsyncLocalStorage<CapturaLog>();

function serializarSeguro(valor: unknown): string {
  try {
    return JSON.stringify(valor) ?? '';
  } catch {
    return String(valor);
  }
}

function truncarContexto(contexto: Record<string, unknown>): Record<string, unknown> {
  const texto = serializarSeguro(contexto);
  if (Buffer.byteLength(texto, 'utf8') <= MAX_BYTES_CONTEXTO) return contexto;
  return { truncado: true, parcial: texto.slice(0, MAX_BYTES_CONTEXTO - 200) };
}

function nivelDesdeNumero(level: unknown): NivelLog {
  const n = typeof level === 'number' ? level : Number(level);
  if (Number.isFinite(n) && n >= 50) return 'error';
  if (Number.isFinite(n) && n >= 40) return 'warn';
  return 'info';
}

function fechaDesdeTime(time: unknown): string {
  if (typeof time === 'number' || typeof time === 'string') {
    const d = new Date(time);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

function entradaDesdeLinea(linea: string): EntradaLog | null {
  const limpia = linea.trim();
  if (!limpia) return null;

  try {
    const parsed = JSON.parse(limpia);
    if (parsed && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>).msg === 'string') {
      const obj = parsed as Record<string, unknown>;
      const contexto: Record<string, unknown> = {};
      for (const [clave, valor] of Object.entries(obj)) {
        if (['time', 'pid', 'hostname', 'level', 'msg'].includes(clave)) continue;
        contexto[clave] = valor;
      }
      return {
        ts: fechaDesdeTime(obj.time),
        nivel: nivelDesdeNumero(obj.level),
        mensaje: obj.msg as string,
        contexto,
      };
    }
  } catch {
    // Texto plano: se guarda tal cual.
  }

  return {
    ts: new Date().toISOString(),
    nivel: 'info',
    mensaje: limpia,
    contexto: {},
  };
}

export function crearCaptura(): CapturaLog {
  const entradas: EntradaLog[] = [];
  let bytes = 2; // []
  let truncado = false;

  function anadirTruncado(): void {
    if (truncado) return;
    truncado = true;
    const aviso: EntradaLog = {
      ts: new Date().toISOString(),
      nivel: 'warn',
      mensaje: 'Log truncado: se alcanzó el límite de tamaño',
      contexto: {},
    };
    if (entradas.length < MAX_ENTRADAS_LOG + 1) entradas.push(aviso);
  }

  function agregar(entrada: EntradaLog): void {
    if (truncado) return;
    const normalizada: EntradaLog = {
      ...entrada,
      contexto: truncarContexto(entrada.contexto ?? {}),
    };
    const tamano = Buffer.byteLength(serializarSeguro(normalizada), 'utf8') + 2;
    if (entradas.length >= MAX_ENTRADAS_LOG || bytes + tamano > MAX_BYTES_LOG) {
      anadirTruncado();
      return;
    }
    entradas.push(normalizada);
    bytes += tamano;
  }

  function agregarLinea(linea: string): void {
    const entrada = entradaDesdeLinea(linea);
    if (entrada) agregar(entrada);
  }

  return { entradas, agregar, agregarLinea };
}

export async function ejecutarConCaptura<T>(fn: (captura: CapturaLog) => Promise<T>): Promise<T> {
  const captura = crearCaptura();
  return almacen.run(captura, () => fn(captura));
}

export function capturarLinea(linea: string): void {
  const captura = almacen.getStore();
  if (captura) captura.agregarLinea(linea);
}

export function capturarSalida(
  stream: NodeJS.ReadableStream,
  destino: { write(chunk: string): unknown },
): void {
  if (typeof (stream as NodeJS.ReadableStream & { setEncoding?: (enc: string) => void }).setEncoding === 'function') {
    (stream as NodeJS.ReadableStream & { setEncoding: (enc: string) => void }).setEncoding('utf8');
  }

  let resto = '';
  const procesar = (texto: string) => {
    resto += texto;
    const lineas = resto.split('\n');
    resto = lineas.pop() ?? '';
    for (const linea of lineas) capturarLinea(linea);
  };

  stream.on('data', (chunk: string | Buffer) => {
    const texto = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    destino.write(texto);
    procesar(texto);
  });
  stream.on('end', () => {
    if (resto.trim()) capturarLinea(resto);
    resto = '';
  });
}
