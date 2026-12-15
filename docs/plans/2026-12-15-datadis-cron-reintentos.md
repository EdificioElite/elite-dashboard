# Datadis: guard de 3 días y reintentos de login — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Evitar los 429 de Datadis ejecutando la sincronización como mucho cada 60 h (efectivo cada 72 h con cron diario) y reintentar solo login/suministros.

**Architecture:** Una tabla singleton `datadis_control` guarda `ultima_consulta_at`; `sincronizarConsumoElectrico` omite la ejecución si <60 h y actualiza el guard justo antes de la primera consulta de consumo. El cliente separa la política de reintentos: 3 intentos con backoff 5 s/15 s para login y suministros, 1 intento para consumo.

**Tech Stack:** Node/TypeScript (CommonJS, strict), Express, PostgreSQL (`pg`), Vitest.

**Spec:** `docs/specs/2026-12-15-datadis-cron-reintentos-design.md`

## Global Constraints

- TypeScript strict; backend CommonJS, target ES2022.
- No tocar tablas de n8n (`contadores`, `consumos`, `facturas`, `facturaelectrica`, `emailsprocesadosn8n`).
- Ventana mínima del guard: **60 h** (`60 * 60 * 60 * 1000` ms). Cron existente sin cambios: `0 6 * * *`.
- Reintentos de login/suministros: **3 intentos totales**, backoff **5000 ms** y **15000 ms**; solo timeout/red/5xx, nunca 4xx (incluidos 401 y 429).
- Consumo: **1 intento**; nunca reintentar 429, 5xx, timeout ni error de red.
- `DATADIS_TIMEOUT_MS` se mantiene en 30 s.
- Commits en español con conventional commits.

## Review Focus

- **Primera ejecución sin fila en `datadis_control`:** debe ejecutar y crear la fila (upsert), no fallar ni omitir.
- **Umbral exacto de 60 h:** con `ahora - ultima_consulta_at === 60 h` debe ejecutar; con 60 h - 1 ms debe omitir.
- **Login o suministros caídos:** no debe escribirse `ultima_consulta_at`; el cron del día siguiente debe reintentar.
- **Sin suministros (`[]`):** no hay consulta de consumo, por lo que no debe actualizarse el guard.
- **Fallo de un CUPS tras iniciar consumo:** el guard ya debe estar actualizado, de modo que una ejecución posterior dentro de 60 h se omita.

---

### Task 1: Guard persistente de ventana de consulta

**Files:**
- Create: `api/migrations/020_datadis_control.sql`
- Modify: `api/src/lib/datadis.ts`
- Test: `api/src/__tests__/datadis.test.ts`
- Test: `api/src/__tests__/tareas.test.ts`

**Interfaces:**
- Consumes: `query` de `../db`, `logger` de `./logger`, opciones actuales de `sincronizarConsumoElectrico` (`ahora`, `fetchImpl`, `queryImpl`, `sleep`).
- Produces: constante exportada `VENTANA_CONSULTA_MIN_MS = 60 * 60 * 60 * 1000`; tabla `datadis_control(id SMALLINT PK CHECK (id = 1), ultima_consulta_at TIMESTAMPTZ NOT NULL)`; `sincronizarConsumoElectrico` mantiene su firma y ahora lee/escribe el guard.

- [ ] **Step 1: Crear la migración `api/migrations/020_datadis_control.sql`**

```sql
-- 020: control de la ventana de 24 h de Datadis, propiedad del dashboard.
-- Guarda cuándo se consultó consumo por última vez (no las llamadas de login/suministros).

CREATE TABLE IF NOT EXISTS datadis_control (
  id                 SMALLINT PRIMARY KEY CHECK (id = 1),
  ultima_consulta_at TIMESTAMPTZ NOT NULL
);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    ALTER TABLE public.datadis_control OWNER TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE ON TABLE public.datadis_control TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE public.datadis_control TO dashboard_api_dev;
  END IF;
END
$$;
```

- [ ] **Step 2: Añadir tests del guard en `api/src/__tests__/datadis.test.ts`**

Añadir un helper de test que responda según el SQL y permita inspeccionar las llamadas:

```ts
function queryDatadis(opts: { max: string | null; ultima: Date | null }) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const queryImpl = vi.fn(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    if (sql.includes('MAX(fecha)')) return { rows: [{ max: opts.max }] };
    if (sql.includes('SELECT ultima_consulta_at')) {
      return { rows: opts.ultima ? [{ ultima_consulta_at: opts.ultima }] : [] };
    }
    return { rows: [] };
  });
  return { queryImpl, calls };
}

function fetchDatadisOk() {
  return vi.fn(async (url: string) => {
    if (url.includes('login')) return new Response('tok', { status: 200 });
    if (url.includes('get-supplies')) {
      return new Response(
        JSON.stringify(LINEAS.map((l) => ({ cups: l.cups, distributorCode: '5' }))),
        { status: 200 },
      );
    }
    const cups = new URL(url).searchParams.get('cups');
    return new Response(
      JSON.stringify([{ cups, date: '2026/12/11', time: '01:00', consumptionKWh: 1, obtainMethod: 'Real', surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0 }]),
      { status: 200 },
    );
  });
}
```

Tests a añadir en el `describe('sincronizarConsumoElectrico')` existente:

```ts
it('omite si la última consulta fue hace menos de 60 h', async () => {
  const ahora = new Date('2026-12-15T05:00:00Z');
  const { queryImpl, calls } = queryDatadis({
    max: '2026-12-10',
    ultima: new Date(ahora.getTime() - 59 * 60 * 60 * 1000),
  });
  const fetchImpl = fetchDatadisOk();
  const resumen = await sincronizarConsumoElectrico({
    ahora, fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any,
  });
  expect(resumen).toMatchObject({ cups: 0, filas: 0, errores: [] });
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(calls.some((c) => /INSERT INTO datadis_control/i.test(c.sql))).toBe(false);
  expect(logger.info).toHaveBeenCalledWith(
    expect.anything(),
    expect.stringContaining('omitida'),
  );
});

it('ejecuta justo en el umbral de 60 h y actualiza el guard', async () => {
  const ahora = new Date('2026-12-15T05:00:00Z');
  const { queryImpl, calls } = queryDatadis({
    max: '2026-12-10',
    ultima: new Date(ahora.getTime() - 60 * 60 * 60 * 1000),
  });
  const fetchImpl = fetchDatadisOk();
  const resumen = await sincronizarConsumoElectrico({
    ahora, fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any,
  });
  expect(resumen.cups).toBe(4);
  expect(calls.some((c) => /INSERT INTO datadis_control/i.test(c.sql))).toBe(true);
});

it('omite un milisegundo antes del umbral de 60 h', async () => {
  const ahora = new Date('2026-12-15T05:00:00Z');
  const { queryImpl } = queryDatadis({
    max: '2026-12-10',
    ultima: new Date(ahora.getTime() - (60 * 60 * 60 * 1000 - 1)),
  });
  const fetchImpl = fetchDatadisOk();
  const resumen = await sincronizarConsumoElectrico({
    ahora, fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any,
  });
  expect(resumen.cups).toBe(0);
  expect(fetchImpl).not.toHaveBeenCalled();
});

it('no actualiza el guard si falla login', async () => {
  const { queryImpl, calls } = queryDatadis({ max: '2026-12-10', ultima: null });
  const fetchImpl = vi.fn().mockRejectedValue(new Error('timeout'));
  await expect(sincronizarConsumoElectrico({
    ahora: new Date('2026-12-15T05:00:00Z'),
    fetchImpl: fetchImpl as unknown as typeof fetch,
    queryImpl: queryImpl as any,
    sleep: vi.fn().mockResolvedValue(undefined),
  })).rejects.toThrow();
  expect(calls.some((c) => /INSERT INTO datadis_control/i.test(c.sql))).toBe(false);
});

it('no actualiza el guard si no hay suministros', async () => {
  const { queryImpl, calls } = queryDatadis({ max: '2026-12-10', ultima: null });
  const fetchImpl = vi.fn(async (url: string) => {
    if (url.includes('login')) return new Response('tok', { status: 200 });
    return new Response('[]', { status: 200 });
  });
  const resumen = await sincronizarConsumoElectrico({
    ahora: new Date('2026-12-15T05:00:00Z'),
    fetchImpl: fetchImpl as unknown as typeof fetch,
    queryImpl: queryImpl as any,
  });
  expect(resumen.cups).toBe(0);
  expect(calls.some((c) => /INSERT INTO datadis_control/i.test(c.sql))).toBe(false);
});

it('guarda el guard antes de la primera consulta de consumo aunque un CUPS falle', async () => {
  const ahora = new Date('2026-12-15T05:00:00Z');
  const { queryImpl, calls } = queryDatadis({ max: '2026-12-10', ultima: null });
  const fetchImpl = vi.fn(async (url: string) => {
    if (url.includes('login')) return new Response('tok', { status: 200 });
    if (url.includes('get-supplies')) {
      return new Response(
        JSON.stringify(LINEAS.map((l) => ({ cups: l.cups, distributorCode: '5' }))),
        { status: 200 },
      );
    }
    if (url.includes('cups=' + LINEAS[0].cups)) return new Response('no', { status: 400 });
    return new Response('[]', { status: 200 });
  });
  await expect(sincronizarConsumoElectrico({
    ahora, fetchImpl: fetchImpl as unknown as typeof fetch, queryImpl: queryImpl as any,
  })).rejects.toBeInstanceOf(ErrorSincronizacionDatadis);
  const guardCall = calls.find((c) => /INSERT INTO datadis_control/i.test(c.sql));
  expect(guardCall?.params?.[0]).toBe(ahora.toISOString());
});
```

En `api/src/__tests__/tareas.test.ts`, mockear Datadis y comprobar que el handler por defecto (el que usan tanto el cron como la ejecución manual vía `planificador.ejecutar`) es `sincronizarConsumoElectrico`:

```ts
vi.mock('../lib/datadis', () => ({
  sincronizarConsumoElectrico: vi.fn(async () => undefined),
}));
```

```ts
it('el handler por defecto de datadis-consumo ejecuta la sincronización con guard', async () => {
  const p = planificador();
  registrarTareas(p, {
    schedulerEnabled: true,
    datadisUser: 'u',
    datadisPassword: 'p',
    imapUser: '',
    imapPass: '',
  });
  const tarea = p.registrarTarea.mock.calls[0][0];
  await tarea.handler();
  expect(sincronizarConsumoElectrico).toHaveBeenCalledTimes(1);
});
```

(Importar `sincronizarConsumoElectrico` desde `../lib/datadis` y limpiar el mock con `vi.mocked(...).mockClear()` si hace falta.)

- [ ] **Step 3: Ejecutar los tests y verificar que fallan**

Run: `cd api && npx vitest run src/__tests__/datadis.test.ts src/__tests__/tareas.test.ts`
Expected: FAIL en los tests nuevos (no existe el guard ni la consulta a `datadis_control`).

- [ ] **Step 4: Implementar el guard en `api/src/lib/datadis.ts`**

Añadir constante exportada:

```ts
export const VENTANA_CONSULTA_MIN_MS = 60 * 60 * 60 * 1000;
```

En `sincronizarConsumoElectrico`, después de calcular `{ desde, hasta }` y antes de `login(deps)`:

```ts
const { rows: control } = await db(
  'SELECT ultima_consulta_at FROM datadis_control WHERE id = 1',
);
const ultimaConsulta = control[0]?.ultima_consulta_at
  ? new Date(control[0].ultima_consulta_at as string | Date)
  : null;
if (ultimaConsulta) {
  const transcurridoMs = ahora.getTime() - ultimaConsulta.getTime();
  if (transcurridoMs < VENTANA_CONSULTA_MIN_MS) {
    const horas = Math.floor(transcurridoMs / (60 * 60 * 1000));
    logger.info(
      { ultimaConsultaAt: ultimaConsulta.toISOString(), horas },
      `Sincronización de Datadis omitida: última consulta hace ${horas} h`,
    );
    return { cups: 0, filas: 0, desde, hasta, errores: [] };
  }
}
```

Tras validar `supplies` y construir `resumen`, y **solo si `supplies.length > 0`**, antes del bucle `for` que llama a `getConsumption`:

```ts
await db(
  `INSERT INTO datadis_control (id, ultima_consulta_at)
   VALUES (1, $1)
   ON CONFLICT (id) DO UPDATE SET ultima_consulta_at = EXCLUDED.ultima_consulta_at`,
  [ahora.toISOString()],
);
logger.info(
  { ultimaConsultaAt: ahora.toISOString() },
  'Guard de Datadis actualizado',
);
```

No cambiar la firma ni el comportamiento de los CUPS/errores.

Añadir además logs de fase alrededor de las dos primeras llamadas (sin tocar `datadisClient.ts`):

```ts
logger.info({}, 'Datadis: iniciando login');
const token = await login(deps);
logger.info({}, 'Datadis: consultando suministros');
const supplies = await getSupplies(token, deps);
```

- [ ] **Step 5: Ejecutar los tests y verificar que pasan**

Run: `cd api && npx vitest run src/__tests__/datadis.test.ts src/__tests__/tareas.test.ts`
Expected: PASS todos.

- [ ] **Step 6: Commit**

```bash
git add api/migrations/020_datadis_control.sql api/src/lib/datadis.ts api/src/__tests__/datadis.test.ts api/src/__tests__/tareas.test.ts
git commit -m "feat: guard de 60 h para la sincronización de Datadis"
```

---

### Task 2: Política de reintentos por endpoint en el cliente Datadis

**Files:**
- Modify: `api/src/lib/datadisClient.ts`
- Test: `api/src/__tests__/datadisClient.test.ts`

**Interfaces:**
- Consumes: `logger` de `./logger`.
- Produces: `pedir(url, init, deps, politica?: PoliticaReintentos)` con `PoliticaReintentos = { intentos: number; backoffsMs: number[] }`; `login`/`getSupplies` usan `{ intentos: 3, backoffsMs: [5000, 15000] }`; `getConsumption` usa `{ intentos: 1, backoffsMs: [] }`.

- [ ] **Step 1: Actualizar/añadir tests en `api/src/__tests__/datadisClient.test.ts`**

Añadir mock de logger al inicio del archivo:

```ts
vi.mock('../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
```

Tests a añadir:

```ts
it('login reintenta timeout hasta 3 intentos con backoff 5 s y 15 s', async () => {
  const fetchImpl = vi.fn()
    .mockRejectedValueOnce(new Error('timeout'))
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce(new Response('token', { status: 200 }));
  const sleep = vi.fn().mockResolvedValue(undefined);
  await expect(login(deps(fetchImpl as unknown as typeof fetch, sleep))).resolves.toBe('token');
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  expect(sleep.mock.calls).toEqual([[5000], [15000]]);
});

it('login deja de reintentar tras 3 intentos fallidos', async () => {
  const fetchImpl = vi.fn().mockRejectedValue(new Error('timeout'));
  const sleep = vi.fn().mockResolvedValue(undefined);
  await expect(login(deps(fetchImpl as unknown as typeof fetch, sleep))).rejects.toThrow('timeout');
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  expect(sleep.mock.calls).toEqual([[5000], [15000]]);
});

it('suministros reintenta 5xx hasta 3 intentos', async () => {
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(new Response('boom', { status: 503 }))
    .mockResolvedValueOnce(new Response('boom', { status: 502 }))
    .mockResolvedValueOnce(new Response('[]', { status: 200 }));
  const sleep = vi.fn().mockResolvedValue(undefined);
  await expect(getSupplies('t', deps(fetchImpl as unknown as typeof fetch, sleep))).resolves.toEqual([]);
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  expect(sleep.mock.calls).toEqual([[5000], [15000]]);
});

it('no reintenta 429 en suministros', async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response('no', { status: 429 }));
  const sleep = vi.fn().mockResolvedValue(undefined);
  await expect(getSupplies('t', deps(fetchImpl as unknown as typeof fetch, sleep))).rejects.toThrow(/429/);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(sleep).not.toHaveBeenCalled();
});

it('consumo no reintenta 429, 5xx ni timeout', async () => {
  for (const respuesta of [
    () => Promise.resolve(new Response('no', { status: 429 })),
    () => Promise.resolve(new Response('boom', { status: 503 })),
    () => Promise.reject(new Error('timeout')),
  ]) {
    const fetchImpl = vi.fn().mockImplementation(respuesta);
    const sleep = vi.fn().mockResolvedValue(undefined);
    await expect(
      getConsumption('t', 'ES1', '2026/11', '2026/12', deps(fetchImpl as unknown as typeof fetch, sleep)),
    ).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  }
});
```

- [ ] **Step 2: Ejecutar los tests y verificar que fallan**

Run: `cd api && npx vitest run src/__tests__/datadisClient.test.ts`
Expected: FAIL en los tests nuevos (login hace 2 intentos, consumo reintenta, etc.).

- [ ] **Step 3: Implementar la política de reintentos en `api/src/lib/datadisClient.ts`**

Añadir `import { logger } from './logger';` y:

```ts
export interface PoliticaReintentos {
  intentos: number;
  backoffsMs: number[];
}

const SIN_REINTENTOS: PoliticaReintentos = { intentos: 1, backoffsMs: [] };
const REINTENTOS_LOGIN: PoliticaReintentos = { intentos: 3, backoffsMs: [5000, 15000] };
```

Cambiar `pedir` para recibir `politica: PoliticaReintentos = SIN_REINTENTOS`:

```ts
async function pedir(
  url: string,
  init: RequestInit,
  deps: ClienteDatadisDeps,
  politica: PoliticaReintentos = SIN_REINTENTOS,
): Promise<Response> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const endpoint = new URL(url).pathname;

  for (let intento = 1; intento <= politica.intentos; intento++) {
    let res: Response;
    try {
      res = await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(deps.timeoutMs),
      });
    } catch (err) {
      if (intento === politica.intentos) throw err;
      logger.warn(
        { endpoint, intento, intentos: politica.intentos, err },
        'Reintento de Datadis tras error de red',
      );
      await deps.sleep?.(politica.backoffsMs[intento - 1] ?? 0);
      continue;
    }

    if (res.ok) return res;

    if (res.status >= 500 && intento < politica.intentos) {
      logger.warn(
        { endpoint, intento, intentos: politica.intentos, status: res.status },
        'Reintento de Datadis tras 5xx',
      );
      await deps.sleep?.(politica.backoffsMs[intento - 1] ?? 0);
      continue;
    }

    throw new Error(`Datadis ${res.status}`);
  }

  throw new Error('Datadis: sin respuesta');
}
```

En `login` y `getSupplies`, pasar `REINTENTOS_LOGIN` como cuarto argumento a `pedir`; en `getConsumption`, pasar `SIN_REINTENTOS` (o omitirlo). No cambiar URL, headers ni parsing.

- [ ] **Step 4: Ejecutar los tests y verificar que pasan**

Run: `cd api && npx vitest run src/__tests__/datadisClient.test.ts`
Expected: PASS todos (incluido el test existente de 5xx/4xx).

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/datadisClient.ts api/src/__tests__/datadisClient.test.ts
git commit -m "feat: reintentos acotados en login y suministros de Datadis"
```

---

### Task 3: Documentación y verificación final

**Files:**
- Modify: `README.md`
- Modify (si documenta la tarea): página correspondiente en `~/workspace/docs/docs` (repo `EdificioElite/docs`)

**Interfaces:**
- Consumes: comportamiento implementado en Tasks 1 y 2.
- Produces: documentación alineada con ejecución efectiva cada ~72 h y reintentos.

- [ ] **Step 1: Actualizar `README.md`**

En la descripción del stack/datos, añadir `consumos_electricos` y `datadis_control` a las tablas propias del dashboard si no figuran:

`... y gestiona sus tablas propias (email_tokens, juntas, refresh_tokens, tareas_ejecuciones, consumos_electricos y datadis_control).`

- [ ] **Step 2: Revisar documentación interna de operación**

Buscar en `~/workspace/docs/docs` menciones a `datadis-consumo` o a la frecuencia de Datadis:

```bash
grep -Rln "datadis-consumo\|Datadis" ~/workspace/docs/docs
```

Si alguna página describe la tarea como diaria o sus reintentos, crear rama desde `main`, actualizar la página (guard de 60 h efectivo cada 72 h; 3 intentos en login/suministros; sin reintento en consumo) y abrir PR en `EdificioElite/docs`. Si no existe tal página, no hacer cambios allí y dejar constancia.

- [ ] **Step 3: Verificación completa backend**

Run: `cd api && npm test && npx tsc --noEmit`
Expected: todos los tests PASS y sin errores de TypeScript.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: documenta el control de consultas de Datadis"
```
