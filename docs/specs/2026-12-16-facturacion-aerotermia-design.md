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
   `periodo_inicio`, `periodo_fin` y `numero_factura` no nulos.
3. Para cada factura sin periodo:
   - calcular el periodo y los recibos por piso con la configuración vigente;
   - si falla una comprobación (lecturas incompletas/desfasadas, contador sin
     vecino), escribir/actualizar `facturacion_incidencias` y no crear nada en
     `facturacion_periodos`;
   - si es válida, persistir periodo y recibos en una transacción (idempotente
     por `factura_suministro_id`) con `parametros` congelados y estado
     `calculado`; borrar la incidencia si existía.
4. Para cada periodo en `calculado` o `error` (fallo de emisión):
   - generar/recuperar PDFs y Excel en Drive usando el snapshot y los recibos
     ya guardados (nunca recalcular importes);
   - marcar `emitido`, o `error` con el último error si falla.
5. Si `envio_email_activo = true`, enviar/retomar correos de recibos y resumen
   administrador en `pendiente`/`error` (hasta `max_intentos_email`),
   incluidos los de periodos ya `emitido`.
6. Registrar logs, incidencias y métricas de la pasada. Si queda alguna
   incidencia o error de emisión, la tarea termina en `error` para que se vea
   en `/admin/estado` y en Grafana.

La tarea es idempotente y reanudable: un recibo con PDF ya subido no se vuelve
a subir; un periodo `calculado`/`error` reutiliza lo existente y continúa;
nunca se recalculan importes de un periodo existente.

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
| `max_desfase_lectura_minutos` | `smallint` NOT NULL | Margen máximo entre las marcas de lectura y los extremos de la ventana; p. ej. 720 (12 h) |
| `max_intentos_email` | `smallint` NOT NULL | Intentos máximos por correo antes de dejarlo en `error`; p. ej. 3 |
| `envio_email_activo` | `boolean` NOT NULL DEFAULT `false` | Interruptor de envío de correos |
| `updated_at` | `timestamptz` NOT NULL DEFAULT NOW() | Última edición |
| `updated_by` | `integer` FK `usuarios(id)` ON DELETE SET NULL | Autor de la última edición |

Validaciones de base y de API: porcentajes entre 0 y 1 y suma 1 (tolerancia
decimal), `kwh_m3_acs > 0`, `importe_m3_acs >= 0`,
`desplazamiento_dias_periodo` entero entre 0 y 31,
`max_desfase_lectura_minutos` entero entre 1 y 10080, `max_intentos_email`
entero entre 1 y 10, línea existente y de tipo `electricidad`.

Semilla de la migración `021`: inserta la única fila con los valores vigentes
en el workflow de n8n (`0.3000`, `0.7000`, `46.500`, `2.00`, desplazamiento
`1`, desfase `720`, intentos `3`, envío `false`) y enlaza la línea localizada en
`lineas_suministro` por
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
| `estado` | `varchar(12)` NOT NULL | `calculado` (cálculo persistido), `emitido` (PDFs/Excel completos), `error` (fallo de emisión; reintentable sin recalcular) |
| `error_ultimo` | `text` | Último error de emisión, si lo hay |
| `admin_email_estado` | `varchar(16)` NOT NULL DEFAULT `'no_aplica'` | `no_aplica`, `omitido`, `pendiente`, `enviado`, `error` |
| `admin_email_intentos` | `smallint` NOT NULL DEFAULT `0` | Intentos de envío del resumen |
| `admin_email_enviado_at` | `timestamptz` | |
| `admin_email_error` | `text` | |
| `reemision_pendiente` | `boolean` NOT NULL DEFAULT FALSE | Hay una reemisión solicitada pendiente de procesar |
| `reemision_reenviar_email` | `boolean` NOT NULL DEFAULT FALSE | Si la reemisión debe reenviar correos corregidos |
| `reemision_motivo` | `text` | Motivo indicado por el admin |
| `reemision_solicitada_at` | `timestamptz` | |
| `reemitido_at` | `timestamptz` | Última reemisión completada |
| `reemisiones` | `smallint` NOT NULL DEFAULT 0 | Número de reemisiones completadas |
| `reemision_error` | `text` | Error de la última reemisión fallida (los datos anteriores quedan intactos) |
| `drive_folder_id` | `varchar(120)` | Carpeta del periodo en Drive |
| `drive_excel_file_id` | `varchar(120)` | Excel resumen en Drive |
| `calculado_en`, `emitido_en`, `updated_at` | `timestamptz` | |
| `created_at` | `timestamptz` NOT NULL DEFAULT NOW() | |

Los campos totales del periodo se guardan con la misma redondez con la que
n8n los mostraba/guardaba (`m3_total_acs` a 3 decimales, `kwh_total_acs` y
`kwh_total_viviendas` a entero, `importe_total_fijo/variable` a 2 decimales e
`importe_kwh` a 6); son valores de presentación/auditoría y no se usan para
recalcular importes de los recibos (ver §9.3).

Índices: `(estado)`, `(fecha_inicio DESC)`, `(factura_suministro_id)` ya
cubierto por el UNIQUE. Un periodo solo se crea cuando el cálculo completo es
válido; los bloqueos previos viven en `facturacion_incidencias`.

### 8.3 `facturacion_recibos`

Una fila por piso y periodo. Contiene el detalle auditable y lo necesario para
la API y el envío.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `uuid` PK DEFAULT `gen_random_uuid()` | |
| `periodo_id` | `uuid` NOT NULL FK `facturacion_periodos(id)` ON DELETE CASCADE | |
| `id_factura` | `varchar(120)` NOT NULL UNIQUE | `<numero_factura>-<piso>`, compatible con la API actual |
| `piso` | `varchar(50)` NOT NULL | Snapshot de `vecinos.piso`; un contador sin vecino bloquea el periodo antes de crear recibos |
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
| `email_intentos` | `smallint` NOT NULL DEFAULT `0` | Intentos de envío |
| `email_enviado_at` | `timestamptz` | |
| `email_error` | `text` | |
| `created_at`, `updated_at` | `timestamptz` | |

Restricción única `(periodo_id, piso)`. Índice `(piso, fecha)` resuelto por
JOIN con periodos; índices por `periodo_id` y `email_estado` parcial.

`email_estado`:

- `no_aplica`: el recibo no aplica a envío (sin email o `enviar_email = false`).
- `omitido`: había destinatario pero no se envió: porque el envío global estaba
  desactivado al emitir, o porque la factura ya constaba `facturada = true` en
  `facturaelectrica` (enviada por n8n; se guarda `email_error = 'enviado por n8n'`
  como motivo visible).
- `pendiente`: pendiente de envío con el envío activo.
- `enviado` / `error`: resultado del intento.

Un periodo generado con el envío desactivado queda con los destinatarios
elegibles en `omitido` y con el resumen de administrador en `omitido` si hay
destinatario administrativo configurado (`no_aplica` si no lo hay); nunca se
dejan en `pendiente` para cuando se active. Activar después el interruptor
**no** reenvía automáticamente el histórico ya emitido. Solo se envían
periodos nuevos o reemitidos explícitamente.

El correo resumen al administrador es **uno por periodo**, con el Excel adjunto;
su estado vive en `facturacion_periodos.admin_email_*` (mismas transiciones que
el correo de recibo). Un fallo del resumen no invalida los PDFs ni los recibos
de vecinos: el periodo sigue `emitido`, guarda `admin_email_estado = 'error'` y
se reintenta en pasadas posteriores del planificador si el envío sigue activo.
Si ya consta `enviado`, no se repite.

Reintentos: en cada pasada, si `envio_email_activo = true`, la tarea retoma los
correos en `pendiente` (por ejemplo si se cortó la pasada) y los `error`
mientras `email_intentos`/`admin_email_intentos` sea menor que
`max_intentos_email`. Un recibo/resumen en `error` agotados los intentos se
queda así y se muestra en `/admin/facturacion`. `omitido` nunca se reintenta
automáticamente. Un admin puede reintentar los envíos fallidos de un periodo
con la acción manual `POST /api/admin/facturacion/periodos/:id/reintentar-envios`,
que solo reencola `pendiente`/`error` (nunca `enviado` ni `omitido`), exige el
envío activo, reinicia sus intentos y se audita.

### 8.4 `facturacion_incidencias`

Una fila por factura de suministro que no ha podido calcularse todavía. Se
borra cuando el periodo se crea con éxito.

| Columna | Tipo | Notas |
|---|---|---|
| `factura_suministro_id` | `uuid` PK FK `facturas_suministro(id)` ON DELETE CASCADE | |
| `codigo` | `varchar(40)` NOT NULL | `lecturas_incompletas`, `lecturas_desfasadas`, `contador_sin_vecino`, `contador_cambio_piso`, etc. |
| `detalle` | `text` | Descripción para el administrador |
| `created_at`, `updated_at` | `timestamptz` | |

Es la visibilidad de los bloqueos de cálculo (lecturas incompletas o fuera de
margen, contadores sin vecino). La tarea los reintenta en cada pasada.

### 8.5 Sin cambios en tablas existentes

No se modifica `facturas_suministro`, `facturas`, `facturaelectrica`,
`contadores`, `vecinos` ni `lineas_suministro`. No hay migración de filas
desde `facturas`. Salvo la excepción manual documentada de rollback (§10.4),
el dashboard no escribe en `facturaelectrica`.

## 9. Cálculo

El módulo `api/src/lib/facturacion/` separa cálculo puro, acceso a datos,
generación de ficheros y envío, para poder probarlo sin Drive ni SMTP.

### 9.1 Periodo

- Se toman `periodo_inicio` y `periodo_fin` de `facturas_suministro` (fechas
  impresas) y se aplica `desplazamiento_dias_periodo`:
  `fecha_inicio = periodo_inicio + n días`, `fecha_fin = periodo_fin + n días`.
- Ventana de lecturas: intervalo `[fecha_inicio 00:00, fecha_fin 00:00]`
  convertido explícitamente en SQL con
  `($1::date::timestamp AT TIME ZONE 'Europe/Madrid')`. El cálculo puro no
  convierte fechas a zonas horarias: recibe la ventana ya calculada por el
  repositorio. No se usa la medianoche UTC ni la zona del proceso.
- Consulta de lecturas: se consideran los contadores con **al menos una
  lectura dentro de `[inicio, fin]`** (un contador retirado antes del periodo
  no aparece ni bloquea). Para cada uno se toma su primera lectura dentro del
  periodo y su última lectura dentro del periodo; no se limita cada lado con el
  margen porque un cambio de contador a mitad de periodo tiene sus propias
  primeras/últimas lecturas interiores.
- Lectura inicial por contador: primera lectura con `created >= inicio` y
  `created <= fin`. Lectura final: última lectura con `created <= fin` y
  `created >= inicio`. Un contador con una sola marca en el periodo es
  `lecturas_incompletas`.
- La marca real usada (`lectura_inicio`, `lectura_fin`) se guarda en cada
  recibo. Si no hay muestras a las 00:00 exactas, la consulta coge la primera
  posterior y la última anterior disponibles; no se fija un corte artificial a
  las 23:55.
- El desfase contra los extremos de la ventana se comprueba **por piso**: la
  lectura inicial más temprana de los contadores del piso debe estar a menos
  de `max_desfase_lectura_minutos` de `inicio`, y la lectura final más tardía a
  menos de ese margen de `fin`. Así un cambio de contador (viejo con lecturas
  hasta el cambio, nuevo desde el cambio) se admite sumando los deltas de
  ambos; si el piso no cubre un extremo, queda la incidencia
  `lecturas_desfasadas` o `lecturas_incompletas` y no se emite.
- Verificado en una ejecución real de n8n: `facturaelectrica.startdate` y
  `enddate` llegan al workflow como medianoche de Madrid serializada en UTC
  (`...T23:00:00.000Z` en invierno y `...T22:00:00.000Z` en verano; por
  ejemplo, el 1 de junio de 2026 a las 00:00 de Madrid llega como
  `2026-05-31T22:00:00.000Z`) y `ConsumoMensual` selecciona muestras a las
  00:00 de Madrid (`created_ini`/`created_fin` con offset `+01:00`). No es un
  `DATE` a medianoche UTC, que siempre sería `T00:00:00.000Z`. Por tanto esta
  ventana coincide con el comportamiento de n8n y no introduce un
  desplazamiento UTC; aun así el validador compara las marcas de lectura
  históricas con las calculadas.
- Las pruebas cubren meses con cambio de hora (marzo y octubre) y la
  equivalencia con las fechas guardadas por n8n.

### 9.2 Lecturas y consumos

- Se consideran solo los `device_identification` con al menos una lectura en
  `[inicio, fin]`; se cruzan con `vecinos` por
  `vecinos.piso = contadores.device_position`, que es la relación que usa la
  facturación de n8n. `device_identification` identifica el contador físico y
  es la clave para obtener su primera y última lectura dentro del periodo.
- Cada contador debe tener **al menos dos marcas distintas** dentro de la
  ventana (primera y última); si solo aparece una se trata como
  `lecturas_incompletas`, no como consumo 0. El desfase se valida por piso
  según §9.1: la primera lectura más temprana del piso y la última más tardía
  del piso deben cubrir los extremos dentro de `max_desfase_lectura_minutos`.
  Un contador sustituido a mitad de periodo tiene sus marcas interiores y no
  bloquea mientras el piso esté cubierto por el contador viejo al inicio y el
  nuevo al final.
- Si un mismo `device_position`/piso tiene lecturas de más de un
  `device_identification` en el periodo (cambio de contador), se calcula el
  delta de cada contador por separado y se suman los consumos en un único
  recibo del piso; `device_identifications` guarda la lista. `lectura_inicio`
  y `lectura_fin` son la mínima y la máxima de los contadores implicados.
- Si un contador tiene `device_position` distinto al inicio y al final del
  periodo (reasignación de piso o error de alta), el periodo queda bloqueado
  con código `contador_cambio_piso`; no se agrupa a ciegas en un solo piso.
- Si aparece una lectura cuyo `device_position` es nulo o no corresponde a
  ningún `vecinos.piso`, el periodo queda bloqueado en
  `facturacion_incidencias` con código `contador_sin_vecino` y no se emite
  parcialmente: se corrige en `vecinos`/contadores antes de reintentar.
- Calor/frío inicial y final: `ROUND(energía_wh / 1000.0)` a kWh enteros, como
  en n8n; ACS en m³ redondeado a 3 decimales.
- Consumos: `kwh_calor = final - inicial`, `kwh_frio = final - inicial`,
  `m3_acs = final - inicial`, `kwh_acs = round(m3_acs * kwh_m3_acs, 0)`.

### 9.3 Reparto

Para que los importes coincidan **al céntimo** con los recibos históricos se
replica la aritmética de JavaScript del workflow (números de JS, `Math.ceil` y
`toFixed`), incluidos sus efectos de coma flotante. No se usa aritmética
decimal en el cálculo; solo al persistir en columnas `numeric`. Las funciones
equivalentes son:

```text
toNum(v)      = Number(String(v).replace(',', '.')) || 0
round(n, d)   = Number(toNum(n).toFixed(d))
roundUp(n, d) = Number((Math.ceil(toNum(n) * 10^d) / 10^d).toFixed(d))
```

Orden exacto de operaciones (idéntico a `CalculosGenerales` +
`CalculosVecinos`):

```text
// Totales generales con lecturas completas; los totales usan Σfinal − Σinicial
m3_total_acs_raw          = Σ m3_final - Σ m3_inicial          (sin redondear)
kwh_total_calor_raw       = Σ kwh_calor_final - Σ kwh_calor_inicial
kwh_total_frio_raw        = Σ kwh_frio_final - Σ kwh_frio_inicial
kwh_total_acs_raw         = m3_total_acs_raw * kwh_m3_acs       (sin redondear)
kwh_total_viviendas_raw   = kwh_total_calor_raw + kwh_total_frio_raw + kwh_total_acs_raw
importe_total_fijo_raw    = importe_factura * porcentaje_fijo
importe_total_variable_raw = importe_factura * porcentaje_variable
importe_kwh_raw           = kwh_total_viviendas_raw > 0
                            ? importe_total_variable_raw / kwh_total_viviendas_raw
                            : 0

// Valores que usa el reparto y que se guardan en el periodo:
importe_total_fijo        = roundUp(importe_total_fijo_raw, 2)
importe_total_variable    = roundUp(importe_total_variable_raw, 2)
importe_kwh               = roundUp(Number(importe_kwh_raw.toFixed(6)), 6)
m3_total_acs              = Number(m3_total_acs_raw.toFixed(3))
kwh_total_acs             = Number(kwh_total_acs_raw.toFixed(0))
kwh_total_viviendas       = Number(kwh_total_viviendas_raw.toFixed(0))
kwh_total_calor           = kwh_total_calor_raw
kwh_total_frio            = kwh_total_frio_raw

// Por vivienda
coeficiente_vivienda      = round(coeficiente, 4)
porcentaje_coeficiente    = round(coeficiente_vivienda * 100, 2)
m3_acs_inicial            = round(m3_raw_inicial, 3)
m3_acs_final              = round(m3_raw_final, 3)
m3_acs                    = round(m3_acs_final - m3_acs_inicial, 3)
kwh_calor                 = toNum(kwh_calor_final_int - kwh_calor_inicial_int)
kwh_frio                  = toNum(kwh_frio_final_int - kwh_frio_inicial_int)
kwh_acs                   = round(m3_acs * kwh_m3_acs, 0)

importe_fijo              = round(coeficiente_vivienda * importe_total_fijo, 2) // redondeo normal, NO roundUp
variable_calor            = roundUp(kwh_calor * importe_kwh, 2)
variable_frio             = roundUp(kwh_frio * importe_kwh, 2)
variable_acs              = roundUp(kwh_acs * importe_kwh, 2)
variable_total            = roundUp(variable_calor + variable_frio + variable_acs, 2)
importe_acs               = roundUp(m3_acs * importe_m3_acs, 2)
importe_total             = roundUp(importe_fijo + variable_total + importe_acs, 2)
```

Los totales guardados en `facturacion_periodos` son los de presentación
(`toFixed`), no se usan para volver a calcular el precio; el cálculo usa los
valores internos indicados. `importe_kwh` se usa ya redondeado con
`roundUp` tras el `toFixed(6)` de `CalculosGenerales`, igual que n8n. Los tests
fijan casos de coma flotante conocidos (por ejemplo sumas que dan
`10.000000001`, `Math.ceil` sobre restos y `round` de `importe_fijo`) para
detectar cualquier cambio de aritmética.

### 9.4 Configuración y snapshots

- La fila de `facturacion_periodos` se crea **solo cuando el cálculo completo
  es válido**; si falla una comprobación previa (lecturas incompletas,
  desfasadas o contador sin vecino), no hay periodo ni PDFs y queda la fila en
  `facturacion_incidencias`; el siguiente intento recalcula con la
  configuración vigente.
- Una vez creado el periodo, el cálculo lee `facturacion_config` en ese momento
  y congela los parámetros y resultados en `parametros` y en los recibos.
- Los reintentos de un periodo `calculado`, `error` (emisión fallida) o
  `emitido` (solo correos pendientes) reutilizan siempre el snapshot guardado,
  nunca la configuración vigente. No se recalculan importes ni se regeneran
  PDFs existentes aunque cambie la configuración.
- Los cambios de configuración solo afectan a facturas que aún no tienen
  periodo. Para recalcular un periodo ya creado haría falta una reemisión
  explícita (fuera de alcance inicial; ver §20).
- En `facturacion_periodos`, los campos `reemision_*`/`reemitido_at`/`reemisiones`
  reflejan el estado y el histórico de reemisiones manuales (§10.6).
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
    importes, kWh, m³, coeficiente, fechas, marcas de lectura y
    presencia/ausencia de recibos;
  - comprueba que `facturas_suministro` cubre todas las facturas de
    `facturaelectrica` (y los `id_factura_electrica` de `facturas`): si falta
    alguna, lo marca como bloqueante antes de generar;
  - compara `facturas_suministro.consumo` con `facturaelectrica.kwh_electricos`
    para futuras COP; diferencia/ausencia se reporta;
  - imprime un resumen y las diferencias, sin escribir en la base ni en Drive;
  - sirve para decidir si las diferencias son aceptables antes de generar.
- Correlación de facturas: la clave esperada es
  `facturas_suministro.numero_factura = facturaelectrica.id` (ambos son el
  número de factura de Iberdrola) y la del recibo
  `<numero_factura>-<piso>`, con el mismo formato que usaba n8n. El validador
  comprueba la correspondencia uno a uno y que el formato sea idéntico; una
  factura histórica sin fila de suministro, números que no casen o
  discrepancias de importe/fechas se reportan como **bloqueantes** antes del
  corte, sin emparejar a ciegas por fechas.
  `facturacion_periodos.numero_factura_electrica` guarda el snapshot para
  auditoría.
- Datos del vecino: para el histórico se usan **siempre los `vecinos` actuales**
  (`nombre`, `email`, `coeficiente`), igual que para los periodos nuevos. Si
  un piso cambió de vecino o coeficiente desde que n8n emitió el recibo, el
  recalculado puede diferir; el validador clasifica esas diferencias como
  esperadas (comparando el coeficiente histórico de `facturas` con el actual)
  y no bloquea por ellas. Las diferencias de importe/consumo no explicadas por
  un cambio de datos del vecino sí siguen siendo bloqueantes.
- El validador también comprueba que las fechas `fecha_inicio`/`fecha_fin`
  calculadas (impresas + desplazamiento) coinciden con
  `facturaelectrica.startdate`/`enddate` y con las de `facturas`; cualquier
  desplazamiento distinto es bloqueante.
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
4. **Comprobaciones previas al corte (no cortar si alguna devuelve filas):**
   - `facturaelectrica` no tiene facturas `facturada = false` dentro de la
     ventana de 6 meses de n8n (`startdate >= date_trunc('month', now() - interval '6 months')`);
     si las hay, esperar o lanzar el workflow de n8n antes de pausarlo.
   - toda factura con `facturaelectrica.facturada = true` tiene su periodo en
     `facturacion_periodos` (o al menos las del rango generado).
   - no hay `facturacion_incidencias` abiertas para facturas que n8n ya facturó.
5. Pausar el workflow `Facturacion Aerotermia` y su monitor de Uptime Kuma.
6. Ejecutar una **última pasada de la tarea con `envio_email_activo = false`**
   para incorporar lo que n8n ya facturó; comprobar que esas facturas tienen
   periodo `emitido` y recibos elegibles en `omitido`.
7. Activar `envio_email_activo` en la configuración (anotar la hora de corte,
   p. ej. `facturacion_config.updated_at`), cambiar
   `FACTURACION_FUENTE_RECIBOS=nueva` y desplegar/reiniciar la API.
8. A partir de ahí, cada factura nueva sale por correo. Hacer la comprobación
   de `GET /api/facturas` de un piso, descarga de PDF y Home Assistant; cuando
   llegue la primera factura posterior al corte, verificar que **ningún recibo
   elegible con `facturacion_periodos.calculado_en > <hora de corte>` queda en
   `omitido`** (los periodos anteriores están en `omitido` legítimamente porque
   los envió n8n).

### 10.4 Rollback

- Antes de activar el envío de correos, volver a `FACTURACION_FUENTE_RECIBOS=legacy`
  y reactivar el workflow/monitor de n8n no pierde datos: n8n sigue teniendo
  `facturaelectrica` y `facturas` intactas. Los recibos generados en las
  tablas nuevas pueden conservarse o limpiarse manualmente.
- **Corrección del riesgo de reenvío:** como las tablas nuevas son
  independientes, las facturas que el dashboard emitiera tras el corte siguen
  con `facturaelectrica.facturada = false`; si se reactiva n8n sin más, las
  volvería a facturar y a enviar por correo. Antes de reactivar n8n hay que
  marcar manualmente `facturaelectrica.facturada = true` para las facturas
  eléctricas con `facturacion_periodos.emitido_en` posterior al corte (o
  reactivar el workflow con `GmailVecino` desactivado hasta verificarlo). Es
  una excepción manual y documentada a la regla de no escribir en tablas de
  n8n; la API no hace esa escritura.
- Si ya se hubieran enviado correos desde el dashboard, se documenta el estado
  antes de reactivar y no se reenvía a los vecinos que ya consten como
  `enviado` en `facturacion_recibos`; si se reemite desde n8n, revisar esos
  estados.

### 10.5 Fases de entrega

La spec es una sola, pero la implementación se puede PR-ear por fases. **El
corte va después de implementar correos/reemisión** para que no quede ningún
periodo sin envío entre el cese de n8n y la activación de correos:

1. Cálculo puro + tests de aritmética/periodo + script `facturacion:validar`
   (sin tablas nuevas; se ejecuta contra las tablas existentes).
2. Migración/tablas + tarea + PDF/Excel/Drive + `/admin/facturacion` +
   sección en `/admin/estado` + métricas + API de lectura en modo `nueva`
   (por defecto `legacy`), con correos apagados.
3. Correos, reintentos, reemisión manual y activación en la configuración
   (desplegado con el interruptor apagado mientras n8n sigue enviando).
4. Corte y rollback: pausar n8n y su monitor, activar `envio_email_activo` en
   el mismo paso, ejecutar la primera pasada del dashboard y verificar. Antes
   de este paso todo el código de correos y reemisión está ya desplegado.

### 10.6 Reemisión manual de un periodo

Un periodo `emitido`/`error` se puede recalcular y sustituir desde el dashboard
para corregir una lectura, un coeficiente o un dato de vecino, igual que en n8n
se ponía `facturada = false`.

- **Interfaz:** botón **Reemitir** en `/admin/facturacion` (solo admin) con
  confirmación, motivo opcional y casilla **Reenviar correos corregidos**
  (desactivada por defecto). La petición se encola y el periodo muestra
  `reemisión pendiente` hasta que la tarea lo procesa; no bloquea la petición
  HTTP.
- **API:** `POST /api/admin/facturacion/periodos/:id/reemitir` con
  `{ motivo?, reenviar_email? }`; solo admin, rate limit y auditoría
  (`facturacion.reemitir`). Solo admite periodos `emitido` o `error`; si ya hay
  una reemisión pendiente devuelve `409`. La acción marca las columnas
  `reemision_*` y lanza la tarea en segundo plano (o queda para la siguiente
  pasada si el lock está ocupado).
- **Proceso:**
  1. La tarea toma los periodos con `reemision_pendiente = true`.
  2. Recalcula en memoria con la configuración, `vecinos`, lecturas y factura
     de suministro vigentes, aplicando las mismas validaciones/incidencias que
     un periodo nuevo. Si falla alguna validación, no toca los datos ni los
     PDFs anteriores: deja `reemision_pendiente = false`,
     `reemision_error = motivo` y el periodo sigue `emitido` con su snapshot
     anterior.
  3. Genera los nuevos PDFs y Excel y los sube a Drive como archivos nuevos de
     la misma carpeta (nombre con sufijo de versión, p. ej. `_v2`, para no
     chocar con los existentes). Si falla una subida, borra lo subido y deja
     el periodo anterior intacto.
  4. En una transacción actualiza el periodo (snapshot, parámetros, totales y
     estados) y **actualiza en su sitio** los recibos existentes por
     `(periodo_id, piso)` (inserta los pisos nuevos y elimina los que ya no
     existan) para conservar el historial de correos cuando no se reenvía;
     después borra best-effort los archivos antiguos y limpia
     `reemision_pendiente`, guarda `reemitido_at`, incrementa `reemisiones` y
     limpia `reemision_error`. La versión de archivo es determinista:
     `_v<reemisiones + 1>`; si un intento anterior dejó un archivo con ese
     nombre, se reutiliza/actualiza antes de subir. Si el lock de la tarea está
     ocupado al solicitar la reemisión, el periodo queda pendiente y la UI
     avisa de que se procesará en la siguiente ejecución.
  5. **Correos:** si `reenviar_email = false`, conserva el historial de envíos
     anterior de los pisos que siguen existiendo (no reenvía nada) y deja los
     pisos nuevos según su elegibilidad; si `reenviar_email = true` y el envío
     está activo, marca `pendiente` (intentos a 0) los recibos elegibles y el
     resumen de administrador, de modo que la fase de correos los envía con
     los PDFs/Excel nuevos. Nunca reenvía a quien no tenga `enviar_email` o
     email. Con el envío desactivado, `reenviar_email = true` no llama a SMTP y
     deja los correos en `omitido`/sin enviar, avisando en la UI. Si el periodo
     corresponde a una factura ya `facturada = true` en `facturaelectrica`,
     `reenviar_email = true` **se salta la protección frente a n8n** porque es
     un reenvío corregido explícito y auditado; la UI lo avisa antes de
     confirmar («Este periodo lo envió n8n; se mandará un recibo corregido»).
     Con `reenviar_email = false` no se envía y se conserva el historial.
- **Trazabilidad:** auditoría con motivo, antes/después resumido y bandera de
  reenvío; métrica `dashboard_facturacion_reemisiones_total{outcome}`
  (`ok`/`error`); log con periodo y motivo. El periodo conserva el número de
  reemisiones y fecha.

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
  carpeta; si existe se reutiliza su `file_id` para reanudar una emisión
  interrumpida. En una reemisión manual (§10.6) se crean archivos nuevos con
  sufijo de versión (p. ej. `_v2`) y, tras actualizar la base, se borran
  best-effort los anteriores. Los IDs se guardan en periodo y recibo.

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
- **Protección frente a n8n:** en la emisión normal, antes de enviar los
  correos de un periodo, si su `numero_factura_electrica` existe en
  `facturaelectrica` con `facturada = true`, se marca como `omitido` (con
  `email_error = 'enviado por n8n'`/`admin_email_error = 'enviado por n8n'`)
  **aunque `envio_email_activo` esté activo**. Así una factura que n8n ya
  envió no puede volver a salir si su incidencia se resuelve después del corte.
  Es una lectura temporal de la tabla legacy; se eliminará cuando n8n se retire.
  La única excepción es una **reemisión manual con `reenviar_email=true`**:
  es una acción explícita y auditada del admin que se salta esta protección
  (§10.6).
- Cuando está activo, el envío es por recibo (y un resumen por periodo al
  administrador) y registra `enviado`/`error` con fecha, intentos y error; un
  fallo en un destinatario no revierte los PDFs ni los demás recibos. No se
  reenvía un recibo o resumen ya `enviado`; los `pendiente` y `error` se
  reintentan en pasadas posteriores mientras el envío siga activo y no se
  agoten `max_intentos_email` intentos. El admin tiene una acción manual de
  reintento por periodo (solo para `pendiente`/`error`, nunca `omitido`).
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
- `GET /api/admin/aerotermia/cop`: en modo `nueva`, los kWh térmicos salen de
  `facturacion_periodos`/`facturacion_recibos` (como hasta ahora con
  `facturas.kwh_total_viviendas`) y los kWh eléctricos de
  `facturas_suministro.consumo` (`unidad_consumo = 'kWh'`, factura de
  Aerotermia procesada; es el dato que extrae R-14). Si `consumo` es nulo o 0,
  el COP es `null`. El validador compara ese campo con
  `facturaelectrica.kwh_electricos`.

Durante la convivencia con `legacy` se mantienen las consultas a `facturas` y
`facturaelectrica` como hasta ahora.

### 14.2 Nuevas rutas de administración

Todas requieren `authMiddleware` y `requireRole('directiva', 'admin')`; la
edición requiere `requireAdmin`.

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/admin/facturacion/config` | Configuración vigente y línea |
| PUT | `/api/admin/facturacion/config` | Editar parámetros (admin), validar y auditar |
| GET | `/api/admin/facturacion/periodos?estado=&limite=` | Visibilidad de periodos, incidencias y estado de generación |
| GET | `/api/admin/facturacion/periodos/:id` | Detalle del periodo y recibos/errores |
| POST | `/api/admin/facturacion/periodos/:id/reintentar-envios` | Reencola correos `pendiente`/`error` (admin); exige envío activo; audita |
| POST | `/api/admin/facturacion/periodos/:id/reemitir` | Encola reemisión con configuración/datos vigentes (admin, motivo y `reenviar_email`; §10.6); audita |

La ejecución manual reutiliza `POST /api/admin/tareas/facturacion-aerotermia/ejecutar`
(ya existente en `routes/estado.ts`).

Cada escritura de configuración registra auditoría (`facturacion.config`) y
métricas; los errores se registran con contexto de periodo/factura sin datos
personales sensibles.

## 15. Web de administración

- Nueva página `/admin/facturacion` (directiva/admin; edición solo admin) en
  `ADMIN_NAV`, con:
  - **Configuración de facturación**: formulario con línea, porcentajes,
    `kwh_m3_acs`, `importe_m3_acs`, desplazamiento de días,
    `max_desfase_lectura_minutos`, `max_intentos_email` e interruptor de envío
    de correos; validación en cliente y servidor; muestra el último cambio.
  - **Estado de generación**: lista de facturas de Aerotermia con su estado
    (`pendiente`/bloqueada por incidencia, `calculado`, `emitido`, `error`),
    nº de recibos, importe, motivo de incidencia/error último, intentos y
    errores de correo, enlace/descarga de Excel o PDF si aplica, acceso a la
    ejecución manual y al **Reintentar envíos fallidos**. En periodos
    `emitido`/`error` hay además **Reemitir** (§10.6) con motivo y casilla de
    reenvío de correos; si hay reemisión pendiente se muestra su estado.
    `email_error = 'enviado por n8n'` se muestra como **información neutral**
    (no como error en rojo); la API expone `enviado_por_n8n` en el periodo y el
    modal de reemisión avisa antes de confirmar si el periodo lo envió n8n y se
    marca reenviar. En este punto de la fase 2 el interruptor de correo se
    muestra como no editable/pendiente de la fase 3.
- En `/admin/estado` se añade una sección/tarjeta de **Facturación
  aerotermia** con el resumen (última ejecución, periodos pendientes/emitidos/
  bloqueados, errores recientes, indicador de envío de correos
  activado/desactivado y enlace a `/admin/facturacion`); la tarea
  `facturacion-aerotermia` aparece también en la lista de tareas programadas
  con su chip y log.
- La página `/admin/aerotermia` y las páginas de vecino siguen mostrando los
  recibos con el mismo formato; al pasar a `nueva` leen las tablas nuevas.

## 16. Observabilidad

- Métricas nuevas en `api/src/lib/metrics.ts` y panel/alertas en
  `grafana/observabilidad.json`:
  - `dashboard_facturacion_periodos_total{outcome}` (`emitido`, `error`)
  - `dashboard_facturacion_incidencias_total{codigo}` (`lecturas_incompletas`,
    `lecturas_desfasadas`, `contador_sin_vecino`, `contador_cambio_piso`)
  - `dashboard_facturacion_recibos_total{outcome}` (`pdf`, `error`,
    `email_enviado`, `email_omitido`, `email_error`)
  - `dashboard_facturacion_reemisiones_total{outcome}` (`ok`, `error`)
  - `dashboard_facturacion_config_total{action}` (`actualizar`)
  - La tarea `facturacion-aerotermia` queda cubierta por
    `dashboard_tareas_*` (éxito/error/duración/última ejecución).
- Logs explícitos con `job`, `factura`, `periodo`, `piso`/`recibo` y error, sin
  adjuntar PDFs ni credenciales.
- Alertas propuestas en Grafana: tarea con error, tarea parada (> 36 h) y
  periodo en `error`; se documentan en `observabilidad.md`. La tarea termina en
  `error` mientras exista una incidencia persistente (por ejemplo un contador
  sin vecino), de modo que la alerta de error actúa como recordatorio diario
  hasta corregirla; `dashboard_facturacion_incidencias_total{codigo}` permite
  separar «bloqueado por datos» de un fallo técnico.
- Auditoría de cambios de configuración (`facturacion.config`) y ejecuciones
  manuales existentes (`tarea.ejecutar`).

## 17. Pruebas

- **Unitarias de cálculo:** fórmulas con el orden exacto de §9.3, redondeo
  normal vs hacia arriba, casos de coma flotante conocidos, casos sin consumo,
  ACS, contador sin vecino, configuración cambiada y snapshot.
- **Lecturas:** contador con solo lectura inicial o final (bloquea, no 0),
  cambio de contador en el piso, lectura fuera de `max_desfase_lectura_minutos`
  y periodo bloqueado por incidencia.
- **Periodo/lecturas:** ventana `[00:00, 00:00]` en `Europe/Madrid`, cambio de
  hora de marzo/octubre, meses de 28/30/31 días, marcas de lectura y
  comparación con recibos históricos.
- **Validación histórica:** fixture/consulta de solo lectura que reproduce los
  recibos históricos, comprueba cobertura de `facturas_suministro` y reporta
  diferencias de importes/kWh/fechas/lecturas.
- **PDF/Excel:** contenido del PDF (secciones, textos, totales con datos
  anonimizados) y orden de las dos primeras columnas del Excel.
- **Idempotencia y reintentos:** generar dos veces un periodo no duplica
  filas, PDFs ni envíos; reanudar un periodo con error sin recalcular; correos
  `pendiente`/`error` reintentados hasta `max_intentos_email`, `omitido` no se
  reenvía; envío desactivado no llama a SMTP; reintento manual solo reencola
  fallidos.
- **Reemisión:** recalcula y sustituye recibos/PDFs con snapshot nuevo; un
  fallo de validación o de Drive deja intacto el periodo anterior; auditoría y
  estado visible; con `reenviar_email=false` no se toca el historial de envíos;
  con `true` solo se reencolan elegibles y nunca se duplican ya enviados.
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
  afectadas. En `roadmap.md`, al marcar R-08, corregir la frase de que implica
  escribir en `facturas`: el dashboard mantiene la regla y usa tablas propias.
- En `elite-dashboard`: actualizar `AGENTS.md`/README si cambian convenciones o
  variables, y `docs/specs`/`docs/plans` correspondientes.

## 19. Decisiones tomadas

1. Sin migración de datos: tablas nuevas y generación histórica desde las
   fuentes existentes.
2. Tablas nuevas propias del dashboard: configuración, periodos y recibos.
3. Se leen `contadores` y `vecinos` existentes; no se copian. También para el
   histórico se usan los `vecinos` actuales; las diferencias por cambios de
   vecino/coeficiente se reportan como esperadas.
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
    periodos nuevos. Un periodo solo se crea cuando el cálculo es válido; los
    bloqueos van a `facturacion_incidencias`.
12. El reparto replica la aritmética JavaScript de n8n (`toFixed`, `Math.ceil`
    y sus restos) para coincidir al céntimo; incluye el redondeo normal de
    `importe_fijo`, el `roundUp` intermedio de la parte variable y los totales
    sin redondear en el precio del kWh.
13. La ventana de lecturas `[inicio 00:00, fin 00:00]` en Madrid coincide con
    el comportamiento real de n8n (comprobado en ejecución); se exige margen
    máximo de desfase y lecturas completas en ambos extremos.
14. Los correos `pendiente`/`error` se reintentan hasta `max_intentos_email`;
    el admin puede reintentar los fallidos de un periodo sin tocar `enviado` ni
    `omitido`.
15. El rollback incluye marcar manualmente `facturaelectrica.facturada = true`
    para lo emitido por el dashboard antes de reactivar n8n, o reactivarlo con
    el envío a vecinos desactivado.
16. La reemisión manual de un periodo `emitido`/`error` está en el alcance:
    recalcula con datos vigentes, sustituye recibos y ficheros de Drive de
    forma atómica (si falla no toca lo anterior), conserva/a reenvía correos
    según elección explícita del admin y queda auditada (§10.6).
17. La ventana de lecturas se calcula en SQL con `AT TIME ZONE 'Europe/Madrid'`;
    el cálculo puro recibe `VentanaLecturas`. La consulta de lecturas se acota
    al periodo `[inicio, fin]` y los contadores retirados antes del periodo no
    aparecen. El desfase se valida por piso, permitiendo cambios de contador a
    mitad de periodo si el piso queda cubierto al inicio y al final.
18. Con `envio_email_activo=false`, los destinatarios elegibles y el resumen
    administrativo quedan en `omitido`/`no_aplica`; activar el interruptor más
    tarde no provoca envíos del histórico.
19. Las reemisiones actualizan recibos en sitio para conservar el historial de
    correos, usan nombres de archivo deterministas `_v<reemisiones+1>` y
    limpian/actualizan restos de intentos fallidos.
20. Una incidencia persistente mantiene la tarea `facturacion-aerotermia` en
    `error` como recordatorio diario; la métrica de incidencias por código
    permite separar bloqueo de datos de fallo técnico en Grafana.
21. Si `facturaelectrica` tiene la factura con `facturada = true`, el periodo
    nunca envía correos aunque el envío esté activo (estado `omitido` con
    motivo `'enviado por n8n'`); el corte solo se hace tras comprobar que no
    hay pendientes de n8n, que lo enviado por n8n tiene periodo y que no hay
    incidencias abiertas de facturas ya facturadas.

## 20. Pendientes y trabajo futuro

- Revisar con datos reales las diferencias del validador histórico (coeficientes
  actuales vs históricos, redondeo y posibles contadores sin vecino) antes de
  generar. Los cambios de vecino/coeficiente asumidos se documentarán.
- Validar visualmente el PDF local contra el recibo actual y ajustar la
  plantilla si hace falta.
- Retirar las consultas legacy (`FACTURACION_FUENTE_RECIBOS=legacy`) y las
  tablas antiguas cuando R-08 esté estable y n8n retirado.
