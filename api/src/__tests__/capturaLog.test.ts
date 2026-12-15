import { describe, it, expect, vi } from 'vitest';
import { Readable } from 'node:stream';
import {
  crearCaptura, ejecutarConCaptura, capturarLinea, capturarSalida,
  MAX_ENTRADAS_LOG, MAX_BYTES_LOG,
} from '../lib/capturaLog';
import { logger } from '../lib/logger';

describe('capturaLog', () => {
  it('captura los logs de pino emitidos dentro del contexto y los redacta', async () => {
    const c = await ejecutarConCaptura(async (cap) => {
      logger.info({ job: 'prueba', password: 'secreto' }, 'Tarea iniciada');
      logger.error({ err: new Error('boom') }, 'Tarea fallida');
      return cap;
    });
    expect(c.entradas.map((e) => e.mensaje)).toEqual(['Tarea iniciada', 'Tarea fallida']);
    expect(c.entradas[0].nivel).toBe('info');
    expect(c.entradas[0].contexto).toMatchObject({ job: 'prueba' });
    expect(JSON.stringify(c.entradas)).not.toContain('secreto');
    expect(c.entradas[1].nivel).toBe('error');
    expect(c.entradas[1].contexto.err).toMatchObject({ message: 'boom' });
  });

  it('no captura logs fuera de una ejecución', () => {
    logger.info('fuera');
    expect(crearCaptura().entradas).toEqual([]);
  });

  it('aísla los logs de dos ejecuciones concurrentes', async () => {
    await Promise.all([
      ejecutarConCaptura(async (a) => {
        logger.info('A1');
        await new Promise((r) => setTimeout(r, 5));
        logger.info('A2');
        expect(a.entradas.map((e) => e.mensaje)).toEqual(['A1', 'A2']);
      }),
      ejecutarConCaptura(async (b) => {
        logger.info('B1');
        logger.info('B2');
        expect(b.entradas.map((e) => e.mensaje)).toEqual(['B1', 'B2']);
      }),
    ]);
  });

  it('trunca a 200 entradas y deja aviso', () => {
    const c = crearCaptura();
    for (let i = 0; i < 250; i++) {
      c.agregar({ ts: new Date().toISOString(), nivel: 'info', mensaje: `linea ${i}`, contexto: {} });
    }
    expect(c.entradas.length).toBeLessThanOrEqual(MAX_ENTRADAS_LOG + 1);
    expect(c.entradas.at(-1)?.mensaje).toMatch(/Log truncado/i);
  });

  it('limita el contexto a 8 KiB y el log total a 64 KiB', () => {
    const c = crearCaptura();
    c.agregar({ ts: new Date().toISOString(), nivel: 'info', mensaje: 'grande', contexto: { texto: 'x'.repeat(20_000) } });
    expect(JSON.stringify(c.entradas[0].contexto).length).toBeLessThan(9_000);
    expect(JSON.stringify(c.entradas[0].contexto)).toContain('truncado');

    for (let i = 0; i < 100; i++) {
      c.agregar({ ts: new Date().toISOString(), nivel: 'info', mensaje: `linea ${i}`, contexto: { texto: 'y'.repeat(8000) } });
    }
    expect(Buffer.byteLength(JSON.stringify(c.entradas))).toBeLessThanOrEqual(MAX_BYTES_LOG + 2_000);
  });

  it('captura líneas de salida reenviadas y tolera texto plano', async () => {
    const destino = { write: vi.fn() };
    const stream = Readable.from([
      '{"level":30,"time":1797335200116,"msg":"hola"}\n{"level":50,"time":1797335200117,"msg":"mitad',
      ' final"}\nno-json\n',
    ]);
    const c = await ejecutarConCaptura(async (cap) => {
      capturarSalida(stream, destino);
      await new Promise((r) => stream.on('end', r));
      return cap;
    });
    expect(destino.write).toHaveBeenCalled();
    expect(c.entradas.map((e) => e.mensaje)).toEqual(['hola', 'mitad final', 'no-json']);
  });

  it('capturarLinea fuera de captura no lanza', () => {
    expect(() => capturarLinea('{"msg":"x"}')).not.toThrow();
  });
});
