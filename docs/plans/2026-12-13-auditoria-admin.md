# Auditoría de acciones de admin (R-12) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar quién hizo qué y cuándo en las acciones de admin, y ofrecer una página de consulta con filtros.

**Architecture:** Tabla `auditoria` (migración 013), helper best-effort `registrarAuditoria` llamado tras cada mutación de admin, endpoint `GET /admin/auditoria` con paginación/filtros y página React `/admin/auditoria`.

**Tech Stack:** PostgreSQL, Express, React 19 + Vite + Tailwind, Vitest/Supertest.

**Spec:** `docs/specs/2026-12-13-auditoria-admin-design.md`

## Global Constraints

- Solo acciones de escritura de admin; no se auditan lecturas, logins ni ingesta.
- Nunca se guardan contraseñas, hashes, tokens ni contenido de PDFs.
- El registro es **best-effort**: si falla, la acción sigue y se loguea el error.
- La página es visible para `directiva` y `admin`; las escrituras siguen siendo solo de `admin`.
- `details` solo contiene los campos editables o el snapshot necesario.
- No se añaden tablas de retención ni triggers.

## Review Focus

- **Acción sin fila de auditoría**: un fallo de inserción no debe tumbar la mutación; se prueba el helper con DB fallando.
- **Datos sensibles**: `usuario.password` no guarda contraseña ni hash; test del payload.
- **Diff correcto**: before/after solo con campos cambiados en updates.
- **Permisos**: `usuario` no puede leer la auditoría; `directiva` y `admin` sí.
- **Paginación/filtros**: no romper con fechas inválidas, límites fuera de rango o filtros vacíos.

---

### Task 1: Migración y helper de auditoría

**Files:**
- Create: `api/migrations/013_auditoria.sql`
- Create: `api/src/lib/auditoria.ts`
- Test: `api/src/__tests__/auditoria.test.ts`

**Interfaces:**
- Produce: `registrarAuditoria(req, entrada): Promise<void>` y `diffCampos(before, after, campos)`.
- `EntradaAuditoria = { action: string; entityType: 'usuario'|'vecino'|'junta'; entityId: string|number|null; details?: Record<string, unknown>|null }`.

- [ ] **Step 1: Escribir el test que falla**

Test del helper con `query` y `logger` mockeados:
- inserta una fila con actor, email, rol, acción, entidad, `details` JSON e IP;
- no lanza si `query` rechaza, y llama a `logger.error`;
- `diffCampos` devuelve solo los campos cambiados.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/auditoria.test.ts`
Expected: FAIL, no existe `../lib/auditoria`.

- [ ] **Step 3: Implementar la migración y el helper**

Migración `013_auditoria.sql` con la tabla e índices del diseño, propietario
`dashboard_api` y `GRANT`/secuencia para `dashboard_api` y `dashboard_api_dev`
en bloques `DO` que comprueban el rol.

`api/src/lib/auditoria.ts`:
- `registrarAuditoria` construye el actor desde `req.user` y `req.ip`.
- Inserta con `$1..$8`; `details` se serializa con `JSON.stringify`.
- Si falla, `logger.error({ err, action, entityType, entityId }, 'Auditoría: fallo al registrar')` y no lanza.
- `diffCampos(before, after, campos)` devuelve `{ before: pick, after: pick, changed }` solo con los campos que cambian.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/auditoria.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/migrations/013_auditoria.sql api/src/lib/auditoria.ts api/src/__tests__/auditoria.test.ts
git commit -m "feat(api): tabla y helper de auditoría"
```

---

### Task 2: Auditar usuarios y vecinos

**Files:**
- Modify: `api/src/routes/admin.ts`
- Modify: `api/src/__tests__/routes.test.ts`

**Interfaces:**
- Consumes: `registrarAuditoria`, `diffCampos` de Task 1.

- [ ] **Step 1: Escribir/ajustar tests**

Añadir un test de `PUT /admin/vecinos/:piso` que compruebe que tras el update
se inserta una fila `vecino.actualizar` con `changed` y el actor. Ajustar los
mocks de los tests existentes de admin para las consultas nuevas.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/routes.test.ts`
Expected: FAIL por la consulta/fila de auditoría que aún no existe.

- [ ] **Step 3: Implementar**

En `api/src/routes/admin.ts`:
- `POST /admin/usuarios`: auditar `usuario.invitar` con `{ email, piso, origen: 'email' }`.
- `POST /admin/invitar`: auditar `vecino.invitar` con `{ email, piso }`.
- `PUT /admin/vecinos/:piso`: leer el antes, actualizar, `diffCampos` y auditar `vecino.actualizar`.
- `POST /admin/vecinos`: auditar `vecino.crear` con `{ after }`.
- `DELETE /admin/vecinos/:piso`: leer el antes, borrar y auditar `vecino.borrar` con `{ before }`.
- `PUT /admin/usuarios/:id`: leer el antes, actualizar, `diffCampos` y auditar `usuario.actualizar`.
- `PUT /admin/usuarios/:id/password`: auditar `usuario.password` con `{ changed: true }`.
- `DELETE /admin/usuarios/:id`: `RETURNING id, email, vecino_piso, role` y auditar `usuario.borrar` con `{ before }`.

Todas las llamadas van después de la mutación correcta y antes de `res.json`.
Las consultas de "antes" que no encuentren la fila mantienen el 404 actual.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/routes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/admin.ts api/src/__tests__/routes.test.ts
git commit -m "feat(api): auditar acciones de usuarios y vecinos"
```

---

### Task 3: Auditar actas

**Files:**
- Modify: `api/src/routes/juntas.ts`
- Modify: `api/src/__tests__/juntas.test.ts`

**Interfaces:**
- Consumes: `registrarAuditoria`, `diffCampos` de Task 1.

- [ ] **Step 1: Ajustar tests**

Actualizar los mocks de `juntas.test.ts` para la consulta de auditoría y añadir
un test que compruebe `junta.borrar` con el snapshot `tipo/fecha/file_name`.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/juntas.test.ts`
Expected: FAIL por la auditoría que aún no existe.

- [ ] **Step 3: Implementar**

- `POST /admin/juntas`: auditar `junta.crear` con `{ after: { tipo, fecha, file_name } }`.
- `PUT /admin/juntas/:id`: auditar `junta.actualizar` con `diffCampos(current, result.rows[0], ['tipo','fecha','file_name'])`.
- `DELETE /admin/juntas/:id`: seleccionar `tipo, fecha, file_name` y auditar `junta.borrar` con `{ before }`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/juntas.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/juntas.ts api/src/__tests__/juntas.test.ts
git commit -m "feat(api): auditar actas"
```

---

### Task 4: Endpoint `GET /admin/auditoria`

**Files:**
- Create: `api/src/routes/auditoria.ts`
- Modify: `api/src/app.ts`
- Test: `api/src/__tests__/auditoria.test.ts`

**Interfaces:**
- Produce: respuesta `{ total, limit, offset, entries }` con los campos del diseño.

- [ ] **Step 1: Escribir el test que falla**

- 401 sin token, 403 con `usuario`, 200 con `directiva`/`admin`.
- Listado con `action`, `entity_type`, `actor`, `desde`/`hasta`.
- 400 para fechas inválidas, `limit` > 200 o `offset` negativo.
- Orden `created_at DESC`.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npx vitest run src/__tests__/auditoria.test.ts`
Expected: FAIL, no existe `../routes/auditoria`.

- [ ] **Step 3: Implementar**

Router con `authMiddleware` + `requireRole('directiva','admin')`; construir el
`WHERE` con filtros parametrizados, contar y devolver la página. Montar en
`/api` en `app.ts`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npx vitest run src/__tests__/auditoria.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/auditoria.ts api/src/app.ts api/src/__tests__/auditoria.test.ts
git commit -m "feat(api): endpoint de auditoría"
```

---

### Task 5: Página `/admin/auditoria`

**Files:**
- Create: `src/pages/AuditoriaPage.tsx`
- Modify: `src/App.tsx`
- Modify: `src/lib/nav.ts`
- Test: `src/__tests__/AuditoriaPage.test.tsx`
- Modify: `src/__tests__/Sidebar.test.tsx`

**Interfaces:**
- Consumes: `apiFetch<AuditoriaResponse>('/admin/auditoria?...')`.

- [ ] **Step 1: Escribir el test que falla**

Mock de `apiFetch` con dos entradas; comprobar fecha, actor, acción traducida,
entidad y el chip de rol. Probar el estado vacío y que cambiar un filtro vuelve
a pedir con el query string correcto.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/__tests__/AuditoriaPage.test.tsx`
Expected: FAIL, no existe la página.

- [ ] **Step 3: Implementar**

Página con filtros (acción, entidad, actor, desde/hasta), tabla, detalles
desplegables, paginación, carga/error/vacío. Añadir la ruta protegida y la
entrada «Auditoría» en `ADMIN_NAV`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `npm test -- src/__tests__/AuditoriaPage.test.tsx src/__tests__/Sidebar.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/AuditoriaPage.tsx src/App.tsx src/lib/nav.ts src/__tests__/AuditoriaPage.test.tsx src/__tests__/Sidebar.test.tsx
git commit -m "feat(web): página de auditoría"
```

---

### Task 6: Documentación y roadmap

**Files (repo `EdificioElite/docs`):**
- Create: `docs/sistemas/dashboard/auditoria.md`
- Modify: `docs/sistemas/dashboard/api.md`
- Modify: `docs/sistemas/dashboard/index.md`
- Modify: `docs/sistemas/dashboard/.nav.yml`
- Modify: `docs/sistemas/dashboard/esquema.md`
- Modify: `docs/sistemas/dashboard/datos.md`
- Modify: `docs/sistemas/dashboard/roadmap.md`

- [ ] **Step 1: Página nueva**

Explicar tabla, acciones, permisos, privacidad y best-effort.

- [ ] **Step 2: Enlazar y actualizar**

`api.md` (`GET /admin/auditoria`), `index.md` y `.nav.yml`; `esquema.md` con la
tabla de la migración 013; `datos.md` con propietario/permisos; `roadmap.md`
R-12 a `Hecho`.

- [ ] **Step 3: Validar**

Run: `zensical build --clean --strict && python scripts/check_limits.py site`
Expected: sin warnings ni errores.

- [ ] **Step 4: Commit**

```bash
git add docs/sistemas/dashboard/auditoria.md docs/sistemas/dashboard/api.md docs/sistemas/dashboard/index.md docs/sistemas/dashboard/.nav.yml docs/sistemas/dashboard/esquema.md docs/sistemas/dashboard/datos.md docs/sistemas/dashboard/roadmap.md
git commit -m "docs(dashboard): R-12 auditoría de admin"
```

---

### Task 7: Verificación final, PR y despliegue

- [ ] **Step 1: Suite completa**

Run: `npm test && npm run build`
Run: `cd api && npm test && npx tsc --noEmit`
Expected: todo en verde.

- [ ] **Step 2: PR y CI**

PR de `elite-dashboard`; esperar frontend, backend, e2e y Vercel. Revisar Copilot
y resolver sus comentarios.

- [ ] **Step 3: Merge y release**

Merge squash, release-please, publicar la imagen y actualizar el tag en
`portainer-compose`; Portainer lo aplica solo.

- [ ] **Step 4: Docs y comprobación**

Mergear la PR de docs y comprobar `Deploy Docs`. Abrir `/admin/auditoria` con un
admin y verificar una acción real (por ejemplo, editar un vecino) y que la fila
aparece.
