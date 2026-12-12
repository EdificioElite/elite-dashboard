# Contributing

Guía para contribuir al proyecto Edificio Elite.

## Flujo de trabajo

- **Siempre trabajar en ramas**: `feat/`, `fix/`, `docs/`, `chore/` desde `main`
- **Siempre crear PR** para mergear a `main`. Nunca push directo a `main`.
- **Siempre revisar los comentarios de Copilot en el PR** y resolver los issues que señale antes de pedir review humana. Copilot revisa automáticamente cada PR y deja comentarios inline.
- Para publicar una release: mergear el *release PR* que abre `release-please` en `main` (`.github/workflows/release.yml`)
  - El release PR bumpa la versión en `package.json` + genera `CHANGELOG.md` automáticamente a partir de los conventional commits
  - Al mergear, release-please crea el tag `vX.Y.Z`, la GitHub Release y construye la imagen Docker `:X.Y.Z` y `:latest`
  - Con `GITHUB_TOKEN`, la CI no corre sobre el release PR (los checks quedan pendientes); un admin lo mergea manualmente (solo toca ficheros de versión: `package.json`, `package-lock.json`, `CHANGELOG.md` y `.release-please-manifest.json`, de bajo riesgo)

## Ramas protegidas

`main` requiere PR antes de merge y que pasen los checks:
`backend`, `frontend`, `e2e`

## Entornos

| Rama | Entorno | URL | Backend |
|---|---|---|---|
| `main` | Production | www.edificioelite.com | api.edificioelite.com |
| PR | Preview/Dev | dev.edificioelite.com | api-dev.edificioelite.com |

- La ingesta de contadores (`POST /api/contadores`) requiere `CONTADORES_INGEST_USER` y `CONTADORES_INGEST_PASSWORD` en el stack de dev y prod (en producción la API valida que existan y no arranca si faltan). `CONTADORES_UPTIME_URL` es opcional.

## CI/CD

GitHub Actions (`.github/workflows/ci.yml`) ejecuta en cada push y PR a `main`:
- Backend: typecheck + tests
- Frontend: tests + build
- E2E: stack docker-compose + Playwright

Release (`.github/workflows/release.yml`): `release-please` basado en conventional commits:
- En cada push a `main` abre/actualiza un *release PR* que bumpa `package.json` + genera `CHANGELOG.md`
- Al mergear el release PR, crea el tag `vX.Y.Z`, la GitHub Release y publica la imagen Docker `:X.Y.Z` y `:latest`

Docker PR (`.github/workflows/docker-pr.yml`): en cada PR se construye la imagen `:dev` para el entorno de preview.

## Migraciones

Las migraciones SQL viven en `api/migrations/` y se ejecutan **automáticamente** en los entornos reales (dev y prod) mediante un init-container que corre `node dist/migrate.js` con los roles dedicados `migrator` (prod) y `migrator_dev` (dev), antes de arrancar la API. `migrate.ts` registra las migraciones aplicadas en la tabla `schema_migrations` y solo aplica las pendientes.

**Reglas:**

- Los archivos de migración los **commitea el agente** para que un humano los revise antes de mergear (igual que antes).
- Los roles `migrator` / `migrator_dev` son del dashboard; en producción la tabla `schema_migrations` es propiedad de `n8nuser` y `migrator` tiene `ALL`. **Las tablas de n8n (`contadores`, `consumos`, `facturas`, `facturaelectrica`, `emailsprocesadosn8n`) son de otro servicio: no se modifica su esquema.** El dashboard las lee y escribe `contadores` con la ingesta (`POST /api/contadores`, migración 012).
- Los roles de migración `migrator` / `migrator_dev` son **SUPERUSER**: las migraciones hacen operaciones de superuser (`ALTER TABLE ... OWNER`, `GRANT ... TO otros roles`, `CREATE ROLE`) que un rol de mínimos privilegios no puede hacer de forma fiable. Se usan **solo** en el init-container de migraciones.
- Roles de runtime: `dashboard_api` (prod) y `dashboard_api_dev` (dev), con mínimos privilegios.

**Setup inicial (una sola vez, manual, con superuser vía pgAdmin):**

1. Crear los roles `migrator` (prod) y `migrator_dev` (dev) como superuser (roles cluster-wide):

```sql
CREATE ROLE migrator SUPERUSER LOGIN PASSWORD '<password-fuerte>';
CREATE ROLE migrator_dev SUPERUSER LOGIN PASSWORD '<password-fuerte>';
```

2. Baseline de migraciones ya aplicadas, en ambas BDs (`aerotermia` y `aerotermia-dev`):

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  name VARCHAR(255) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations (name) VALUES
  ('001_create_usuarios.sql'),
  ('002_create_readonly_user.sql'),
  ('003_email_tokens.sql'),
  ('004_vecinos_ownership.sql'),
  ('005_add_ultima_conexion.sql'),
  ('006_add_ultima_consulta_ha.sql'),
  ('007_facturaelectrica.sql'),
  ('008_multi_usuario_por_piso.sql'),
  ('009_juntas.sql'),
  ('010_replace_is_admin_with_role.sql'),
  ('011_refresh_tokens.sql'),
  ('012_grant_contadores_write.sql')
ON CONFLICT (name) DO NOTHING;
```

> El baseline evita que el init-container re-ejecute 001–012 (la `002` referencia `DATABASE elite`, nombre incorrecto; la real es `aerotermia`).

3. Los init-containers `dashboard-api-migrate` / `dashboard-api-dev-migrate` están definidos en el repo `portainer-compose` (directorio `dashboards/`), donde se configura el `DATABASE_URL` de los roles `migrator` (prod) y `migrator_dev` (dev).
