# Auditoría de acciones de admin (R-12)

*Diseño · 2026-12-13 · Estado: propuesto*

## Intención

Hoy las acciones de administración solo dejan rastro en los logs de la API y en
contadores de Prometheus sin identidad. R-12 añade una tabla `auditoria` con
quién hizo qué y cuándo, y una página para consultarlo sin entrar en la base ni
en Loki.

## Alcance

- Tabla `auditoria` y migración `013`.
- Registro de las acciones de escritura de admin: usuarios, invitaciones,
  vecinos y actas.
- `GET /api/admin/auditoria` con paginación y filtros.
- Página `/admin/auditoria` en el dashboard, visible para `directiva` y `admin`.
- Tests de API y frontend.
- Documentación de operación y esquema.

## Fuera de alcance

- Auditar lecturas, logins, cambios de contraseña propios o la ingesta del
  datalogger.
- Hacer cada mutación transaccional con su auditoría: el registro es
  *best-effort*.
- Triggers de base de datos o captura automática de cambios.
- Retención o purga automática de la tabla.
- Exportar la auditoría a CSV.

## Acciones registradas

| Acción | Ruta | `entity_type` | `entity_id` | `details` |
|---|---|---|---|---|
| `usuario.invitar` | `POST /admin/usuarios` | `usuario` | email | `{ email, piso, origen: "email" }` |
| `vecino.invitar` | `POST /admin/invitar` | `vecino` | piso | `{ email, piso }` |
| `usuario.actualizar` | `PUT /admin/usuarios/:id` | `usuario` | id | `{ before, after, changed }` |
| `usuario.password` | `PUT /admin/usuarios/:id/password` | `usuario` | id | `{ changed: true }` (sin contraseña ni hash) |
| `usuario.borrar` | `DELETE /admin/usuarios/:id` | `usuario` | id | `{ before }` |
| `vecino.crear` | `POST /admin/vecinos` | `vecino` | piso | `{ after }` |
| `vecino.actualizar` | `PUT /admin/vecinos/:piso` | `vecino` | piso | `{ before, after, changed }` |
| `vecino.borrar` | `DELETE /admin/vecinos/:piso` | `vecino` | piso | `{ before }` |
| `junta.crear` | `POST /admin/juntas` | `junta` | id | `{ after: { tipo, fecha, file_name } }` |
| `junta.actualizar` | `PUT /admin/juntas/:id` | `junta` | id | `{ before, after, changed }` |
| `junta.borrar` | `DELETE /admin/juntas/:id` | `junta` | id | `{ before }` |

`before` y `after` solo incluyen los campos editables de la entidad. Nunca se
guardan contraseñas, hashes, tokens ni contenido de PDF.

## Modelo de datos

Migración `api/migrations/013_auditoria.sql`:

```sql
CREATE TABLE IF NOT EXISTS auditoria (
  id             BIGSERIAL PRIMARY KEY,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_user_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  actor_email    TEXT NOT NULL,
  actor_role     VARCHAR(20) NOT NULL,
  action         VARCHAR(40) NOT NULL,
  entity_type    VARCHAR(20) NOT NULL,
  entity_id      TEXT,
  details        JSONB,
  ip             TEXT
);

CREATE INDEX IF NOT EXISTS idx_auditoria_created_at ON auditoria (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_actor ON auditoria (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_auditoria_entity ON auditoria (entity_type, entity_id);
```

Se sigue el patrón de `juntas` y `refresh_tokens`: propietario `dashboard_api` y
`GRANT`/secuencia para `dashboard_api` y `dashboard_api_dev` dentro de bloques
`DO` que comprueban que el rol existe. La tabla es *append-only* por convención:
no hay endpoints de edición ni borrado.

`actor_email` y `actor_role` son una foto del momento: si el usuario se borra,
`actor_user_id` queda `NULL` pero el email y el rol siguen en la fila.

## Registro

`api/src/lib/auditoria.ts`:

```ts
export interface EntradaAuditoria {
  action: string;
  entityType: 'usuario' | 'vecino' | 'junta';
  entityId: string | number | null;
  details?: Record<string, unknown> | null;
}

export async function registrarAuditoria(req: Request, entrada: EntradaAuditoria): Promise<void>
```

- Toma `userId`, `email` y `role` de `req.user` y `ip` de `req.ip`.
- Inserta con `query` y `JSON.stringify(details)`.
- Si la inserción falla, hace `logger.error({ err, action, entityType, entityId }, 'Auditoría: fallo al registrar')` y **no lanza**. La acción de admin ya se ha completado.
- Se llama después de cada mutación satisfactoria, antes de `res.json`.

Para los updates se lee la fila antes de actualizar (o se usa el `RETURNING`
cuando ya incluye los campos necesarios) y se guarda el diff con
`{ before, after, changed }`. Para los borrados se guarda el snapshot de los
campos editables.

## API

### `GET /admin/auditoria`

`authMiddleware` + `requireRole('directiva', 'admin')`.

Parámetros:

| Parámetro | Tipo | Por defecto | Notas |
|---|---|---|---|
| `limit` | entero | 50 | 1–200 |
| `offset` | entero | 0 | ≥ 0 |
| `action` | texto | — | Coincidencia exacta |
| `entity_type` | texto | — | `usuario`, `vecino` o `junta` |
| `actor` | texto | — | `ILIKE` sobre `actor_email` |
| `desde` | ISO 8601 | — | `created_at >=` |
| `hasta` | ISO 8601 | — | `created_at <=` |

Respuesta:

```json
{
  "total": 123,
  "limit": 50,
  "offset": 0,
  "entries": [
    {
      "id": 123,
      "created_at": "2026-12-13T00:30:00.000Z",
      "actor_user_id": 1,
      "actor_email": "admin@…",
      "actor_role": "admin",
      "action": "usuario.actualizar",
      "entity_type": "usuario",
      "entity_id": "4",
      "details": { "before": {}, "after": {}, "changed": ["role"] },
      "ip": "…"
    }
  ]
}
```

Orden: `created_at DESC, id DESC`. El total se calcula con los mismos filtros.
Fechas inválidas, `limit` fuera de rango u `offset` negativo → 400.

## Interfaz

Ruta `/admin/auditoria`, entrada **Auditoría** en `ADMIN_NAV` después de
`Estado`. Visible para `directiva` y `admin`; las escrituras siguen siendo solo
de `admin`.

- Cabecera con título y contador de resultados.
- Filtros: acción (select), entidad (select), actor (texto), desde/hasta
  (`datetime-local`), botón *Filtrar* y *Limpiar*.
- Tabla: fecha local, actor (email + rol), acción traducida, entidad
  (`tipo · id`), detalles desplegables e IP.
- Paginación anterior/siguiente con `limit`/`offset`.
- Estados de carga, error y vacío.

Traducciones de acción en la UI:

| Acción | Texto |
|---|---|
| `usuario.invitar` | Invitación de usuario |
| `vecino.invitar` | Invitación a vecino |
| `usuario.actualizar` | Usuario actualizado |
| `usuario.password` | Contraseña cambiada |
| `usuario.borrar` | Usuario eliminado |
| `vecino.crear` | Vecino creado |
| `vecino.actualizar` | Vecino actualizado |
| `vecino.borrar` | Vecino eliminado |
| `junta.crear` | Acta creada |
| `junta.actualizar` | Acta actualizada |
| `junta.borrar` | Acta eliminada |

## Tests

- `api/src/__tests__/auditoria.test.ts`:
  - 401 sin token y 403 con rol `usuario`.
  - Listado con filtros, paginación y `total`.
  - 400 con fechas inválidas o `limit`/`offset` fuera de rango.
  - `registrarAuditoria` inserta con el actor y no lanza si la base falla.
- Actualizar los tests de `routes.test.ts` y `juntas.test.ts` que mockean las
  mutaciones para tener en cuenta la consulta de auditoría.
- `src/__tests__/AuditoriaPage.test.tsx`: carga, tabla, filtros y vacío.
- `src/__tests__/Sidebar.test.tsx`: añadir «Auditoría».

## Documentación

- Nueva página `docs/sistemas/dashboard/auditoria.md`: tabla, acciones,
  permisos, privacidad y carácter best-effort.
- `api.md`: `GET /admin/auditoria`.
- `index.md` y `.nav.yml`: entrada nueva.
- `esquema.md`: tabla `auditoria` con nota de que nace en la migración `013` y
  no está en la instantánea del 2026-12-12.
- `datos.md`: propietario y permisos.
- `roadmap.md`: R-12 a `Hecho`.

## Riesgos

- **Best-effort**: si falla la inserción, la acción se completa sin fila de
  auditoría; queda el error en Loki. Es el precio de no refactorizar todas las
  mutaciones a transacciones.
- **Datos personales**: la tabla guarda emails, nombres y pisos. Solo se
  muestran a `directiva`/`admin` y no se copian a logs.
- **Crecimiento**: sin purga, pero el volumen esperado es bajo (acciones
  manuales). Se puede añadir retención más adelante.
- **Tabla propiedad de `dashboard_api`**: el rol de runtime es propietario, así
  que técnicamente podría editar filas. No hay endpoints para ello y se
  documenta como append-only por convención.
- **Coste**: una consulta extra por mutación de admin; despreciable.
