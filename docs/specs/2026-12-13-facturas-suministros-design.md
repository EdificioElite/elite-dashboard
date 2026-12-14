# Facturas de suministros por email (R-13/R-14) — Diseño

**Fecha:** 2026-12-13
**Estado:** Propuesto (pendiente de aprobación)
**Ámbito:** `elite-dashboard` (API + web) y `EdificioElite/docs`

## 1. Intención y por qué

La comunidad recibe por correo las facturas de sus suministros: cuatro líneas
eléctricas de Iberdrola, internet de Excom y, algún día, agua de Canal de Isabel
II. Hoy las archiva n8n en carpetas planas de Google Drive y solo registra en
base de datos la factura eléctrica de la línea de aerotermia. El resto no se
puede consultar desde el dashboard.

R-13 y R-14 trasladan esa ingesta al dashboard, pero **sin tocar n8n**: los
workflows actuales siguen funcionando como están. El sistema nuevo lee el mismo
buzón por IMAP, archiva los PDFs en su propia carpeta de Drive y guarda los
metadatos en una tabla nueva. Así se pueden publicar páginas de facturas y
consumos sin esperar a retirar n8n.

## 2. Objetivos

- Leer el correo de la comunidad por **IMAP** con una contraseña de aplicación,
  en modo solo lectura.
- Definir **reglas** por remitente y asunto, con dos modos de extracción:
  adjunto o enlace del cuerpo.
- Clasificar cada factura por tipo y línea (contrato/CUPS/suministro).
- Guardar el PDF en `Facturas suministros/`, una estructura propia del
  dashboard, y los metadatos en `facturas_suministro`.
- Extraer de forma determinista importe, periodo y consumo de los PDFs.
- Publicar el bloque de facturas en **Electricidad** y una página **Internet**.
- Dejar el motor preparado para **Agua**, oculta hasta que llegue el primer
  correo real.
- Registrar la tarea `facturas-email` en el planificador y verla en
  `/admin/estado`, con ejecución manual.
- No escribir en `facturaelectrica` ni cambiar ningún workflow de n8n.

## 3. No objetivos

- No se sustituye todavía `Email Factura Eléctrica`, `Email Factura Internet`
  ni `Facturación Aerotermia`.
- No se toca `facturaelectrica`, sus permisos ni el flag `facturada`.
- No se leen correos personales de vecinos: solo la cuenta de la comunidad y
  los mensajes que casan con una regla.
- No se guardan cuerpos de correo ni adjuntos que no sean PDFs de facturas.
- No se envían facturas a un LLM por defecto.
- No hay página de agua en la primera entrega.
- No se reorganizan las facturas históricas: eso es R-17.

## 4. Anti-objetivos

- Depender de que n8n suba el PDF antes de poder registrar la factura.
- Duplicar filas cada hora porque el mismo correo se procesa dos veces.
- Mezclar en la misma tabla la factura nueva y la de `facturaelectrica`.
- Inventar importes o fechas cuando el PDF no se entiende: mejor `revisar`.
- Guardar credenciales, cuerpos de correo o datos personales en logs.
- Publicar una página vacía de agua.

## 5. Restricciones

- **Correo:** Gmail con contraseña de aplicación. No hay Gmail API ni scopes de
  Gmail: la app OAuth solo tiene Drive y la verificación de Google ya está
  cerrada. Mismas credenciales que el SMTP (`SMTP_USER` / `SMTP_PASS`), o
  variables `IMAP_*` propias.
- **IMAP:** `imap.gmail.com:993` con TLS. La carpeta útil es la de
  special-use `\All` (All Mail), porque las facturas pueden estar etiquetadas y
  fuera de la bandeja de entrada. Su nombre depende del idioma del buzón
  (`[Gmail]/All Mail`, `[Gmail]/Todos`, `[Google Mail]/All Mail`...), así que
  con `IMAP_FOLDER=auto` se descubre con `LIST` y se cae a `INBOX` si el
  servidor no expone el flag.
- **Solo lectura:** nunca se marcan como leídas, se mueven ni se etiquetan.
- **Drive:** OAuth de usuario con refresh token, igual que las juntas. El
  refresh token actual sirve; no hace falta reconsentir.
- **Base de datos:** TimescaleDB compartida con n8n. Las tablas nuevas son del
  dashboard; `facturaelectrica` sigue siendo de n8n.
- **Runtime:** `dashboard_api` (prod) y `dashboard_api_dev` (dev); migraciones
  con `migrator`.
- **Node 24**, TypeScript CommonJS.
- **Privacidad:** las facturas llevan nombres, direcciones, CUPS e importes.
  El parseo es local; si algún día se usa Gemini, será opt-in y documentado.

## 6. Enfoques considerados

### A. Motor declarativo en base de datos + tabla única (elegido)

Reglas y líneas en tablas, una sola tabla de facturas con columnas comunes y
`datos JSONB` para lo específico. Una tubería, una UI y un motor. Añadir agua
mañana es una fila, no una migración.

### B. Reglas en fichero + una tabla por tipo

`config/reglas-facturas.ts` y `factura_electricidad`, `factura_internet`,
`factura_agua`. Más tipado y revisable por PR, pero cada cambio de formato o de
remitente exige despliegue, y la UI y el motor se duplican por tipo.
**Descartado.**

### C. Base común + tablas de detalle por tipo

`facturas_suministro` + `factura_electricidad_detalle`, etc. Lo mejor de ambos,
pero más joins y más migraciones para tres tipos con 6–8 campos. **Descartado
para la primera versión**; se puede añadir una tabla de detalle si un proveedor
necesita muchas columnas consultables.

### D. Gmail API

Descartado: exige verificación de Google y, para scopes de Gmail, evaluación
CASA. La contraseña de aplicación ya está y no requiere verificación.

### E. Subir los PDFs a las carpetas de n8n

Descartado: obliga a coordinarse con n8n (nombre, momento de subida) y puede
crear duplicados o carreras. El sistema nuevo usa su propia carpeta.

## 7. Arquitectura

### 7.1 Flujo

```text
cron facturas-email (cada hora, :05)
        │
        ▼
IMAP solo lectura ──► reglas (remitente + asunto)
        │
        ├── adjunto PDF ──┐
        └── enlace ───────┤
                          ▼
                    parser determinista
                          │
                          ▼
             Drive: Facturas suministros/…
                          │
                          ▼
              facturas_suministro (upsert)
                          │
                          ▼
        /electricidad (bloque facturas) + /internet
```

### 7.2 Transición con n8n

Los dos sistemas conviven sin compartir escrituras:

| | n8n | Dashboard |
|---|---|---|
| Correo | Etiquetas de Gmail | IMAP solo lectura |
| PDF eléctrica | `Linea Aerotermia`, `Linea Garaje`… | `Facturas suministros/Electricidad/…` |
| PDF internet | `Internet` | `Facturas suministros/Internet` |
| Base de datos | `facturaelectrica` | `facturas_suministro` |
| Facturación aerotermia | `Facturación Aerotermia` | No la toca |

Consecuencia: durante la transición cada factura nueva puede existir **dos
veces en Drive** (una copia de n8n y otra del dashboard). Es aceptable y
deliberado: R-17 moverá el histórico y limpiará los duplicados cuando n8n se
retire. La base de datos no se duplica en la misma tabla: son dos tablas
distintas con propósitos distintos.

## 8. Modelo de datos

Migración `api/migrations/015_facturas_suministro.sql`.

### 8.1 `lineas_suministro`

El mapa contrato/CUPS → línea y carpeta. Se siembra con las líneas actuales.

```sql
CREATE TABLE IF NOT EXISTS lineas_suministro (
  id            SERIAL PRIMARY KEY,
  tipo          VARCHAR(20) NOT NULL CHECK (tipo IN ('electricidad','internet','agua')),
  referencia    VARCHAR(80) NOT NULL DEFAULT '',   -- contrato, CUPS o suministro
  nombre        VARCHAR(80) NOT NULL,              -- Aerotermia, Garaje, Internet…
  carpeta_drive TEXT NOT NULL,                     -- ruta bajo Facturas suministros
  color         VARCHAR(7),
  activa        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tipo, referencia)
);
```

Semilla:

| tipo | referencia | nombre | carpeta_drive | color |
|---|---|---|---|---|
| electricidad | 898418392 | Aerotermia | Electricidad/Aerotermia | `#A6754B` |
| electricidad | 898417788 | Garaje | Electricidad/Garaje | `#5D7A4A` |
| electricidad | 898418252 | Alumbrado | Electricidad/Alumbrado | `#C9A87C` |
| electricidad | 898417983 | Socorro | Electricidad/Socorro | `#4A5F7A` |
| internet | | Internet | Internet | `#4A5F7A` |

Las líneas de agua **no se siembran** hasta conocer los contratos reales: la
regla de Canal queda inactiva y, cuando llegue el primer correo, se añaden sus
cinco líneas con la referencia de cada suministro.

### 8.2 `reglas_correo`

```sql
CREATE TABLE IF NOT EXISTS reglas_correo (
  id                    SERIAL PRIMARY KEY,
  nombre                VARCHAR(80) NOT NULL UNIQUE,
  activa                BOOLEAN NOT NULL DEFAULT TRUE,
  tipo                  VARCHAR(20) NOT NULL CHECK (tipo IN ('electricidad','internet','agua')),
  proveedor             VARCHAR(40) NOT NULL,
  remitente             TEXT,          -- regex case-insensitive sobre From
  asunto                TEXT,          -- regex case-insensitive sobre Subject
  carpeta_imap          TEXT,          -- NULL = carpeta por defecto
  modo                  VARCHAR(10) NOT NULL CHECK (modo IN ('adjunto','enlace')),
  adjunto_patron        TEXT,          -- regex sobre el nombre del PDF
  enlace_selector       TEXT,          -- selector CSS para modo enlace
  parser                VARCHAR(40) NOT NULL,
  prioridad             SMALLINT NOT NULL DEFAULT 100,
  ultima_sincronizacion TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

La regla **no** guarda la carpeta: la resuelve `lineas_suministro` a partir de
la `referencia` que extrae el parser.

### 8.3 `facturas_suministro`

```sql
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
```

`clave` es la clave natural para el *upsert*. Se compone, por orden:

1. `tipo:numero_factura` si el parser leyó el número.
2. `tipo:[referencia:]YYYY-MM` si no, usando el mes de `periodo_inicio`
   (o de `periodo_fin` si falta el inicio).

Ejemplos:

- `electricidad:FE-2026-10-123`
- `internet:2026-12`
- `agua:ACS:2026-11`

`email_message_id` **no** es único: un correo puede traer varias facturas. La
idempotencia del correo la lleva `emails_procesados`.

### 8.4 `emails_procesados`

```sql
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
```

Clave: `Message-ID` normalizado. Si falta, `imap:<uidValidity>:<uid>`. Un
correo con `error` se reintenta hasta 3 veces; después se salta y se avisa.

### 8.5 Permisos

Patrón de la migración 013, dentro de `DO $$` para que dev/e2e no rompan:

```sql
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    GRANT SELECT, INSERT, UPDATE ON public.facturas_suministro TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE ON public.reglas_correo TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE ON public.lineas_suministro TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE ON public.emails_procesados TO dashboard_api;
    GRANT USAGE, SELECT ON SEQUENCE public.reglas_correo_id_seq TO dashboard_api;
    GRANT USAGE, SELECT ON SEQUENCE public.lineas_suministro_id_seq TO dashboard_api;
  END IF;
  -- ídem dashboard_api_dev
END
$$;
```

### 8.6 Por qué `consumo` + `unidad_consumo`

La unidad no es un extra del proveedor: es parte de la medida. La UI necesita
pintar «320 kWh» o «12,4 m³» sin abrir `JSONB`, y las gráficas deben saber qué
están sumando. `JSONB` se reserva para lo que cambia por proveedor y no se
consulta de forma transversal.

### 8.7 Qué va en `datos`

| Tipo | `datos` |
|---|---|
| Electricidad | desglose (energía, potencia, peajes, cargos, impuesto eléctrico, IVA), potencia contratada, días facturados, lecturas |
| Internet | base imponible, IVA, velocidad, dirección del servicio |
| Agua | lectura anterior/actual, desglose (abastecimiento, saneamiento, canon) |

Nunca IBAN ni datos bancarios.

## 9. Reglas

### 9.1 Semántica

- Se evalúan por `prioridad ASC, id ASC`; gana la primera que casa.
- `remitente` y `asunto` son expresiones regulares case-insensitive sobre las
  cabeceras `From` y `Subject`. Si un campo es `NULL`, no filtra.
- `modo = 'adjunto'`: se cogen los PDFs adjuntos que casen con
  `adjunto_patron` (si es `NULL`, todos). Se procesan todos, no solo el primero.
- `modo = 'enlace'`: se busca el primer elemento que case con
  `enlace_selector` en el HTML, se resuelve la URL y se descarga.
- Si no casa ninguna regla, el correo se ignora y no se guarda.
- El parser extrae `referencia`; con `(tipo, referencia)` se resuelve la línea
  y su carpeta. Si no hay línea, la factura se guarda con `linea_id = NULL` y
  `estado = 'revisar'`.

### 9.2 Semilla

| nombre | tipo | remitente | asunto | modo | parser | activa |
|---|---|---|---|---|---|---|
| Iberdrola eléctrica | electricidad | `iberdrola` | `factura` | adjunto | `iberdrola-electricidad` | sí |
| Excom internet | internet | `excom` | `factura` | enlace o adjunto | `excom-internet` | sí |
| Canal agua | agua | `canal` | `Notificación factura electrónica` | adjunto | `canal-agua` | **no** |

Los patrones exactos se ajustan con correos reales antes de activar la regla.

### 9.3 Administración

- `GET/POST/PUT/DELETE /api/admin/reglas-correo` (directiva/admin).
- `GET/PUT /api/admin/lineas-suministro` para nombre, color y carpeta.
- Página `/admin/reglas-correo`: tabla, activar/desactivar y formulario.
- Auditoría: `regla.crear`, `regla.editar`, `regla.borrar`, `linea.editar`.

## 10. Cliente IMAP

### 10.1 Configuración

| Variable | Defecto | Uso |
|---|---|---|
| `IMAP_HOST` | `imap.gmail.com` | Servidor |
| `IMAP_PORT` | `993` | Puerto |
| `IMAP_SECURE` | `true` | TLS |
| `IMAP_USER` | `SMTP_USER` | Cuenta |
| `IMAP_PASS` | `SMTP_PASS` | Contraseña de aplicación |
| `IMAP_FOLDER` | `auto` | `auto` descubre la carpeta `\All` (cae a `INBOX`); una ruta explícita también vale |
| `FACTURAS_LOOKBACK_DAYS` | `90` | Primera pasada |
| `FACTURAS_MAX_PDF_MB` | `15` | Límite por PDF |

La contraseña de aplicación es la misma que ya usa el SMTP; no se crea otra
salvo que se quiera separar lectura y envío.

### 10.2 Búsqueda y lectura

Librerías: `imapflow` (cliente) y `mailparser` (MIME). Ambas CommonJS.

1. Abrir la carpeta en **solo lectura**.
2. Buscar con `SINCE` la fecha de `ultima_sincronizacion` menos 2 días (para
   cubrir zonas horarias y correos tardíos). Primera pasada: 90 días.
3. Descargar solo las cabeceras (`envelope`) y aplicar las reglas en código.
4. Para los que casan, descargar el mensaje completo y parsearlo.
5. Cerrar la conexión. Nunca se cambian flags.

No se usan búsquedas `FROM`/`SUBJECT` del servidor porque las reglas son
regex y el volumen es bajo; así el matching es el mismo en Gmail y en un futuro
IMAP distinto. Si el volumen crece, se puede empujar el filtro al servidor.

### 10.3 Extracción del PDF

- **Adjunto:** `mailparser` devuelve `attachments` con `filename`,
  `contentType` y `content`. Se aceptan `application/pdf` o `.pdf`; se aplica
  `adjunto_patron`; máximo 10 por correo y `FACTURAS_MAX_PDF_MB` cada uno.
- **Enlace:** se parsea el HTML con `cheerio`, se resuelve la URL (relativa o
  absoluta), se descarga con `fetch` (redirecciones, 30 s, mismo límite) y se
  comprueba la firma `%PDF`. Si devuelve HTML (login, error), se marca
  `revisar`.

## 11. Google Drive

### 11.1 Estructura

Raíz nueva bajo `GOOGLE_DRIVE_FOLDER_ID` (el mismo padre que `Juntas`):

```text
Facturas suministros/
  Electricidad/
    Aerotermia/
    Garaje/
    Alumbrado/
    Socorro/
  Internet/
  Agua/
    ACS/
    Baldeo/
    Incendios/
    Piscina/
    Riego/
```

`ensureFolderPath(['Facturas suministros','Electricidad','Aerotermia'])` busca
o crea cada tramo y cachea los IDs en memoria. No se crean carpetas vacías de
agua hasta que se activen sus líneas.

### 11.2 Nombres

- Mismo mes: `YYYY-MM.pdf`.
- Periodo de varios meses: `YYYY-MM-DD_YYYY-MM-DD.pdf`.
- Colisión: `YYYY-MM_<numero_factura>.pdf` (saneado).
- Se eliminan `/`, `\`, caracteres de control y se limita a 150 caracteres.

### 11.3 Subida y descarga

- `uploadFacturaPDF(buffer, nombre, carpetaId)` → `fileId`.
- `getPDFStream(fileId)` ya existe para las juntas y las facturas de vivienda.
- No se reutilizan los PDFs de n8n: la carpeta es propia y evita carreras.
- La descarga se hace siempre a través de la API autenticada, nunca con un
  enlace público de Drive.

## 12. Extractores

### 12.1 Interfaz

```ts
export interface ContextoFactura {
  regla: ReglaCorreo;
  linea: LineaSuministro | null;
  email: { messageId: string; fecha: Date; asunto: string; remitente: string };
  nombreArchivo: string;
}

export interface DatosFactura {
  numeroFactura: string | null;
  referencia: string | null;
  periodoInicio: string | null;   // YYYY-MM-DD
  periodoFin: string | null;
  fechaEmision: string | null;
  importe: number | null;
  consumo: number | null;
  unidadConsumo: 'kWh' | 'm3' | null;
  datos: Record<string, unknown>;
  confianza: 'alta' | 'media' | 'baja';
}

export interface ParserFactura {
  nombre: string;
  parse(pdf: Buffer, ctx: ContextoFactura): Promise<DatosFactura>;
}
```

Registro: `iberdrola-electricidad`, `excom-internet`, `canal-agua`.

### 12.2 Deterministas

- Texto con `pdf-parse` **v1.1.1** (PDF.js en JavaScript puro). La v2 arrastra
  `@napi-rs/canvas`, cuyo binario nativo tumbaba el proceso en el host (SIGILL).
- Normalización de espacios y saltos.
- Fechas `DD/MM/YYYY` → ISO; importes `1.234,56` → `1234.56`.
- Campos críticos: `importe`, `periodo_inicio`, `periodo_fin`, `numero_factura`.
  Si falta alguno, `confianza = 'baja'` y `estado = 'revisar'`.
- El PDF se guarda igualmente; revisar no es perder la factura.

**Riesgo conocido:** los formatos exactos de Iberdrola, Excom y Canal se
validan con facturas reales. Los regex se ajustan con fixtures; si un proveedor
cambia el PDF, la factura cae en `revisar` y salta el aviso, no se inventa.

**Fechas de Iberdrola:** n8n suma un día al inicio y al fin porque, según su
comentario, el texto de la factura es del día anterior. No se replica a ciegas:
el parser guarda las fechas impresas y el motor aplica un
`desplazamiento_dias` configurable por parser (0 por defecto, 1 para Iberdrola
si se confirma con facturas reales). Queda como comprobación en la primera
entrega.

### 12.3 Gemini (respaldo, opcional)

- Desactivado por defecto (`FACTURAS_PARSER_FALLBACK=none`).
- Si se activa (`gemini`) y hay `GEMINI_API_KEY` propia del dashboard, solo se
  envía el PDF como **último recurso**, después del parser determinista y del
  OCR local, cuando el resultado tiene confianza `baja` o le falta importe o
  periodo. Si Gemini devuelve datos se usan con confianza `media` (la factura
  queda en `revisar`).
- Modelo por defecto `gemini-flash-lite-latest`, timeout de 60 s; cualquier
  error devuelve `null` y se conserva el resultado del parser.
- No se usa la credencial de n8n.
- La ingesta de facturas se ejecuta en un **proceso hijo**, fuera de la API: el
  parser de PDF nunca se carga en el proceso de Express.
- La política de privacidad ya contempla el parseo local; si se activa Gemini,
  se actualiza con la base jurídica y el proveedor.

### 12.4 PDFs sin texto (OCR local)

Si `pdf-parse` devuelve poco texto (< 2500 caracteres) o no contiene etiquetas
de factura (`importe`, `total`, `periodo`, `factura`), se intenta OCR local de
la primera página con `pdftoppm` (200 dpi) y `tesseract -l spa`. La imagen de la
API incluye `poppler-utils`, `tesseract-ocr` y `tesseract-ocr-data-spa`. Si el
OCR falla o no hay texto, se conserva el de `pdf-parse`. Las facturas leídas por
OCR quedan con confianza `media` (en `revisar`) aunque tengan periodo e importe.

## 13. Pipeline y planificador

### 13.1 Tarea `facturas-email`

```ts
planificador.registrarTarea({
  nombre: 'facturas-email',
  expresion: '5 * * * *',   // cada hora al minuto 5
  handler: ejecutarFacturasEnHijo,   // proceso hijo: dist/scripts/facturasSync.js
});
```

La ingesta corre en un proceso hijo (`api/src/scripts/facturasSync.ts`) con
stdout/stderr heredados. La API nunca importa `ingesta` ni `pdf-parse`: un fallo
nativo del parser (segfault, SIGILL) o un cuelgue solo mata al hijo, y el padre
lo registra como error de la tarea. Timeout de 15 minutos con `SIGKILL`.

`registrarTareas` se refactoriza para que cada tarea tenga su propia guarda:
hoy un `return` temprano por Datadis impediría registrar la de correo.

Se registra si `SCHEDULER_ENABLED` y hay credenciales IMAP (o SMTP como
fallback). Por defecto está activa; `FACTURAS_EMAIL_ENABLED=false` la pausa.
Aparece en `/admin/estado` con su cron, última ejecución, duración, resultado y
botón **Ejecutar**.

### 13.2 Pasos

1. Cargar reglas activas y líneas.
2. Abrir IMAP en solo lectura.
3. Para cada regla, buscar desde su cursor y filtrar por remitente/asunto.
4. Saltar los `message_id` ya presentes en `emails_procesados`.
5. Extraer PDFs (adjunto o enlace).
6. Parsear cada PDF.
7. Resolver línea por `(tipo, referencia)`.
8. Subir a Drive y hacer *upsert* en `facturas_suministro` por `clave`.
9. Marcar el correo en `emails_procesados`.
10. Actualizar `ultima_sincronizacion` de la regla.
11. Cerrar y emitir métricas.

Un error en un correo no aborta la pasada: se registra, se incrementa
`intentos` y se sigue con el siguiente.

### 13.3 Idempotencia

- Correo: `emails_procesados.message_id`.
- Factura: `facturas_suministro.clave` + `ON CONFLICT (clave) DO UPDATE`.
- PDF: si la clave ya existe y tiene `drive_file_id`, no se vuelve a subir.
- Si el mismo PDF llega en dos correos distintos, la clave coincide y se
  actualiza la fila; no se duplica.

### 13.4 Errores y métricas

| Métrica | Etiquetas |
|---|---|
| `facturas_emails_total` | `resultado` (procesado/ignorado/error) |
| `facturas_ingestas_total` | `tipo` |
| `facturas_parser_errores_total` | `tipo`, `parser` |
| `facturas_pdfs_total` | `resultado` (subido/reutilizado/error) |

Además, las métricas de tareas del planificador (`tareas_*`) permiten la
alerta de fallo o de parada, como con `datadis-consumo`.

## 14. API

### 14.1 Lectura (cualquier usuario autenticado)

| Método | Ruta | Devuelve |
|---|---|---|
| GET | `/api/facturas-suministros?tipo=&linea=&desde=&hasta=&estado=` | Lista con línea, periodo, importe, consumo y `tiene_pdf` |
| GET | `/api/facturas-suministros/resumen?tipo=` | Totales por mes y línea para las gráficas |
| GET | `/api/facturas-suministros/:id` | Detalle con `datos` |
| GET | `/api/facturas-suministros/:id/descargar` | PDF desde Drive con `Content-Disposition` |

La descarga usa `authMiddleware`, cuenta en métricas y no expone la URL de
Drive. Si la factura no tiene PDF, `404`.

### 14.2 Administración (directiva/admin)

| Método | Ruta |
|---|---|
| GET/POST | `/api/admin/reglas-correo` |
| PUT/DELETE | `/api/admin/reglas-correo/:id` |
| GET/PUT | `/api/admin/lineas-suministro` y `/:id` |
| POST | `/api/admin/tareas/facturas-email/ejecutar` (ya existe el genérico) |

Validación: regex compilable, `tipo` y `modo` válidos, `parser` existente,
selector CSS no vacío en modo enlace. Auditoría en cada escritura.

## 15. Web

### 15.1 Electricidad

Se mantiene la página actual de Datadis y se añade un bloque **Facturas**:

- Tarjetas: total de los últimos 12 meses, última factura y €/kWh.
- Tabla por línea y periodo: kWh, importe, €/kWh y descarga.
- Gráficas: importe mensual por línea, kWh mensual y €/kWh.
- Comprobación opcional: kWh de la factura frente a la suma de Datadis del
  mismo periodo; si difieren más de un 5 %, se muestra un aviso discreto.

La página de aerotermia no cambia: sigue leyendo `facturaelectrica`.

### 15.2 Internet

Página nueva `/internet`:

- Tarjetas: última factura, total 12 meses, media mensual.
- Tabla: periodo, importe, descarga.
- Gráfica: importe mensual.
- Si el parser extrae velocidad o plan, una ficha pequeña.

### 15.3 Agua

Sin página en la primera entrega. La API ya soporta `tipo=agua`; la página se
añade cuando llegue el primer correo real y haya datos que enseñar.

### 15.4 Navegación

- `EDIFICIO_NAV`: añadir `{ label: 'Internet', path: '/internet' }`.
- `ADMIN_NAV`: añadir `{ label: 'Reglas de correo', path: '/admin/reglas-correo' }`.
- Rutas nuevas en `App.tsx` con `ProtectedRoute` y `AuthLayout`.

## 16. Seguridad y privacidad

- Credenciales IMAP en el entorno del stack de Portainer, nunca en el repo.
- IMAP en solo lectura; no se alteran etiquetas ni estados.
- No se guardan cuerpos de correo; solo `message_id`, remitente, asunto, fecha
  y resultado. Los PDFs van a Drive.
- Los logs no incluyen contenido de PDFs ni datos personales; solo IDs, regla,
  proveedor y resultado.
- La descarga exige sesión; no hay enlaces públicos de Drive.
- El parseo es local. Gemini es opt-in y con clave propia.
- Las fixtures de test se anonimizan: sin nombres, direcciones, NIF ni CUPS
  reales.

## 17. Operación

### 17.1 Migración y seed

1. `015_facturas_suministro.sql`: tablas, índices, permisos y semilla de líneas
   y reglas.
2. `migrator` la aplica al desplegar.
3. Revisar en `/admin/reglas-correo` que remitentes y asuntos son los reales.

### 17.2 Variables

Añadir a `api/src/config.ts` y a `docs/sistemas/dashboard/despliegue.md`:

- `IMAP_HOST`, `IMAP_PORT`, `IMAP_SECURE`, `IMAP_USER`, `IMAP_PASS`,
  `IMAP_FOLDER`
- `FACTURAS_LOOKBACK_DAYS`, `FACTURAS_MAX_PDF_MB`
- `FACTURAS_PARSER_FALLBACK`, `GEMINI_API_KEY` (opcional)

Sin `IMAP_USER`/`IMAP_PASS` (ni SMTP como fallback), la tarea no se registra.
En dev/e2e se usa un buzón mock o se desactiva.

### 17.3 Primera ejecución

1. Desplegar con las variables.
2. Lanzar `facturas-email` desde `/admin/estado` (no esperar a la hora).
3. Revisar logs, filas y PDFs en `Facturas suministros/`.
4. Corregir regex o selectores según los correos reales.
5. Dejar el cron activo.

### 17.4 Alertas

- Regla de Grafana: `facturas-email` en error o sin ejecutarse en 3 horas.
- Panel: facturas ingeridas por tipo y correos en `error`/`revisar`.
- Se documenta en `observabilidad.md` y se enlaza desde la página de facturas.

### 17.5 Rollback

- Desactivar la tarea (quitar credenciales IMAP o `SCHEDULER_ENABLED=false`).
- Las tablas nuevas se pueden dejar; no afectan a n8n.
- `facturaelectrica` y los workflows no se tocan en ningún momento.

## 18. Pruebas

- **Unitarias:** matching de reglas, parseo de fechas/importes, constructor de
  nombres, resolución de línea, deduplicación por `clave`.
- **Parsers:** fixtures por proveedor; un PDF válido, uno sin texto y uno con
  campos incompletos.
- **Integración:** `imapflow` y `googleapis` mockeados; correo de prueba →
  fila + subida; error de Drive → `error` sin abortar la pasada.
- **API:** listado, resumen, descarga, permisos y CRUD de reglas con supertest.
- **Web:** bloque de facturas de Electricidad, página Internet y formulario de
  reglas con Testing Library.
- **E2E:** seed de facturas y descarga desde la página.

## 19. Documentación

- Nueva `docs/sistemas/dashboard/facturas-suministros.md`: arquitectura, tablas,
  reglas, endpoints, tarea, carpetas y operación.
- Actualizar `datos.md` y `esquema.md` con las cuatro tablas.
- Actualizar `despliegue.md` (variables) y `observabilidad.md` (alertas).
- Actualizar `roadmap.md`: R-13/R-14 y su relación con R-17; el upsert en
  `facturaelectrica` de R-14 queda supersedido por esta decisión.
- Actualizar las páginas de `docs/sistemas/n8n/email-factura-*.md` con la
  convivencia y el momento de retirada.
- Diagrama de integración si se añade a `arquitectura.md`.

## 20. Relación con el roadmap

| Elemento | Qué aporta esta entrega |
|---|---|
| R-13 | Motor IMAP + reglas + Drive + tabla + Internet + bloque de facturas |
| R-14 | Parser determinista de la eléctrica y gráficas de facturas |
| R-17 | Reprocesar el histórico y limpiar duplicados cuando n8n se retire |
| R-08 | Facturación de aerotermia; podrá leer `facturas_suministro` en el futuro |

**Cambio respecto al texto actual de R-14:** ya no se hace *upsert* en
`facturaelectrica`. Se escribe solo en `facturas_suministro` para no tocar n8n.
La consolidación con `facturaelectrica` se decide en R-08.

## 21. Decisiones tomadas

1. Arquitectura **A**: reglas en base de datos y tabla única con `JSONB`.
2. El sistema nuevo es **aditivo**: no escribe en `facturaelectrica` ni cambia
   ningún workflow de n8n.
3. Los PDFs van a una **carpeta propia** (`Facturas suministros/`), no a las de
   n8n.
4. Tarea `facturas-email` **cada hora al minuto 5**.
5. **Electricidad** gana el bloque de facturas; **Internet** es página nueva;
   **Agua** queda oculta; **Aerotermia** no cambia.
6. Parser **determinista primero**; Gemini solo como respaldo opt-in.
7. La unidad de consumo es una **columna** (`unidad_consumo`), no `JSONB`.
8. R-17 queda creado para reprocesar el histórico.

## 22. Pendientes y trabajo futuro

- Validar los regex de Iberdrola, Excom y Canal con facturas reales.
- Confirmar el desplazamiento de +1 día de Iberdrola antes de replicarlo.
- Decidir si se activa Gemini como respaldo y con qué clave.
- Añadir la página de agua cuando llegue el primer correo.
- Unificar las líneas de Datadis (`LINEAS` en código) con `lineas_suministro`
  para tener una sola fuente de nombres y colores.
- Limpieza de `emails_procesados` antiguos (retención de 12 meses).
- R-17: mover el histórico y eliminar los duplicados de la transición.
