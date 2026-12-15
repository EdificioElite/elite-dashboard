# Log de ejecuciones de tareas programadas — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use `executing-plans` (o `subagent-driven-development` si se elige esa vía) para implementar tarea por tarea. Los pasos llevan checkbox (`- [ ]`) para seguimiento.

**Goal:** Guardar en Postgres las últimas ejecuciones de las tareas programadas con su log y mostrar ese log en un modal al hacer click en el chip «Error» de `/admin/estado`.

**Architecture:** Migración `019` crea `tareas_ejecuciones`. Un módulo de captura con `AsyncLocalStorage` + `pino.multistream` recoge los logs emitidos durante cada ejecución (incluido el proceso hijo de facturas); el planificador persiste el resultado y el log, e hidrata `/admin/estado` con la última ejecución persistida. Un endpoint devuelve la última ejecución y un modal en el frontend la muestra.

**Tech Stack:** TypeScript strict, Express 5, PostgreSQL (`pg`), pino + `pino.multistream`, Vitest + supertest, React + Tailwind.

**Spec:** `docs/specs/2026-12-15-log-ejecuciones-tareas-design.md`

## Global Constraints

- TypeScript strict en todo el proyecto; backend CommonJS/ES2022, frontend ESNext.
- No tocar esquema de tablas de n8n (`contadores`, `consumos`, `facturas`, `facturaelectrica`, `emailsprocesadosn8n`).
- `tareas_ejecuciones` es propiedad del dashboard; migración con ownership/grants para `dashboard_api` y `dashboard_api_dev` (solo si existen).
- No añadir variables de entorno ni acceso a Loki.
- Sin métricas nuevas ni cambios en `grafana/observabilidad.json`; el GET nuevo lo cubre `express-prom-bundle`.
- Logs guardados ya redactados por pino (`password`, `password_hash`, `token`, `refresh_token`, `refreshToken`, `authorization`, `cookie`).
- Límites: retención 20 ejecuciones por tarea; log máx. 200 entradas y 64 KiB; contexto de entrada máx. 8 KiB.
- Persistir solo `success` y `error`; `skipped` no se guarda.
- Si falla el guardado, la tarea conserva su outcome/métricas y se loguea warning con `{ err, job }`.
- Commits en español con conventional commits.
- Usar Tailwind y tokens existentes; no CSS custom nuevo.
- Sin e2e nuevo.

## Review Focus

1. **Fallo al guardar la ejecución** (`guardarEjecucion` rechaza): la tarea sigue en `success`/`error`, las métricas se incrementan y se emite warning; no se pierde el estado en memoria.
2. **Reinicio de la API con estado en memoria vacío**: `/admin/estado` muestra el último error persistido y el modal puede abrir su log; `enCurso` sigue saliendo de memoria.
3. **Salida del proceso hijo grande/partida/no JSON**: el reenvío a stdout no se rompe, las líneas se ensamblan entre chunks y el log se trunca a los límites sin crecer sin control.
4. **Errores no estándar** (sin stack, con propiedades circulares o `resumen` anidado): `serializarError` no lanza y conserva los detalles útiles.
5. **Tareas concurrentes**: los logs de dos `ejecutarConCaptura` solapados no se mezclan.
6. **Modal sin ejecución / red caída**: muestra vacío o error con reintento y se cierra con Escape/backdrop/×.

---

### Task 1: Captura de logs en proceso

**Files:**
- Create: `api/src/lib/capturaLog.ts`
- Modify: `api/src/lib/logger.ts`
- Test: `api/src/__tests__/capturaLog.test.ts`

**Interfaces:**
- Consumes: `pino` (existente).
- Produces:
  ```ts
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
  export function crearCaptura(): CapturaLog;
  export function ejecutarConCaptura<T>(fn: (captura: CapturaLog) => Promise<T>): Promise<T>;
  export function capturarLinea(linea: string): void;
  export function capturarSalida(
    stream: NodeJS.ReadableStream,
    destino: { write(chunk: string): unknown },
  ): void;
  ```

- [ ] **Step 1: Escribir tests que fallan**

En `api/src/__tests__/capturaLog.test.ts`:

```ts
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

  it('trunca a 200 entradas y deja aviso', async () => {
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
      '{"level":30,"time":1797335200116,"msg":"hola"\n{"level":50,"time":1797335200117,"msg":"mitad',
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
```

Nota: quitar el bloque `captura`/`void captura` redundante del primer test antes de ejecutarlo.

- [ ] **Step 2: Ejecutar y ver fallo**

Run: `cd api && npx vitest run src/__tests__/capturaLog.test.ts`
Expected: FAIL porque `../lib/capturaLog` no existe.

- [ ] **Step 3: Implementar `api/src/lib/capturaLog.ts` y modificar `api/src/lib/logger.ts`**

`capturaLog.ts`:
- `AsyncLocalStorage<CapturaLog>`.
- `crearCaptura()`: array mutable; `agregar` limita bytes/entradas, trunca `contexto` a 8 KiB con marca (`{ truncado: true, valor: '...' }` o similar), al superar límite añade una única entrada final `nivel:'warn', mensaje:'Log truncado'` si cabe y deja de aceptar; `agregarLinea(linea)` parsea JSON de pino (`time` número/ISO, `level` numérico: `>=50 error`, `>=40 warn`, resto `info`; quita `time/pid/hostname/level/msg` del contexto) y si no parsea guarda texto plano con `ts` actual, `nivel:'info'`, `contexto:{}`.
- `ejecutarConCaptura(fn)`: crea captura, `als.run(captura, () => fn(captura))`.
- `capturarLinea(linea)`: si hay captura activa, `captura.agregarLinea(linea)`.
- `capturarSalida(stream, destino)`: `stream.setEncoding('utf8')` si existe; en `data` escribe el chunk a `destino.write(chunk)`, acumula buffer y por cada `\n` llama a `capturarLinea(línea)`; en `end` captura el remanente no vacío. No debe lanzar si el stream no tiene `setEncoding` (tests con fakes).

`logger.ts` mantiene las mismas opciones (`level`, `redact`) y crea:
```ts
const streamCaptura = { write: (linea: string) => capturarLinea(linea) };
export const logger = pino(
  { level, redact: { /* igual que hoy */ } },
  pino.multistream([
    { level, stream: process.stdout },
    { level, stream: streamCaptura },
  ]),
);
```
No loguear nada dentro de `streamCaptura`.

- [ ] **Step 4: Ejecutar tests**

Run: `cd api && npx vitest run src/__tests__/capturaLog.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/capturaLog.ts api/src/lib/logger.ts api/src/__tests__/capturaLog.test.ts
git commit -m "feat(api): captura logs por contexto de ejecución"
```

---

### Task 2: Migración y repositorio de ejecuciones

**Files:**
- Create: `api/migrations/019_tareas_ejecuciones.sql`
- Create: `api/src/lib/tareasEjecuciones.ts`
- Test: `api/src/__tests__/tareasEjecuciones.test.ts`

**Interfaces:**
- Consumes: `EntradaLog` de Task 1; `query` de `../db`.
- Produces:
  ```ts
  export type OutcomeEjecucion = 'success' | 'error';
  export interface ErrorDetalle {
    tipo: string;
    stack: string | null;
    detalle: Record<string, unknown> | null;
  }
  export interface EjecucionTareaInput {
    tarea: string;
    inicio: string;
    fin: string;
    duracionMs: number;
    outcome: OutcomeEjecucion;
    errorMensaje: string | null;
    errorDetalle: ErrorDetalle | null;
    log: EntradaLog[];
  }
  export interface ErrorEjecucion {
    mensaje: string;
    tipo: string | null;
    stack: string | null;
    detalle: Record<string, unknown> | null;
  }
  export interface EjecucionTarea {
    id: number;
    tarea: string;
    inicio: string;
    fin: string;
    duracionMs: number;
    outcome: OutcomeEjecucion;
    error: ErrorEjecucion | null;
    log: EntradaLog[];
  }
  export interface ResumenEjecucion {
    tarea: string;
    inicio: string;
    fin: string;
    duracionMs: number;
    outcome: OutcomeEjecucion;
    error: ErrorEjecucion | null;
  }
  export const RETENCION_EJECUCIONES = 20;
  export function serializarError(err: unknown): { mensaje: string; detalle: ErrorDetalle };
  export async function guardarEjecucion(datos: EjecucionTareaInput): Promise<number>;
  export async function obtenerUltimaEjecucion(tarea: string): Promise<EjecucionTarea | null>;
  export async function obtenerUltimasPorTarea(): Promise<ResumenEjecucion[]>;
  ```

- [ ] **Step 1: Escribir tests que fallan**

`api/src/__tests__/tareasEjecuciones.test.ts` (mockear `../db` con `query`):

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('../db', () => ({ query: vi.fn() }));
import { query } from '../db';
import {
  guardarEjecucion, obtenerUltimaEjecucion, obtenerUltimasPorTarea, serializarError,
  RETENCION_EJECUCIONES,
} from '../lib/tareasEjecuciones';
const mockQuery = query as ReturnType<typeof vi.fn>;

describe('tareasEjecuciones', () => {
  beforeEach(() => vi.clearAllMocks());

  it('inserta la ejecución y poda a las 20 más recientes de esa tarea', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 7 }] }).mockResolvedValueOnce({ rows: [] });
    const id = await guardarEjecucion({
      tarea: 'datadis-consumo', inicio: '2026-12-15T05:00:00.000Z', fin: '2026-12-15T05:00:02.000Z',
      duracionMs: 2000, outcome: 'error', errorMensaje: 'Datadis 429',
      errorDetalle: { tipo: 'Error', stack: 'Error: Datadis 429', detalle: { cups: 4 } },
      log: [{ ts: '2026-12-15T05:00:00.100Z', nivel: 'warn', mensaje: 'aviso', contexto: {} }],
    });
    expect(id).toBe(7);
    expect(String(mockQuery.mock.calls[0][0])).toContain('INSERT INTO tareas_ejecuciones');
    expect(String(mockQuery.mock.calls[1][0])).toContain('DELETE FROM tareas_ejecuciones');
    expect(mockQuery.mock.calls[1][1]).toEqual(expect.arrayContaining(['datadis-consumo', RETENCION_EJECUCIONES]));
  });

  it('lee la última ejecución y reconstruye error y log', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{
      id: 9, tarea: 'datadis-consumo', inicio: new Date('2026-12-15T05:00:00Z'), fin: new Date('2026-12-15T05:01:00Z'),
      duracion_ms: 60000, outcome: 'error', error_mensaje: 'timeout',
      error_detalle: { tipo: 'TimeoutError', stack: 'TimeoutError: timeout', detalle: { resumen: { cups: 0 } } },
      log: [{ ts: '2026-12-15T05:00:01.000Z', nivel: 'info', mensaje: 'Tarea iniciada', contexto: {} }],
    }] });
    const e = await obtenerUltimaEjecucion('datadis-consumo');
    expect(e).toMatchObject({ id: 9, duracionMs: 60000, outcome: 'error' });
    expect(e?.error).toEqual({ mensaje: 'timeout', tipo: 'TimeoutError', stack: 'TimeoutError: timeout', detalle: { resumen: { cups: 0 } } });
    expect(e?.log[0].mensaje).toBe('Tarea iniciada');
    expect(String(mockQuery.mock.calls[0][0])).toContain('ORDER BY inicio DESC');
  });

  it('devuelve null si no hay ejecución', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await obtenerUltimaEjecucion('datadis-consumo')).toBeNull();
  });

  it('obtiene la última por tarea con DISTINCT ON', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{
      tarea: 'datadis-consumo', inicio: new Date('2026-12-15T05:00:00Z'), fin: new Date('2026-12-15T05:00:02Z'),
      duracion_ms: 2000, outcome: 'error', error_mensaje: 'boom', error_detalle: null,
    }] });
    const r = await obtenerUltimasPorTarea();
    expect(r).toEqual([{ tarea: 'datadis-consumo', inicio: '2026-12-15T05:00:00.000Z', fin: '2026-12-15T05:00:02.000Z', duracionMs: 2000, outcome: 'error', error: { mensaje: 'boom', tipo: null, stack: null, detalle: null } }]);
    expect(String(mockQuery.mock.calls[0][0])).toContain('DISTINCT ON (tarea)');
  });

  it('serializa errores con propiedades propias, circulares y no-Error', () => {
    const err = Object.assign(new Error('Datadis: 4 CUPS con error'), {
      name: 'ErrorSincronizacionDatadis', resumen: { errores: [{ cups: 'ES1', mensaje: 'Datadis 429' }] },
    });
    const s = serializarError(err);
    expect(s.mensaje).toBe('Datadis: 4 CUPS con error');
    expect(s.detalle.tipo).toBe('ErrorSincronizacionDatadis');
    expect(s.detalle.stack).toContain('ErrorSincronizacionDatadis');
    expect(s.detalle.detalle).toEqual({ resumen: { errores: [{ cups: 'ES1', mensaje: 'Datadis 429' }] } });

    const circular: Record<string, unknown> = { a: 1 };
    circular.self = circular;
    const errCircular = Object.assign(new Error('circular'), { extra: circular });
    expect(() => serializarError(errCircular)).not.toThrow();
    expect(serializarError('texto')).toMatchObject({ mensaje: 'texto', detalle: { tipo: 'Error', stack: null } });
  });
});
```

- [ ] **Step 2: Ejecutar y ver fallo**

Run: `cd api && npx vitest run src/__tests__/tareasEjecuciones.test.ts`
Expected: FAIL porque no existe la migración/módulo.

- [ ] **Step 3: Crear migración y módulo**

Migración `019_tareas_ejecuciones.sql` con el DDL del diseño; incluir `ALTER TABLE ... OWNER TO dashboard_api` si existe (patrón `013`) y grants `SELECT, INSERT, DELETE` + `USAGE, SELECT` de secuencia para `dashboard_api` y `dashboard_api_dev` si existen.

`tareasEjecuciones.ts`:
- `serializarError`: mensaje `err instanceof Error ? err.message : String(err)`; tipo `err instanceof Error ? (err.name || 'Error') : 'Error'`; stack `typeof stack === 'string' ? stack : null`; `detalle` con `Object.keys(err)` (si `err` es objeto) excluyendo `name/message/stack`, serialización segura con guarda de ciclos (`WeakSet`) y límite de tamaño; si no hay propiedades -> `null`.
- `guardarEjecucion`: `INSERT INTO tareas_ejecuciones (tarea, inicio, fin, duracion_ms, outcome, error_mensaje, error_detalle, log) VALUES (...) RETURNING id` con `JSON.stringify` para JSONB; luego `DELETE FROM tareas_ejecuciones WHERE tarea = $1 AND id NOT IN (SELECT id FROM tareas_ejecuciones WHERE tarea = $1 ORDER BY inicio DESC, id DESC LIMIT $2)` con `[datos.tarea, RETENCION_EJECUCIONES]`. Devuelve id numérico.
- `obtenerUltimaEjecucion`: SELECT columnas del diseño, `WHERE tarea = $1 ORDER BY inicio DESC, id DESC LIMIT 1`; mapear fechas a ISO, JSONB si viene string parsearlo, construir `error` si `outcome === 'error'` o `error_mensaje !== null`.
- `obtenerUltimasPorTarea`: `SELECT DISTINCT ON (tarea) tarea, inicio, fin, duracion_ms, outcome, error_mensaje, error_detalle FROM tareas_ejecuciones ORDER BY tarea, inicio DESC, id DESC`; mapear a `ResumenEjecucion`.

- [ ] **Step 4: Ejecutar tests**

Run: `cd api && npx vitest run src/__tests__/tareasEjecuciones.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/migrations/019_tareas_ejecuciones.sql api/src/lib/tareasEjecuciones.ts api/src/__tests__/tareasEjecuciones.test.ts
git commit -m "feat(api): tabla y repositorio de ejecuciones de tareas"
```

---

### Task 3: Persistencia en el planificador

**Files:**
- Modify: `api/src/lib/scheduler.ts`
- Test: `api/src/__tests__/scheduler.test.ts`
- Test: `api/src/__tests__/schedulerCaptura.test.ts`

**Interfaces:**
- Consumes: `ejecutarConCaptura` (Task 1), `guardarEjecucion`, `serializarError`, `EjecucionTareaInput` (Task 2), `EstadoTarea` existente.
- Produces: `Dependencias.guardarEjecucion?: (datos: EjecucionTareaInput) => Promise<unknown>`. `crearPlanificador` usa `deps.guardarEjecucion ?? guardarEjecucion`.

- [ ] **Step 1: Actualizar/añadir tests que fallan**

En `scheduler.test.ts`:
- Añadir a las deps de cada `crearPlanificador` un mock `guardarEjecucion` (helper local) para no tocar la BD, y en `beforeEach` limpiarlo.
- Nuevos casos:
  - éxito: `guardarEjecucion` llamado una vez con `{ tarea:'prueba', outcome:'success', errorMensaje:null, errorDetalle:null, log: expect.any(Array), inicio, fin, duracionMs }`.
  - handler que rechaza `Error('boom')`: guardado con `outcome:'error'`, `errorMensaje:'boom'`, `errorDetalle.tipo === 'Error'`, `errorDetalle.stack` contiene `boom`.
  - handler que rechaza error con propiedad `resumen`: `errorDetalle.detalle` contiene `{ resumen: ... }`.
  - lock no obtenido (`skipped`): `guardarEjecucion` NO se llama.
  - si no se puede conectar y `db.connect` falla: se guarda `outcome:'error'`, `errorMensaje:'db down'`.
  - si `guardarEjecucion` rechaza: la tarea queda en `success`/`error` como antes, métricas intactas y `logger.warn` se llama con `{ err, job: 'prueba' }`.

Crear `api/src/__tests__/schedulerCaptura.test.ts` (sin mockear `logger`, sí mockear métricas opcionalmente o usar las reales) para comprobar que un handler que hace `logger.info('paso A')` termina con esas líneas en `guardarEjecucion` y que el log no contiene líneas de otra tarea concurrente.

- [ ] **Step 2: Ejecutar y ver fallo**

Run: `cd api && npx vitest run src/__tests__/scheduler.test.ts src/__tests__/schedulerCaptura.test.ts`
Expected: FAIL porque no guarda ejecuciones.

- [ ] **Step 3: Implementar en `scheduler.ts`**

- Envolver el cuerpo de `ejecutar` en `ejecutarConCaptura(async (captura) => { ... })`; `skipped` hace `return` antes de guardar.
- Al conocer outcome/duración/fin, llamar a `registrarEjecucion(captura, ...)` que construye `EjecucionTareaInput` con `log: [...captura.entradas]` y hace:
  ```ts
  try { await guardar(datos); }
  catch (err) { logger.warn({ err, job: tarea.nombre }, 'No se pudo guardar la ejecución de la tarea'); }
  ```
- `errorMensaje` sale de `serializarError(err).mensaje`; `errorDetalle` de `serializarError(err).detalle`.
- Capturar errores de `db.connect()`/consulta del lock en el catch exterior y persistir también su error (sin logs de handler si los hubiera).
- Mantener intactos advisory lock, `tareaEnCurso`, métricas y `estadoTareas`.

- [ ] **Step 4: Ejecutar tests**

Run: `cd api && npx vitest run src/__tests__/scheduler.test.ts src/__tests__/schedulerCaptura.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/scheduler.ts api/src/__tests__/scheduler.test.ts api/src/__tests__/schedulerCaptura.test.ts
git commit -m "feat(api): persiste la ejecución y el log de las tareas"
```

---

### Task 4: Captura de la salida del proceso hijo de facturas

**Files:**
- Modify: `api/src/lib/tareas.ts` (solo si el handler por defecto necesita pasar deps; no debe cambiar la firma de `ejecutarFacturasEnHijo`)
- Modify: `api/src/lib/facturasChild.ts`
- Test: `api/src/__tests__/facturasChild.test.ts`

**Interfaces:**
- Consumes: `capturarSalida` (Task 1).
- Produces en `HijoDeps`: `salidaStdout?: { write(chunk: string): unknown }`, `salidaStderr?: { write(chunk: string): unknown }` (por defecto `process.stdout` / `process.stderr`).

- [ ] **Step 1: Actualizar/añadir tests que fallan**

En `facturasChild.test.ts`:
- Actualizar el test de `spawnFn` para esperar `stdio: ['ignore', 'pipe', 'pipe', 'ipc']`.
- Añadir `stdout`/`stderr` tipo `PassThrough` a `HijoFalso` cuando haga falta.
- Test: al emitir chunk en `hijo.stdout` y `hijo.stderr`, se escriben en los destinos inyectados (`salidaStdout`, `salidaStderr`) y, dentro de `ejecutarConCaptura`, las líneas JSON de stdout se agregan al log (incluida una línea partida en dos chunks y un remanente al cerrar).

- [ ] **Step 2: Ejecutar y ver fallo**

Run: `cd api && npx vitest run src/__tests__/facturasChild.test.ts`
Expected: FAIL por `stdio` actual y falta de captura.

- [ ] **Step 3: Implementar en `facturasChild.ts`**

- Cambiar `stdio` a `['ignore', 'pipe', 'pipe', 'ipc']`.
- Tras `spawn`, si existen `hijo.stdout`/`hijo.stderr`, llamar a `capturarSalida(hijo.stdout, deps.salidaStdout ?? process.stdout)` y lo mismo para stderr.
- No cambiar el manejo de IPC, close, error ni timeout. Mantener `hijo.kill` en timeout.

- [ ] **Step 4: Ejecutar tests**

Run: `cd api && npx vitest run src/__tests__/facturasChild.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturasChild.ts api/src/__tests__/facturasChild.test.ts
git commit -m "feat(api): captura la salida del hijo de facturas"
```

---

### Task 5: Endpoint de última ejecución e hidratación de `/admin/estado`

**Files:**
- Create: `api/src/lib/estadoTareas.ts`
- Modify: `api/src/routes/estado.ts`
- Test: `api/src/__tests__/estado.test.ts`
- Create: `api/src/__tests__/tareasEjecuciones.routes.test.ts`

**Interfaces:**
- Consumes: `obtenerUltimaEjecucion`, `obtenerUltimasPorTarea`, `ResumenEjecucion` (Task 2), `EstadoTarea`/`planificador` (existente).
- Produces:
  - `api/src/lib/estadoTareas.ts`: `export function fusionarUltimasEjecuciones(tareas: EstadoTarea[], persistidas: ResumenEjecucion[]): void` (muta copia/array de estado).
  - `GET /api/admin/tareas/:nombre/ejecuciones/ultima` → `200 EjecucionTarea`; `401/403`; `404 { error: 'Tarea no encontrada' }`; `404 { error: 'No hay ejecuciones registradas para esta tarea' }`; `500 { error: 'Error interno del servidor' }`.
  - `GET /api/admin/estado` fusiona la última ejecución persistida por tarea con `planificador.estado()` usando `fusionarUltimasEjecuciones`.

- [ ] **Step 1: Actualizar/añadir tests que fallan**

En `estado.test.ts`:
- Añadir a cada mock de éxito la respuesta de `obtenerUltimasPorTarea` (tercera llamada `mockResolvedValueOnce({ rows: [] })`), porque añade una consulta.
- Tests unitarios de `fusionarUltimasEjecuciones` (importada de `../lib/estadoTareas`):
  - con tarea en memoria con `ultimoIntento` antiguo/nulo, la persistida rellena `ultimaEjecucion`/`ultimoIntento` = `fin`, `duracionMs`, `ultimoOutcome`, `ultimoError` = `error.mensaje`, conservando `enCurso` de memoria;
  - si memoria tiene un `ultimoIntento` más reciente que `inicio` persistido, no se sobrescribe;
  - `enCurso: true` en memoria sigue `true` tras fusionar.

En `tareasEjecuciones.routes.test.ts` (similar a `tareasAdmin.test.ts`, mockeando `../lib/scheduler` con una tarea `datadis-consumo` y `../db`):
- 401 sin token / 403 con `usuario`; `directiva` y `admin` pueden.
- 404 tarea desconocida (no llama a `query`).
- 404 sin ejecuciones.
- 200 devuelve `id`, `tarea`, `outcome`, `error`, `log`.
- 500 sin filtrar si falla la query.

- [ ] **Step 2: Ejecutar y ver fallo**

Run: `cd api && npx vitest run src/__tests__/estado.test.ts src/__tests__/tareasEjecuciones.routes.test.ts`
Expected: FAIL por endpoint inexistente y falta de fusión.

- [ ] **Step 3: Implementar en `api/src/lib/estadoTareas.ts` y `api/src/routes/estado.ts`**

- `fusionarUltimasEjecuciones(tareas, persistidas)`:
  ```ts
  const porTarea = new Map(persistidas.map((p) => [p.tarea, p]));
  for (const t of tareas) {
    const p = porTarea.get(t.nombre);
    if (!p) continue;
    const intentoMemoria = t.ultimoIntento ? new Date(t.ultimoIntento).getTime() : -Infinity;
    if (new Date(p.inicio).getTime() > intentoMemoria) {
      t.ultimaEjecucion = p.fin;
      t.ultimoIntento = p.fin;
      t.duracionMs = p.duracionMs;
      t.ultimoOutcome = p.outcome;
      t.ultimoError = p.error?.mensaje ?? null;
    }
  }
  ```
- En `GET /admin/estado`, tras las consultas existentes, llamar a `const tareas = planificador.estado(); fusionarUltimasEjecuciones(tareas, await obtenerUltimasPorTarea());` y devolver `tareas` en la respuesta.
- Añadir ruta `GET /admin/tareas/:nombre/ejecuciones/ultima` con `authMiddleware`, `requireRole('directiva', 'admin')`; validar tarea en `planificador.tareas()`; llamar a `obtenerUltimaEjecucion`; 404 si null; `res.json(ejecucion)`; catch `logger.error({ err, tarea: req.params.nombre }, 'Última ejecución tarea error')` y 500.

- [ ] **Step 4: Ejecutar tests**

Run: `cd api && npx vitest run src/__tests__/estado.test.ts src/__tests__/tareasEjecuciones.routes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/estadoTareas.ts api/src/routes/estado.ts api/src/__tests__/estado.test.ts api/src/__tests__/tareasEjecuciones.routes.test.ts
git commit -m "feat(api): endpoint de última ejecución e hidratación del estado"
```

---

### Task 6: Modal de log y chip «Error» clicable

**Files:**
- Create: `src/components/LogEjecucionModal.tsx`
- Modify: `src/pages/EstadoPage.tsx`
- Test: `src/__tests__/LogEjecucionModal.test.tsx`
- Test: `src/__tests__/EstadoPage.test.tsx`

**Interfaces:**
- Consumes: `apiFetch` (`../api/client`), `Icon` (`./Icon`), endpoint de Task 5.
- Produces: `export default function LogEjecucionModal(props: { tarea: string; onClose: () => void }): JSX.Element`.

- [ ] **Step 1: Escribir tests que fallan**

`LogEjecucionModal.test.tsx`:
- Mock `apiFetch`; `ejecucion` de ejemplo con `outcome:'error'`, `error:{ mensaje:'timeout', tipo:'TimeoutError', stack:'TimeoutError: timeout', detalle:{} }`, `log:[{ts, nivel:'info', mensaje:'Tarea iniciada', contexto:{job:'datadis-consumo'}},{ts,nivel:'error',mensaje:'Tarea fallida',contexto:{}}]`.
- Muestra diálogo con `role="dialog"`, nombre de tarea, mensaje de error, stack, líneas «Tarea iniciada» y «Tarea fallida».
- Muestra «Cargando log...» mientras la promesa está pendiente.
- Si `apiFetch` rechaza con `new Error('No hay ejecuciones registradas para esta tarea')` muestra «No hay log guardado para esta tarea.»
- Si rechaza otro error muestra mensaje y botón «Reintentar» que vuelve a llamar a `apiFetch`.
- Se cierra con Escape, con el botón «Cerrar» y con click en el backdrop (llamando `onClose`).

`EstadoPage.test.tsx`:
- Con tarea `ultimoOutcome:'error'`, el chip «Error» es un `button` con nombre accesible que incluye la tarea; click llama a `/admin/tareas/datadis-consumo/ejecuciones/ultima` y abre el diálogo con el log.
- Con tarea `ultimoOutcome:'success'`, no hay botón «Ver log» para esa fila y «OK» sigue siendo texto no botón.

- [ ] **Step 2: Ejecutar y ver fallo**

Run: `npm test -- src/__tests__/LogEjecucionModal.test.tsx src/__tests__/EstadoPage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar componente y chip**

`LogEjecucionModal.tsx`:
- Estado: `ejecucion`, `loading`, `error`, `vacio`.
- `cargar` via `apiFetch<EjecucionTarea>(`/admin/tareas/${encodeURIComponent(tarea)}/ejecuciones/ultima`)`; detectar vacío comparando `err?.message === 'No hay ejecuciones registradas para esta tarea'`.
- `useEffect` Escape -> `onClose`; `useEffect` carga inicial.
- Estructura `modal-backdrop` + `modal-panel w-[900px] max-w-[94vw] p-6` con `role="dialog" aria-modal="true" aria-labelledby="log-ejecucion-titulo"`; cabecera «Log de ejecución», título `tarea`, chip outcome, botón × con `aria-label="Cerrar"`; metadata inicio/fin/duración; error con mensaje y stack; log en bloque `font-mono text-[12px]` scrollable (`max-h-[55vh] overflow-auto`), cada entrada con hora local Madrid, nivel, mensaje y contexto JSON indentado si tiene claves.
- Loading, vacío, error + Reintentar; si ejecución sin líneas «Sin líneas de log.»

`EstadoPage.tsx`:
- `ChipTarea` recibe `onVerError: (nombre: string) => void`; la rama `error` devuelve `<button type="button" ... title="Ver log de la última ejecución" aria-label={`Ver log de la última ejecución fallida de ${tarea.nombre}`}>Error</button>` manteniendo estilos inline actuales y `cursor-pointer`.
- `EstadoPage` guarda `const [tareaLog, setTareaLog] = useState<string | null>(null)`; pasa `onVerError={setTareaLog}`; renderiza `{tareaLog && <LogEjecucionModal tarea={tareaLog} onClose={() => setTareaLog(null)} />}`.

- [ ] **Step 4: Ejecutar tests y build**

Run: `npm test -- src/__tests__/LogEjecucionModal.test.tsx src/__tests__/EstadoPage.test.tsx`
Expected: PASS.
Run: `npm run build`
Expected: compila sin errores.

- [ ] **Step 5: Commit**

```bash
git add src/components/LogEjecucionModal.tsx src/pages/EstadoPage.tsx src/__tests__/LogEjecucionModal.test.tsx src/__tests__/EstadoPage.test.tsx
git commit -m "feat(web): modal con el log de la última ejecución fallida"
```

---

### Task 7: Documentación y verificación final

**Files:**
- Modify: `README.md` (lista de tablas propiedad del dashboard)
- Modify: `AGENTS.md` (tablas propiedad del dashboard y nota de tareas)
- Docs repo (rama/PR aparte en `EdificioElite/docs`): `docs/sistemas/dashboard/api.md`, `docs/sistemas/dashboard/observabilidad.md`, `docs/sistemas/dashboard/esquema.md`, `docs/sistemas/dashboard/tareas.md`

- [ ] **Step 1: Actualizar documentación del repo**

Añadir `tareas_ejecuciones` a las tablas propiedad del dashboard en `README.md` y `AGENTS.md`. Mencionar que las tareas guardan las últimas 20 ejecuciones con log en `tareas_ejecuciones` y que `/admin/estado` las muestra/hidrata.

- [ ] **Step 2: Actualizar `EdificioElite/docs`**

En una rama desde `main` del repo `/Users/gorkarevilla/workspace/docs`:
- `api.md`: documentar `GET /api/admin/tareas/:nombre/ejecuciones/ultima`, códigos 401/403/404/500 y respuesta; explicar la fusión de última ejecución persistida en `/admin/estado`.
- `observabilidad.md`: explicar que el planificador guarda las últimas 20 ejecuciones de cada tarea en `tareas_ejecuciones` con log capturado, que `/admin/estado` lo muestra en modal al pulsar «Error» y que Loki sigue siendo el histórico completo.
- `esquema.md`: añadir tabla `tareas_ejecuciones` (columnas, índices, retención y ownership).
- `tareas.md`: nota del log visible y retención.

Abrir PR en ese repo (no mezclar commits con el repo del dashboard).

- [ ] **Step 3: Verificación completa**

Run:
```bash
cd api && npm test && npx tsc --noEmit
cd .. && npm test && npm run build
```
Expected: todos los tests pasan y ambos builds/typecheck terminan sin errores.

- [ ] **Step 4: Commit (repo dashboard)**

```bash
git add README.md AGENTS.md
git commit -m "docs: documenta el log de ejecuciones de tareas"
```
