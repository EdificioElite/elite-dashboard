# AGENTS.md

Instrucciones para agentes de IA que trabajen en este proyecto.

> **Contexto del proyecto:** Ver [README.md](./README.md) para arquitectura, tech stack, estructura del proyecto y guia de despliegue.

## Comandos

### Frontend

```bash
npm install          # Instalar dependencias (raiz del proyecto)
npm run dev          # Servidor de desarrollo Vite (:5173)
npm run build        # Compilar TypeScript + build Vite
npm run preview      # Previsualizar build de produccion
```

### Backend

```bash
cd api && npm install   # Instalar dependencias
cd api && npm run dev   # Servidor de desarrollo con tsx (:3001)
cd api && npm run build # Compilar TypeScript a dist/
cd api && npm run migrate # Ejecutar migraciones SQL (solo en local/desarrollo)
```

### Verificacion

```bash
npm run build                  # Verificar frontend compila
cd api && npx tsc --noEmit     # Verificar backend compila
```

## Convenciones

- TypeScript strict mode en todo el proyecto
- Backend: CommonJS (`module: commonjs`), target ES2022
- Frontend: ESNext con bundler, JSX react-jsx
- Commits en espanol con conventional commits (`feat:`, `fix:`, `docs:`)
- No modificar el esquema de las tablas de n8n (`contadores`, `consumos`, `facturas`, `facturaelectrica`, `emailsprocesadosn8n`)
- El dashboard es de solo lectura sobre los datos de n8n, salvo la ingesta de `contadores` (`POST /api/contadores`, migracion `012`), que escribe con permisos acotados
- Variables de entorno: nunca commitear `.env`, usar `.env.example` como plantilla
- Estilos con Tailwind CSS, no CSS custom
- Tailwind config: `content` incluye `./index.html` y `./src/**/*.{js,ts,jsx,tsx}`

## Observabilidad

Todo endpoint nuevo (y todo evento de negocio relevante) debe ser observable:

### Métricas

- Las métricas custom viven en `api/src/lib/metrics.ts` (`@prometheus-io/client`, registry compartido con `express-prom-bundle`).
- Convención: prefijo `dashboard_`, counters con sufijo `_total`, labels en minúsculas y de **baja cardinalidad** (solo valores acotados). **Nunca** usar `email`, `piso` ni `ip` como label (eso va en los logs).
- Cada handler que representa un evento (login, registro, reset, invitación, CRUD de admin, descarga de PDF...) incrementa su counter con `outcome`/`reason`/`action` según corresponda.
- Las lecturas puras (GET de listados) ya quedan cubiertas por las métricas HTTP de `express-prom-bundle` (`http_request_duration_seconds` con labels `method`/`path`/`status_code`); no duplicar counters para ellas.
- El endpoint `/metrics` está habilitado con `autoregister: true` en `api/src/lib/httpMetrics.ts` (lo monta `api/src/app.ts`). No desactivarlo (Alloy lo scrapea).

### Logging

- Logs explícitos con contexto de usuario/email en los handlers clave: `logger.info({ email }, 'Login successful')`, etc.
- Errores con contexto: `logger.error({ err, email }, '...')` (no solo `logger.error(err, ...)`).
- `api/src/lib/logger.ts` ya tiene `redact` de pino para `password`, `password_hash`, `token`, `refresh_token`, `authorization`, `cookie`. No loguear passwords ni tokens bajo ningún concepto.

### Dashboard de Grafana

- El dashboard está versionado en `grafana/observabilidad.json`.
- **Al añadir una métrica nueva hay que actualizar el JSON del dashboard** para incluirla (y reimportarlo en Grafana).
- Fuera de este repo, Alloy scrapea `/metrics` (config en `elite-portainer-compose/monitoring/config/config.alloy`, targets `dashboard-api` y `dashboard-api-dev` con label `env`).
- Las reglas de alerting de Grafana se provisionan desde `EdificioElite/portainer-compose` (`monitoring/provisioning/alerting`), no se versionan en este repo.

## Base de datos

- **Migraciones automaticas en los entornos reales (dev y prod):** las ejecuta un init-container (`dashboard-api-migrate` / `dashboard-api-dev-migrate`) que corre `node dist/migrate.js` con los roles dedicados `migrator` (prod) y `migrator_dev` (dev) antes de arrancar la API. Ver [CONTRIBUTING.md](./CONTRIBUTING.md) para el proceso completo.
- **Los archivos de migracion en `api/migrations/` los commitea el agente para que el humano los revise**, igual que antes. El humano solo ejecuta manualmente, una sola vez: (1) crear los roles `migrator` y `migrator_dev` y (2) el baseline de `schema_migrations`.
- `migrate.ts` trackea las migraciones aplicadas en la tabla `schema_migrations` y solo aplica las pendientes. En producción la tabla es propiedad de `n8nuser`; el rol `migrator` tiene `ALL` sobre ella.
- **Las tablas de n8n (`contadores`, `consumos`, `facturas`, `facturaelectrica`, `emailsprocesadosn8n`) son de otro servicio.** El dashboard no modifica su esquema; las lee y, en `contadores`, escribe la ingesta del datalogger (`POST /api/contadores`, migracion `012`), que solo tiene `INSERT`/`UPDATE`. `consumos` y `emailsprocesadosn8n` no se consultan desde el dashboard. `vecinos` es propiedad del dashboard y n8n solo la lee.
- La ingesta de contadores requiere `CONTADORES_INGEST_USER` y `CONTADORES_INGEST_PASSWORD` en el entorno (obligatorias en produccion: la API no arranca sin ellas). `CONTADORES_UPTIME_URL` es opcional; si esta vacia no se envia heartbeat.
- Facturacion de aerotermia: `FACTURACION_FUENTE_RECIBOS` (`legacy` por defecto, o `nueva` para leer los recibos de las tablas nuevas `facturacion_*`; un valor invalido impide arrancar la API). `FACTURACION_ADMIN_EMAIL` (cae a `ADMIN_EMAIL` si esta vacia) y `FACTURACION_ADMIN_CC` definen los destinatarios del resumen de administracion; ambas son opcionales.
- La tabla `vecinos` es propiedad del dashboard. `n8nuser` solo tiene lectura sobre ella (relacion de solo lectura ya existente, no se modifica).
- El dashboard es propietario de las tablas `usuarios`, `vecinos`, `email_tokens`, `juntas`, `refresh_tokens`, `tareas_ejecuciones` y las cuatro tablas de facturación de aerotermia `facturacion_config`, `facturacion_periodos`, `facturacion_recibos` y `facturacion_incidencias` (migración `021`).
- Los cambios de permisos (GRANTs) van en las migraciones — los aplica el init-container con los roles `migrator` / `migrator_dev`.
- Los roles de runtime son `dashboard_api` (prod) y `dashboard_api_dev` (dev), con minimos privilegios. Los roles `migrator` (prod) y `migrator_dev` (dev) son **SUPERUSER** (las migraciones hacen `ALTER OWNER`/`GRANT`/`CREATE ROLE`) y solo se usan para migrar.

## Tareas programadas

- El planificador vive en `api/src/lib/scheduler.ts` (`crearPlanificador`); se arranca en `api/src/index.ts`.
- Cada tarea se registra con `registrarTarea({ nombre, expresion, handler })` antes de `iniciar()`.
- La ejecución pasa por un advisory lock de Postgres por tarea; si no se obtiene, se marca `skipped`.
- Los handlers deben ser idempotentes y tener sus propios timeouts: el lock mantiene una conexión del pool mientras dura la tarea.
- Cada ejecución (`success`/`error`) se guarda con su log capturado en `tareas_ejecuciones` (últimas 20 por tarea); `/admin/estado` hidrata el estado con la última persistida y el chip `Error` abre el modal con el log. Los logs siguen yendo a stdout/Loki.
- Métricas `dashboard_tareas_*`; al añadir una tarea, actualiza el dashboard de Grafana y la documentación.

## Testing

```bash
npm test                  # Frontend tests (vitest + @testing-library/react)
cd api && npm test        # Backend tests (vitest + supertest)
```

### Backend (api/src/__tests__/)
- **Unit tests:** JWT helpers, auth/admin/rateLimit middleware
- **Integration tests:** API routes con supertest y DB mockeada
- Ejecutar antes de commit: `cd api && npm test && npx tsc --noEmit`

### Frontend (src/)
- **Component tests:** ConsumoCard, HistoricoCharts, FacturasChart, FacturasTable
- **Store tests:** Zustand auth store
- **Page tests:** LoginPage
- Ejecutar antes de commit: `npm test && npm run build`

### E2E (e2e/)
- **Playwright tests:** login, dashboard, admin, date-range
- Ejecutar con docker: `docker compose -f docker-compose.e2e.yml up -d && docker compose -f docker-compose.e2e.yml --profile test run --rm playwright sh -c "npm ci && npx playwright test --project=readonly --workers=1 && npx playwright test --project=stateful --workers=1"`
- Los specs se reparten en dos proyectos: `readonly` (serial, `--workers=1`) y `stateful` (serial, muta estado compartido: forgot-password, password-change, directiva, admin-stateful). No paralelizar `stateful` con nada.
- Las specs usan fixtures en `e2e/fixtures/auth.ts`

## Flujo de trabajo

Ver [CONTRIBUTING.md](./CONTRIBUTING.md) para las reglas de ramas, PRs, entornos y CI/CD.

Como agente, ademas:
- **Siempre trabajar en ramas** `feat/`, `fix/`, `docs/`, `chore/` desde `main`
- **Siempre crear PR** para mergear a `main`. Nunca push directo a `main`.
- **Siempre verificar que la CI esta en verde** (`gh pr checks`) antes de pedir review humana. Si e2e, backend o frontend fallan, analizar los logs y corregir.
- **Siempre revisar los comentarios de Copilot en el PR** y resolver los issues que señale. Copilot revisa automaticamente cada PR y deja comentarios inline (puede tardar unos minutos). Revisar Copilot despues de la CI, no antes.

## Debugging / Logs

Si algo falla en los entornos dev o prod, consulta los logs en Grafana (MCP configurado):

- **Grafana**: https://grafana.edificioelite.com
- **Loki datasource UID**: `fepqwwjmv4iyoe`
- **Backend dev**: `{service_name="dashboard-api-dev"}` (compose_project: `elitedashboard-dev`)
- **Buscar errores**: `{service_name="dashboard-api-dev"} |= "error"`

Usa las herramientas `grafana_query_loki_logs`, `grafana_list_loki_label_names`, etc.
NO especules sobre la causa de un fallo sin revisar los logs primero.

## Superpowers

- Los planes en `docs/superpowers/plans/` deben eliminarse tras ejecutarlos
- Las specs en `docs/superpowers/specs/` se conservan como documentacion

## Documentación interna

La documentación de operación vive en el repo privado `EdificioElite/docs`.
Cuando cambies el despliegue, las variables de entorno, los endpoints o el flujo
de acceso del dashboard, abre una PR en ese repo actualizando la página
correspondiente (`docs/infra/dashboards.md`, `docs/acceso/` o
`docs/runbooks/`). Sin esa PR, el cambio está incompleto.
