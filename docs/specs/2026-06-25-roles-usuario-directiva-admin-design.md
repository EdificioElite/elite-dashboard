# Roles: usuario, directiva, admin

**Fecha:** 2026-06-25
**Estado:** Diseño aprobado · Implementado (PR #100)

## Contexto

Actualmente hay dos roles: `is_admin = true/false`. Se necesita un tercer rol intermedio: **directiva**, que puede ver los mismos paneles que admin pero sin permisos de escritura.

### Nuevos roles

| Rol | Permisos |
|-----|----------|
| `usuario` | Acceso a sus propios datos (inicio, aerotermia propia, juntas, contactos) |
| `directiva` | Igual que usuario + **lectura** de todos los paneles admin (vecinos, usuarios, aerotermia admin, cross-view `?piso=X`) |
| `admin` | Todo lo anterior + **escritura**: crear/editar/borrar vecinos, invitar/gestionar usuarios, cambiar roles, subir/editar/borrar juntas |

## 1. Base de datos

Migracion SQL que:

- Añade `role VARCHAR(20) NOT NULL DEFAULT 'usuario'` a la tabla `usuarios`
- Migra datos: `UPDATE usuarios SET role = 'admin' WHERE is_admin = true`
- Añade CHECK: `ALTER TABLE usuarios ADD CONSTRAINT chk_role CHECK (role IN ('usuario', 'directiva', 'admin'))`
- Elimina columna `is_admin`

La aplica automáticamente el init-container de migraciones (`dashboard-api-migrate` en prod, `dashboard-api-dev-migrate` en dev) con los roles `migrator` / `migrator_dev` al desplegar (ver [CONTRIBUTING.md](../../CONTRIBUTING.md)).

## 2. Backend: JWT y middlewares

### JWT (`api/src/lib/jwt.ts`)

```typescript
export interface JwtPayload {
  userId: number;
  vecinoPiso: string;
  email: string;
  role: 'usuario' | 'directiva' | 'admin';
  source?: string;
}
```

`isAdmin: boolean` desaparece del payload. El token se firma con `role` en lugar de `isAdmin`.

### Auth middleware (`api/src/middleware/auth.ts`)

Sin cambios. Sigue decodificando el JWT y adjuntando `JwtPayload` a `req.user`.

### Roles middleware (`api/src/middleware/roles.ts`)

Nuevo archivo que reemplaza a `api/src/middleware/admin.ts`:

```typescript
type Role = 'usuario' | 'directiva' | 'admin';

function requireRole(...roles: Role[]) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }
    next();
  };
}

const requireAdmin = requireRole('admin');
```

### Rutas

| Ruta | Metodo | Rol requerido | Nota |
|------|--------|---------------|------|
| `/auth/*` | GET/POST/PUT | ninguno | Publicas o autenticadas sin rol |
| `/consumos`, `/facturas`, `/consumo-actual` | GET | `auth` | Cross-view `?piso=X` requiere `('directiva', 'admin')` |
| `/juntas`, `/juntas/:id` | GET | `auth` | |
| `/admin/juntas` | POST | `admin` | (antes adminMiddleware) |
| `/admin/juntas/:id` | PUT/DELETE | `admin` | (antes adminMiddleware) |
| `/docs` | GET | `('directiva', 'admin')` | Añadido después (PR #252) |
| Todas `/admin/*` | GET | `('directiva', 'admin')` | Directiva ve todo, admin tambien |
| Todas `/admin/*` | POST/PUT/DELETE | `admin` | Solo admin escribe |

## 3. Backend: gestion de roles

### `PUT /admin/usuarios/:id`

Acepta campo `role` en el body. Admins pueden cambiar el `role` de cualquier usuario. Se añade proteccion backend: un admin no puede cambiarse su propio `role` (anti-auto-demotion).

### `POST /admin/usuarios` (invitar)

Nuevos usuarios siempre `role = 'usuario'`. La invitación no crea el usuario: se crea al registrarse y toma el `DEFAULT 'usuario'` de la columna.

### `GET /auth/me`

Devuelve `role` en la respuesta (en lugar de `is_admin`).

## 4. Frontend

### Auth store (`src/store/auth.ts`)

```typescript
interface User {
  id: number;
  vecino_piso: string;
  email: string;
  role: 'usuario' | 'directiva' | 'admin';
  ultima_conexion: string | null;
  ultima_consulta_ha: string | null;
}
```

### Helpers (`src/lib/roles.ts`)

```typescript
type Role = 'usuario' | 'directiva' | 'admin';

function canViewAdmin(role: Role): boolean {
  return role === 'directiva' || role === 'admin';
}

function canManage(role: Role): boolean {
  return role === 'admin';
}
```

### ProtectedRoute (`src/App.tsx`)

`adminOnly` se reemplaza por la prop `requiredRole`, que acepta un rol o array de roles. Las rutas GET de admin usan `requiredRole={['directiva', 'admin']}`. Las rutas con acciones de escritura usan `requireRole('admin')`. Si el usuario no tiene el rol requerido, redirige a `/inicio`.

### Sidebar / Header

La seccion Admin del menu se muestra si `canViewAdmin(role)`.

### Paginas admin

- **VecinosPage, UsuariosPage, AerotermiaAdminPage**: directiva ve las listas y datos, pero los botones de accion (Crear, Editar, Borrar, Invitar) solo se muestran si `canManage(role)`.
- **UsuariosPage**: la columna de rol muestra un dropdown de 3 opciones en lugar del toggle boolean actual. Solo visible/editable para admins.
- **EditUserModal**: el campo de rol solo se muestra si el usuario logueado es admin y no es el mismo usuario.
- **VecinosPage**: el boton "Crear acceso" (invitar) solo para admins.

## 5. Testing

- **Backend unit tests**: roles middleware (`requireRole`, `requireAdmin`)
- **Backend integration tests**: rutas GET `/admin/*` accesibles por directiva, rutas POST/PUT/DELETE rechazadas para directiva
- **Frontend tests**: auth store con `role`, helpers `canViewAdmin`/`canManage`, ProtectedRoute con roles
- **E2E**: `e2e/specs/directiva.spec.ts`

## 6. Estado de implementación

Implementado en el PR #100 (`feat: sistema de roles usuario/directiva/admin`). Desviaciones respecto al diseño original:

- Las rutas de escritura de juntas viven bajo `/admin/juntas` (no `/juntas`).
- La prop de `ProtectedRoute` se llama `requiredRole`.
- Las migraciones las aplica el init-container de despliegue, no un humano.
- La página `/docs` se añadió después con acceso `directiva`/`admin` (PR #252).
