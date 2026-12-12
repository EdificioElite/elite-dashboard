# Panel de estado del sistema (R-03) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Añadir una página de admin que muestre la última ingesta, los contadores faltantes/desactualizados/con reset y la versión de la API.

**Architecture:** Un endpoint `GET /api/admin/estado` calcula la foto desde `contadores` y `vecinos` (dos consultas, sin tablas nuevas). Una página React `/admin/estado` la pinta con tarjetas, aviso de ingesta parada y tabla por piso. `/api/health` añade la versión, inyectada en el build de la imagen.

**Tech Stack:** Express + PostgreSQL/TimescaleDB, React 19 + Vite + Tailwind, Vitest/Supertest, Docker + GitHub Actions.

**Spec:** `docs/specs/2026-12-12-estado-sistema-design.md`

## Global Constraints

- Solo lectura: el endpoint no escribe en ninguna tabla.
- Roles: `directiva` y `admin`; el resto recibe 403.
- Umbrales: faltante 15 min (`CONTADORES_MISSING_MINUTES`), desactualizado 120 min (`CONTADORES_STALE_MINUTES`), ingesta parada 30 min (`CONTADORES_STOPPED_MINUTES`).
- `conLectura = esperados - faltantes`; un contador con lectura vieja es faltante.
- `resets[].campo` solo puede ser `calor`, `frio`, `volumen` o `acs`.
- `resumen.resets` cuenta contadores con al menos un reset, no campos.
- La API devuelve ISO 8601; la página muestra hora local.
- No se añaden tablas, migraciones ni métricas nuevas.
- Los textos de interfaz van en español y reutilizan los estilos actuales.

## Review Focus

- **Base vacía o sin ingestas**: el panel debe cargar con `ultimaIngesta: null`, `ingestaParada: true` y sin errores. Test en Task 1.
- **Contador con lectura vieja**: debe contar como faltante y no sumar en `conLectura`. Test en Task 1.
- **Resets**: los nombres de columna no deben llegar al frontend; se traducen a `calor/frio/volumen/acs` y `estados` incluye `reset`. Test en Task 1.
- **Reinicio de la API**: la foto sale de la base, no de gauges en memoria; un test no debe depender de `register`. Test en Task 1.
- **Guard de rol**: `usuario` no puede leer el endpoint. Test en Task 1.

---

### Task 1: Endpoint `GET /api/admin/estado`

**Files:**
- Create: `api/src/routes/estado.ts`
- Modify: `api/src/app.ts`
- Modify: `api/src/config.ts`
- Test: `api/src/__tests__/estado.test.ts`

**Interfaces:**
- Consumes: `query` de `api/src/db.ts`, `authMiddleware`, `requireRole`, `detectarResets` de `api/src/lib/contadoresIngest.ts`, `config.contadoresStaleMinutes`.
- Produces: router por defecto montado en `/api`; respuesta `EstadoResponse` (abajo).

```ts
type EstadoContador = {
  piso: string;
  device_identification: string;
  serial_number: string;
  ultimaLectura: string | null;
  desfaseRelojMin: number | null;
  estados: Array<'faltante' | 'desactualizado' | 'reset'>;
  resets: Array<{ campo: 'calor' | 'frio' | 'volumen' | 'acs' }>;
};

type EstadoResponse = {
  generadoEn: string;
  version: string;
  ultimaIngesta: string | null;
  ingestaParada: boolean;
  umbrales: { faltanteMin: number; desactualizadoMin: number; paradaMin: number };
  resumen: {
    esperados: number;
    conLectura: number;
    faltantes: number;
    desactualizados: number;
    resets: number;
  };
  contadores: EstadoContador[];
};
```

- [ ] **Step 1: Escribir el test que falla**

Crear `api/src/__tests__/estado.test.ts` con el mismo patrón que `adminAerotermia.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import estadoRoutes from '../routes/estado';
import { signToken } from '../lib/jwt';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
import { query } from '../db';
const mockQuery = query as ReturnType<typeof vi.fn>;

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api', estadoRoutes);
  return a;
}
const admin = () => signToken({ userId: 1, vecinoPiso: '1A', email: 'a@a.com', role: 'admin' });
const usuario = () => signToken({ userId: 2, vecinoPiso: '2A', email: 'u@u.com', role: 'usuario' });

describe('GET /api/admin/estado', () => {
  beforeEach(() => vi.resetAllMocks());

  it('rechaza sin token y con rol usuario', async () => {
    expect((await request(app()).get('/api/admin/estado')).status).toBe(401);
    expect((await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${usuario()}`)).status).toBe(403);
  });

  it('devuelve una foto vacía si no hay contadores', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: null }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(200);
    expect(res.body.ultimaIngesta).toBeNull();
    expect(res.body.ingestaParada).toBe(true);
    expect(res.body.resumen).toEqual({ esperados: 0, conLectura: 0, faltantes: 0, desactualizados: 0, resets: 0 });
    expect(res.body.contadores).toEqual([]);
  });

  it('clasifica faltante, desactualizado, reset y ok', async () => {
    const now = Date.now();
    const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: new Date(now) }] })
      .mockResolvedValueOnce({ rows: [
        // 1A: reset de calor (100 < 200 entre las dos últimas)
        { piso: '1A', device_identification: 'A', serial_number: '1', created: iso(60_000), datetime_inst_value_0_0_0: iso(60_000), energy_wh_inst_value_0_0_0: 100, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 10, volume_m3_inst_value_0_0_0: 5, volume_m3_inst_value_0_1_0: 1 },
        { piso: '1A', device_identification: 'A', serial_number: '1', created: iso(300_000), datetime_inst_value_0_0_0: iso(300_000), energy_wh_inst_value_0_0_0: 200, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 10, volume_m3_inst_value_0_0_0: 5, volume_m3_inst_value_0_1_0: 1 },
        // 1B: lectura de hace 20 min → faltante
        { piso: '1B', device_identification: 'B', serial_number: '2', created: iso(20 * 60_000), datetime_inst_value_0_0_0: iso(20 * 60_000), energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1, volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1 },
        // 1C: reloj 180 min por detrás → desactualizado
        { piso: '1C', device_identification: 'C', serial_number: '3', created: iso(60_000), datetime_inst_value_0_0_0: iso(180 * 60_000), energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1, volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1 },
        // 1D: al día
        { piso: '1D', device_identification: 'D', serial_number: '4', created: iso(60_000), datetime_inst_value_0_0_0: iso(60_000), energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1, volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1 },
      ]});
    const res = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(200);
    expect(res.body.resumen).toEqual({ esperados: 4, conLectura: 3, faltantes: 1, desactualizados: 1, resets: 1 });
    const porPiso = Object.fromEntries(res.body.contadores.map((c: any) => [c.piso, c]));
    expect(porPiso['1A'].estados).toContain('reset');
    expect(porPiso['1A'].resets).toEqual([{ campo: 'calor' }]);
    expect(porPiso['1B'].estados).toEqual(['faltante']);
    expect(porPiso['1C'].estados).toEqual(['desactualizado']);
    expect(porPiso['1D'].estados).toEqual([]);
    expect(res.body.contadores[res.body.contadores.length - 1].piso).toBe('1D');
  });

  it('marca ingestaParada cuando la última ingesta tiene más de 30 min', async () => {
    const old = new Date(Date.now() - 40 * 60_000);
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ultima_ingesta: old }] })
      .mockResolvedValueOnce({ rows: [
        { piso: '1A', device_identification: 'A', serial_number: '1', created: old, datetime_inst_value_0_0_0: old, energy_wh_inst_value_0_0_0: 1, energy_manufacturer_specific_02_wh_inst_value_0_0_0: 1, volume_m3_inst_value_0_0_0: 1, volume_m3_inst_value_0_1_0: 1 },
      ]});
    const res = await request(app()).get('/api/admin/estado').set('Authorization', `Bearer ${admin()}`);
    expect(res.body.ingestaParada).toBe(true);
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/estado.test.ts`
Expected: FAIL, no existe `../routes/estado`.

- [ ] **Step 3: Implementar**

En `api/src/config.ts`, añadir a `config`:

```ts
contadoresMissingMinutes: +(process.env.CONTADORES_MISSING_MINUTES || '15'),
contadoresStoppedMinutes: +(process.env.CONTADORES_STOPPED_MINUTES || '30'),
appVersion: process.env.APP_VERSION || 'dev',
```

Crear `api/src/routes/estado.ts`:

- `router.get('/admin/estado', authMiddleware, requireRole('directiva', 'admin'), handler)`.
- Query 1: `SELECT MAX(created) AS ultima_ingesta FROM contadores`.
- Query 2: el SQL de `docs/specs/2026-12-12-estado-sistema-design.md`, con `ORDER BY v.piso, c.created DESC NULLS LAST` y `WHERE v.device_identification IS NOT NULL AND v.serial_number IS NOT NULL`.
- Agrupar filas por `piso`; ordenar lecturas por `created` descendente.
- Calcular `faltante`, `desactualizado`, `resets` con `detectarResets([ultima], [anterior])` y traducir el `campo` con un mapa constante. Los `bigint` de PostgreSQL llegan como string; `detectarResets` ya los normaliza con `Number`.
- `desfaseRelojMin = Math.round((new Date(created).getTime() - new Date(datetime).getTime()) / 60000)` si hay ambas fechas.
- Convertir `ultimaIngesta` y `ultimaLectura` a ISO con `toISOString()`; si son `null`, dejarlos `null`.
- `estados` en orden `faltante`, `desactualizado`, `reset`.
- `conLectura = esperados - faltantes`; `resumen` con conteos de contadores.
- Orden final: `estados.length > 0` primero y luego `piso.localeCompare`.
- En `api/src/app.ts`, importar y montar `estadoRoutes` en `/api`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/estado.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/estado.ts api/src/app.ts api/src/config.ts api/src/__tests__/estado.test.ts
git commit -m "feat(api): endpoint de estado de la telelectura"
```

---

### Task 2: Versión en `/api/health` y en el build

**Files:**
- Modify: `api/src/routes/auth.ts` (handler `GET /health`)
- Modify: `api/src/config.ts` (ya añadido en Task 1)
- Modify: `api/src/__tests__/routes.test.ts`
- Modify: `api/Dockerfile`
- Modify: `.github/workflows/release.yml`

**Interfaces:**
- Consumes: `config.appVersion` de Task 1.
- Produces: `/api/health` → `{ status: 'ok', version: string }`.

- [ ] **Step 1: Actualizar el test que falla**

En `api/src/__tests__/routes.test.ts`, sustituir el test de health por:

```ts
it('returns ok and version', async () => {
  const res = await request(createApp()).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: 'ok', version: 'dev' });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/routes.test.ts -t "returns ok and version"`
Expected: FAIL, `version` no existe.

- [ ] **Step 3: Implementar**

- `auth.ts`: `res.json({ status: 'ok', version: config.appVersion })` (importar `config` ya está en el archivo).
- `api/Dockerfile`, etapa final:

```dockerfile
FROM node:24-alpine
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
```

- `.github/workflows/release.yml`, en el paso `docker/build-push-action` de la API:

```yaml
build-args: APP_VERSION=${{ needs.release-please.outputs.version }}
```

- [ ] **Step 4: Verificar**

Run: `cd api && npx vitest run src/__tests__/routes.test.ts -t "returns ok and version" && npx tsc --noEmit`
Expected: PASS y TypeScript sin errores.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/auth.ts api/src/__tests__/routes.test.ts api/Dockerfile .github/workflows/release.yml
git commit -m "feat(api): exponer la versión en /health"
```

---

### Task 3: Página `/admin/estado`

**Files:**
- Create: `src/pages/EstadoPage.tsx`
- Modify: `src/App.tsx`
- Modify: `src/lib/nav.ts`
- Test: `src/__tests__/EstadoPage.test.tsx`
- Modify: `src/__tests__/Sidebar.test.tsx`

**Interfaces:**
- Consumes: `apiFetch<EstadoResponse>('/admin/estado')`; el tipo de respuesta de Task 1 (copiarlo en el archivo de la página).
- Produces: ruta `/admin/estado` y entrada «Estado» en `ADMIN_NAV`.

- [ ] **Step 1: Escribir el test que falla**

Crear `src/__tests__/EstadoPage.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiFetch } from '../api/client';
import EstadoPage from '../pages/EstadoPage';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));

const foto = (over: any = {}) => ({
  generadoEn: new Date().toISOString(),
  version: '1.24.0',
  ultimaIngesta: new Date().toISOString(),
  ingestaParada: false,
  umbrales: { faltanteMin: 15, desactualizadoMin: 120, paradaMin: 30 },
  resumen: { esperados: 2, conLectura: 1, faltantes: 1, desactualizados: 0, resets: 1 },
  contadores: [
    { piso: '1A', device_identification: 'A', serial_number: '1', ultimaLectura: new Date().toISOString(), desfaseRelojMin: 2, estados: ['reset'], resets: [{ campo: 'calor' }] },
    { piso: '1B', device_identification: 'B', serial_number: '2', ultimaLectura: null, desfaseRelojMin: null, estados: ['faltante'], resets: [] },
  ],
  ...over,
});

describe('EstadoPage', () => {
  beforeEach(() => vi.resetAllMocks());

  it('pinta resumen, tabla y chips', async () => {
    vi.mocked(apiFetch).mockResolvedValue(foto());
    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('heading', { name: /estado del sistema/i })).toBeInTheDocument());
    expect(screen.getByText('Con lectura reciente')).toBeInTheDocument();
    expect(screen.getByText('1A')).toBeInTheDocument();
    expect(screen.getByText('Reset')).toBeInTheDocument();
    expect(screen.getByText('Faltante')).toBeInTheDocument();
  });

  it('muestra el aviso si la ingesta está parada', async () => {
    vi.mocked(apiFetch).mockResolvedValue(foto({ ingestaParada: true }));
    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/ingesta parada/i)).toBeInTheDocument());
  });

  it('muestra el estado vacío', async () => {
    vi.mocked(apiFetch).mockResolvedValue(foto({ resumen: { esperados: 0, conLectura: 0, faltantes: 0, desactualizados: 0, resets: 0 }, contadores: [] }));
    render(<MemoryRouter><EstadoPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/no hay contadores esperados/i)).toBeInTheDocument());
  });
});
```

En `src/__tests__/Sidebar.test.tsx`, añadir `expect(getByText('Estado')).toBeInTheDocument();`.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/__tests__/EstadoPage.test.tsx`
Expected: FAIL, no existe `../pages/EstadoPage`.

- [ ] **Step 3: Implementar**

- `src/pages/EstadoPage.tsx`: cargar con `apiFetch('/admin/estado')`; `useEffect` con `setInterval` de 60 s y limpieza; botón «Actualizar»; estado de carga/error.
- Cabecera y tarjetas con los estilos actuales. Tarjetas: última ingesta, «Con lectura reciente» (`conLectura/esperados`), faltantes, desactualizados, resets.
- Banda de aviso si `ingestaParada`.
- Tabla: piso, contador (`device_identification` + serial), última lectura local, desfase (`desfaseRelojMin` min), chips. `estados` se traduce a `Faltante`, `Desactualizado`, `Reset`; sin estados, `OK`.
- Enlace a `https://grafana.edificioelite.com/d/dashboard-api-observabilidad`.
- Estado vacío y estado de error.
- `src/App.tsx`: importar y añadir `<Route path="/admin/estado" element={<ProtectedRoute requiredRole={['directiva','admin']}><AuthLayout><EstadoPage /></AuthLayout></ProtectedRoute>} />`.
- `src/lib/nav.ts`: `{ label: 'Estado', path: '/admin/estado' }` después de Aerotermia.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `npm test -- src/__tests__/EstadoPage.test.tsx src/__tests__/Sidebar.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/EstadoPage.tsx src/App.tsx src/lib/nav.ts src/__tests__/EstadoPage.test.tsx src/__tests__/Sidebar.test.tsx
git commit -m "feat(web): página de estado del sistema"
```

---

### Task 4: Documentación de operación y roadmap

**Files (repo `EdificioElite/docs`, worktree aparte):**
- Modify: `docs/sistemas/dashboard/api.md`
- Modify: `docs/sistemas/dashboard/observabilidad.md`
- Modify: `docs/sistemas/dashboard/roadmap.md`

**Interfaces:**
- Consumes: el contrato de Task 1 y la ruta de Task 3.
- Produces: documentación publicada; roadmap R-03 en `Hecho`.

- [ ] **Step 1: Actualizar `api.md`**

- Fila `GET /health`: `{"status":"ok","version":"1.24.0"}`.
- En «Directiva y admin (lectura)», añadir `GET /admin/estado` y una frase con lo que devuelve.
- Corregir el párrafo de «Límites de uso» que dice que la API no configura `trust proxy` (R-01 ya está hecho).

- [ ] **Step 2: Actualizar `observabilidad.md`**

Añadir un apartado corto «Panel de estado»: la página `/admin/estado` da la foto actual (última ingesta, faltantes, desactualizados, resets de la última lectura y versión); el histórico y las alertas siguen en Grafana.

- [ ] **Step 3: Actualizar el roadmap**

- Tabla: R-03 → `Hecho`.
- Detalle: nota de cierre con fecha y PR.
- Orden sugerido: quitar R-03 de pendientes.

- [ ] **Step 4: Verificar y commit**

Run: `zensical build --clean --strict && python scripts/check_limits.py site`
Expected: sin warnings ni errores.

```bash
git add docs/sistemas/dashboard/api.md docs/sistemas/dashboard/observabilidad.md docs/sistemas/dashboard/roadmap.md
git commit -m "docs(dashboard): R-03 panel de estado"
```

---

### Task 5: Verificación final, PR y despliegue

**Files:** ninguno nuevo.

- [ ] **Step 1: Suite completa**

Run: `npm test && npm run build`
Run: `cd api && npm test && npx tsc --noEmit`
Expected: todo en verde.

- [ ] **Step 2: Abrir PR**

- Rama `feat/estado-sistema` → `main`.
- La descripción explica el endpoint, la página, los umbrales y las decisiones de `conLectura` y resets.
- Enlazar la PR de docs.

- [ ] **Step 3: CI y revisión**

Run: `gh pr checks <PR> --watch`
Expected: frontend, backend y e2e en verde. Revisar comentarios de Copilot y resolverlos.

- [ ] **Step 4: Merge y despliegue**

- Merge squash.
- Subir el tag de la API en `portainer-compose` (PR aparte) y desplegar.
- Abrir/mergear la PR de docs y comprobar `Deploy Docs`.

- [ ] **Step 5: Comprobar en dev/prod**

Abrir `/admin/estado` con un usuario `directiva`; comprobar que la última ingesta y los contadores coinciden con Grafana y que un usuario normal no puede entrar.
