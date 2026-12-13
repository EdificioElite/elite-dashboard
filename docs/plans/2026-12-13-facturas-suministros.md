# Facturas de suministros por email (R-13/R-14) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Leer por IMAP las facturas de suministros que llegan al correo de la comunidad, archivarlas en una carpeta propia de Drive y registrarlas en `facturas_suministro`, para publicar el bloque de facturas en Electricidad y una página Internet, sin tocar n8n ni `facturaelectrica`.

**Architecture:** Un motor declarativo en la API aplica reglas por remitente/asunto, extrae el PDF (adjunto o enlace), lo parsea de forma determinista y lo sube a `Facturas suministros/`. La tabla `facturas_suministro` es la fuente de las páginas; `lineas_suministro` resuelve contrato → línea y carpeta. La tarea `facturas-email` corre cada hora y es visible en `/admin/estado`.

**Tech Stack:** Node 24, TypeScript CommonJS, Express, `pg`, `node-cron`, `imapflow`, `mailparser`, `pdf-parse`, `cheerio`, Google Drive (`googleapis`), React 19, Recharts, PostgreSQL 17, Vitest, Testing Library, Playwright.

**Spec:** `docs/specs/2026-12-13-facturas-suministros-design.md`

## Global Constraints

- **No tocar n8n ni `facturaelectrica`**: ni escrituras, ni cambios de permisos, ni ediciones de workflows.
- **Sin Gmail API**: IMAP con contraseña de aplicación; buzón en **solo lectura**.
- Tarea `facturas-email`, expresión `5 * * * *`, zona `Europe/Madrid`.
- Raíz de Drive: `Facturas suministros/` bajo `GOOGLE_DRIVE_FOLDER_ID`.
- Nombres de PDF: `YYYY-MM.pdf`; si el periodo cruza meses, `YYYY-MM-DD_YYYY-MM-DD.pdf`; colisión, `YYYY-MM_<numero_factura>.pdf`.
- Tablas: `lineas_suministro`, `reglas_correo`, `facturas_suministro`, `emails_procesados`.
- `consumo` y `unidad_consumo` (`kWh`/`m3`) son columnas, no `JSONB`.
- `clave` natural: `tipo:numero_factura` o `tipo:[referencia:]YYYY-MM` (mes de `periodo_inicio`, o de `periodo_fin` si falta).
- `facturas_suministro.email_message_id` **no** es único; la idempotencia del correo es `emails_procesados.message_id`.
- Parser determinista por defecto; Gemini desactivado (`FACTURAS_PARSER_FALLBACK=none`).
- Importes y fechas incompletos → `estado = 'revisar'`, nunca un valor inventado.
- Sin secretos, cuerpos de correo ni datos personales en logs.
- Tests: `cd api && npm test -- <ruta>` y `npm test -- <ruta>` en la raíz. Build: `npm run build` y `cd api && npm run build`.

## Review Focus

1. **Correo con varios PDFs**: deben procesarse todos, no solo `attachment_0`; test en Task 8.
2. **PDF escaneado o formato cambiado**: no se inventan importe ni fechas; `revisar` y aviso; tests en Task 5 y Task 15.
3. **Enlace que devuelve HTML o login**: no se guarda como PDF; `revisar`; test en Task 4.
4. **Mismo correo en dos pasadas**: no duplica factura ni sube el PDF otra vez; test en Task 8.
5. **Fallo de IMAP o Drive a mitad de la pasada**: no aborta el resto; el correo queda `error` y se reintenta; test en Task 8.

## Estructura de archivos

| Ruta | Responsabilidad |
|---|---|
| `api/migrations/015_facturas_suministro.sql` | Tablas, índices, permisos y semilla |
| `api/src/lib/facturas/tipos.ts` | Tipos compartidos |
| `api/src/lib/facturas/reglas.ts` | Matching de reglas y resolución de línea |
| `api/src/lib/imapClient.ts` | Conexión IMAP, búsqueda y descarga |
| `api/src/lib/facturas/extraccion.ts` | PDF desde adjunto o enlace |
| `api/src/lib/facturas/parsers/*` | Extractores deterministas |
| `api/src/lib/facturas/repositorio.ts` | SQL de reglas, líneas, facturas y correos |
| `api/src/lib/facturas/ingesta.ts` | Orquestador de la pasada |
| `api/src/lib/googleDrive.ts` | Carpetas y subida de facturas |
| `api/src/lib/tareas.ts` | Registro de `facturas-email` |
| `api/src/lib/metrics.ts` | Métricas nuevas |
| `api/src/routes/facturasSuministros.ts` | API de lectura y descarga |
| `api/src/routes/adminReglasCorreo.ts` | CRUD de reglas y líneas |
| `src/pages/InternetPage.tsx` | Página Internet |
| `src/pages/AdminReglasCorreoPage.tsx` | Administración de reglas |
| `src/components/FacturasSuministro*` | Tabla, tarjetas y gráfica reutilizables |
| `src/pages/ElectricidadPage.tsx` | Bloque de facturas |
| `docker/init/05-seed-facturas-suministro.sql` | Seed e2e |
| `docs/sistemas/dashboard/facturas-suministros.md` | Documentación (repo `EdificioElite/docs`) |

---

## Fase 1 (R-13)

### Task 1: Migración y semilla

**Files:**
- Create: `api/migrations/015_facturas_suministro.sql`
- Verify: base de datos de desarrollo con `npm run migrate`

**Interfaces:**
- Produces: tablas `lineas_suministro`, `reglas_correo`, `facturas_suministro`, `emails_procesados`; líneas y reglas sembradas.

- [ ] **Step 1: Escribir la migración**

```sql
-- 015: facturas de suministros por email, propiedad del dashboard.
-- Aditiva: no toca facturaelectrica ni las tablas de n8n.

CREATE TABLE IF NOT EXISTS lineas_suministro (
  id            SERIAL PRIMARY KEY,
  tipo          VARCHAR(20) NOT NULL CHECK (tipo IN ('electricidad','internet','agua')),
  referencia    VARCHAR(80) NOT NULL DEFAULT '',
  nombre        VARCHAR(80) NOT NULL,
  carpeta_drive TEXT NOT NULL,
  color         VARCHAR(7),
  activa        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tipo, referencia)
);

CREATE TABLE IF NOT EXISTS reglas_correo (
  id                    SERIAL PRIMARY KEY,
  nombre                VARCHAR(80) NOT NULL UNIQUE,
  activa                BOOLEAN NOT NULL DEFAULT TRUE,
  tipo                  VARCHAR(20) NOT NULL CHECK (tipo IN ('electricidad','internet','agua')),
  proveedor             VARCHAR(40) NOT NULL,
  remitente             TEXT,
  asunto                TEXT,
  carpeta_imap          TEXT,
  modo                  VARCHAR(10) NOT NULL CHECK (modo IN ('adjunto','enlace')),
  adjunto_patron        TEXT,
  enlace_selector       TEXT,
  parser                VARCHAR(40) NOT NULL,
  prioridad             SMALLINT NOT NULL DEFAULT 100,
  ultima_sincronizacion TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS facturas_suministro (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clave            TEXT NOT NULL UNIQUE,
  tipo             VARCHAR(20) NOT NULL,
  proveedor        VARCHAR(40) NOT NULL,
  linea_id         INTEGER REFERENCES lineas_suministro(id),
  numero_factura   VARCHAR(80),
  referencia       VARCHAR(80),
  periodo_inicio   DATE,
  periodo_fin      DATE,
  fecha_emision    DATE,
  importe          NUMERIC(12,2),
  moneda           CHAR(3) NOT NULL DEFAULT 'EUR',
  consumo          NUMERIC(14,3),
  unidad_consumo   VARCHAR(8) CHECK (unidad_consumo IN ('kWh','m3')),
  drive_file_id    VARCHAR(120),
  nombre_archivo   VARCHAR(200),
  email_message_id TEXT,
  estado           VARCHAR(12) NOT NULL DEFAULT 'procesada'
                   CHECK (estado IN ('procesada','revisar','error')),
  motivo_estado    TEXT,
  datos            JSONB NOT NULL DEFAULT '{}',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facturas_suministro_tipo_periodo
  ON facturas_suministro (tipo, periodo_inicio DESC);
CREATE INDEX IF NOT EXISTS idx_facturas_suministro_linea_periodo
  ON facturas_suministro (linea_id, periodo_inicio DESC);
CREATE INDEX IF NOT EXISTS idx_facturas_suministro_revisar
  ON facturas_suministro (estado) WHERE estado <> 'procesada';
CREATE INDEX IF NOT EXISTS idx_facturas_suministro_datos
  ON facturas_suministro USING GIN (datos);
CREATE INDEX IF NOT EXISTS idx_facturas_suministro_email
  ON facturas_suministro (email_message_id);

CREATE TABLE IF NOT EXISTS emails_procesados (
  message_id   TEXT PRIMARY KEY,
  regla_id     INTEGER REFERENCES reglas_correo(id) ON DELETE SET NULL,
  fecha_correo TIMESTAMPTZ,
  remitente    TEXT,
  asunto       TEXT,
  estado       VARCHAR(12) NOT NULL CHECK (estado IN ('procesado','ignorado','error')),
  motivo       TEXT,
  intentos     SMALLINT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO lineas_suministro (tipo, referencia, nombre, carpeta_drive, color) VALUES
  ('electricidad','898418392','Aerotermia','Electricidad/Aerotermia','#A6754B'),
  ('electricidad','898417788','Garaje','Electricidad/Garaje','#5D7A4A'),
  ('electricidad','898418252','Alumbrado','Electricidad/Alumbrado','#C9A87C'),
  ('electricidad','898417983','Socorro','Electricidad/Socorro','#4A5F7A'),
  ('internet','','Internet','Internet','#4A5F7A')
ON CONFLICT (tipo, referencia) DO NOTHING;

INSERT INTO reglas_correo
  (nombre, activa, tipo, proveedor, remitente, asunto, modo, adjunto_patron, parser, prioridad)
VALUES
  ('Eléctrica Iberdrola', TRUE, 'electricidad', 'iberdrola', 'iberdrola', 'factura',
   'adjunto', '\.pdf$', 'iberdrola-electricidad', 10),
  ('Internet Excom', TRUE, 'internet', 'excom', 'excom', 'factura',
   'enlace', NULL, 'excom-internet', 20),
  ('Agua Canal', FALSE, 'agua', 'canal', 'canal', 'Notificación factura electrónica',
   'adjunto', '\.pdf$', 'canal-agua', 30)
ON CONFLICT (nombre) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    GRANT SELECT, INSERT, UPDATE ON public.facturas_suministro TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reglas_correo TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.lineas_suministro TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE ON public.emails_procesados TO dashboard_api;
    GRANT USAGE, SELECT ON SEQUENCE public.reglas_correo_id_seq TO dashboard_api;
    GRANT USAGE, SELECT ON SEQUENCE public.lineas_suministro_id_seq TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON public.facturas_suministro TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reglas_correo TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.lineas_suministro TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE ON public.emails_procesados TO dashboard_api_dev;
    GRANT USAGE, SELECT ON SEQUENCE public.reglas_correo_id_seq TO dashboard_api_dev;
    GRANT USAGE, SELECT ON SEQUENCE public.lineas_suministro_id_seq TO dashboard_api_dev;
  END IF;
END
$$;
```

- [ ] **Step 2: Aplicar la migración en desarrollo**

Run: `cd api && npm run migrate`
Expected: la migración 015 aparece aplicada y sin errores.

- [ ] **Step 3: Verificar tablas y semilla**

Run: `psql "$DATABASE_URL" -c '\d facturas_suministro' -c 'SELECT nombre, activa FROM reglas_correo ORDER BY prioridad' -c 'SELECT tipo, referencia, nombre FROM lineas_suministro ORDER BY id'`
Expected: cuatro tablas, tres reglas (Canal inactiva) y cinco líneas (cuatro eléctricas e Internet).

- [ ] **Step 4: Commit**

```bash
git add api/migrations/015_facturas_suministro.sql
git commit -m "feat(api): tablas de facturas de suministros por email"
```

---

### Task 2: Tipos y matching de reglas

**Files:**
- Create: `api/src/lib/facturas/tipos.ts`
- Create: `api/src/lib/facturas/reglas.ts`
- Test: `api/src/__tests__/facturasReglas.test.ts`

**Interfaces:**
- Produces: `TipoSuministro`, `ReglaCorreo`, `LineaSuministro`, `CorreoResumen`, `PDFExtraido`, `DatosFactura`, `ParserFactura`; `coincideRegla`, `elegirRegla`, `resolverLinea`.

- [ ] **Step 1: Escribir el test que falla**

```ts
import { describe, it, expect } from 'vitest';
import { coincideRegla, elegirRegla, resolverLinea } from '../lib/facturas/reglas';
import type { LineaSuministro, ReglaCorreo } from '../lib/facturas/tipos';

const regla = (over: Partial<ReglaCorreo> = {}): ReglaCorreo => ({
  id: 1, nombre: 'Iberdrola', activa: true, tipo: 'electricidad',
  proveedor: 'iberdrola', remitente: 'iberdrola', asunto: 'factura',
  carpetaImap: null, modo: 'adjunto', adjuntoPatron: '\\.pdf$',
  enlaceSelector: null, parser: 'iberdrola-electricidad', prioridad: 10,
  ultimaSincronizacion: null, ...over,
});

const linea = (over: Partial<LineaSuministro> = {}): LineaSuministro => ({
  id: 1, tipo: 'electricidad', referencia: '898418392', nombre: 'Aerotermia',
  carpetaDrive: 'Electricidad/Aerotermia', color: '#A6754B', activa: true, ...over,
});

describe('coincideRegla', () => {
  it('casa remitente y asunto sin distinguir mayúsculas', () => {
    expect(coincideRegla(regla(), { remitente: 'Facturas@Iberdrola.es', asunto: 'Tu FACTURA de luz' })).toBe(true);
  });

  it('ignora los campos nulos', () => {
    expect(coincideRegla(regla({ remitente: null }), { remitente: 'x', asunto: 'factura' })).toBe(true);
  });

  it('no casa si el asunto no coincide', () => {
    expect(coincideRegla(regla(), { remitente: 'iberdrola', asunto: 'bienvenido' })).toBe(false);
  });
});

describe('elegirRegla', () => {
  it('elige la de menor prioridad entre las que casan', () => {
    const a = regla({ id: 1, nombre: 'A', prioridad: 20 });
    const b = regla({ id: 2, nombre: 'B', prioridad: 10 });
    expect(elegirRegla([a, b], { remitente: 'iberdrola', asunto: 'factura' })?.id).toBe(2);
  });

  it('devuelve null si ninguna casa', () => {
    expect(elegirRegla([regla()], { remitente: 'otro', asunto: 'factura' })).toBeNull();
  });
});

describe('resolverLinea', () => {
  it('resuelve por tipo y referencia', () => {
    expect(resolverLinea([linea()], 'electricidad', '898418392')?.nombre).toBe('Aerotermia');
  });

  it('devuelve null si no hay referencia y hay varias líneas del tipo', () => {
    expect(resolverLinea([linea(), linea({ id: 2, referencia: '898417788', nombre: 'Garaje' })], 'electricidad', null)).toBeNull();
    expect(resolverLinea([linea()], 'electricidad', '000')).toBeNull();
  });

  it('resuelve la única línea del tipo si no hay referencia', () => {
    expect(resolverLinea([linea({ tipo: 'internet', referencia: '', nombre: 'Internet' })], 'internet', null)?.nombre).toBe('Internet');
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturasReglas.test.ts`
Expected: FAIL porque el módulo no existe.

- [ ] **Step 3: Implementar tipos y funciones**

`tipos.ts`:

```ts
export type TipoSuministro = 'electricidad' | 'internet' | 'agua';
export type ModoExtraccion = 'adjunto' | 'enlace';

export interface ReglaCorreo {
  id: number;
  nombre: string;
  activa: boolean;
  tipo: TipoSuministro;
  proveedor: string;
  remitente: string | null;
  asunto: string | null;
  carpetaImap: string | null;
  modo: ModoExtraccion;
  adjuntoPatron: string | null;
  enlaceSelector: string | null;
  parser: string;
  prioridad: number;
  ultimaSincronizacion: Date | null;
}

export interface LineaSuministro {
  id: number;
  tipo: TipoSuministro;
  referencia: string;
  nombre: string;
  carpetaDrive: string;
  color: string | null;
  activa: boolean;
}

export interface CorreoResumen {
  messageId: string;
  uid: number;
  uidValidity: bigint;
  remitente: string;
  asunto: string;
  fecha: Date;
  carpeta: string;
}

export interface PDFExtraido {
  nombre: string;
  contenido: Buffer;
}

export interface AdjuntoCorreo {
  nombre: string;
  tipo: string;
  contenido: Buffer;
}

export interface MensajeCrudo {
  text: string | null;
  html: string | null;
  attachments: AdjuntoCorreo[];
}

export interface DatosFactura {
  numeroFactura: string | null;
  referencia: string | null;
  periodoInicio: string | null;
  periodoFin: string | null;
  fechaEmision: string | null;
  importe: number | null;
  consumo: number | null;
  unidadConsumo: 'kWh' | 'm3' | null;
  datos: Record<string, unknown>;
  confianza: 'alta' | 'media' | 'baja';
}

export interface ContextoFactura {
  regla: ReglaCorreo;
  linea: LineaSuministro | null;
  email: CorreoResumen;
  nombreArchivo: string;
}

export interface ParserFactura {
  nombre: string;
  parse(pdf: Buffer, ctx: ContextoFactura): Promise<DatosFactura>;
}
```

`reglas.ts`:

```ts
import type { LineaSuministro, ReglaCorreo, TipoSuministro } from './tipos';

function casa(patron: string | null, valor: string): boolean {
  if (patron === null || patron === '') return true;
  return new RegExp(patron, 'i').test(valor);
}

export function coincideRegla(
  regla: ReglaCorreo,
  correo: { remitente: string; asunto: string },
): boolean {
  return casa(regla.remitente, correo.remitente) && casa(regla.asunto, correo.asunto);
}

export function elegirRegla(
  reglas: ReglaCorreo[],
  correo: { remitente: string; asunto: string },
): ReglaCorreo | null {
  return [...reglas]
    .filter((r) => r.activa && coincideRegla(r, correo))
    .sort((a, b) => a.prioridad - b.prioridad || a.id - b.id)[0] ?? null;
}

export function resolverLinea(
  lineas: LineaSuministro[],
  tipo: TipoSuministro,
  referencia: string | null,
): LineaSuministro | null {
  const candidatas = lineas.filter((l) => l.activa && l.tipo === tipo);
  if (referencia) return candidatas.find((l) => l.referencia === referencia) ?? null;
  return candidatas.length === 1 ? candidatas[0] : null;
}
```

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/facturasReglas.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturas/tipos.ts api/src/lib/facturas/reglas.ts api/src/__tests__/facturasReglas.test.ts
git commit -m "feat(api): tipos y matching de reglas de facturas"
```

---

### Task 3: Cliente IMAP y configuración

**Files:**
- Modify: `api/src/config.ts`
- Create: `api/src/lib/imapClient.ts`
- Test: `api/src/__tests__/imapClient.test.ts`
- Test: `api/src/__tests__/config.test.ts` (añadir casos)

**Interfaces:**
- Produces: `MensajeImap` con `uid`, `uidValidity`, `carpeta`, `messageId`, `remitente`, `asunto`, `fecha`; `ImapClient` con `buscar(desde)`, `descargar(uid): Promise<MensajeCrudo>`, `cerrar()`; `crearClienteImap()`.

- [ ] **Step 0: Instalar dependencias**

Run: `cd api && npm install imapflow mailparser && npm install -D @types/mailparser`
Expected: dependencias añadidas a `api/package.json`.

- [ ] **Step 1: Escribir el test que falla**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockClient = {
  connect: vi.fn(),
  getMailboxLock: vi.fn(),
  search: vi.fn(),
  fetch: vi.fn(),
  fetchOne: vi.fn(),
  logout: vi.fn(),
  mailbox: { uidValidity: 1n },
};

vi.mock('imapflow', () => ({
  ImapFlow: vi.fn(function () { return mockClient; }),
}));

vi.mock('../config', () => ({
  config: {
    imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true,
    imapUser: 'u', imapPass: 'p', imapFolder: '[Gmail]/All Mail',
  },
}));

import { crearClienteImap } from '../lib/imapClient';

describe('imapClient', () => {
  beforeEach(() => vi.clearAllMocks());

  it('abre el buzón en solo lectura y busca por fecha', async () => {
    mockClient.getMailboxLock.mockResolvedValue({ release: vi.fn() });
    mockClient.search.mockResolvedValue([10, 11]);
    mockClient.fetch.mockReturnValue((async function* () {
      yield { uid: 10, envelope: { messageId: '<a@b>', from: [{ address: 'f@iberdrola.es' }], subject: 'Factura', date: new Date('2026-12-01') } };
      yield { uid: 11, envelope: { messageId: '<c@d>', from: [{ address: 'f@iberdrola.es' }], subject: 'Factura 2', date: new Date('2026-12-02') } };
    })());

    const cliente = await crearClienteImap();
    const mensajes = await cliente.buscar(new Date('2026-11-01'));

    expect(mockClient.getMailboxLock).toHaveBeenCalledWith('[Gmail]/All Mail', { readOnly: true });
    expect(mockClient.search).toHaveBeenCalledWith({ since: new Date('2026-11-01') });
    expect(mensajes).toEqual([
      { uid: 10, uidValidity: 1n, carpeta: '[Gmail]/All Mail', messageId: '<a@b>', remitente: 'f@iberdrola.es', asunto: 'Factura', fecha: new Date('2026-12-01') },
      { uid: 11, uidValidity: 1n, carpeta: '[Gmail]/All Mail', messageId: '<c@d>', remitente: 'f@iberdrola.es', asunto: 'Factura 2', fecha: new Date('2026-12-02') },
    ]);
  });

  it('descarga y parsea un mensaje', async () => {
    mockClient.fetchOne.mockResolvedValue({ source: Buffer.from('MIME...') });
    const cliente = await crearClienteImap();
    const mensaje = await cliente.descargar(10);
    expect(mensaje).toHaveProperty('attachments');
    expect(mockClient.fetchOne).toHaveBeenCalledWith(10, { source: true });
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/imapClient.test.ts`
Expected: FAIL porque `imapClient` no existe.

- [ ] **Step 3: Añadir configuración**

En `api/src/config.ts`, junto a las variables de Google/SMTP:

```ts
imapHost: process.env.IMAP_HOST || 'imap.gmail.com',
imapPort: Number(process.env.IMAP_PORT || 993),
imapSecure: (process.env.IMAP_SECURE || 'true') !== 'false',
imapUser: process.env.IMAP_USER || process.env.SMTP_USER || '',
imapPass: process.env.IMAP_PASS || process.env.SMTP_PASS || '',
imapFolder: process.env.IMAP_FOLDER || '[Gmail]/All Mail',
facturasLookbackDays: Number(process.env.FACTURAS_LOOKBACK_DAYS || 90),
facturasMaxPdfMb: Number(process.env.FACTURAS_MAX_PDF_MB || 15),
facturasParserFallback: process.env.FACTURAS_PARSER_FALLBACK || 'none',
```

- [ ] **Step 4: Implementar el cliente**

`imapClient.ts` con `ImapFlow` y `simpleParser` de `mailparser`. `buscar` abre el buzón con `getMailboxLock(folder, { readOnly: true })`, llama a `search({ since })`, itera `fetch(uids, { envelope: true })` y devuelve `MensajeImap[]`. `descargar` usa `fetchOne(uid, { source: true })` y `simpleParser(source)`, y normaliza los adjuntos a `AdjuntoCorreo` (`filename` → `nombre`, `contentType` → `tipo`, `content` → `contenido`).

El `messageId` sale de `envelope.messageId`; si falta, `imap:<uidValidity>:<uid>`. El remitente, del primer `from.address`.

- [ ] **Step 5: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/imapClient.test.ts src/__tests__/config.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add api/src/config.ts api/src/lib/imapClient.ts api/src/__tests__/imapClient.test.ts api/src/__tests__/config.test.ts
git commit -m "feat(api): cliente IMAP de solo lectura"
```

---

### Task 4: Extracción de PDFs (adjunto y enlace)

**Files:**
- Create: `api/src/lib/facturas/extraccion.ts`
- Test: `api/src/__tests__/facturasExtraccion.test.ts`

**Interfaces:**
- Consumes: `AdjuntoCorreo`, `PDFExtraido` de `tipos.ts`.
- Produces: `extraerPDFsAdjuntos(adjuntos, patron, maxMb)`; `extraerPDFDeEnlace(html, selector, baseUrl, fetchFn, maxMb)`.

- [ ] **Step 0: Instalar dependencias**

Run: `cd api && npm install cheerio`
Expected: `cheerio` añadido a `api/package.json`.

- [ ] **Step 1: Escribir el test que falla**

```ts
import { describe, it, expect, vi } from 'vitest';
import { extraerPDFsAdjuntos, extraerPDFDeEnlace } from '../lib/facturas/extraccion';

const pdf = Buffer.from('%PDF-1.4 contenido');

describe('extraerPDFsAdjuntos', () => {
  it('procesa todos los PDFs que casan, no solo el primero', () => {
    const adjuntos = [
      { nombre: 'a.pdf', tipo: 'application/pdf', contenido: pdf },
      { nombre: 'b.pdf', tipo: 'application/pdf', contenido: pdf },
      { nombre: 'foto.jpg', tipo: 'image/jpeg', contenido: Buffer.from('x') },
    ];
    expect(extraerPDFsAdjuntos(adjuntos, '\\.pdf$', 15)).toHaveLength(2);
  });

  it('aplica el patrón de nombre', () => {
    const adjuntos = [
      { nombre: 'factura.pdf', tipo: 'application/pdf', contenido: pdf },
      { nombre: 'otro.pdf', tipo: 'application/pdf', contenido: pdf },
    ];
    expect(extraerPDFsAdjuntos(adjuntos, '^factura', 15).map((p) => p.nombre)).toEqual(['factura.pdf']);
  });

  it('descarta los que superan el límite', () => {
    const grande = Buffer.alloc(2 * 1024 * 1024, 1);
    expect(extraerPDFsAdjuntos([{ nombre: 'a.pdf', tipo: 'application/pdf', contenido: grande }], null, 1)).toEqual([]);
  });
});

describe('extraerPDFDeEnlace', () => {
  it('extrae el href, lo descarga y comprueba la firma PDF', async () => {
    const html = '<a title="Ver Factura" href="/factura/1">Ver</a>';
    const fetchFn = vi.fn().mockResolvedValue(new Response(pdf, { headers: { 'content-type': 'application/pdf' } }));
    const salida = await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 15);
    expect(salida?.nombre).toBe('factura.pdf');
    expect(fetchFn).toHaveBeenCalledWith('https://excom.es/factura/1', expect.anything());
  });

  it('rechaza una respuesta HTML aunque el enlace exista', async () => {
    const html = '<a title="Ver Factura" href="/login">Ver</a>';
    const fetchFn = vi.fn().mockResolvedValue(new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }));
    expect(await extraerPDFDeEnlace(html, 'a[title="Ver Factura"]', 'https://excom.es', fetchFn as any, 15)).toBeNull();
  });

  it('devuelve null si no hay enlace', async () => {
    expect(await extraerPDFDeEnlace('<p>sin enlace</p>', 'a', undefined, vi.fn() as any, 15)).toBeNull();
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturasExtraccion.test.ts`
Expected: FAIL porque el módulo no existe.

- [ ] **Step 3: Implementar**

`extraerPDFsAdjuntos` filtra por `tipo === 'application/pdf'` o nombre `.pdf`, aplica `new RegExp(patron, 'i')` sobre el nombre si hay patrón, y descarta `contenido.length > maxMb * 1024 * 1024`. Devuelve `{ nombre, contenido }[]`.

`extraerPDFDeEnlace` usa `cheerio.load(html)`, `$(selector).first().attr('href')`, resuelve con `new URL(href, baseUrl)`, hace `fetchFn(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) })`, comprueba `content-type` y `contenido.subarray(0,4).toString() === '%PDF'`, y devuelve `{ nombre: 'factura.pdf', contenido }`. Si algo falla, `null`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/facturasExtraccion.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturas/extraccion.ts api/src/__tests__/facturasExtraccion.test.ts
git commit -m "feat(api): extracción de PDFs por adjunto o enlace"
```

---

### Task 5: Infraestructura de parsers y Excom

**Files:**
- Create: `api/src/lib/facturas/parsers/texto.ts`
- Create: `api/src/lib/facturas/parsers/index.ts`
- Create: `api/src/lib/facturas/parsers/excom.ts`
- Test: `api/src/__tests__/facturasParsers.test.ts`

**Interfaces:**
- Produces: `extraerTextoPDF(buffer)`, `getParser(nombre)`, `parseTextoExcom(texto, ctx)`; registro con `excom-internet`.

- [ ] **Step 0: Instalar dependencias**

Run: `cd api && npm install pdf-parse && npm install -D @types/pdf-parse`
Expected: `pdf-parse` añadido a `api/package.json`.

- [ ] **Step 1: Escribir el test que falla**

```ts
import { describe, it, expect } from 'vitest';
import { getParser } from '../lib/facturas/parsers';
import { parseTextoExcom } from '../lib/facturas/parsers/excom';
import type { ContextoFactura } from '../lib/facturas/tipos';

const ctx = {
  regla: { parser: 'excom-internet' },
  linea: { nombre: 'Internet' },
  email: { messageId: '<a@b>', fecha: new Date('2026-12-02'), asunto: 'Factura', remitente: 'facturas@excom.es' },
  nombreArchivo: 'factura.pdf',
} as unknown as ContextoFactura;

describe('parser Excom', () => {
  it('extrae periodo e importe del texto', () => {
    const texto = `
      Factura de internet
      Periodo de facturación: 01/12/2026 - 31/12/2026
      Importe total: 59,90 €
    `;
    expect(parseTextoExcom(texto, ctx)).toMatchObject({
      periodoInicio: '2026-12-01',
      periodoFin: '2026-12-31',
      importe: 59.9,
      unidadConsumo: null,
      confianza: 'alta',
    });
  });

  it('marca revisar si falta el importe', () => {
    const texto = 'Periodo de facturación: 01/12/2026 - 31/12/2026';
    expect(parseTextoExcom(texto, ctx)).toMatchObject({ importe: null, confianza: 'baja' });
  });

  it('registra el parser por nombre', () => {
    expect(getParser('excom-internet')?.nombre).toBe('excom-internet');
    expect(getParser('no-existe')).toBeNull();
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturasParsers.test.ts`
Expected: FAIL porque el módulo no existe.

- [ ] **Step 3: Implementar**

`texto.ts`:

```ts
import pdf from 'pdf-parse';

export async function extraerTextoPDF(buffer: Buffer): Promise<string> {
  const data = await pdf(buffer);
  return data.text.replace(/\u00A0/g, ' ').replace(/[ \t]+/g, ' ').trim();
}
```

`excom.ts`:

```ts
import type { ContextoFactura, DatosFactura, ParserFactura } from '../tipos';
import { extraerTextoPDF } from './texto';

const RE_PERIODO = /periodo(?:\s+de\s+facturaci[oó]n)?\s*:\s*(\d{2}\/\d{2}\/\d{4})\s*[-–]\s*(\d{2}\/\d{2}\/\d{4})/i;
const RE_IMPORTE = /importe\s+total\s*:\s*([\d.]+,\d{2})\s*€/i;

function iso(dmy: string): string {
  const [d, m, y] = dmy.split('/');
  return `${y}-${m}-${d}`;
}

function numero(es: string): number {
  return Number(es.replace(/\./g, '').replace(',', '.'));
}

export function parseTextoExcom(texto: string, _ctx: ContextoFactura): DatosFactura {
  const periodo = texto.match(RE_PERIODO);
  const importe = texto.match(RE_IMPORTE);
  const datos = {
    numeroFactura: null,
    referencia: null,
    periodoInicio: periodo ? iso(periodo[1]) : null,
    periodoFin: periodo ? iso(periodo[2]) : null,
    fechaEmision: null,
    importe: importe ? numero(importe[1]) : null,
    consumo: null,
    unidadConsumo: null,
    datos: {},
    confianza: periodo && importe ? 'alta' : 'baja',
  } satisfies DatosFactura;
  return datos;
}

export const excomInternet: ParserFactura = {
  nombre: 'excom-internet',
  async parse(pdf, ctx) {
    return parseTextoExcom(await extraerTextoPDF(pdf), ctx);
  },
};
```

`index.ts`:

```ts
import type { ParserFactura } from '../tipos';
import { excomInternet } from './excom';

const PARSERS: Record<string, ParserFactura> = {
  [excomInternet.nombre]: excomInternet,
};

export function getParser(nombre: string): ParserFactura | null {
  return PARSERS[nombre] ?? null;
}
```

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/facturasParsers.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/package.json api/package-lock.json api/src/lib/facturas/parsers api/src/__tests__/facturasParsers.test.ts
git commit -m "feat(api): parser determinista de Excom y registro de parsers"
```

---

### Task 6: Helpers de Drive para facturas

**Files:**
- Modify: `api/src/lib/googleDrive.ts`
- Test: `api/src/__tests__/googleDrive.test.ts` (añadir casos)

**Interfaces:**
- Produces: `ensureFolderPath(ruta: string[]): Promise<string>`; `uploadFacturaPDF(buffer, nombre, carpetaId): Promise<string>`.

- [ ] **Step 1: Escribir el test que falla**

```ts
import { ensureFolderPath, uploadFacturaPDF } from '../lib/googleDrive';

it('crea los tramos que faltan y cachea el id', async () => {
  mockFiles.list
    .mockResolvedValueOnce({ data: { files: [] } })
    .mockResolvedValueOnce({ data: { files: [{ id: 'internet-id' }] } });
  mockFiles.create.mockResolvedValueOnce({ data: { id: 'root-id' } });

  expect(await ensureFolderPath(['Facturas suministros', 'Internet'])).toBe('internet-id');
  expect(mockFiles.create).toHaveBeenCalledWith(expect.objectContaining({
    requestBody: expect.objectContaining({ name: 'Facturas suministros', parents: ['test-folder-id'] }),
  }));

  await ensureFolderPath(['Facturas suministros', 'Internet']);
  expect(mockFiles.create).toHaveBeenCalledTimes(1);
});

it('sube un PDF a la carpeta indicada', async () => {
  mockFiles.create.mockResolvedValueOnce({ data: { id: 'pdf-1' } });
  expect(await uploadFacturaPDF(Buffer.from('%PDF'), '2026-12.pdf', 'internet-id')).toBe('pdf-1');
  expect(mockFiles.create).toHaveBeenCalledWith(expect.objectContaining({
    requestBody: { name: '2026-12.pdf', parents: ['internet-id'] },
  }));
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/googleDrive.test.ts`
Expected: FAIL porque las funciones no existen.

- [ ] **Step 3: Implementar**

`ensureFolderPath` recorre la ruta desde `config.googleDriveFolderId`, busca cada tramo con `name='<tramo>' and '<padre>' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`, crea el que falte y cachea `ruta.join('/') → id` en un `Map`. `uploadFacturaPDF` es como `uploadPDF` pero recibe la carpeta y usa `mimeType: 'application/pdf'`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/googleDrive.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/googleDrive.ts api/src/__tests__/googleDrive.test.ts
git commit -m "feat(api): carpetas propias y subida de PDFs de facturas"
```

---

### Task 7: Repositorio de facturas

**Files:**
- Create: `api/src/lib/facturas/repositorio.ts`
- Test: `api/src/__tests__/facturasRepositorio.test.ts`

**Interfaces:**
- Produces: `FilaFactura`, `EmailProcesado`; `cargarReglas()`, `cargarLineas()`, `existeEmail(messageId)`, `upsertFactura(fila)`, `marcarEmail(fila)`, `actualizarSincronizacion(reglaId, fecha)`.

- [ ] **Step 1: Escribir el test que falla**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db', () => ({ query: vi.fn() }));
import { query } from '../db';
import { cargarReglas, upsertFactura, existeEmail } from '../lib/facturas/repositorio';

const mockQuery = query as ReturnType<typeof vi.fn>;

describe('repositorio de facturas', () => {
  beforeEach(() => vi.resetAllMocks());

  it('carga reglas activas ordenadas por prioridad', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 1, nombre: 'A' }] });
    const reglas = await cargarReglas();
    expect(reglas).toHaveLength(1);
    expect(mockQuery.mock.calls[0][0]).toContain('FROM reglas_correo');
    expect(mockQuery.mock.calls[0][0]).toContain('ORDER BY prioridad');
  });

  it('hace upsert por clave', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await upsertFactura({
      clave: 'internet:2026-12', tipo: 'internet', proveedor: 'excom',
      lineaId: 5, numeroFactura: null, referencia: null,
      periodoInicio: '2026-12-01', periodoFin: '2026-12-31', fechaEmision: null,
      importe: 59.9, moneda: 'EUR', consumo: null, unidadConsumo: null,
      driveFileId: 'pdf-1', nombreArchivo: '2026-12.pdf',
      emailMessageId: '<a@b>', estado: 'procesada', motivoEstado: null, datos: {},
    });
    expect(mockQuery.mock.calls[0][0]).toContain('ON CONFLICT (clave) DO UPDATE');
  });

  it('detecta un correo ya procesado', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ existe: true }] });
    expect(await existeEmail('<a@b>')).toBe(true);
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturasRepositorio.test.ts`
Expected: FAIL porque el módulo no existe.

- [ ] **Step 3: Implementar**

`FilaFactura` con los campos de la tabla (camelCase en TS, snake_case en SQL). `upsertFactura` con `INSERT ... ON CONFLICT (clave) DO UPDATE SET ... updated_at = NOW()`, incluyendo `drive_file_id = COALESCE(EXCLUDED.drive_file_id, facturas_suministro.drive_file_id)` para no borrar un PDF ya subido. `marcarEmail` con `INSERT ... ON CONFLICT (message_id) DO UPDATE SET estado, motivo, intentos = emails_procesados.intentos + 1, updated_at = NOW()`. `actualizarSincronizacion` con `UPDATE reglas_correo SET ultima_sincronizacion = $2 WHERE id = $1`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/facturasRepositorio.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturas/repositorio.ts api/src/__tests__/facturasRepositorio.test.ts
git commit -m "feat(api): repositorio de reglas, líneas y facturas"
```

---

### Task 8: Pipeline de ingesta

**Files:**
- Create: `api/src/lib/facturas/ingesta.ts`
- Test: `api/src/__tests__/facturasIngesta.test.ts`

**Interfaces:**
- Consumes: `ReglaCorreo`, `LineaSuministro`, `ImapClient`, `getParser`, `extraerPDFsAdjuntos`, `extraerPDFDeEnlace`, `ensureFolderPath`, `uploadFacturaPDF`, repositorio.
- Produces: `IngestaDeps`, `ResultadoIngesta`, `ingestarFacturas(deps?)`. `IngestaDeps` incluye `extraerPDFs(regla, mensajeCrudo, remitente): Promise<PDFExtraido[]>` para poder inyectarlo en los tests.

- [ ] **Step 1: Escribir el test que falla**

```ts
import { describe, it, expect, vi } from 'vitest';
import { construirClave, construirNombreArchivo, ingestarFacturas } from '../lib/facturas/ingesta';

const regla = {
  id: 1, nombre: 'Internet Excom', activa: true, tipo: 'internet', proveedor: 'excom',
  remitente: 'excom', asunto: 'factura', carpetaImap: null, modo: 'enlace',
  adjuntoPatron: null, enlaceSelector: 'a', parser: 'excom-internet', prioridad: 20,
  ultimaSincronizacion: null,
} as const;

const deps = (over: any = {}) => ({
  cargarReglas: vi.fn(async () => [regla]),
  cargarLineas: vi.fn(async () => [{ id: 5, tipo: 'internet', referencia: '', nombre: 'Internet', carpetaDrive: 'Internet', color: null, activa: true }]),
  crearImap: vi.fn(async () => ({
    buscar: vi.fn(async () => [{ uid: 1, messageId: '<a@b>', remitente: 'facturas@excom.es', asunto: 'Factura', fecha: new Date('2026-12-02'), uidValidity: 1n, carpeta: 'INBOX' }]),
    descargar: vi.fn(async () => ({ text: 'Periodo de facturación: 01/12/2026 - 31/12/2026\nImporte total: 59,90 €', html: null, attachments: [] })),
    cerrar: vi.fn(async () => {}),
  })),
  extraerPDFs: vi.fn(async () => [{ nombre: 'factura.pdf', contenido: Buffer.from('%PDF') }]),
  subirPDF: vi.fn(async () => 'pdf-1'),
  upsertFactura: vi.fn(async () => {}),
  marcarEmail: vi.fn(async () => {}),
  actualizarSincronizacion: vi.fn(async () => {}),
  existeEmail: vi.fn(async () => false),
  ahora: () => new Date('2026-12-13T10:00:00Z'),
  ...over,
});

describe('ingestarFacturas', () => {
  it('procesa un correo y registra la factura', async () => {
    const d = deps();
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(1);
    expect(d.subirPDF).toHaveBeenCalledWith(expect.any(Buffer), '2026-12.pdf', 'Internet');
    expect(d.upsertFactura).toHaveBeenCalledWith(expect.objectContaining({
      clave: 'internet:2026-12', tipo: 'internet', importe: 59.9, estado: 'procesada',
    }));
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ messageId: '<a@b>', estado: 'procesado' }));
  });

  it('salta un correo ya procesado', async () => {
    const d = deps({ existeEmail: vi.fn(async () => true) });
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(0);
    expect(d.subirPDF).not.toHaveBeenCalled();
  });

  it('procesa todos los PDFs de un correo', async () => {
    const d = deps({
      extraerPDFs: vi.fn(async () => [
        { nombre: 'a.pdf', contenido: Buffer.from('%PDF') },
        { nombre: 'b.pdf', contenido: Buffer.from('%PDF') },
      ]),
    });
    const res = await ingestarFacturas(d);
    expect(res.facturas).toBe(2);
    expect(d.subirPDF).toHaveBeenCalledTimes(2);
  });

  it('no aborta si un correo falla; lo marca error', async () => {
    const d = deps({ subirPDF: vi.fn(async () => { throw new Error('Drive caído'); }) });
    const res = await ingestarFacturas(d);
    expect(res.errores).toBe(1);
    expect(d.marcarEmail).toHaveBeenCalledWith(expect.objectContaining({ estado: 'error' }));
  });

  it('construye la clave y el nombre del PDF', () => {
    expect(construirClave({
      tipo: 'internet', numeroFactura: null, referencia: null,
      periodoInicio: '2026-12-01', periodoFin: '2026-12-31',
    } as any)).toBe('internet:2026-12');
    expect(construirClave({
      tipo: 'electricidad', numeroFactura: 'FE-1', referencia: '898418392',
      periodoInicio: '2026-10-01', periodoFin: '2026-10-31',
    } as any)).toBe('electricidad:FE-1');
    expect(construirNombreArchivo({
      periodoInicio: '2026-10-01', periodoFin: '2026-11-30',
    } as any)).toBe('2026-10-01_2026-11-30.pdf');
  });
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturasIngesta.test.ts`
Expected: FAIL porque el módulo no existe.

- [ ] **Step 3: Implementar `ingesta.ts`**

Pasos concretos:

1. `const ahora = deps.ahora?.() ?? new Date()`.
2. `const reglas = await deps.cargarReglas()`; `const lineas = await deps.cargarLineas()`.
3. Calcular `desde`: el mínimo de `regla.ultimaSincronizacion - 2 días` y, si es `null`, `ahora - lookbackDays`.
4. `const imap = await deps.crearImap()`; `const mensajes = await imap.buscar(desde)`.
5. Para cada mensaje: `if (await deps.existeEmail(m.messageId)) continue`.
6. `const regla = elegirRegla(reglas, m)`; si `null`, `marcarEmail({ estado: 'ignorado' })` y seguir.
7. `const crudo = await imap.descargar(m.uid)`.
8. `const pdfs = await deps.extraerPDFs(regla, crudo, m.remitente)`. La implementación por defecto elige adjunto o enlace con `extraerPDFsAdjuntos`/`extraerPDFDeEnlace`; si el enlace es relativo, usa como base el dominio del remitente (`https://<dominio>`).
9. Si no hay PDFs, `marcarEmail({ estado: 'ignorado', motivo: 'sin PDF' })`.
10. Para cada PDF: `const parser = getParser(regla.parser)`; si no, error. `const datos = await parser.parse(pdf.contenido, ctx)`; `const linea = resolverLinea(lineas, regla.tipo, datos.referencia)`. Calcular `clave` y `nombreArchivo`; `const carpeta = linea?.carpetaDrive ?? regla.tipo`; `const fileId = await deps.subirPDF(pdf.contenido, nombreArchivo, carpeta)`. `await deps.upsertFactura({...})` con `estado = datos.confianza === 'alta' && linea ? 'procesada' : 'revisar'`; si es `revisar`, `motivoEstado = linea ? 'campos incompletos' : 'línea no identificada'`.
11. `await deps.marcarEmail({ messageId, reglaId: regla.id, estado: 'procesado' })`; `await deps.actualizarSincronizacion(regla.id, ahora)`.
12. En `catch`, `marcarEmail({ estado: 'error', motivo: err.message })`, `errores++`, continuar. Los logs solo llevan `messageId`, regla, proveedor y resultado; **nunca** el cuerpo del correo ni el contenido del PDF.
13. `finally`, `await imap.cerrar()`.

`construirClave(datos, tipo, referencia)` y `construirNombreArchivo(datos, tipo)` son funciones exportadas para testear: si `numeroFactura`, `tipo:numeroFactura`; si no, `tipo:referencia:inicio:fin`. El nombre: si inicio y fin están en el mismo mes, `YYYY-MM.pdf`; si no, `YYYY-MM-DD_YYYY-MM-DD.pdf`; si no hay fechas, `tipo-<messageId>.pdf`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/facturasIngesta.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturas/ingesta.ts api/src/__tests__/facturasIngesta.test.ts
git commit -m "feat(api): pipeline de ingesta de facturas"
```

---

### Task 9: Planificador y métricas

**Files:**
- Modify: `api/src/lib/tareas.ts`
- Modify: `api/src/index.ts`
- Modify: `api/src/lib/metrics.ts`
- Test: `api/src/__tests__/tareas.test.ts`
- Test: `api/src/__tests__/metrics.test.ts`

**Interfaces:**
- Consumes: `ingestarFacturas`.
- Produces: tarea `facturas-email` con `5 * * * *`; métricas `facturas_emails_total`, `facturas_ingestas_total`, `facturas_parser_errores_total`, `facturas_pdfs_total`.

- [ ] **Step 1: Escribir el test que falla**

```ts
it('registra facturas-email cada hora al minuto 5 con credenciales IMAP', () => {
  const p = planificador();
  registrarTareas(p, { schedulerEnabled: true, imapUser: 'u', imapPass: 'p', handlerFacturas: vi.fn() });
  expect(p.registrarTarea).toHaveBeenCalledWith(expect.objectContaining({
    nombre: 'facturas-email', expresion: '5 * * * *',
  }));
});

it('registra datadis y facturas de forma independiente', () => {
  const p = planificador();
  registrarTareas(p, {
    schedulerEnabled: true,
    datadisUser: 'u', datadisPassword: 'p', handlerDatadis: vi.fn(),
    imapUser: '', imapPass: '', handlerFacturas: vi.fn(),
  });
  expect(p.registrarTarea).toHaveBeenCalledTimes(1);
  expect(p.registrarTarea).toHaveBeenCalledWith(expect.objectContaining({ nombre: 'datadis-consumo' }));
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/tareas.test.ts`
Expected: FAIL porque la tarea nueva no existe.

- [ ] **Step 3: Implementar**

`TareasDeps` gana `imapUser`, `imapPass`, `handlerFacturas?`; `datadisUser` y `datadisPassword` pasan a opcionales. `registrarTareas`:

```ts
if (!deps.schedulerEnabled) return;
if (deps.datadisUser && deps.datadisPassword) { /* datadis */ }
if (deps.imapUser && deps.imapPass) {
  planificador.registrarTarea({
    nombre: 'facturas-email',
    expresion: '5 * * * *',
    handler: deps.handlerFacturas ?? (async () => { await ingestarFacturas(); }),
  });
}
```

`index.ts` pasa `imapUser: config.imapUser`, `imapPass: config.imapPass`.

En `metrics.ts`, añadir contadores con `prom-client`:

```ts
export const facturasEmailsTotal = new Counter({
  name: 'facturas_emails_total', help: 'Correos de facturas procesados',
  labelNames: ['resultado'],
});
export const facturasIngestasTotal = new Counter({
  name: 'facturas_ingestas_total', help: 'Facturas registradas',
  labelNames: ['tipo'],
});
export const facturasParserErroresTotal = new Counter({
  name: 'facturas_parser_errores_total', help: 'Errores de parser',
  labelNames: ['tipo', 'parser'],
});
export const facturasPdfsTotal = new Counter({
  name: 'facturas_pdfs_total', help: 'PDFs subidos o reutilizados',
  labelNames: ['resultado'],
});
```

La ingesta las incrementa; si se prefiere, se inyectan como dependencias para no acoplar. El plan usa las exportaciones directas.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/tareas.test.ts src/__tests__/metrics.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/tareas.ts api/src/index.ts api/src/lib/metrics.ts api/src/__tests__/tareas.test.ts api/src/__tests__/metrics.test.ts
git commit -m "feat(api): tarea facturas-email y métricas de ingesta"
```

---

### Task 10: API pública de facturas

**Files:**
- Create: `api/src/routes/facturasSuministros.ts`
- Modify: `api/src/app.ts`
- Test: `api/src/__tests__/facturasSuministros.test.ts`

**Interfaces:**
- Produces: `GET /api/facturas-suministros`, `/resumen`, `/:id`, `/:id/descargar`.

- [ ] **Step 1: Escribir el test que falla**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import facturasRoutes from '../routes/facturasSuministros';
import { signToken } from '../lib/jwt';

vi.mock('../db', () => ({ query: vi.fn() }));
vi.mock('../lib/googleDrive', () => ({ getPDFStream: vi.fn() }));
import { query } from '../db';
const mockQuery = query as ReturnType<typeof vi.fn>;
const app = () => { const a = express(); a.use(express.json()); a.use('/api', facturasRoutes); return a; };
const token = signToken({ userId: 1, vecinoPiso: '1A', email: 'a@a.com', role: 'usuario' });

it('rechaza sin token', async () => {
  expect((await request(app()).get('/api/facturas-suministros')).status).toBe(401);
});

it('lista con filtro por tipo', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [{ id: '1', tipo: 'internet', importe: 59.9, tiene_pdf: true }] });
  const res = await request(app()).get('/api/facturas-suministros?tipo=internet').set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  expect(res.body[0]).toMatchObject({ tipo: 'internet', importe: 59.9 });
  expect(mockQuery.mock.calls[0][0]).toContain('tipo = $1');
});

it('devuelve 404 al descargar una factura sin PDF', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [{ drive_file_id: null, nombre_archivo: null }] });
  const res = await request(app()).get('/api/facturas-suministros/1/descargar').set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(404);
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturasSuministros.test.ts`
Expected: FAIL porque la ruta no existe.

- [ ] **Step 3: Implementar**

Listado con filtros opcionales (`tipo`, `linea`, `desde`, `hasta`, `estado`) y `JOIN lineas_suministro` para nombre/color. Resumen: `SELECT date_trunc('month', periodo_inicio) AS mes, linea_id, SUM(importe) AS importe, SUM(consumo) AS consumo FROM facturas_suministro WHERE tipo = $1 GROUP BY 1, 2 ORDER BY 1`. **Declara `/resumen` antes de `/:id`** para que no se interprete como un id. Detalle por `id`. Descarga: busca `drive_file_id` y `nombre_archivo`; si no hay, 404; `getPDFStream` y `Content-Disposition: attachment; filename="..."`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/facturasSuministros.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/facturasSuministros.ts api/src/app.ts api/src/__tests__/facturasSuministros.test.ts
git commit -m "feat(api): endpoints de facturas de suministros"
```

---

### Task 11: API admin de reglas y líneas

**Files:**
- Create: `api/src/routes/adminReglasCorreo.ts`
- Modify: `api/src/app.ts`
- Test: `api/src/__tests__/adminReglasCorreo.test.ts`

**Interfaces:**
- Produces: CRUD `/api/admin/reglas-correo`, `GET/PUT /api/admin/lineas-suministro`, auditoría.

- [ ] **Step 1: Escribir el test que falla**

```ts
it('rechaza a un usuario normal', async () => {
  const res = await request(app()).post('/api/admin/reglas-correo').set('Authorization', `Bearer ${tokenUsuario}`).send({});
  expect(res.status).toBe(403);
});

it('valida el modo y el parser', async () => {
  const res = await request(app()).post('/api/admin/reglas-correo').set('Authorization', `Bearer ${tokenAdmin}`)
    .send({ nombre: 'X', tipo: 'internet', proveedor: 'x', modo: 'otro', parser: 'no-existe' });
  expect(res.status).toBe(400);
});

it('crea una regla válida y audita', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [{ id: 9 }] });
  const res = await request(app()).post('/api/admin/reglas-correo').set('Authorization', `Bearer ${tokenAdmin}`)
    .send({ nombre: 'Excom', tipo: 'internet', proveedor: 'excom', remitente: 'excom', asunto: 'factura', modo: 'enlace', enlaceSelector: 'a', parser: 'excom-internet', prioridad: 20 });
  expect(res.status).toBe(201);
  expect(registrarAuditoria).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'regla.crear' }));
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/adminReglasCorreo.test.ts`
Expected: FAIL porque la ruta no existe.

- [ ] **Step 3: Implementar**

Validación: `tipo` en el enum, `modo` en `adjunto|enlace`, `parser` existe en `getParser`, `new RegExp(remitente)` y `new RegExp(asunto)` compilan, `enlaceSelector` no vacío si `modo='enlace'`, `adjuntoPatron` compila. CRUD con SQL y `registrarAuditoria` (`regla.crear`, `regla.editar`, `regla.borrar`, `linea.editar`). `requireRole('directiva','admin')` para lectura y `requireAdmin` para escritura.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/adminReglasCorreo.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/adminReglasCorreo.ts api/src/app.ts api/src/__tests__/adminReglasCorreo.test.ts
git commit -m "feat(api): administración de reglas y líneas de suministros"
```

---

### Task 12: Web — página Internet

**Files:**
- Create: `src/components/FacturasSuministroTable.tsx`
- Create: `src/components/FacturasSuministroChart.tsx`
- Create: `src/pages/InternetPage.tsx`
- Modify: `src/api/client.ts` (añadir `downloadFacturaSuministroPDF`)
- Modify: `src/lib/nav.ts`
- Modify: `src/App.tsx`
- Test: `src/pages/InternetPage.test.tsx`

**Interfaces:**
- Consumes: `GET /api/facturas-suministros?tipo=internet`, `/resumen?tipo=internet`; `downloadFacturaSuministroPDF(id)`.
- Produces: ruta `/internet`, entrada de navegación y descarga autenticada por blob.

- [ ] **Step 1: Escribir el test que falla**

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import InternetPage from './InternetPage';

vi.mock('../api/client', () => ({
  apiFetch: vi.fn(),
  downloadFacturaSuministroPDF: vi.fn(),
}));
import { apiFetch, downloadFacturaSuministroPDF } from '../api/client';

it('muestra la última factura y descarga con el helper autenticado', async () => {
  (apiFetch as any)
    .mockResolvedValueOnce([{ id: '1', periodo_inicio: '2026-12-01', periodo_fin: '2026-12-31', importe: 59.9, tiene_pdf: true }])
    .mockResolvedValueOnce([{ mes: '2026-12', importe: 59.9 }]);
  render(<MemoryRouter><InternetPage /></MemoryRouter>);
  expect(await screen.findByText('Internet')).toBeInTheDocument();
  expect(await screen.findByText(/59,90/)).toBeInTheDocument();
  await userEvent.click(await screen.findByRole('button', { name: /descargar/i }));
  expect(downloadFacturaSuministroPDF).toHaveBeenCalledWith('1');
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/pages/InternetPage.test.tsx`
Expected: FAIL porque la página no existe.

- [ ] **Step 3: Implementar**

`downloadFacturaSuministroPDF(id)` replica el patrón de `downloadFacturaPDF`: `fetch` con `Authorization`, `blob`, `Content-Disposition` y descarga temporal. `FacturasSuministroTable` recibe `facturas` y `onDescargar`, y pinta periodo, importe y un botón de descarga; `FacturasSuministroChart` usa Recharts con `mes`/`importe`. `InternetPage` carga lista y resumen con `apiFetch`, muestra tarjetas (última, total 12 meses, media) y ambos componentes. Añadir `Internet` a `EDIFICIO_NAV` y la ruta en `App.tsx`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `npm test -- src/pages/InternetPage.test.tsx && npm run build`
Expected: PASS y build correcto.

- [ ] **Step 5: Commit**

```bash
git add src/components/FacturasSuministroTable.tsx src/components/FacturasSuministroChart.tsx src/pages/InternetPage.tsx src/pages/InternetPage.test.tsx src/api/client.ts src/lib/nav.ts src/App.tsx
git commit -m "feat(web): página de facturas de Internet"
```

---

### Task 13: Web — administración de reglas

**Files:**
- Create: `src/pages/AdminReglasCorreoPage.tsx`
- Modify: `src/lib/nav.ts`
- Modify: `src/App.tsx`
- Test: `src/pages/AdminReglasCorreoPage.test.tsx`

**Interfaces:**
- Consumes: CRUD `/api/admin/reglas-correo`, `GET/PUT /api/admin/lineas-suministro`.
- Produces: ruta `/admin/reglas-correo` y entrada en `ADMIN_NAV`.

- [ ] **Step 1: Escribir el test que falla**

```tsx
it('lista reglas y permite desactivar una', async () => {
  (apiFetch as any).mockResolvedValueOnce([
    { id: 1, nombre: 'Internet Excom', activa: true, tipo: 'internet', remitente: 'excom', asunto: 'factura', modo: 'enlace', parser: 'excom-internet', prioridad: 20 },
  ]);
  render(<MemoryRouter><AdminReglasCorreoPage /></MemoryRouter>);
  expect(await screen.findByText('Internet Excom')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /desactivar/i }));
  expect(apiFetch).toHaveBeenCalledWith('/admin/reglas-correo/1', expect.objectContaining({ method: 'PUT' }));
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/pages/AdminReglasCorreoPage.test.tsx`
Expected: FAIL porque la página no existe.

- [ ] **Step 3: Implementar**

Tabla con nombre, tipo, activa, remitente, asunto, modo, parser y última sincronización. Botón activar/desactivar; formulario de alta/edición con los campos de `reglas_correo`; validación en cliente (regex compilable, modo enlace con selector). Añadir a `ADMIN_NAV` y a `App.tsx` con `ProtectedRoute requiredRole={['directiva','admin']}`.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `npm test -- src/pages/AdminReglasCorreoPage.test.tsx && npm run build`
Expected: PASS y build correcto.

- [ ] **Step 5: Commit**

```bash
git add src/pages/AdminReglasCorreoPage.tsx src/pages/AdminReglasCorreoPage.test.tsx src/lib/nav.ts src/App.tsx
git commit -m "feat(web): administración de reglas de correo"
```

---

### Task 14: Seed e2e y documentación de la fase 1

**Files:**
- Create: `docker/init/05-seed-facturas-suministro.sql`
- Create: `e2e/specs/internet.spec.ts` (o ampliar el spec existente)
- Docs repo (`EdificioElite/docs`):
  - Create: `docs/sistemas/dashboard/facturas-suministros.md`
  - Modify: `docs/sistemas/dashboard/datos.md`, `esquema.md`, `despliegue.md`, `observabilidad.md`, `tareas.md`, `roadmap.md`, `docs/sistemas/dashboard/.nav.yml`, `docs/sistemas/n8n/email-factura-internet.md`

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: datos de demo y documentación de la fase 1.

- [ ] **Step 1: Escribir el seed**

Inserta dos facturas de Internet (`internet:2026-11`, `internet:2026-12`) con importes y `drive_file_id` nulos (el e2e no descarga), y una de electricidad de cada línea con `datos` mínimos. Usa `ON CONFLICT (clave) DO NOTHING`.

- [ ] **Step 2: Añadir el e2e**

Navega a `/internet`, comprueba que aparece la tabla y que el enlace de descarga existe. No descargues el PDF real.

- [ ] **Step 3: Ejecutar el e2e**

Run: `npm run e2e:up && npm run e2e:test && npm run e2e:down`
Expected: PASS.

- [ ] **Step 4: Crear las reglas de Grafana**

En la carpeta **Alertas** de Grafana:

- **Tarea facturas-email con error**:
  `increase(dashboard_tareas_ejecuciones_total{job="facturas-email",outcome="error",env="prod"}[3h]) > 0`.
- **Tarea facturas-email parada (>3 h)**:
  `(time() - max(dashboard_tareas_ultima_ejecucion_timestamp_seconds{job="facturas-email",env="prod"}) > 10800) and (max(dashboard_tareas_ultima_ejecucion_timestamp_seconds{job="facturas-email",env="prod"}) > 0)`,
  con `no_data_state: OK` porque la métrica es en memoria y se pierde al reiniciar.

- [ ] **Step 5: Escribir la documentación**

En `facturas-suministros.md`: arquitectura, cuatro tablas, reglas, carpetas, tarea, endpoints, variables y operación. Actualizar `datos.md` y `esquema.md` con las tablas; `despliegue.md` con las variables IMAP; `observabilidad.md` y `tareas.md` con la tarea y sus alertas; `roadmap.md` con el estado de R-13; la página de n8n de Internet con la convivencia; y añadir la página nueva a `.nav.yml`.

- [ ] **Step 6: Verificar la documentación**

En el repo `EdificioElite/docs`:

Run: `.venv/bin/zensical build --clean --strict && .venv/bin/python scripts/check_actas.py`
Expected: sin errores.

- [ ] **Step 7: Commit (dos repos)**

En el dashboard:

```bash
git add docker/init/05-seed-facturas-suministro.sql e2e/specs/internet.spec.ts
git commit -m "test(e2e): seed y página de facturas de Internet"
```

En `EdificioElite/docs`, rama nueva desde `main`:

```bash
git add docs/sistemas/dashboard/facturas-suministros.md docs/sistemas/dashboard/datos.md docs/sistemas/dashboard/esquema.md docs/sistemas/dashboard/despliegue.md docs/sistemas/dashboard/observabilidad.md docs/sistemas/dashboard/tareas.md docs/sistemas/dashboard/roadmap.md docs/sistemas/dashboard/.nav.yml docs/sistemas/n8n/email-factura-internet.md
git commit -m "docs(dashboard): facturas de suministros por email (R-13)"
```

---

## Fase 2 (R-14)

### Task 15: Parser de Iberdrola y esqueleto de Canal

**Files:**
- Create: `api/src/lib/facturas/parsers/iberdrola.ts`
- Create: `api/src/lib/facturas/parsers/canal.ts`
- Modify: `api/src/lib/facturas/parsers/index.ts`
- Test: `api/src/__tests__/facturasParsersElectricidad.test.ts`

**Interfaces:**
- Produces: `parseTextoIberdrola(texto, ctx)`, `iberdrolaElectricidad`, `canalAgua`, registro de ambos.

- [ ] **Step 1: Escribir el test que falla**

```ts
const texto = `
  Factura de electricidad
  Número de factura: FE-2026-10-123
  Número de contrato: 898418392
  Periodo de facturación: 01/10/2026 - 31/10/2026
  Días facturados: 31
  Consumo: 3.120 kWh
  Importe total: 412,35 €
`;

it('extrae los campos de Iberdrola', () => {
  expect(parseTextoIberdrola(texto, ctx)).toMatchObject({
    numeroFactura: 'FE-2026-10-123',
    referencia: '898418392',
    periodoInicio: '2026-10-01',
    periodoFin: '2026-10-31',
    importe: 412.35,
    consumo: 3120,
    unidadConsumo: 'kWh',
    confianza: 'alta',
  });
});

it('marca revisar si falta el importe', () => {
  expect(parseTextoIberdrola('Número de contrato: 898418392', ctx)).toMatchObject({ importe: null, confianza: 'baja' });
});

it('registra los parsers de eléctrica y agua', () => {
  expect(getParser('iberdrola-electricidad')?.nombre).toBe('iberdrola-electricidad');
  expect(getParser('canal-agua')?.nombre).toBe('canal-agua');
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturasParsersElectricidad.test.ts`
Expected: FAIL porque los parsers no existen.

- [ ] **Step 3: Implementar**

Reutilizar los helpers `isoDMY` y `numeroES` (extraerlos a `parsers/formato.ts` si se duplican). Expresiones:

```ts
const RE_NUM_FACTURA = /n[úu]mero\s+de\s+factura\s*:\s*([A-Z0-9-]+)/i;
const RE_CONTRATO = /(?:n[úu]mero\s+de\s+)?contrato\s*:\s*(\d+)/i;
const RE_PERIODO = /periodo(?:\s+de\s+facturaci[oó]n)?\s*:\s*(\d{2}\/\d{2}\/\d{4})\s*[-–]\s*(\d{2}\/\d{2}\/\d{4})/i;
const RE_CONSUMO = /consumo\s*:\s*([\d.]+)\s*kwh/i;
const RE_IMPORTE = /importe\s+total\s*:\s*([\d.]+,\d{2})\s*€/i;
```

`canal-agua` puede empezar como esqueleto que devuelve `confianza: 'baja'` y un `datos: { pendiente: 'formato sin validar' }`; la regla está inactiva, así que no se usa hasta tener una factura real.

**No replicar el +1 día de n8n**: el parser devuelve las fechas impresas. Si al comparar con una factura real se confirma el desfase, se añade `desplazamientoDias` al parser y un test específico.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `cd api && npm test -- src/__tests__/facturasParsersElectricidad.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturas/parsers/iberdrola.ts api/src/lib/facturas/parsers/canal.ts api/src/lib/facturas/parsers/index.ts api/src/lib/facturas/parsers/formato.ts api/src/__tests__/facturasParsersElectricidad.test.ts
git commit -m "feat(api): parser determinista de Iberdrola y esqueleto de Canal"
```

---

### Task 16: Web — bloque de facturas en Electricidad

**Files:**
- Modify: `src/pages/ElectricidadPage.tsx`
- Create: `src/components/FacturasElectricidadSection.tsx`
- Test: `src/pages/ElectricidadPage.test.tsx` (crear si no existe)

**Interfaces:**
- Consumes: `GET /api/facturas-suministros?tipo=electricidad`, `/resumen?tipo=electricidad`.
- Produces: bloque con tarjetas, tabla por línea y gráficas.

- [ ] **Step 1: Escribir el test que falla**

```tsx
it('muestra el bloque de facturas con las cuatro líneas', async () => {
  (apiFetch as any).mockImplementation((url: string) => {
    if (url.startsWith('/electricidad')) return Promise.resolve({ lineas: [] });
    if (url.startsWith('/facturas-suministros/resumen')) {
      return Promise.resolve([{ mes: '2026-10', linea: 'Aerotermia', importe: 412.35, consumo: 3120 }]);
    }
    return Promise.resolve([
      { id: '1', linea: 'Aerotermia', periodo_inicio: '2026-10-01', periodo_fin: '2026-10-31', importe: 412.35, consumo: 3120, unidad_consumo: 'kWh', tiene_pdf: true },
    ]);
  });
  render(<MemoryRouter><ElectricidadPage /></MemoryRouter>);
  expect(await screen.findByText('Facturas')).toBeInTheDocument();
  expect(await screen.findByText('Aerotermia')).toBeInTheDocument();
  expect(await screen.findByText(/412,35/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/pages/ElectricidadPage.test.tsx`
Expected: FAIL porque el bloque no existe.

- [ ] **Step 3: Implementar**

`FacturasElectricidadSection` recibe facturas y resumen, pinta tarjetas (total 12 meses, última factura, €/kWh), tabla por línea/periodo y dos gráficas (importe y kWh por línea). Se inserta debajo de las gráficas de Datadis sin cambiar su comportamiento. Si no hay facturas, muestra un estado vacío discreto. La comprobación kWh factura vs Datadis es opcional; si se implementa, un aviso cuando la diferencia supere el 5 %.

- [ ] **Step 4: Ejecutar y ver que pasa**

Run: `npm test -- src/pages/ElectricidadPage.test.tsx && npm run build`
Expected: PASS y build correcto.

- [ ] **Step 5: Commit**

```bash
git add src/pages/ElectricidadPage.tsx src/pages/ElectricidadPage.test.tsx src/components/FacturasElectricidadSection.tsx
git commit -m "feat(web): bloque de facturas eléctricas en Electricidad"
```

---

### Task 17: E2E y documentación de la fase 2

**Files:**
- Modify: `docker/init/05-seed-facturas-suministro.sql`
- Modify: `e2e/specs/electricidad.spec.ts` (o crear)
- Docs repo: `docs/sistemas/dashboard/facturas-suministros.md`, `roadmap.md`, `docs/sistemas/n8n/email-factura-electrica.md`

- [ ] **Step 1: Ampliar el seed**

Añade una factura por cada línea eléctrica con periodos, kWh e importes distintos, y `datos` con un desglose mínimo.

- [ ] **Step 2: Añadir el e2e**

En `/electricidad`, comprueba que el bloque Facturas muestra las cuatro líneas y que el enlace de descarga existe.

- [ ] **Step 3: Ejecutar**

Run: `npm run e2e:up && npm run e2e:test && npm run e2e:down`
Expected: PASS.

- [ ] **Step 4: Documentar**

Actualizar `facturas-suministros.md` con el parser de Iberdrola y la convivencia con `Email Factura Eléctrica`; `roadmap.md` con R-14 hecho y la nota de que no se escribe en `facturaelectrica`; y la página de n8n con el momento de retirada.

- [ ] **Step 5: Commit (dos repos)**

```bash
# dashboard
git add docker/init/05-seed-facturas-suministro.sql e2e/specs/electricidad.spec.ts
git commit -m "test(e2e): facturas eléctricas en la página de Electricidad"

# docs
git add docs/sistemas/dashboard/facturas-suministros.md docs/sistemas/dashboard/roadmap.md docs/sistemas/n8n/email-factura-electrica.md
git commit -m "docs(dashboard): extracción de la factura eléctrica (R-14)"
```

---

## Cierre

- [ ] Ejecutar `cd api && npm test` completo.
- [ ] Ejecutar `npm test` y `npm run build` en la raíz.
- [ ] Ejecutar `cd api && npm run build`.
- [ ] Revisar que `git diff main -- api/src/lib/googleDrive.ts` no rompe las juntas (los tests de `googleDrive.test.ts` lo cubren).
- [ ] Comprobar que `facturaelectrica` no aparece en ningún `INSERT`/`UPDATE` nuevo:

Run: `git grep -n "facturaelectrica" -- api/src api/migrations`

Expected: solo la lectura existente de `adminAerotermia.ts`, la migración `007_facturaelectrica.sql` y los seeds antiguos; ninguna escritura nueva.
