# Planificador de tareas en la API (R-05) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Añadir un planificador de tareas dentro de la API con `node-cron`, advisory lock de Postgres, métricas, logs y parada limpia.

**Architecture:** `crearPlanificador` en `api/src/lib/scheduler.ts` registra tareas, las programa con `node-cron` y ejecuta cada una bajo un advisory lock por tarea. `index.ts` lo arranca y lo para con `SIGTERM`.

**Tech Stack:** Node 24, Express, `node-cron`, PostgreSQL `pg_try_advisory_lock`, prom-client, Grafana.

**Spec:** `docs/specs/2026-12-13-planificador-api-design.md`

## Global Constraints

- Sin tareas de negocio: R-07 añadirá la primera.
- Lock por tarea con `pg_try_advisory_lock(hashtext('dashboard-tareas'), hashtext(nombre))`.
- Si el lock no se obtiene: `skipped`, sin ejecutar y sin actualizar «última ejecución».
- Los errores se loguean y se cuentan; no tumban la API.
- No se arranca `node-cron` real en tests.
- Zona por defecto `Europe/Madrid`.

## Review Focus

- **Solape**: dos ejecuciones de la misma tarea no deben correr a la vez; test con lock `false`.
- **Lock liberado**: también cuando el handler falla; test de error.
- **Sin job real**: el planificador arranca con 0 tareas sin errores.
- **Métricas**: `success`, `error` y `skipped` son distintas y no se confunden.
- **Parada**: `detener` para todas las tareas programadas.

---

### Task 1: Núcleo del planificador y métricas

**Files:**
- Create: `api/src/lib/scheduler.ts`
- Modify: `api/src/lib/metrics.ts`
- Modify: `api/src/config.ts`
- Modify: `api/package.json` / `package-lock.json` (node-cron)
- Test: `api/src/__tests__/scheduler.test.ts`

**Interfaces:**
- Produce: `crearPlanificador({ pool?, cron?, timezone? })` con `registrarTarea`, `iniciar`, `detener`, `ejecutar`, `tareas`.
- Produce métricas `dashboard_tareas_*`.

- [ ] **Step 1: Instalar `node-cron`**

Run: `cd api && npm install node-cron` (y `@types/node-cron` si no trae tipos).

- [ ] **Step 2: Escribir los tests que fallan**

Con pool/cron falsos:
- lock `true` → handler ejecutado, unlock y release llamados;
- lock `false` → handler no ejecutado, `skipped`, unlock no llamado;
- handler rechaza → unlock y release, `error`;
- nombre duplicado o expresión inválida → `registrarTarea` lanza;
- `iniciar` programa con `{ timezone }` y `detener` llama a `stop`.

- [ ] **Step 3: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/scheduler.test.ts`
Expected: FAIL, no existe `../lib/scheduler`.

- [ ] **Step 4: Implementar**

- Añadir los gauges/counter `dashboard_tareas_*` a `metrics.ts`.
- `config.schedulerEnabled` (`SCHEDULER_ENABLED !== 'false'`) y
  `config.schedulerTimezone` (`SCHEDULER_TIMEZONE || 'Europe/Madrid'`).
- Implementar `crearPlanificador` con la interfaz del diseño:
  - registro con validación `cron.validate` y nombre único;
  - `ejecutar` pide cliente, `pg_try_advisory_lock`, handler, unlock y release;
  - métricas y logs de inicio/fin/error/skip;
  - `iniciar`/`detener` con `cron.schedule(..., { timezone })`.
- Añadir las variables a `api/.env.example`.

- [ ] **Step 5: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/scheduler.test.ts && npx tsc --noEmit`
Expected: PASS y TypeScript limpio.

- [ ] **Step 6: Commit**

```bash
git add api/src/lib/scheduler.ts api/src/lib/metrics.ts api/src/config.ts api/.env.example api/package.json api/package-lock.json api/src/__tests__/scheduler.test.ts
git commit -m "feat(api): planificador de tareas con advisory lock"
```

---

### Task 2: Arranque y parada limpia en `index.ts`

**Files:**
- Modify: `api/src/index.ts`

**Interfaces:**
- Consumes: `crearPlanificador` de Task 1.

- [ ] **Step 1: Implementar**

- Crear el planificador antes de `listen`.
- Tras `listen`, si `config.schedulerEnabled`, `planificador.iniciar()`; si no,
  log de planificador deshabilitado.
- `SIGTERM`/`SIGINT`: `planificador.detener()`, cerrar el servidor y salir; un
  timeout de 10 s fuerza la salida.

- [ ] **Step 2: Verificar**

Run: `cd api && npx tsc --noEmit && npm test`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add api/src/index.ts
git commit -m "feat(api): arrancar y parar el planificador"
```

---

### Task 3: Paneles de Grafana

**Files:**
- Modify: `grafana/observabilidad.json`

- [ ] **Step 1: Añadir la fila y los paneles**

Al final del dashboard, una fila **Tareas programadas** y tres paneles:
- ejecuciones 24 h: `sum by (job, outcome) (increase(dashboard_tareas_ejecuciones_total{env="$env"}[24h]))`;
- minutos desde la última ejecución: `(time() - dashboard_tareas_ultima_ejecucion_timestamp_seconds{env="$env"}) / 60`;
- duración última: `dashboard_tareas_duracion_segundos{env="$env"}`.

- [ ] **Step 2: Validar JSON**

Run: `python3 -m json.tool grafana/observabilidad.json >/dev/null`
Expected: sin error.

- [ ] **Step 3: Commit**

```bash
git add grafana/observabilidad.json
git commit -m "feat(grafana): paneles de tareas programadas"
```

---

### Task 4: Documentación y roadmap

**Files (repo `EdificioElite/docs`):**
- Create: `docs/sistemas/dashboard/tareas.md`
- Modify: `docs/sistemas/dashboard/.nav.yml`
- Modify: `docs/sistemas/dashboard/index.md`
- Modify: `docs/sistemas/dashboard/observabilidad.md`
- Modify: `docs/sistemas/dashboard/despliegue.md`
- Modify: `docs/sistemas/dashboard/roadmap.md`
- Modify: `AGENTS.md` (repo del dashboard)

- [ ] **Step 1: Página nueva**

Explicar el planificador, el advisory lock, cómo añadir una tarea, variables,
métricas y limitaciones (sin replay, timeouts, una conexión por tarea).

- [ ] **Step 2: Enlazar y actualizar**

Nav/index, observabilidad (métricas/paneles), despliegue (`SCHEDULER_ENABLED`,
`SCHEDULER_TIMEZONE`), roadmap R-05 a `Hecho` y nota en `AGENTS.md`.

- [ ] **Step 3: Validar**

Run: `zensical build --clean --strict && python scripts/check_limits.py site`
Expected: sin warnings ni errores.

- [ ] **Step 4: Commit**

```bash
git add docs/sistemas/dashboard/tareas.md docs/sistemas/dashboard/.nav.yml docs/sistemas/dashboard/index.md docs/sistemas/dashboard/observabilidad.md docs/sistemas/dashboard/despliegue.md docs/sistemas/dashboard/roadmap.md
git commit -m "docs(dashboard): R-05 planificador de tareas"
```

---

### Task 5: Verificación final, PR y despliegue

- [ ] **Step 1: Suite completa**

Run: `npm test && npm run build`
Run: `cd api && npm test && npx tsc --noEmit`
Expected: todo en verde.

- [ ] **Step 2: PR y CI**

PR de `elite-dashboard`; frontend, backend, e2e y Vercel en verde. Revisar
Copilot.

- [ ] **Step 3: Merge y release**

Merge squash, release-please, imagen y tag en `portainer-compose`. Portainer lo
aplica solo.

- [ ] **Step 4: Comprobar**

`/api/health` con la versión nueva y logs de Loki con
`Planificador iniciado` y `tareas: 0`. Sin errores de scheduler.
