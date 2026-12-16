# Facturación de aerotermia en el dashboard (R-08) — Diseño

**Fecha:** 2026-12-16
**Estado:** Propuesto (pendiente de aprobación)
**Ámbito:** `elite-dashboard` (API + web) y `EdificioElite/docs`

## 1. Intención

El workflow `Facturacion Aerotermia` de n8n es el que emite y envía los recibos
mensuales de aerotermia. R-08 lo sustituye por un motor en la API del
dashboard, con sus propias tablas y su propia emisión de PDFs, Excel y correos,
dejando n8n intacto durante la convivencia.

No hay migración de datos desde `facturas`: las tablas nuevas se llenan
**generando desde cero todo el histórico** con los datos que ya están en
`facturas_suministro`, `contadores` y `vecinos`. `facturas` y
`facturaelectrica` se leen solo para validar el resultado antes del corte.

Los parámetros de negocio dejan de estar escritos en código y pasan a una tabla
de configuración editable por administradores desde el dashboard. El proceso
(estado de periodos, errores, última ejecución y configuración) debe ser
visible para directiva/admin. El envío de correos queda implementado pero
**desactivado por defecto**.

## 2. Objetivos

- Calcular el reparto de cada factura eléctrica de Aerotermia a partir de
  `facturas_suministro`, `contadores` y `vecinos`.
- Mantener las mismas reglas de cálculo y de redondeo que n8n para que los
  recibos históricos sean comparables y reproducibles.
- Leer las lecturas de los contadores existentes sin copiarlas ni modificarlas.
- Guardar el resultado en tablas nuevas propiedad del dashboard, sin tocar
  `facturas`, `facturaelectrica` ni el esquema de n8n.
- Generar el PDF del recibo y el Excel resumen con la misma información que el
  recibo actual; la plantilla vive versionada en git.
- Exponer una configuración de facturación editable por admin, con valores
  numéricos validados y auditados.
- Mostrar en el dashboard el estado de generación de recibos, incidencias y
  configuración (directiva/admin).
- Implementar el envío de correos a vecino y administrador, con interruptor
  desactivado por defecto y sin envíos cuando esté apagado.
- Permitir generar todo el histórico y validarlo contra `facturas` antes de
  cambiar la fuente de lectura de la API y de retirar n8n.
- Dejar documentación equivalente a la página de n8n en `workspace/docs`,
  dentro de `sistemas/dashboard/`.

## 3. No objetivos

- Copiar o migrar filas de `facturas` a las tablas nuevas.
- Escribir en `facturas` o `facturaelectrica` desde el dashboard.
- Modificar el workflow `Facturacion Aerotermia` de n8n durante la convivencia.
- Recalcular automáticamente recibos ya emitidos cuando cambia la configuración.
- Sustituir otras ingestas o workflows de n8n.
- Añadir integración con Gmail API, Google Docs API ni scopes nuevos de Google.
- Gestionar facturas de suministros que no sean la línea eléctrica de
  Aerotermia.

## 4. Antiobjetivos

- Dos escritores sobre la misma tabla o sobre el mismo recibo.
- Números de negocio escondidos en código (porcentajes, precios, factores,
  desplazamiento de fechas, línea facturable).
- Duplicar recibos, PDFs o correos al reintentar una generación.
- Cambiar la configuración y alterar recibos ya emitidos.
- Enviar correos mientras el interruptor está apagado.
- Sustituir la lectura de `facturas` antes de haber validado el histórico.
- Perder recibos históricos o dejar enlaces de descarga sin PDF.

## 5. Restricciones

- Node 24, TypeScript CommonJS, Express 5, Vitest.
- Base PostgreSQL/TimescaleDB compartida con n8n; los roles de runtime son
  `dashboard_api` (prod) y `dashboard_api_dev` (dev); las migraciones las aplica
  el init-container con `migrator`/`migrator_dev`.
- `contadores`, `facturas`, `facturaelectrica` y `consumos` son de n8n: no se
  modifica su esquema. `contadores` se lee; `facturas` y `facturaelectrica` se
  leen solo para validar y para la lectura legacy durante la convivencia.
- `facturas_suministro`, `lineas_suministro` y `vecinos` son propiedad del
  dashboard y ya están disponibles.
- El repo del dashboard es público: sin datos personales, credenciales ni
  correos concretos en código, tests o documentación del repo.
- SMTP y Drive ya existen en la API (`nodemailer` y OAuth con refresh token de
  Drive). No se añaden scopes de Google.
- La imagen actual de la API es Alpine + Node; el renderizado de PDF debe ser
  JavaScript puro, sin binarios nativos nuevos.
- Zona horaria de negocio: `Europe/Madrid`; los contadores guardan `created` en
  UTC (`timestamptz`).

## 6. Enfoques considerados

### A. Tablas nuevas + generación histórica (elegido)

Tablas propias del dashboard para configuración, periodos y recibos. El motor
lee las fuentes existentes y genera todos los periodos; las tablas nuevas no
se atan a las 45 columnas de `facturas`. La API lee de las tablas nuevas tras
el corte. `facturas` se usa solo como referencia de validación.

Ventajas: sin migración ni doble escritura, esquema limpio, histórico
reproducible, corte reversible manteniendo n8n intacto.

### B. Escribir en `facturas` además de las tablas nuevas

Descartado: dos escritores sobre una tabla de n8n, 45 columnas heredadas y
riesgo de carreras con el workflow activo.

### C. Copiar `facturas` a las tablas nuevas (migración)

Descartado por decisión explícita: el histórico se genera de nuevo desde las
fuentes y la tabla antigua solo sirve para contrastar.

### D. PDF con Google Docs (`FacturaTemplate`)

Usar la plantilla actual de Google Docs mediante Docs API y exportar a PDF.
Daría el PDF más parecido al actual, pero ata la emisión a Google, dificulta
los tests y mezcla la plantilla con un recurso externo. Descartado.

### E. Plantilla PDF versionada en git (elegido)

Reproducir en código la plantilla del recibo actual (secciones, textos, tabla
de conceptos, lecturas y explicación) usando una librería JS de PDF (`pdfkit`)
y guardar la plantilla en el repo. Permite tests de regresión, revisión por PR
y emisión local sin Google Docs API. El resultado debe contener la misma
información y estructura que el recibo actual.

### F. Excel con `exceljs`

El resumen se genera en la API con `exceljs`. Las dos primeras columnas son
`piso` y total a cobrar; el resto se alinea con el esquema nuevo. Descartado
Google Sheets para no añadir dependencia externa.

## 7. Arquitectura

```text
facturas_suministro ──┐
contadores (solo leer) ├──► motor facturación ──► facturacion_periodos
vecinos (solo leer) ───┘         │                 facturacion_recibos
facturacion_config ──────────────┘                 │
                                                   ├──► PDFs + Excel en Drive
                                                   └──► correos (si activo
                                                        en configuración)

tarea facturacion-aerotermia (planificador API)
script facturacion:validar (solo lectura; compara con facturas)
```

Flujo de una pasada:

1. Cargar la configuración vigente (`facturacion_config`).
2. Buscar facturas de `facturas_suministro` que cumplan:
   `tipo = 'electricidad'`, `linea_id = config.linea_suministro_id`,
   `clase_factura = 'consumo'`, `estado = 'procesada'`, con `importe`,
   `periodo_inicio`, `periodo_fin` y `numero_factura` no nulos, que aún no
   tengan un periodo `emitido` en `facturacion_periodos`.
3. Para cada factura pendiente:
   - calcular el periodo y los recibos por piso;
   - persistir periodo y recibos en una transacción (idempotente por
     `factura_suministro_id`);
   - generar/recuperar PDFs y Excel en Drive;
   - marcar `emitido`, o `error` con el último error si falla;
   - si la configuración tiene el envío activo, enviar correos y registrar su
     resultado por recibo.
4. Registrar logs y métricas de la pasada.

La tarea es idempotente y reanudable: un recibo con PDF ya subido no se vuelve
a subir; un periodo `calculado` o `error` reutiliza lo existente y continúa.
Nunca se recalcula un periodo en estado `emitido`.

## 8. Modelo de datos

Migración nueva (`021_facturacion_aerotermia.sql`). No toca tablas existentes.
Todas las tablas y secuencias son propiedad del dashboard (`dashboard_api` /
`dashboard_api_dev`), con permisos `SELECT/INSERT/UPDATE/DELETE` (según
corresponda) en la migración.

### 8.1 `facturacion_config`

Fila única (`id = 1`) con los parámetros de negocio. Ningún valor queda
hardcodeado en el motor: se leen de aquí en cada cálculo.

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `smallint` PK | `CHECK (id = 1)` |
| `linea_suministro_id` | `integer` NOT NULL FK `lineas_suministro(id)` | Línea eléctrica que se factura (Aerotermia) |
| `porcentaje_fijo` | `numeric(7,4)` NOT NULL | Ratio 0–1; p. ej. 0.3000 |
| `porcentaje_variable` | `numeric(7,4)` NOT NULL | Ratio 0–1; p. ej. 0.7000; suma con fijo = 1 |
| `kwh_m3_acs` | `numeric(10,3)` NOT NULL | kWh por m³ de ACS; p. ej. 46.500 |
| `importe_m3_acs` | `numeric(10,2)` NOT NULL | € por m³ de ACS; p. ej. 2.00 |
| `desplazamiento_dias_periodo` | `smallint` NOT NULL | Días sumados a las fechas impresas para obtener el periodo de consumo; p. ej. 1 |
| `envio_email_activo` | `boolean` NOT NULL DEFAULT `false` | Interruptor de envío de correos |
| `updated_at` | `timestamptz` NOT NULL DEFAULT NOW() | Última edición |
| `updated_by` | `integer` FK `usuarios(id)` ON DELETE SET NULL | Autor de la última edición |

Validaciones de base y de API: porcentajes entre 0 y 1 y suma 1 (tolerancia
decimal), `kwh_m3_acs > 0`, `importe_m3_acs >= 0`,
`desplazamiento_dias_periodo` entero entre 0 y 31, línea existente y de tipo
`electricidad`.

Semilla de la migración `021`: inserta la única fila con los valores vigentes
en el workflow de n8n (`0.3000`, `0.7000`, `46.500`, `2.00`, desplazamiento
`1`, envío `false`) y enlaza la línea localizada en `lineas_suministro` por
`tipo = 'electricidad' AND referencia = '898418392'` (fila que ya crea la
semilla de la migración `015`). Son datos de semilla, no constantes de código;
si la migración no encuentra exactamente una línea, falla y no deja la
configuración a medias. A partir de ahí todos los valores se leen de la tabla
y solo se modifican por la API/UI de administración.

### 8.2 `facturacion_periodos`

Una fila por factura de suministro facturable. Snapshot de parámetros y totales
del periodo.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK DEFAULT `gen_random_uuid()` | |
| `factura_suministro_id` | `uuid` NOT NULL UNIQUE FK `facturas_suministro(id)` | Clave de idempotencia |
| `numero_factura_electrica` | `varchar(80)` NOT NULL | Copia de `facturas_suministro.numero_factura` |
| `periodo_impreso_inicio`, `periodo_impreso_fin` | `date` NOT NULL | Fechas tal cual del PDF/origen |
| `fecha_inicio`, `fecha_fin` | `date` NOT NULL | Periodo de consumo calculado (impresas + desplazamiento) |
| `importe_factura_electrica` | `numeric(12,2)` NOT NULL | Snapshot |
| `importe_total_fijo`, `importe_total_variable` | `numeric(12,2)` NOT NULL | Totales del reparto |
| `kwh_total_calor`, `kwh_total_frio`, `kwh_total_acs`, `kwh_total_viviendas` | `numeric(14,3)` NOT NULL | Totales |
| `m3_total_acs` | `numeric(14,3)` NOT NULL | |
| `importe_kwh` | `numeric(12,6)` NOT NULL | Precio del kWh del periodo |
| `parametros` | `jsonb` NOT NULL | Snapshot de `facturacion_config` usado en el cálculo |
| `estado` | `varchar(12)` NOT NULL | `calculado`, `emitido`, `error` |
| `error_ultimo` | `text` | Último error de emisión, si lo hay |
| `admin_email_estado` | `varchar(16)` NOT NULL DEFAULT `'no_aplica'` | `no_aplica`, `omitido`, `pendiente`, `enviado`, `error` |
| `admin_email_enviado_at` | `timestamptz` | |
| `admin_email_error` | `text` | |
| `drive_folder_id` | `varchar(120)` | Carpeta del periodo en Drive |
| `drive_excel_file_id` | `varchar(120)` | Excel resumen en Drive |
| `calculado_en`, `emitido_en`, `updated_at` | `timestamptz` | |
| `created_at` | `timestamptz` NOT NULL DEFAULT NOW() | |

Índices: `(estado)`, `(fecha_inicio DESC)`, `(factura_suministro_id)` ya
cubierto por el UNIQUE.

### 8.3 `facturacion_recibos`

Una fila por piso y periodo. Contiene el detalle auditable y lo necesario para
la API y el envío.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK DEFAULT `gen_random_uuid()` | |
| `periodo_id` | `uuid` NOT NULL FK `facturacion_periodos(id)` ON DELETE CASCADE | |
| `id_factura` | `varchar(120)` NOT NULL UNIQUE | `<numero_factura>-<piso>`, compatible con la API actual |
| `piso` | `varchar(50)` NOT NULL | Snapshot de `vecinos.piso` (o vacío si contador sin vecino) |
| `nombre` | `varchar(255)` | Snapshot |
| `email` | `varchar(255)` | Snapshot |
| `enviar_email` | `boolean` NOT NULL DEFAULT FALSE | Snapshot de preferencia |
| `coeficiente_vivienda` | `numeric(10,6)` NOT NULL | Snapshot |
| `porcentaje_coeficiente_vivienda` | `numeric(8,2)` NOT NULL | |
| `device_identifications` | `jsonb` NOT NULL DEFAULT `'[]'` | Contadores usados (normalmente uno) |
| `device_position_ini`, `device_position_fin` | `varchar(255)` | Posición en lecturas inicial/final |
| `lectura_inicio`, `lectura_fin` | `timestamptz` NOT NULL | Marcas reales usadas |
| `kwh_calor_inicial`, `kwh_calor_final`, `kwh_frio_inicial`, `kwh_frio_final` | `numeric(14,3)` | |
| `m3_acs_inicial`, `m3_acs_final` | `numeric(14,3)` | |
| `kwh_calor`, `kwh_frio`, `m3_acs`, `kwh_acs` | `numeric(14,3)` | Consumos del periodo |
| `importe_fijo` | `numeric(12,2)` | |
| `importe_variable_calor`, `importe_variable_frio`, `importe_variable_acs` | `numeric(12,2)` | |
| `importe_acs` | `numeric(12,2)` | Agua caliente |
| `importe_total` | `numeric(12,2)` | Total a cobrar |
| `drive_file_id` | `varchar(120)` | PDF en Drive |
| `nombre_archivo` | `varchar(200)` | |
| `email_estado` | `varchar(16)` NOT NULL DEFAULT `'no_aplica'` | `no_aplica`, `omitido`, `pendiente`, `enviado`, `error` |
| `email_enviado_at` | `timestamptz` | |
| `email_error` | `text` | |
| `created_at`, `updated_at` | `timestamptz` | |

Restricción única `(periodo_id, piso)`. Índice `(piso, fecha)` resuelto por
JOIN con periodos; índices por `periodo_id` y `email_estado` parcial.

`email_estado`:

- `no_aplica`: el recibo no aplica a envío (sin email o `enviar_email = false`).
- `omitido`: había destinatario pero el envío global estaba desactivado al
  emitir el periodo.
- `pendiente`: pendiente de envío con el envío activo.
- `enviado` / `error`: resultado del intento.

Un periodo generado con el envío desactivado queda con los destinatarios en
`omitido`; activar después el interruptor **no** reenvía automáticamente el
histórico ya emitido. Solo se envían periodos nuevos o reemitidos
explícitamente.

El correo resumen al administrador es **uno por periodo**, con el Excel adjunto;
su estado vive en `facturacion_periodos.admin_email_*` (mismas transiciones que
el correo de recibo). Un fallo del resumen no invalida los PDFs ni los recibos
de vecinos: el periodo sigue `emitido`, guarda `admin_email_estado = 'error'` y
se reintenta en pasadas posteriores del planificador si el envío sigue activo.
Si ya consta `enviado`, no se repite.

### 8.4 Sin cambios en tablas existentes

No se modifica `facturas_suministro`, `facturas`, `facturaelectrica`,
`contadores`, `vecinos` ni `lineas_suministro`. No hay migración de filas
desde `facturas`.

## 9. Cálculo

El módulo `api/src/lib/facturacion/` separa cálculo puro, acceso a datos,
generación de ficheros y envío, para poder probarlo sin Drive ni SMTP.

### 9.1 Periodo

- Se toman `periodo_inicio` y `periodo_fin` de `facturas_suministro` (fechas
  impresas) y se aplica `desplazamiento_dias_periodo`:
  `fecha_inicio = periodo_inicio + n días`, `fecha_fin = periodo_fin + n días`.
- Ventana de lecturas: intervalo `[fecha_inicio 00:00, fecha_fin 00:00]`
  convertido explícitamente a `timestamptz` con `AT TIME ZONE 'Europe/Madrid'`
  en SQL. No se usa la medianoche UTC ni la zona del proceso.
- Lectura inicial por contador: primera lectura con `created >= inicio`.
- Lectura final por contador: última lectura con `created <= fin`.
- La marca real usada (`lectura_inicio`, `lectura_fin`) se guarda en cada
  recibo. Si no hay muestras a las 00:00 exactas, la consulta coge la primera
  posterior y la última anterior disponibles; no se fija un corte artificial a
  las 23:55.
- Las pruebas cubren meses con cambio de hora (marzo y octubre) y la
  equivalencia con las fechas guardadas por n8n.

### 9.2 Lecturas y consumos

- Se consultan todos los `device_identification` con lecturas en la ventana,
  igual que n8n; se cruzan con `vecinos` por
  `vecinos.piso = contadores.device_position`, que es la relación que usa la
  facturación de n8n. `device_identification` identifica el contador físico y
  es la clave para obtener su primera y última lectura.
- Si un mismo `device_position`/piso tiene lecturas de más de un
  `device_identification` en el periodo (cambio de contador), se calcula el
  delta de cada contador por separado y se suman los consumos en un único
  recibo del piso; `device_identifications` guarda la lista. `lectura_inicio`
  y `lectura_fin` son la mínima y la máxima de los contadores implicados.
- Si aparece una lectura cuyo `device_position` no corresponde a ningún
  `vecinos.piso`, el periodo pasa a `estado = 'error'` con motivo explícito y
  no se emite parcialmente: se incluye en el aviso y se corrige en
  `vecinos`/contadores antes de reintentar.
- Calor/frío inicial y final: `ROUND(energía_wh / 1000.0)` a kWh enteros, como
  en n8n; ACS en m³ redondeado a 3 decimales.
- Consumos: `kwh_calor = final - inicial`, `kwh_frio = final - inicial`,
  `m3_acs = final - inicial`, `kwh_acs = round(m3_acs * kwh_m3_acs, 0)`.

### 9.3 Reparto

Las reglas y el orden de redondeo replican el workflow actual para que los
importes coincidan con los recibos históricos:

```text
importe_total_fijo      = amount * porcentaje_fijo
importe_total_variable  = amount * porcentaje_variable

kwh_total_calor/frio/acs = sumas de todos los contadores
kwh_total_viviendas      = calor + frio + acs
importe_kwh              = importe_total_variable / kwh_total_viviendas
                           (0 si kwh_total_viviendas = 0, a 6 decimales)

por vivienda:
coeficiente_vivienda    = round(coeficiente, 4)
porcentaje_coeficiente  = round(coeficiente_vivienda * 100, 2)
importe_fijo            = roundUp(coeficiente_vivienda * roundUp(importe_total_fijo, 2), 2)
importe_variable_calor  = roundUp(kwh_calor * importe_kwh, 2)
importe_variable_frio   = roundUp(kwh_frio * importe_kwh, 2)
importe_variable_acs    = roundUp(kwh_acs * importe_kwh, 2)
importe_acs             = roundUp(m3_acs * importe_m3_acs, 2)
importe_total           = roundUp(fijo + variable_calor + variable_frio
                                   + variable_acs + importe_acs, 2)
```

`roundUp` es el redondeo hacia arriba con los mismos decimales que n8n; los
valores de entrada salen de la configuración y del snapshot del periodo. Los
valores numéricos se formatean en la API solo para presentación.

### 9.4 Configuración y snapshots

- El cálculo lee `facturacion_config` **solo al crear un periodo**. Una vez
  existe la fila en `facturacion_periodos`, los parámetros y resultados quedan
  congelados en `parametros` y en los recibos.
- Los reintentos de un periodo `calculado` o `error` reutilizan siempre el
  snapshot guardado, nunca la configuración vigente. Los PDFs ya subidos con
  nombre determinista encajan así con los importes calculados; no se
  recalcula un periodo existente por cambiar la configuración.
- Los cambios de configuración solo afectan a los periodos que aún no tienen
  fila. Para recalcular un periodo ya creado haría falta una acción explícita
  de regeneración (fuera de alcance; los `emitido` son inmutables).
- La UI y la API de configuración son la única vía de edición; cada cambio se
  registra en `auditoria` con `before`/`after`.

## 10. Generación histórica y corte

### 10.1 Sin migración

- La migración `021` solo crea tablas, índices, permisos y semilla de
  configuración.
- El script `api/src/scripts/facturacionValidar.ts` (o npm script
  `facturacion:validar`) es de **solo lectura**:
  - recalcula todos los periodos elegibles de Aerotermia con los datos actuales
    de `facturas_suministro`, `contadores`, `vecinos` y la configuración;
  - compara con `facturas` por `id_factura` (`<id_factura_electrica>-<piso>`):
    importes, kWh, m³, coeficiente, fechas y presencia/ausencia de recibos;
  - imprime un resumen y las diferencias, sin escribir en la base ni en Drive;
  - sirve para decidir si las diferencias son aceptables (por ejemplo, cambios
    de coeficientes o correcciones de redondeo) antes de generar.
- Correlación de facturas: la clave esperada es
  `facturas_suministro.numero_factura = facturaelectrica.id` (ambos son el
  número de factura de Iberdrola) y la del recibo
  `<numero_factura>-<piso>`, con el mismo formato que usaba n8n. El validador
  comprueba la correspondencia uno a uno; una factura histórica sin fila de
  suministro, números que no casen o discrepancias de importe/fechas se
  reportan como **bloqueantes** antes del corte, sin emparejar a ciegas por
  fechas. `facturacion_periodos.numero_factura_electrica` guarda el snapshot
  para auditoría.
- El script de generación histórica (`facturacion:generar`) o la ejecución
  manual de la tarea crea los periodos/recibos y sube PDFs/Excel con la
  configuración vigente. No copia `drive_file_id` de `facturas`.

### 10.2 Convivencia con n8n

- Mientras n8n siga activo, la API puede mantener la lectura legacy de
  `facturas` con `FACTURACION_FUENTE_RECIBOS=legacy` (valor por defecto hasta
  el corte) y los endpoints nuevos de administración pueden consultar las
  tablas nuevas para validar el histórico sin afectar a los vecinos.
- La tarea `facturacion-aerotermia` se registra en el planificador y aparece en
  `/admin/estado`; puede ejecutarse manualmente. No envía correos mientras
  `envio_email_activo = false`.
- n8n sigue siendo el único que escribe `facturas` y `facturaelectrica` y el
  que envía los correos a vecinos durante la convivencia.

### 10.3 Corte

1. Validar el histórico con el script de solo lectura y revisar diferencias.
2. Desplegar la versión con las tablas, el motor, la tarea y la página de
   administración (lectura legacy activa).
3. Ejecutar la generación histórica completa con correos desactivados y
   revisar PDFs, Excel, recibos y estados en el dashboard.
4. Pausar el workflow `Facturacion Aerotermia` y su monitor de Uptime Kuma.
5. Ejecutar una última pasada de la tarea para incorporar facturas nuevas;
   cambiar `FACTURACION_FUENTE_RECIBOS=nueva` y desplegar/reiniciar la API.
6. Comprobar `GET /api/facturas` de un piso, la descarga de PDF y Home
   Assistant. Cuando se decida, activar `envio_email_activo` desde
   `/admin/facturacion`.

### 10.4 Rollback

- Antes de activar el envío de correos, volver a `FACTURACION_FUENTE_RECIBOS=legacy`
  y reactivar el workflow/monitor de n8n no pierde datos: n8n sigue teniendo
  `facturaelectrica` y `facturas` intactas. Los recibos generados en las
  tablas nuevas pueden conservarse o limpiarse manualmente.
- Si ya se hubieran enviado correos, no se reenvía nada al volver a n8n porque
  su estado (`facturada`) y las tablas nuevas son independientes; se revisará
  antes de reactivar.

## 11. PDF, Excel y Drive

### 11.1 PDF

- Generación local con `pdfkit` y plantilla versionada en
  `api/src/lib/facturacion/` (sin Google Docs API).
- Referencias de paridad disponibles en el entorno de desarrollo (no se
  commitear): el recibo de ejemplo local `docs/Factura - 6D.pdf` (gitignored,
  con datos personales) y el export `Facturacion Aerotermia.json` de
  `~/workspace/n8n/workflows` (marcadores, textos, asunto y cuerpos de correo).
  La plantilla local reproduce las mismas secciones, textos, orden, tabla de
  conceptos y explicación que el recibo actual; los tests usan fixtures
  sintéticos/anonimizados.
- Contenido espejo del recibo actual: cabecera, número de recibo, fechas de
  emisión/inicio/fin, datos del titular y piso, coeficiente, contador, tabla de
  conceptos (término fijo, término variable con calor/frío/ACS, agua caliente),
  total y página de explicación con importes generales y lecturas iniciales y
  finales.
- La plantilla se prueba con datos de ejemplo anonimizados y un test de
  regresión que comprueba texto, secciones y totales; no se incluyen datos
  personales reales en fixtures.
- Nombre de archivo y carpeta de Drive son deterministas por periodo y piso
  (sin timestamp de ejecución) para poder reanudar sin duplicar.

### 11.2 Excel

- Generado con `exceljs`, hoja `Resumen`.
- Orden de columnas: **primera `piso`**, **segunda total a cobrar**
  (`importe_total`); después los campos del esquema nuevo (coeficiente,
  consumos calor/frío/ACS, m³, importes fijo/variable/agua, nombre, email,
  etc.). Las columnas adicionales pueden cambiar si evoluciona el esquema sin
  romper las dos primeras.

### 11.3 Drive

- Raíz propia del dashboard bajo `GOOGLE_DRIVE_FOLDER_ID`, por ejemplo
  `Facturacion aerotermia/<numero_factura>/`, separada de las carpetas de n8n.
- Se reutiliza la API OAuth de Drive existente (`googleDrive.ts`); no se tocan
  los PDFs ni carpetas de n8n.
- Antes de subir se comprueba si existe un archivo con el mismo nombre en la
  carpeta; si existe se reutiliza su `file_id`. Los IDs se guardan en periodo y
  recibo.

## 12. Correos

- Se implementa el envío de recibo al vecino (si `email` y `enviar_email`) con
  el PDF adjunto, y el envío al administrador con el Excel resumen adjunto,
  con los mismos asuntos y cuerpos HTML que el export del workflow de n8n.
  Los destinatarios administrativos no se escriben en código: se configuran
  por variables de entorno (por ejemplo `FACTURACION_ADMIN_EMAIL` y
  `FACTURACION_ADMIN_CC`), con fallback a `ADMIN_EMAIL`/`SMTP_USER` según
  corresponda; se documentan en `despliegue.md`.
- El envío se controla con `envio_email_activo` de `facturacion_config`,
  inicialmente `false`. Con `false` no se llama a SMTP en ningún caso; los
  recibos con destinatario quedan en `email_estado = 'omitido'`.
- Cuando está activo, el envío es por recibo (y un resumen por periodo al
  administrador) y registra `enviado`/`error` con fecha y error; un fallo en un
  destinatario no revierte los PDFs ni los demás recibos. No se reenvía un
  recibo o resumen ya `enviado`; los `error` se reintentan en la siguiente
  pasada mientras el envío siga activo.
- No se incluyen direcciones reales en el repositorio ni en documentación
  pública.

## 13. Planificador

- Nueva tarea `facturacion-aerotermia` en `registrarTareas` (expresión cron
  diaria por defecto, documentada en `tareas.md`; se puede lanzar manualmente
  desde `/admin/estado`).
- Tiene su propia guarda de credenciales/configuración: sin configuración
  válida no se ejecuta y muestra error visible en el panel. La falta de
  `GOOGLE_*`/SMTP no debe tumbar la API; si el envío está apagado no se exige
  SMTP.
- Reutiliza el lock por tarea del planificador; los handlers son idempotentes
  y con timeouts/control de concurrencia en llamadas a Drive.
- Registra sus ejecuciones en `tareas_ejecuciones` como el resto; en
  `/admin/estado` aparece con el chip de estado y el modal de log.

## 14. API

### 14.1 Lectura existente (se mantiene el contrato)

Las rutas actuales pasan a leer de las tablas nuevas (cuando
`FACTURACION_FUENTE_RECIBOS=nueva`), manteniendo los mismos nombres de campos
y forma de respuesta para no romper frontend ni Home Assistant:

- `GET /api/facturas` y `GET /api/facturas/:id_factura/descargar?piso=`
- `GET /api/admin/aerotermia/facturas`,
  `GET /api/admin/aerotermia/facturas/:id_factura` y `/descargar`
- `GET /api/admin/vecinos/:piso/facturas`
- `GET /api/admin/aerotermia/cop` (kWh térmicos / kWh eléctricos desde el
  periodo/factura de suministro).

Durante la convivencia con `legacy` se mantienen las consultas a `facturas` y
`facturaelectrica` como hasta ahora.

### 14.2 Nuevas rutas de administración

Todas requieren `authMiddleware` y `requireRole('directiva', 'admin')`; la
edición requiere `requireAdmin`.

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/admin/facturacion/config` | Configuración vigente y línea |
| PUT | `/api/admin/facturacion/config` | Editar parámetros (admin), validar y auditar |
| GET | `/api/admin/facturacion/periodos?estado=&limite=` | Visibilidad de periodos y estado de generación |
| GET | `/api/admin/facturacion/periodos/:id` | Detalle del periodo y recibos/errores |

La ejecución manual reutiliza `POST /api/admin/tareas/facturacion-aerotermia/ejecutar`
(ya existente en `routes/estado.ts`).

Cada escritura de configuración registra auditoría (`facturacion.config`) y
métricas; los errores se registran con contexto de periodo/factura sin datos
personales sensibles.

## 15. Web de administración

- Nueva página `/admin/facturacion` (directiva/admin; edición solo admin) en
  `ADMIN_NAV`, con:
  - **Configuración de facturación**: formulario con línea, porcentajes,
    `kwh_m3_acs`, `importe_m3_acs`, desplazamiento de días e interruptor de
    envío de correos; validación en cliente y servidor; muestra el último
    cambio.
  - **Estado de generación**: lista de periodos de Aerotermia (factura,
    periodo, estado `pendiente`/`calculado`/`emitido`/`error`, nº de recibos,
    importe, error último, enlace/descarga de Excel o PDF si aplica) y acceso a
    la ejecución manual.
- En `/admin/estado` se añade una sección/tarjeta de **Facturación
  aerotermia** con el resumen (última ejecución, periodos pendientes/emitidos,
  errores recientes, indicador de envío de correos activado/desactivado y
  enlace a `/admin/facturacion`); la tarea `facturacion-aerotermia` aparece
  también en la lista de tareas programadas con su chip y log.
- La página `/admin/aerotermia` y las páginas de vecino siguen mostrando los
  recibos con el mismo formato; al pasar a `nueva` leen las tablas nuevas.

## 16. Observabilidad

- Métricas nuevas en `api/src/lib/metrics.ts` y panel/alertas en
  `grafana/observabilidad.json`:
  - `dashboard_facturacion_periodos_total{outcome}` (`emitido`, `error`)
  - `dashboard_facturacion_recibos_total{outcome}` (`pdf`, `error`,
    `email_enviado`, `email_omitido`, `email_error`)
  - `dashboard_facturacion_config_total{action}` (`actualizar`)
  - La tarea `facturacion-aerotermia` queda cubierta por
    `dashboard_tareas_*` (éxito/error/duración/última ejecución).
- Logs explícitos con `job`, `factura`, `periodo`, `piso`/`recibo` y error, sin
  adjuntar PDFs ni credenciales.
- Alertas propuestas en Grafana: tarea con error, tarea parada (> 36 h) y
  periodo en `error`; se documentan en `observabilidad.md`.
- Auditoría de cambios de configuración (`facturacion.config`) y ejecuciones
  manuales existentes (`tarea.ejecutar`).

## 17. Pruebas

- **Unitarias de cálculo:** fórmulas, redondeo hacia arriba, casos sin consumo,
  ACS, contador sin vecino, configuración cambiada y snapshot.
- **Periodo/lecturas:** ventana `[00:00, 00:00]` en `Europe/Madrid`, cambio de
  hora de marzo/octubre, meses de 28/30/31 días, huecos de lecturas y
  comparación con recibos históricos.
- **Validación histórica:** fixture/consulta de solo lectura que reproduce los
  recibos históricos y reporta diferencias de importes/kWh/fechas.
- **PDF/Excel:** contenido del PDF (secciones, textos, totales con datos
  anonimizados) y orden de las dos primeras columnas del Excel.
- **Idempotencia:** generar dos veces un periodo no duplica filas, PDFs ni
  envíos; reanudar un periodo con error; envío desactivado no llama a SMTP.
- **API:** permisos de lectura/edición de configuración, validaciones 400,
  auditoría, listado de periodos, contrato de `/facturas` en modo `nueva`.
- **Web:** configuración y estado en `/admin/facturacion`, sección en
  `/admin/estado`, ejecución manual.
- **E2E:** seed de facturas de suministros y recibos de facturación; abrir
  `/admin/facturacion` como admin y comprobar un periodo emitido.

## 18. Documentación

Al terminar, en `EdificioElite/docs` (rama y PR propios):

- Crear `docs/sistemas/dashboard/facturacion-aerotermia.md` con el equivalente
  a la página de n8n: qué hace, flujo, cálculo, tabla de configuración, tablas
  nuevas, endpoints, tarea, PDF/Excel/Drive, correos (interruptor), convivencia
  con n8n, corte, rollback y operación.
- Actualizar `index.md`, `.nav.yml`, `roadmap.md` (R-08), `datos.md`,
  `esquema.md`, `api.md`, `arquitectura.md`, `observabilidad.md`, `tareas.md`
  y `despliegue.md` (variables nuevas) y enlazar desde las páginas de n8n
  afectadas.
- En `elite-dashboard`: actualizar `AGENTS.md`/README si cambian convenciones o
  variables, y `docs/specs`/`docs/plans` correspondientes.

## 19. Decisiones tomadas

1. Sin migración de datos: tablas nuevas y generación histórica desde las
   fuentes existentes.
2. Tablas nuevas propias del dashboard: configuración, periodos y recibos.
3. Se leen `contadores` y `vecinos` existentes; no se copian.
4. Esquema nuevo, no las 45 columnas de `facturas`.
5. PDF con plantilla versionada en git y generación local; Excel con `exceljs`
   y `piso`/total como primeras columnas.
6. Todos los parámetros de negocio en `facturacion_config`, editables por
   admin, con snapshot por periodo y auditoría.
7. Fecha de consumo = fechas impresas + desplazamiento configurable (1 día);
   ventana de lecturas `[inicio 00:00, fin 00:00]` en `Europe/Madrid`.
8. Tarea `facturacion-aerotermia` en el planificador, visible y ejecutable
   desde el dashboard.
9. Envío de correos implementado y desactivado por defecto; el histórico
   generado con el envío apagado es `omitido`, no se reenvía al activar. El
   resumen administrativo es uno por periodo y su estado vive en
   `facturacion_periodos`.
10. Corte con `FACTURACION_FUENTE_RECIBOS` de `legacy` a `nueva`; n8n se pausa
    antes del cambio de fuente y se mantiene el rollback. La correlación
    histórica se valida uno a uno por `numero_factura` antes del corte y un
    contador sin vecino bloquea la emisión del periodo.
11. Un periodo congela sus parámetros al crearse; los reintentos reutilizan el
    snapshot y los PDFs existentes, y la configuración nueva solo aplica a
    periodos nuevos.

## 20. Pendientes y trabajo futuro

- Revisar con datos reales las diferencias del validador histórico (coeficientes
  actuales vs históricos, redondeo y posibles contadores sin vecino) antes de
  generar.
- Validar visualmente el PDF local contra el recibo actual y ajustar la
  plantilla si hace falta.
- Decidir si se quiere una acción de reemisión manual de un periodo concreto
  (hoy solo se emiten los pendientes; los `emitido` son inmutables).
- Retirar las consultas legacy (`FACTURACION_FUENTE_RECIBOS=legacy`) y las
  tablas antiguas cuando R-08 esté estable y n8n retirado.
