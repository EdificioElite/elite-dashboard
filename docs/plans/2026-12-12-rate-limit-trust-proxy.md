# Rate limit por cliente real tras el proxy (R-01) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que `req.ip` devuelva la IP real del vecino detrás de Cloudflare/NPM y cada cliente tenga su propio límite.

**Architecture:** `app.set('trust proxy', 2)` en una app Express extraída a `createApp()`, con tests de supertest que simulan la cadena de dos proxies, un XFF falseado y una petición directa sin cabecera.

**Tech Stack:** TypeScript, Express 5, vitest, supertest.

**Spec:** `docs/specs/2026-12-12-rate-limit-trust-proxy-design.md`

## Global Constraints

- Rama `fix/rate-limit-trust-proxy` desde `main`; nunca push a `main`.
- El número de saltos es **2** (Cloudflare/cloudflared y NPM).
- No se cambian límites, ventanas ni el resto del rate limiter.
- Commits en español con conventional commits.
- Antes de abrir PR: `cd api && npm test && npx tsc --noEmit`.

## Review Focus

- Petición directa por LAN (datalogger) sin `X-Forwarded-For` → debe usar la IP del socket, no `unknown`.
- `X-Forwarded-For` con un valor falseado a la izquierda → debe seguir saliendo la IP real.
- Socket IPv4 mapeado (`::ffff:127.0.0.1`) y `::1` → claves estables, sin compartir con clientes de Cloudflare.
- Un proxy más o menos en la cadena → el test fija 2 saltos; el comentario y el riesgo quedan documentados.
- Healthcheck local (`localhost:3001`) → sigue funcionando sin cabecera.

---

### Task 1: Extraer `createApp()`, configurar `trust proxy` y probarlo

**Files:**
- Create: `api/src/app.ts`
- Modify: `api/src/index.ts`
- Test: `api/src/__tests__/trustProxy.test.ts`

**Interfaces:**
- Produces: `createApp(): express.Express`, exportada desde `api/src/app.ts`.
- Consumes: las rutas y middlewares ya existentes en `api/src/index.ts`.

- [ ] **Step 1: Write the failing test**

`api/src/__tests__/trustProxy.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
vi.mock('../lib/googleDrive', () => ({
  getPDFStream: vi.fn(),
  uploadPDF: vi.fn(),
  deleteFile: vi.fn(),
  renameFile: vi.fn(),
}));

import { createApp } from '../app';

function appWithIpRoute() {
  const app = createApp();
  app.get('/__ip', (req, res) => res.json({ ip: req.ip }));
  return app;
}

describe('trust proxy', () => {
  it('returns the real client IP after two proxy hops', async () => {
    const res = await request(appWithIpRoute())
      .get('/__ip')
      .set('X-Forwarded-For', '203.0.113.7, 172.20.0.1');
    expect(res.body.ip).toBe('203.0.113.7');
  });

  it('ignores a spoofed leftmost X-Forwarded-For value', async () => {
    const res = await request(appWithIpRoute())
      .get('/__ip')
      .set('X-Forwarded-For', '1.2.3.4, 203.0.113.7, 172.20.0.1');
    expect(res.body.ip).toBe('203.0.113.7');
  });

  it('uses the socket address when there is no X-Forwarded-For', async () => {
    const res = await request(appWithIpRoute()).get('/__ip');
    expect(res.body.ip).toMatch(/^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd api && npm test -- src/__tests__/trustProxy.test.ts`
Expected: FAIL — no existe `../app`.

- [ ] **Step 3: Extract the app and set trust proxy**

Crea `api/src/app.ts` moviendo desde `api/src/index.ts` todo lo que construye la
app (imports de rutas, `pinoHttp`, `cors`, `express.json`, métricas y `app.use`),
sin `validateConfig()` ni `app.listen()`. Añade, justo después de `const app =
express()`:

```ts
// Cloudflare/cloudflared y NPM son dos proxies: el XFF que llega es
// "<IP real>, <peer de NPM>". Con 2 saltos req.ip es la IP del vecino.
// Si cambia la topología, hay que ajustar este número.
app.set('trust proxy', 2);
```

Exporta `createApp()` y devuelve `app`. En `api/src/index.ts` deja solo:

```ts
import { validateConfig } from './config';
import { logger } from './lib/logger';
import { createApp } from './app';

validateConfig();

const app = createApp();

app.listen(process.env.PORT ? +process.env.PORT : 3001, () => {
  logger.info({ port: process.env.PORT ? +process.env.PORT : 3001 }, 'API running');
});
```

Mantén `config.port` si prefieres no duplicar el parseo; lo importante es que
`index.ts` no vuelva a construir la app.

- [ ] **Step 4: Run tests and typecheck**

Run: `cd api && npm test -- src/__tests__/trustProxy.test.ts && npx tsc --noEmit`
Expected: 3 tests PASS y `tsc` sin errores.

- [ ] **Step 5: Run the full backend suite**

Run: `cd api && npm test`
Expected: todos los tests PASS (los existentes crean sus propias apps y no
dependen de `index.ts`).

- [ ] **Step 6: Commit**

```bash
git add api/src/app.ts api/src/index.ts api/src/__tests__/trustProxy.test.ts
git commit -m "fix(api): usar la IP real tras Cloudflare y NPM"
```

---

### Task 2: Actualizar la documentación de operación

**Files:**
- Modify: `docs/sistemas/dashboard/roadmap.md` (repo `EdificioElite/docs`)
- Modify: `docs/sistemas/dashboard/despliegue.md`

**Interfaces:**
- Consumes: el número de la PR de la Task 1 y la versión de la API si ya existe.

- [ ] **Step 1: Marcar R-01 como hecho**

En la tabla del roadmap, cambia el estado de R-01 a `Hecho`. En su apartado,
sustituye el texto de pendiente por el resultado: `trust proxy = 2`, la cadena
Cloudflare → cloudflared → NPM, la PR y la fecha.

- [ ] **Step 2: Documentar la cadena de proxies**

En `despliegue.md`, en «Camino de una petición a la API», añade una nota: la API
confía en **dos saltos**, `req.ip` sale de `X-Forwarded-For`, el datalogger
entra por LAN con su propia IP y **si se añade un proxy hay que ajustar el
número**.

- [ ] **Step 3: Verificar y abrir PR**

Run: `. .venv/bin/activate && zensical build --clean --strict && npm test && python -m unittest discover -s scripts/tests -t scripts`
Expected: build sin avisos y tests en verde. Abre PR en `EdificioElite/docs`.

---

### Task 3: Release y verificación en dev

**Files:** ninguno.

- [ ] **Step 1: Publicar la release de la API**

Tras mergear la Task 1, publica la versión que corresponda según `CONTRIBUTING.md`.

- [ ] **Step 2: Subir el tag en `portainer-compose`**

Actualiza `dashboards/dev/docker-compose.yml` (y producción cuando toque) con la
imagen nueva, PR y despliegue en Portainer.

- [ ] **Step 3: Verificar en dev**

Haz un login fallido desde dev y consulta Loki: `req.remoteAddress` seguirá
siendo el gateway, pero los límites deben contar por la IP de
`X-Forwarded-For`/`CF-Connecting-IP`. Comprueba también que el datalogger sigue
ingiriendo sin 429.

---

## Después del merge

- R-01 a `Hecho` en el roadmap (Task 2).
- Anotar en la PR que la limpieza de los `Map` del rate limiter queda fuera de
  alcance.
