# Datadis: ejecución cada 3 días, guard de 24 h y reintentos de login

*Diseño · 2026-12-15 · Estado: propuesto*

## Intención

La tarea `datadis-consumo` corre a diario a las 06:00 y consulta cada CUPS con
el mismo rango del mes en curso. Datadis rechaza con 429 una consulta idéntica
durante 24 h (por usuario y parámetros) y las llamadas rechazadas también
cuentan para la ventana. Un cron diario a hora fija deja ~24 h exactas (23 h
en el cambio de hora de primavera), así que se pisa el límite con facilidad;
además una ejecución manual 12 h antes provoca 429 en la siguiente programada.

El 15/12 la tarea falló además por timeout en la fase previa a consumo
(login o `get-supplies`), tras 2 intentos de 30 s.

No consultamos estos datos a diario y no se pierde información por espaciar las
ejecuciones: cada sincronización pide el mes completo y hace *upsert* por
`(cups, fecha, hora)`; Datadis publica con D+1/D+2. Queremos espaciar la
ejecución a ~72 h, con un guard que garantice que nunca se consulta dentro de
las 24 h, y reintentar los fallos de login/suministros donde no aplica la
regla de 24 h.

## Alcance

- Guard persistente (`ultima_consulta_at`) que omite la ejecución si no han
  pasado ≥ 60 h desde el último intento que llegó a consultar consumo.
- Mantener el cron diario `0 6 * * *` y usar el guard para ejecutar realmente
  cada 3 días (72 h), sin los saltos de `*/3` al cambiar de mes.
- Reintentos solo en `login` y `get-supplies` (3 intentos totales, backoff
  5 s y 15 s).
- Sin reintentos automáticos en `get-consumption-data` (timeouts, 5xx, 429).
- Si falla antes de la primera consulta de consumo, no se actualiza el guard:
  el cron del día siguiente reintenta.
- Las ejecuciones manuales respetan el guard.
- Logs claros de cada paso y del motivo de omitir.
- Tests y actualización de documentación.

## Fuera de alcance

- Cambiar la expresión cron del planificador o añadir intervalos al mismo.
- Reintentar CUPS fallidos en una pasada posterior independiente de la
  ejecución normal.
- Cambiar la ventana mensual de consulta o la lógica de `calcularVentana`.
- Cambiar el esquema de tablas de n8n.
- Aumentar `DATADIS_TIMEOUT_MS` (se mantiene 30 s).

## Estado actual

- `api/src/lib/tareas.ts` registra `datadis-consumo` con cron `0 6 * * *` y
  handler `sincronizarConsumoElectrico()`.
- `api/src/lib/datadis.ts` hace `login` y `getSupplies` fuera de cualquier
  `try/catch` y luego itera CUPS; los errores por CUPS se agrupan en
  `ErrorSincronizacionDatadis`.
- `api/src/lib/datadisClient.ts` usa `pedir()` con `intentos = 2` para todas
  las llamadas: reintenta timeouts de red y 429/5xx con 1 s de espera. En
  consumo, reintentar un 429 o un timeout es contraproducente por la ventana
  de 24 h.
- El planificador ejecuta cada tarea con advisory lock y persiste la ejecución
  (incluido su log) en `tareas_ejecuciones`; las ejecuciones manuales llaman
  al mismo handler.

## Approaches considerados

1. **Guard persistente + cron diario + reintentos acotados (elegido).**
   Garantiza >24 h reales, recupera el día siguiente si el fallo fue previo a
   consumo y mantiene la ejecución manual segura. Coste: migración pequeña y
   separar la política de reintentos por endpoint.
2. **Solo cambiar el cron a `0 6 */3 * *`.** Cero código, pero `*/3` se rompe
   en cambios de mes (p. ej. día 30/31 y día 1) y no protege frente a
   ejecuciones manuales ni al cambio de hora. Descartado.
3. **Cron cada 25 h o 48 h.** Más frecuencia de la necesaria; 25 h exige
   planificación horaria y deriva la hora del día. Descartado porque el
   usuario no necesita datos diarios y prefiere minimizar llamadas.
4. **Reintentar toda la sincronización ante cualquier fallo.** Puede repetir
   una consulta de consumo que Datadis ya recibió, devolver 429 y alargar el
   bloqueo. Descartado.

## Decisión

### Guard de ventana

Migración nueva `api/migrations/020_datadis_guard.sql` con una tabla de una
sola fila (patrón singleton):

```sql
CREATE TABLE IF NOT EXISTS datadis_control (
  id                  SMALLINT PRIMARY KEY CHECK (id = 1),
  ultima_consulta_at  TIMESTAMPTZ NOT NULL
);
```

- Permisos para el rol de runtime (`SELECT`, `INSERT`, `UPDATE`) y owner
  `migrator`/`migrator_dev`, siguiendo el patrón de migraciones anteriores.
- `sincronizarConsumoElectrico` lee `ultima_consulta_at` al principio. Si
  existe y `ahora - ultima_consulta_at < 60 h`, registra un `info`
  `Sincronización de Datadis omitida: última consulta hace X h` y termina sin
  llamar a Datadis. No es un error.
- Se actualiza `ultima_consulta_at` **antes de enviar la primera consulta de
  `get-consumption-data`** (y solo si se llega a esa fase), para que un fallo
  posterior de uno o varios CUPS también respete las 24 h.
- Si fallan `login` o `get-supplies` tras los reintentos, no se toca el guard;
  como el cron es diario, se vuelve a intentar a las 06:00 del día siguiente.
- Las ejecuciones manuales usan el mismo handler y por tanto el mismo guard.
  En el log de la ejecución queda el motivo de la omisión.

Con cron diario y umbral de 60 h: tras una ejecución el día D, las de D+1
(24 h) y D+2 (48 h) se omiten y la de D+3 (72 h) se ejecuta. El margen de
60 h absorbe cambios de hora (71–73 h) y jitter.

### Reintentos y política del cliente

- `pedir()` acepta el número de intentos y los backoffs como parámetros por
  llamada, en lugar de reintentar siempre con `intentos = 2` y 1 s.
- `login` y `getSupplies`: 3 intentos totales; reintenta timeout de red,
  errores de red y 5xx con esperas de 5 s y 15 s. No reintenta 4xx (incluido
  401 y 429).
- `getConsumption`: 1 intento. No reintenta ni 429, ni 5xx, ni timeout, ni
  errores de red. Si falla un CUPS se anota en `resumen.errores`, se continúa
  con los demás y la tarea termina con `ErrorSincronizacionDatadis` como hoy.

### Logs

- `info` al empezar login, al empezar la consulta de suministros y al
  actualizar el guard.
- `warn` al omitir por guard y al fallar un reintento de login/suministros
  (intento, endpoint y motivo).
- El error final conserva la serialización actual en `tareas_ejecuciones`.

### Observabilidad y documentación

- Las métricas existentes `dashboard_tareas_*` siguen aplicando; no se añaden
  labels nuevos.
- Actualizar `docs/` del repo (descripción de la tarea `datadis-consumo`) y,
  si cambia el comportamiento operativo documentado, la página
  correspondiente de `EdificioElite/docs`.

### Tests

- Cliente Datadis: `login`/`getSupplies` reintentan timeout/5xx hasta 3
  intentos con los backoffs indicados; no reintentan 401/429; `getConsumption`
  hace un único intento y propaga el error.
- Sincronización: omite si `ultima_consulta_at` < 60 h; ejecuta si ≥ 60 h;
  actualiza el guard al llegar a consumo aunque un CUPS falle; no lo actualiza
  si falla login/suministros; una segunda ejecución dentro de 60 h no llama al
  `fetch`.
- Tarea/ruta manual: el handler manual queda sujeto al mismo guard.
