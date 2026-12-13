# Datadis y página de Electricidad (R-07) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mover la descarga de Datadis del workflow de n8n a una tarea del planificador de la API, guardar el histórico en una tabla propia y publicar la página Edificio → Electricidad para todos los vecinos.

**Architecture:** Una migración crea `consumos_electricos`; un cliente HTTP habla con Datadis y un sincronizador hace *upsert* por `(cups, fecha, hora)`. `registrarTareas` añade `datadis-consumo` al planificador (06:00 `Europe/Madrid`). Dos endpoints agregados alimentan una página React con cuatro tarjetas y cuatro gráficos. En dev se usa un mock; en e2e, un seed.

**Tech Stack:** Node 24, TypeScript, Express, `pg`, `node-cron`, React 19, Recharts, PostgreSQL/TimescaleDB, Grafana, Vitest/Playwright.

**Spec:** `docs/specs/2026-12-13-datadis-electricidad-design.md`

## Global Constraints

- Tabla `consumos_electricos`, PK `(cups, fecha, hora)`, `hora` 1–24.
- Copia manual de `public.consumos` desde pgAdmin; la migración **no** copia datos.
- Tarea `datadis-consumo`, expresión `0 6 * * *`, zona `Europe/Madrid`.
- `obtainMethod` es `Real` o `Estimada`; el badge solo con `Estimada`.
- Los días sin dato son `null`, nunca `0`.
- Datadis exige `User-Agent` de navegador; sin él devuelve 400/401.
- Producción: `DATADIS_BASE_URL` solo puede ser `https://datadis.es`; el mock no se despliega.
- La API devuelve `fecha` como texto (`YYYY-MM-DD`), no como `Date`.
- Colores: Socorro `#4A5F7A`, Garaje `#5D7A4A`, Alumbrado `#C9A87C`, Aerotermia `#A6754B`.
- Alertas Grafana filtradas por `env="prod"`.
- Sin secretos en logs; `DATADIS_USER`/`DATADIS_PASSWORD` no se commitean.

## Review Focus

1. **`24:00`**: la última hora de cada día debe quedar en su día, no en el siguiente; test en Task 3.
2. **`User-Agent`**: sin cabecera de navegador Datadis rechaza; test en Task 2.
3. **Huecos**: un día sin dato no puede pintarse como consumo cero; tests en Task 5 y Task 6.
4. **CUPS desconocido o ausente**: no se pierde el dato ni se rompe la tarea; tests en Task 3 y Task 5.
5. **Mock en producción**: un `DATADIS_BASE_URL` distinto del real impide arrancar; test en Task 4.

---

### Task 1: Migración de `consumos_electricos`

**Files:**
- Create: `api/migrations/014_consumos_electricos.sql`
- Verify: `docker-compose.e2e.yml` (init) y `psql`

**Interfaces:**
- Produces: tabla `public.consumos_electricos` con columnas `cups`, `fecha`, `hora`, `consumption_kwh`, `obtain_method`, `surplus_energy_kwh`, `generation_energy_kwh`, `self_consumption_energy_kwh`, `created_at`, `updated_at`.

- [ ] **Step 1: Escribir la migración**

```sql
-- 014: consumo eléctrico horario de Datadis, propiedad del dashboard.
-- La tabla es aditiva; el histórico se copia a mano desde public.consumos.

CREATE TABLE IF NOT EXISTS consumos_electricos (
  cups                        VARCHAR(32) NOT NULL,
  fecha                       DATE NOT NULL,
  hora                        SMALLINT NOT NULL CHECK (hora BETWEEN 1 AND 24),
  consumption_kwh             NUMERIC(12,4),
  obtain_method               VARCHAR(32),
  surplus_energy_kwh          NUMERIC(12,4),
  generation_energy_kwh       NUMERIC(12,4),
  self_consumption_energy_kwh NUMERIC(12,4),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (cups, fecha, hora)
);

CREATE INDEX IF NOT EXISTS idx_consumos_electricos_fecha
  ON consumos_electricos (fecha DESC, cups);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    GRANT SELECT, INSERT, UPDATE ON public.consumos_electricos TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON public.consumos_electricos TO dashboard_api_dev;
  END IF;
END
$$;
```

- [ ] **Step 2: Aplicar la migración en e2e**

Run: `docker compose -f docker-compose.e2e.yml run --rm init`
Expected: `Migration executed: 014_consumos_electricos.sql` y `All migrations complete`.

- [ ] **Step 3: Verificar tabla, PK e índice**

Run:
```bash
docker compose -f docker-compose.e2e.yml exec -T postgres \
  psql -U postgres -d elite -c '\d consumos_electricos'
```
Expected: columnas y `consumos_electricos_pkey (cups, fecha, hora)`; índice
`idx_consumos_electricos_fecha`.

- [ ] **Step 4: Commit**

```bash
git add api/migrations/014_consumos_electricos.sql
git commit -m "feat(api): tabla de consumos eléctricos de Datadis"
```

---

### Task 2: Cliente HTTP de Datadis

**Files:**
- Create: `api/src/lib/datadisClient.ts`
- Test: `api/src/__tests__/datadisClient.test.ts`

**Interfaces:**
- Produces:
  - `interface ConsumoDatadis { cups: string; date: string; time: string; consumptionKWh: number; obtainMethod: string; surplusEnergyKWh: number; generationEnergyKWh: number; selfConsumptionEnergyKWh: number }`
  - `interface ClienteDatadisDeps { baseUrl: string; user: string; password: string; timeoutMs: number; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> }`
  - `login(deps): Promise<string>`
  - `getSupplies(token, deps): Promise<Array<{ cups: string; distributorCode: string }>>`
  - `getConsumption(token, cups, desde, hasta, deps): Promise<ConsumoDatadis[]>`

- [ ] **Step 1: Escribir los tests que fallan**

```ts
import { describe, it, expect, vi } from 'vitest';
import { login, getSupplies, getConsumption } from '../lib/datadisClient';

const deps = (fetchImpl: typeof fetch, sleep = vi.fn().mockResolvedValue(undefined)) => ({
  baseUrl: 'https://datadis.test',
  user: 'usuario',
  password: 'secreto',
  timeoutMs: 1000,
  fetchImpl,
  sleep,
});

describe('cliente Datadis', () => {
  it('hace login con formulario y User-Agent de navegador', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('token-123', { status: 200 }));
    await login(deps(fetchImpl));
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://datadis.test/nikola-auth/tokens/login');
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toContain('application/x-www-form-urlencoded');
    expect(init.headers['User-Agent']).toContain('Mozilla');
    expect(String(init.body)).toContain('username=usuario');
  });

  it('pide los suministros con Bearer y User-Agent', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ cups: 'ES1', distributorCode: '5' }]), { status: 200 }),
    );
    const supplies = await getSupplies('token-123', deps(fetchImpl));
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://datadis.test/api-private/api/get-supplies');
    expect(init.headers.Authorization).toBe('Bearer token-123');
    expect(init.headers['User-Agent']).toContain('Mozilla');
    expect(supplies).toEqual([{ cups: 'ES1', distributorCode: '5' }]);
  });

  it('pide consumo con los parámetros de Datadis', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }));
    await getConsumption('token-123', 'ES1', '2026/11', '2026/12', deps(fetchImpl));
    const [url] = fetchImpl.mock.calls[0];
    expect(url).toContain('cups=ES1');
    expect(url).toContain('startDate=2026%2F11');
    expect(url).toContain('endDate=2026%2F12');
    expect(url).toContain('measurementType=0');
    expect(url).toContain('pointType=4');
  });

  it('reintenta un 5xx y no reintenta un 4xx', async () => {
    const ok = new Response('[]', { status: 200 });
    const fetch5 = vi.fn()
      .mockResolvedValueOnce(new Response('boom', { status: 503 }))
      .mockResolvedValueOnce(ok);
    await getSupplies('t', deps(fetch5));
    expect(fetch5).toHaveBeenCalledTimes(2);

    const fetch4 = vi.fn().mockResolvedValue(new Response('no', { status: 400 }));
    await expect(getSupplies('t', deps(fetch4))).rejects.toThrow(/400/);
    expect(fetch4).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/datadisClient.test.ts`
Expected: FAIL, no existe `../lib/datadisClient`.

- [ ] **Step 3: Implementar**

- `UA` constante tipo Chrome; se envía en **todas** las peticiones.
- `login`: `POST` con `URLSearchParams` y `Content-Type: application/x-www-form-urlencoded`; devuelve `res.text()`.
- `getSupplies`: `GET` con `Authorization: Bearer`; devuelve JSON.
- `getConsumption`: `GET` con `URLSearchParams` (`cups`, `distributorCode`, `startDate`, `endDate`, `measurementType: '0'`, `pointType: '4'`); devuelve JSON.
- `pedir`: `fetchImpl` + `AbortSignal.timeout(timeoutMs)`; si `res.ok` devuelve; si 5xx/429 y quedan intentos, `sleep(1000)` y reintenta; si 4xx, lanza `Error('Datadis <status>')`; si red, reintenta una vez.
- No loguear cuerpo, token ni contraseña.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/datadisClient.test.ts && npx tsc --noEmit`
Expected: PASS y TypeScript limpio.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/datadisClient.ts api/src/__tests__/datadisClient.test.ts
git commit -m "feat(api): cliente HTTP de Datadis"
```

---

### Task 3: Normalización, ventana y sincronización

**Files:**
- Create: `api/src/lib/datadis.ts`
- Modify: `api/src/config.ts` (campos `datadis*`)
- Modify: `api/.env.example`
- Test: `api/src/__tests__/datadis.test.ts`

**Interfaces:**
- Consumes: `login`, `getSupplies`, `getConsumption` de Task 2; `query` de `../db`.
- Produces:
  - `LINEAS: Array<{ cups: string; nombre: string; color: string }>`
  - `lineaDe(cups: string): { cups: string; nombre: string; color: string }`
  - `normalizarFila(raw: ConsumoDatadis): FilaConsumo`
  - `calcularVentana(args: { ahora: Date; maxFecha: string | null; desde?: string; maxMeses: number }): { desde: string; hasta: string }`
  - `sincronizarConsumoElectrico(opciones?: { desde?: string; maxMeses?: number; ahora?: Date; fetchImpl?: typeof fetch; queryImpl?: typeof query; sleep?: (ms: number) => Promise<void> }): Promise<ResumenSincronizacion>`
  - `class ErrorSincronizacionDatadis extends Error { resumen: ResumenSincronizacion }`

- [ ] **Step 1: Escribir los tests que fallan**

```ts
import { describe, it, expect, vi } from 'vitest';
import {
  LINEAS, lineaDe, normalizarFila, calcularVentana,
  sincronizarConsumoElectrico, ErrorSincronizacionDatadis,
} from '../lib/datadis';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));

describe('normalizarFila', () => {
  it('convierte 24:00 en la hora 24 del mismo día', () => {
    const fila = normalizarFila({
      cups: 'ES1', date: '2026/12/10', time: '24:00',
      consumptionKWh: 2.5, obtainMethod: 'Real',
      surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0,
    });
    expect(fila).toMatchObject({ cups: 'ES1', fecha: '2026-12-10', hora: 24, consumptionKwh: 2.5 });
  });

  it('rechaza una hora fuera de 1..24', () => {
    expect(() => normalizarFila({
      cups: 'ES1', date: '2026/12/10', time: '25:00',
      consumptionKWh: 1, obtainMethod: 'Real',
      surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0,
    })).toThrow();
  });
});

describe('calcularVentana', () => {
  const ahora = new Date('2026-12-13T05:00:00Z');
  it('empieza en el mes de MAX(fecha)', () => {
    expect(calcularVentana({ ahora, maxFecha: '2026-12-10', maxMeses: 12 }))
      .toEqual({ desde: '2026/12', hasta: '2026/12' });
  });
  it('sin datos carga 12 meses', () => {
    expect(calcularVentana({ ahora, maxFecha: null, maxMeses: 12 }))
      .toEqual({ desde: '2026/01', hasta: '2026/12' });
  });
  it('recorta a 12 meses y respeta desde manual', () => {
    expect(calcularVentana({ ahora, maxFecha: '2024-01-01', maxMeses: 12 }))
      .toEqual({ desde: '2026/01', hasta: '2026/12' });
    expect(calcularVentana({ ahora, maxFecha: '2026-01-01', desde: '2025/06', maxMeses: 12 }))
      .toEqual({ desde: '2025/06', hasta: '2026/12' });
  });
});

describe('sincronizarConsumoElectrico', () => {
  it('recorre get-supplies, normaliza y hace upsert', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('login')) return new Response('tok', { status: 200 });
      if (url.includes('get-supplies')) {
        return new Response(JSON.stringify(LINEAS.map((l) => ({ cups: l.cups, distributorCode: '5' }))), { status: 200 });
      }
      const cups = new URL(url).searchParams.get('cups');
      return new Response(JSON.stringify([{ cups, date: '2026/12/11', time: '01:00', consumptionKWh: 1, obtainMethod: 'Real', surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0 }]), { status: 200 });
    });
    const queryImpl = vi.fn()
      .mockResolvedValueOnce({ rows: [{ max: '2026-12-10' }] })
      .mockResolvedValue({ rows: [] });

    const resumen = await sincronizarConsumoElectrico({ ahora: new Date('2026-12-13T05:00:00Z'), fetchImpl, queryImpl });

    expect(resumen).toMatchObject({ cups: 4, filas: 4, desde: '2026/12', hasta: '2026/12', errores: [] });
    expect(queryImpl.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO consumos_electricos'))).toBe(true);
  });

  it('guarda los CUPS buenos y lanza si uno falla', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('get-supplies')) {
        return new Response(JSON.stringify(LINEAS.map((l) => ({ cups: l.cups, distributorCode: '5' }))), { status: 200 });
      }
      if (url.includes('cups=' + LINEAS[0].cups)) return new Response('no', { status: 400 });
      if (url.includes('get-consumption-data')) return new Response('[]', { status: 200 });
      return new Response('tok', { status: 200 });
    });
    const queryImpl = vi.fn().mockResolvedValueOnce({ rows: [{ max: '2026-12-10' }] }).mockResolvedValue({ rows: [] });
    await expect(sincronizarConsumoElectrico({ ahora: new Date('2026-12-13T05:00:00Z'), fetchImpl, queryImpl }))
      .rejects.toBeInstanceOf(ErrorSincronizacionDatadis);
  });

  it('usa un nombre de respaldo para un CUPS desconocido', () => {
    expect(lineaDe('ES999')).toEqual({ cups: 'ES999', nombre: 'CUPS S999', color: '#8A7A66' });
  });

  it('no falla si falta un CUPS del mapa', async () => {
    const presentes = LINEAS.slice(0, 3);
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('login')) return new Response('tok', { status: 200 });
      if (url.includes('get-supplies')) {
        return new Response(JSON.stringify(presentes.map((l) => ({ cups: l.cups, distributorCode: '5' }))), { status: 200 });
      }
      const cups = new URL(url).searchParams.get('cups');
      return new Response(JSON.stringify([{ cups, date: '2026/12/11', time: '01:00', consumptionKWh: 1, obtainMethod: 'Real', surplusEnergyKWh: 0, generationEnergyKWh: 0, selfConsumptionEnergyKWh: 0 }]), { status: 200 });
    });
    const queryImpl = vi.fn().mockResolvedValueOnce({ rows: [{ max: '2026-12-10' }] }).mockResolvedValue({ rows: [] });
    const resumen = await sincronizarConsumoElectrico({ ahora: new Date('2026-12-13T05:00:00Z'), fetchImpl, queryImpl });
    expect(resumen).toMatchObject({ cups: 3, filas: 3, errores: [] });
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/datadis.test.ts`
Expected: FAIL, no existe `../lib/datadis`.

- [ ] **Step 3: Implementar**

- `LINEAS` con los cuatro CUPS y colores del spec; `lineaDe` devuelve el mapa o `{ cups, nombre: 'CUPS ' + cups.slice(-4), color: '#8A7A66' }`.
- `normalizarFila`: `fecha = date.replace(/\//g, '-')`; `hora = parseInt(time, 10)`; valida 1..24; mapea `consumptionKWh` → `consumptionKwh`, etc.; `obtainMethod` se guarda tal cual.
- `calcularVentana`: mes actual en `Europe/Madrid` con `Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' })`; `maxFecha` → `YYYY-MM`; si no hay, `hasta - (maxMeses - 1)`; recorta a `maxMeses`; `desde` manual no se recorta; devuelve `YYYY/MM`.
- `sincronizarConsumoElectrico`:
  1. `MAX(fecha)` con `SELECT to_char(MAX(fecha), 'YYYY-MM-DD') AS max FROM consumos_electricos`.
  2. `login`, `getSupplies`.
  3. Para cada suministro: `getConsumption`, `normalizarFila`, `upsertFilas` en lotes de 500; `sleep(500)` entre CUPS.
  4. Errores por CUPS: acumula `{ cups, mensaje }`, sigue con los demás y al final lanza `ErrorSincronizacionDatadis` con el resumen.
  5. Upsert: `INSERT ... VALUES ... ON CONFLICT (cups, fecha, hora) DO UPDATE SET ... updated_at = NOW()`.
- `config.ts`: añade `datadisUser`, `datadisPassword`, `datadisBaseUrl` (`https://datadis.es`), `datadisDistributorCode` (`5`), `datadisPointType` (`4`), `datadisTimeoutMs` (`30000`).
- `api/.env.example`: las seis variables, vacías o con el defecto.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/datadis.test.ts && npx tsc --noEmit`
Expected: PASS y TypeScript limpio.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/datadis.ts api/src/config.ts api/.env.example api/src/__tests__/datadis.test.ts
git commit -m "feat(api): sincronización de consumo eléctrico de Datadis"
```

---

### Task 4: Planificador, script manual y guardas de configuración

**Files:**
- Create: `api/src/lib/tareas.ts`
- Create: `api/src/scripts/datadisSync.ts`
- Modify: `api/src/index.ts`
- Modify: `api/src/config.ts` (`validateConfig`)
- Modify: `api/package.json`
- Test: `api/src/__tests__/tareas.test.ts`
- Test: `api/src/__tests__/config.test.ts`

**Interfaces:**
- Consumes: `Planificador` de `../lib/scheduler`; `sincronizarConsumoElectrico` de Task 3.
- Produces: `registrarTareas(planificador, deps: { schedulerEnabled: boolean; datadisUser: string; datadisPassword: string; handlerDatadis?: () => Promise<void> }): void`.

- [ ] **Step 1: Escribir los tests que fallan**

```ts
import { describe, it, expect, vi } from 'vitest';
import { registrarTareas } from '../lib/tareas';

const planificador = () => ({ registrarTarea: vi.fn() }) as any;

describe('registrarTareas', () => {
  it('registra datadis-consumo a las 06:00 con credenciales', () => {
    const p = planificador();
    registrarTareas(p, { schedulerEnabled: true, datadisUser: 'u', datadisPassword: 'p', handlerDatadis: vi.fn() });
    expect(p.registrarTarea).toHaveBeenCalledWith(expect.objectContaining({
      nombre: 'datadis-consumo', expresion: '0 6 * * *',
    }));
  });

  it('no registra sin credenciales o con el planificador apagado', () => {
    const p = planificador();
    registrarTareas(p, { schedulerEnabled: true, datadisUser: '', datadisPassword: 'p' });
    registrarTareas(p, { schedulerEnabled: false, datadisUser: 'u', datadisPassword: 'p' });
    expect(p.registrarTarea).not.toHaveBeenCalled();
  });
});
```

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateConfig } from '../config';

afterEach(() => vi.unstubAllEnvs());

function produccion() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
  vi.stubEnv('CONTADORES_INGEST_USER', 'u');
  vi.stubEnv('CONTADORES_INGEST_PASSWORD', 'p');
  vi.stubEnv('DOCS_JWT_SECRET', 'y'.repeat(32));
  vi.stubEnv('DATADIS_USER', 'du');
  vi.stubEnv('DATADIS_PASSWORD', 'dp');
  vi.stubEnv('DATADIS_BASE_URL', 'https://datadis.es');
  vi.stubEnv('SCHEDULER_ENABLED', 'true');
}

describe('validateConfig y Datadis', () => {
  it('rechaza un base URL que no es Datadis en producción', () => {
    produccion();
    vi.stubEnv('DATADIS_BASE_URL', 'http://mock-datadis:4010');
    expect(() => validateConfig()).toThrow(/DATADIS_BASE_URL/);
  });

  it('exige credenciales si el planificador está activo', () => {
    produccion();
    vi.stubEnv('DATADIS_USER', '');
    expect(() => validateConfig()).toThrow(/DATADIS_USER/);
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/tareas.test.ts src/__tests__/config.test.ts`
Expected: FAIL, no existen `../lib/tareas` ni la guarda.

- [ ] **Step 3: Implementar**

- `registrarTareas`: si `!schedulerEnabled || !datadisUser || !datadisPassword`, return; si no, `registrarTarea({ nombre: 'datadis-consumo', expresion: '0 6 * * *', handler: handlerDatadis ?? () => sincronizarConsumoElectrico() })`.
- `index.ts`: llamar `registrarTareas(planificador, { schedulerEnabled: config.schedulerEnabled, datadisUser: config.datadisUser, datadisPassword: config.datadisPassword })` antes de `app.listen`.
- `validateConfig` (solo producción y `SCHEDULER_ENABLED !== 'false'`):
  - exige `DATADIS_USER` y `DATADIS_PASSWORD`;
  - `process.env.DATADIS_BASE_URL` (o el defecto) debe ser exactamente
    `https://datadis.es`.
  - Lee `process.env.NODE_ENV` y `process.env.DATADIS_BASE_URL` en cada llamada
    (`if (process.env.NODE_ENV !== 'production') return;`), no la constante de
    módulo, para que el test pueda stubbearlo.
- `datadisSync.ts`: llama a `sincronizarConsumoElectrico()`, loguea `{ cups, filas, desde, hasta }`, cierra `pool`, sale 0; si captura `ErrorSincronizacionDatadis`, loguea `resumen.errores` y sale 1.
- `package.json`: `"datadis:sync": "tsx src/scripts/datadisSync.ts"`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/tareas.test.ts src/__tests__/config.test.ts && npx tsc --noEmit`
Expected: PASS y TypeScript limpio.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/tareas.ts api/src/scripts/datadisSync.ts api/src/index.ts api/src/config.ts api/package.json api/src/__tests__/tareas.test.ts api/src/__tests__/config.test.ts
git commit -m "feat(api): registrar la tarea de Datadis y permitir sincronización manual"
```

---

### Task 5: Endpoints `/api/electricidad`

**Files:**
- Create: `api/src/routes/electricidad.ts`
- Modify: `api/src/app.ts`
- Modify: `api/src/lib/httpMetrics.ts`
- Test: `api/src/__tests__/electricidad.test.ts`

**Interfaces:**
- Consumes: `query`, `authMiddleware`, `LINEAS`, `lineaDe`.
- Produces:
  - `GET /api/electricidad/resumen`
  - `GET /api/electricidad/series?rango=30d|90d|365d`

- [ ] **Step 1: Escribir los tests que fallan**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import electricidadRoutes from '../routes/electricidad';
import { signToken } from '../lib/jwt';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
import { query } from '../db';
const mockQuery = query as ReturnType<typeof vi.fn>;

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/api', electricidadRoutes);
  return a;
};
const token = (role: 'usuario' | 'admin' = 'usuario') =>
  signToken({ userId: 1, vecinoPiso: '1A', email: 'a@a.com', role });

describe('GET /api/electricidad', () => {
  beforeEach(() => vi.resetAllMocks());

  it('rechaza sin token', async () => {
    expect((await request(app()).get('/api/electricidad/resumen')).status).toBe(401);
  });

  it('devuelve resumen con último día, mes y método', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultimo: '2026-12-11' }] })
      .mockResolvedValueOnce({ rows: [
        { cups: 'ES0022000001333432EV1P', fecha: '2026-12-11', kwh: 226.4, estimadas: 0 },
        { cups: 'ES0022000001333432EV1P', fecha: '2026-12-10', kwh: 231.8, estimadas: 0 },
        { cups: 'ES0022000001333429EZ1P', fecha: '2026-12-11', kwh: 10, estimadas: 3 },
      ]})
      .mockResolvedValueOnce({ rows: [{ cups: 'ES0022000001333432EV1P', mes: 3120.5, mes_anterior: 2980.1 }] });

    const res = await request(app()).get('/api/electricidad/resumen').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body.ultimoDato).toBe('2026-12-11');
    const aerotermia = res.body.lineas.find((l: any) => l.nombre === 'Aerotermia');
    expect(aerotermia).toMatchObject({ kwhUltimoDia: 226.4, kwhDiaAnterior: 231.8, metodo: 'Real', horasEstimadas: 0 });
    expect(aerotermia.ultimoDia).toBe('2026-12-11');
    expect(res.body.lineas).toHaveLength(4);
    expect(res.body.lineas.find((l: any) => l.nombre === 'Socorro').kwhUltimoDia).toBeNull();
    expect(res.body.lineas.find((l: any) => l.nombre === 'Garaje')).toMatchObject({
      metodo: 'Estimada', horasEstimadas: 3,
    });
  });

  it('devuelve las cuatro líneas vacías si no hay datos', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ultimo: null }] }).mockResolvedValue({ rows: [] });
    const res = await request(app()).get('/api/electricidad/resumen').set('Authorization', `Bearer ${token()}`);
    expect(res.body.ultimoDato).toBeNull();
    expect(res.body.lineas).toHaveLength(4);
    expect(res.body.lineas[0].kwhUltimoDia).toBeNull();
  });

  it('rellena con null los días sin dato y valida el rango', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultimo: '2026-12-11' }] })
      .mockResolvedValueOnce({ rows: [{ cups: 'ES0022000001333432EV1P', fecha: '2026-12-11', kwh: 226.4 }] });

    const ok = await request(app()).get('/api/electricidad/series?rango=30d').set('Authorization', `Bearer ${token()}`);
    expect(ok.status).toBe(200);
    expect(ok.body.agregacion).toBe('dia');
    const datos = ok.body.lineas.find((l: any) => l.nombre === 'Aerotermia').datos;
    expect(datos).toHaveLength(30);
    expect(datos[0].kwh).toBeNull();
    expect(datos[29]).toEqual({ fecha: '2026-12-11', kwh: 226.4 });

    const malo = await request(app()).get('/api/electricidad/series?rango=7d').set('Authorization', `Bearer ${token()}`);
    expect(malo.status).toBe(400);
  });

  it('agrega 12 meses para 365d', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultimo: '2026-12-11' }] })
      .mockResolvedValueOnce({ rows: [{ cups: 'ES0022000001333432EV1P', fecha: '2026-12', kwh: 3120.5 }] });
    const res = await request(app()).get('/api/electricidad/series?rango=365d').set('Authorization', `Bearer ${token()}`);
    expect(res.body.agregacion).toBe('mes');
    const aerotermia = res.body.lineas.find((l: any) => l.nombre === 'Aerotermia');
    expect(aerotermia.datos).toHaveLength(12);
    expect(aerotermia.datos[11]).toEqual({ fecha: '2026-12', kwh: 3120.5 });
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/electricidad.test.ts`
Expected: FAIL, no existe `../routes/electricidad`.

- [ ] **Step 3: Implementar**

- `resumen`: tres consultas:
  1. `SELECT to_char(MAX(fecha),'YYYY-MM-DD') AS ultimo FROM consumos_electricos`;
  2. últimas dos fechas por CUPS con `DENSE_RANK() OVER (PARTITION BY cups ORDER BY fecha DESC)`;
  3. `SUM(...) FILTER (...)` para mes y mes anterior, agrupado por `cups`.
- Une en JS con `LINEAS` + CUPS desconocidos; `metodo = estimadas > 0 ? 'Estimada' : 'Real'`; `null` si no hay filas; `horasEstimadas`.
- `series`: valida `rango`; `MAX(fecha)`; calcula `desde/hasta`; consulta diaria o mensual; rellena con `null`; devuelve todas las líneas (mapa + desconocidas).
- `fecha` siempre `to_char` en SQL.
- Montar en `app.ts` con `app.use('/api', electricidadRoutes)`.
- `httpMetrics.ts`: añadir las dos rutas a la lista de labels.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/electricidad.test.ts && npx tsc --noEmit`
Expected: PASS y TypeScript limpio.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/electricidad.ts api/src/app.ts api/src/lib/httpMetrics.ts api/src/__tests__/electricidad.test.ts
git commit -m "feat(api): endpoints de consumo eléctrico"
```

---

### Task 6: Página Edificio → Electricidad

**Files:**
- Create: `src/pages/ElectricidadPage.tsx`
- Create: `src/components/ElectricidadChart.tsx`
- Modify: `src/App.tsx`
- Modify: `src/lib/nav.ts`
- Test: `src/__tests__/ElectricidadPage.test.tsx`

**Interfaces:**
- Consumes: `apiFetch`; endpoints de Task 5.
- Produces: ruta `/electricidad`, entrada `Electricidad` en `EDIFICIO_NAV`.

- [ ] **Step 1: Escribir los tests que fallan**

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { apiFetch } from '../api/client';
import ElectricidadPage from '../pages/ElectricidadPage';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));

const resumen = {
  generadoEn: '2026-12-13T12:00:00.000Z',
  ultimoDato: '2026-12-11',
  lineas: [
    { cups: 'ES1', nombre: 'Socorro', color: '#4A5F7A', ultimoDia: '2026-12-11', kwhUltimoDia: 2, kwhDiaAnterior: 1, kwhMes: 20, kwhMesAnterior: 18, metodo: 'Real', horasEstimadas: 0 },
    { cups: 'ES2', nombre: 'Aerotermia', color: '#A6754B', ultimoDia: '2026-12-11', kwhUltimoDia: null, kwhDiaAnterior: null, kwhMes: null, kwhMesAnterior: null, metodo: 'Estimada', horasEstimadas: 3 },
  ],
};
const series = {
  rango: '30d', desde: '2026-11-12', hasta: '2026-12-11', agregacion: 'dia',
  lineas: [
    { cups: 'ES1', nombre: 'Socorro', color: '#4A5F7A', datos: Array.from({ length: 30 }, (_, i) => ({ fecha: `2026-11-${String(i + 1).padStart(2, '0')}`, kwh: i === 29 ? 2 : null })) },
  ],
};

describe('ElectricidadPage', () => {
  beforeEach(() => vi.resetAllMocks());

  it('pinta tarjetas, badge y huecos', async () => {
    vi.mocked(apiFetch).mockImplementation((url) =>
      Promise.resolve(String(url).includes('resumen') ? resumen : series));
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('heading', { name: /electricidad/i })).toBeInTheDocument());
    expect(screen.getByText('Socorro')).toBeInTheDocument();
    expect(screen.getByText('Aerotermia')).toBeInTheDocument();
    expect(screen.getByText('Estimada')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('recarga la serie al cambiar de rango', async () => {
    vi.mocked(apiFetch).mockImplementation((url) =>
      Promise.resolve(String(url).includes('resumen') ? resumen : series));
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Socorro')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /90 días/i }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/electricidad/series?rango=90d'));
  });

  it('muestra error y permite reintentar', async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error('boom'));
    render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/no se pudo cargar/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /reintentar/i })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npx vitest run src/__tests__/ElectricidadPage.test.tsx`
Expected: FAIL, no existe `../pages/ElectricidadPage`.

- [ ] **Step 3: Implementar**

- Ruta `/electricidad` en `App.tsx` con `ProtectedRoute` (sin rol) y `AuthLayout`.
- `EDIFICIO_NAV`: `{ label: 'Electricidad', path: '/electricidad' }` después de Aerotermia.
- Página:
  - Dos `useEffect`: uno para `resumen`, otro para `series` según `rango`.
  - Cabecera, aviso de frescura, cuatro tarjetas, cuatro gráficos, selector 30/90/365.
  - `formatKwh(valor)`: `null` → `—`; si no, `Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 })` + ` kWh`.
  - Fechas `dd/MM` partiendo el string, sin `new Date` para evitar zonas.
  - Badge solo `metodo === 'Estimada'`; `title` con `horasEstimadas`.
- `ElectricidadChart`: `BarChart` de Recharts, `Bar dataKey="kwh"`, `XAxis` con `tickFormatter` (`dd/MM` o `MMM`), `YAxis`, `CartesianGrid`, `Tooltip` con los estilos de `ChartTooltip` (`chartTooltipWrapperStyle`, `contentStyle`, etc.), como `FacturasChart`; `ResponsiveContainer` altura 180; `figure`/`figcaption`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `npx vitest run src/__tests__/ElectricidadPage.test.tsx && npm run build`
Expected: PASS y build OK.

- [ ] **Step 5: Commit**

```bash
git add src/pages/ElectricidadPage.tsx src/components/ElectricidadChart.tsx src/App.tsx src/lib/nav.ts src/__tests__/ElectricidadPage.test.tsx
git commit -m "feat(web): página de consumo eléctrico"
```

---

### Task 7: Mock de Datadis y seed e2e

**Files:**
- Create: `api/src/scripts/mockDatadis.ts`
- Create: `docker/init/03-seed-electricidad.sql`
- Create: `e2e/specs/electricidad.spec.ts`
- Modify: `docker/init.sh`
- Modify: `api/package.json`
- Test: `api/src/__tests__/mockDatadis.test.ts`

**Interfaces:**
- Produces:
  - `generarFilas(cups: string, desde: string, hasta: string): ConsumoDatadis[]`
  - `crearServidor(): http.Server` con `/health`, login, supplies y consumption.
  - Seed de 4 CUPS × 30 días × 24 h.

- [ ] **Step 1: Escribir los tests que fallan**

```ts
import { describe, it, expect, afterEach } from 'vitest';
import type { AddressInfo } from 'node:net';
import { generarFilas, crearServidor } from '../scripts/mockDatadis';
import { LINEAS } from '../lib/datadis';

describe('mock Datadis', () => {
  it('genera 24 horas por día y usa 24:00', () => {
    const filas = generarFilas(LINEAS[0].cups, '2026/11', '2026/11');
    expect(filas).toHaveLength(30 * 24);
    expect(filas[0].time).toBe('01:00');
    expect(filas[23].time).toBe('24:00');
  });

  it('marca Estimada la hora 03:00 de los días múltiplos de 7', () => {
    const filas = generarFilas(LINEAS[0].cups, '2026/11', '2026/11');
    const estimada = filas.find((f) => f.date === '2026/11/07' && f.time === '03:00');
    expect(estimada?.obtainMethod).toBe('Estimada');
  });

  it('sirve /health y los tres endpoints', async () => {
    const server = crearServidor();
    await new Promise<void>((r) => server.listen(0, r));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(`${base}/nikola-auth/tokens/login`, { method: 'POST' })).status).toBe(200);
    const supplies = await (await fetch(`${base}/api-private/api/get-supplies`)).json();
    expect(supplies).toHaveLength(4);
    const consumo = await (await fetch(`${base}/api-private/api/get-consumption-data?cups=${LINEAS[0].cups}&startDate=2026/11&endDate=2026/11`)).json();
    expect(consumo).toHaveLength(30 * 24);
    await new Promise<void>((r) => server.close(() => r()));
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/mockDatadis.test.ts`
Expected: FAIL, no existe `../scripts/mockDatadis`.

- [ ] **Step 3: Implementar**

- `mockDatadis.ts`: `node:http`; `PORT` 4010; `GET /health` → `ok`.
  - Login: 200 con `mock-token`.
  - Supplies: los 4 CUPS con `distributorCode: '5'`.
  - Consumption: parsea `startDate`/`endDate` (`YYYY/MM`), valida `cups`, genera filas con `generarFilas`.
  - `generarFilas`: por cada día y hora 1..24, `date` `YYYY/MM/DD`, `time` `HH:00`, `consumptionKWh` determinista por CUPS/día/hora; `Estimada` en hora 3 de días múltiplos de 7; el resto `Real`.
- `package.json`: `"mock:datadis": "tsx src/scripts/mockDatadis.ts"`.
- `03-seed-electricidad.sql`:
  ```sql
  INSERT INTO consumos_electricos (cups, fecha, hora, consumption_kwh, obtain_method)
  SELECT c.cups, (CURRENT_DATE - d.n)::date, h.n,
         ROUND((1 + (h.n % 5) + (d.n % 3) * 0.5)::numeric, 2),
         CASE WHEN h.n = 3 AND d.n % 7 = 0 THEN 'Estimada' ELSE 'Real' END
  FROM (VALUES
    ('ES0022000001264285YP1P'), ('ES0022000001333429EZ1P'),
    ('ES0022000001333430ES1P'), ('ES0022000001333432EV1P')
  ) AS c(cups)
  CROSS JOIN generate_series(0, 29) AS d(n)
  CROSS JOIN generate_series(1, 24) AS h(n)
  ON CONFLICT (cups, fecha, hora) DO NOTHING;
  ```
- `docker/init.sh`: después del bloque de migraciones, ejecutar
  `03-seed-electricidad.sql` con el mismo patrón `node -e` + `pg`.

- [ ] **Step 4: Escribir el e2e de la página**

```ts
import { test, expect } from '@playwright/test';
import { loginAsVecino } from '../fixtures/auth';

test.describe('Electricidad', () => {
  test('un vecino ve las cuatro líneas', async ({ page }) => {
    await loginAsVecino(page);
    await page.goto('/electricidad');
    const main = page.locator('main');
    await expect(page.getByRole('heading', { name: /electricidad/i })).toBeVisible();
    await expect(main.getByText('Socorro')).toBeVisible();
    await expect(main.getByText('Garaje')).toBeVisible();
    await expect(main.getByText('Alumbrado')).toBeVisible();
    await expect(main.getByText('Aerotermia')).toBeVisible();
  });
});
```

- [ ] **Step 5: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/mockDatadis.test.ts`
Expected: PASS.

Run: `docker compose -f docker-compose.e2e.yml run --rm init`
Expected: migraciones + seed; después:
```bash
docker compose -f docker-compose.e2e.yml exec -T postgres \
  psql -U postgres -d elite -Atc 'SELECT count(*) FROM consumos_electricos'
```
Expected: `2880`.

Run: `npm run e2e:up && npm run e2e:test`
Expected: el spec de Electricidad en verde. Al terminar, `npm run e2e:down`.

- [ ] **Step 6: Commit**

```bash
git add api/src/scripts/mockDatadis.ts api/src/__tests__/mockDatadis.test.ts docker/init/03-seed-electricidad.sql docker/init.sh api/package.json e2e/specs/electricidad.spec.ts
git commit -m "feat(dev): mock de Datadis y seed de consumos eléctricos"
```

---

### Task 8: Stack dev con mock y configuración de producción

**Files (repo `EdificioElite/portainer-compose`):**
- Modify: `dashboards/docker-compose.dev.yml`
- Modify: `dashboards/docker-compose.yml` (variables de producción)
- Modify: `dashboards/README.md`

**Interfaces:**
- Consumes: imagen `api:dev` con `dist/scripts/mockDatadis.js` de Task 7.
- Produces: servicio `mock-datadis` en dev y variables `DATADIS_*` en prod.

- [ ] **Step 1: Añadir el servicio mock a dev**

```yaml
  mock-datadis:
    image: ghcr.io/edificioelite/elite-dashboard/api:dev
    container_name: "mock-datadis"
    environment:
      TZ: Europe/Madrid
      PORT: "4010"
    command: ["node", "dist/scripts/mockDatadis.js"]
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:4010/health"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s
    restart: unless-stopped
    networks:
      - elite_shared
```

- [ ] **Step 2: Apuntar la API dev al mock**

En `dashboard-api-dev.environment`:
```yaml
      DATADIS_BASE_URL: http://mock-datadis:4010
      DATADIS_USER: demo
      DATADIS_PASSWORD: demo
```
Y en `depends_on`:
```yaml
      mock-datadis:
        condition: service_healthy
```

- [ ] **Step 3: Variables de producción**

En `dashboard-api.environment`:
```yaml
      DATADIS_USER: ${DATADIS_USER}
      DATADIS_PASSWORD: ${DATADIS_PASSWORD}
```
Los valores se definen en el entorno del stack de Portainer, no en el repo.
`DATADIS_BASE_URL` no se define: el defecto es `https://datadis.es`.

- [ ] **Step 4: Verificar sintaxis**

Run: `docker compose -f dashboards/docker-compose.dev.yml config >/dev/null`
Expected: sin errores.

- [ ] **Step 5: Commit y PR**

```bash
git add dashboards/docker-compose.dev.yml dashboards/docker-compose.yml dashboards/README.md
git commit -m "chore(dashboards): mock de Datadis en dev y variables de producción"
git push -u origin chore/datadis-dev-mock
```

- [ ] **Step 6: Documentar en `dashboards/README.md`**

Añadir a la tabla de servicios `mock-datadis` (dev, puerto 4010 interno) y a la
tabla de variables `DATADIS_BASE_URL`, `DATADIS_USER`, `DATADIS_PASSWORD`.

---

### Task 9: Alertas, documentación y despliegue

**Files (repo `EdificioElite/docs`):**
- Create: `docs/sistemas/dashboard/electricidad.md`
- Modify: `docs/sistemas/dashboard/datos.md`
- Modify: `docs/sistemas/dashboard/esquema.md`
- Modify: `docs/sistemas/dashboard/api.md`
- Modify: `docs/sistemas/dashboard/tareas.md`
- Modify: `docs/sistemas/dashboard/observabilidad.md`
- Modify: `docs/sistemas/dashboard/despliegue.md`
- Modify: `docs/sistemas/dashboard/desarrollo.md`
- Modify: `docs/sistemas/dashboard/roadmap.md`
- Modify: `docs/sistemas/plataformas/datadis.md`
- Modify: `docs/sistemas/n8n/lectura-consumo-electrico.md`
- Modify: `docs/sistemas/n8n/index.md`
- Modify: `docs/edificio/electricidad/medida.md`
- Modify: `docs/sistemas/dashboard/.nav.yml`
- Modify: `docs/infra/dashboards.md`
- Modify: `scripts/services.yml`

**Files (Grafana):**
- Create: regla `Tarea datadis-consumo con error`
- Create: regla `Tarea datadis-consumo parada (>36 h)`

- [ ] **Step 1: Crear las reglas de Grafana**

Carpeta `ff0k4g5478h6ob` («Alertas»), datasource Prometheus
`eezd2pur0jy80e`, receptor `Telegram Alertas Elite`.

Regla 1:
- Título: `Tarea datadis-consumo con error`
- Grupo: `Tareas`
- Expresión: `increase(dashboard_tareas_ejecuciones_total{job="datadis-consumo",outcome="error",env="prod"}[2h]) > 0`
- Condición: mayor que 0, `for: 0s`, `no_data_state: OK`.
- Labels: `component="tareas"`, `env="prod"`.

Regla 2:
- Título: `Tarea datadis-consumo parada (>36 h)`
- Expresión:
  `(time() - max(dashboard_tareas_ultima_ejecucion_timestamp_seconds{job="datadis-consumo",env="prod"}) > 129600) and (max(dashboard_tareas_ultima_ejecucion_timestamp_seconds{job="datadis-consumo",env="prod"}) > 0)`
- `for: 10m`, `no_data_state: Alerting`.
- Labels: `component="tareas"`, `env="prod"`.

Verificar con `alerting_rules_read` o en la UI que ambas están en estado
`normal`/`ok`.

- [ ] **Step 2: Escribir la documentación**

- `electricidad.md`: qué es, quién la ve, endpoints, tarea, frescura,
  limitaciones y enlace a Datadis.
- `datos.md` y `esquema.md`: tabla nueva, propiedad, PK, índice, rango y
  recuento esperado (70.480 iniciales + los días nuevos).
- `api.md`: `/electricidad/resumen` y `/electricidad/series`.
- `tareas.md`: `datadis-consumo`, 06:00, ventana móvil, alertas.
- `observabilidad.md`: las dos reglas y sus expresiones.
- `despliegue.md`: `DATADIS_*`, guarda de producción y mock de dev.
- `desarrollo.md`: `mock:datadis`, uso local y servicio dev.
- `roadmap.md`: R-07 Hecho con el PR.
- `datadis.md`: la extracción pasa al dashboard; n8n queda archivado.
- `n8n/lectura-consumo-electrico.md` e `index.md`: estado Archivado.
- `medida.md`: enlace a la página del dashboard.
- `.nav.yml`: añadir `electricidad.md`.

- [ ] **Step 3: Verificar docs**

Run: `zensical build --clean --strict && python scripts/check_limits.py site`
Expected: sin warnings ni errores.

- [ ] **Step 4: PR de docs y PRs de código**

- Dashboard: PR con Tasks 1–7, CI en verde.
- Portainer: PR con Task 8, CI/merge.
- Docs: PR con Task 9, CI en verde.

- [ ] **Step 5: Desplegar**

1. Mergear el PR del dashboard y la PR de release de release-please
   (cerrar/reabrir para disparar CI si hace falta).
2. Verificar la imagen `ghcr.io/edificioelite/elite-dashboard/api:<versión>`.
3. **Antes de tocar el tag**, mergear la PR de `portainer-compose` que trae
   `DATADIS_USER` y `DATADIS_PASSWORD` en el compose de producción (repo
   privado). La API no arranca sin ellas con el planificador activo; si se
   despliega la imagen primero, el contenedor entra en crash-loop y tumba toda
   la API.
4. PR en `portainer-compose` con el tag nuevo; mergear y esperar el
   auto-deploy de Portainer.
5. Esperar a que `/api/health` devuelva la versión nueva.

- [ ] **Step 6: Copiar el histórico**

En pgAdmin, sobre `aerotermia`, ejecutar la comprobación y la copia de la
sección 8 del spec. Verificar que los `sum(consumptionkwh)` por CUPS coinciden.

- [ ] **Step 7: Primera sincronización**

Run: `docker exec dashboard-api node dist/scripts/datadisSync.js`
Expected: resumen con `cups: 4`, `filas > 0`, `desde/hasta` del mes actual y
`errores: []`.

Verificar:
```sql
SELECT cups, max(fecha), count(*) FROM consumos_electricos GROUP BY cups;
```

- [ ] **Step 8: Verificar la página y la tarea en producción**

- `GET https://api.edificioelite.com/api/health` → versión nueva.
- Loki: `{service_name="dashboard-api"} |= "Planificador iniciado"` con
  `tareas: 1`.
- Loki: `{service_name="dashboard-api"} |= "Tarea completada"` con
  `job: datadis-consumo`.
- Abrir `https://www.edificioelite.com/electricidad` con un usuario `usuario`
  y comprobar las cuatro tarjetas y los gráficos.

- [ ] **Step 9: Archivar n8n**

- Archivar `Lectura Consumo Electrico`.
- Pausar/eliminar su monitor de Uptime Kuma.
- No borrar `public.consumos`.

- [ ] **Step 10: Commit final de docs y ledger**

```bash
git add docs/sistemas/dashboard docs/sistemas/plataformas/datadis.md docs/sistemas/n8n docs/edificio/electricidad/medida.md
git commit -m "docs(dashboard): R-07 Datadis y página de Electricidad"
```
