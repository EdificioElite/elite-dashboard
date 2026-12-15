# Log de ejecuciones de tareas programadas

*Diseño · 2026-12-15 · Estado: propuesto*

## Intención

Cuando falla una tarea programada (por ejemplo `datadis-consumo`), el panel
`/admin/estado` solo enseña un chip «Error». El detalle está en memoria y es
solo `err.message`; se pierde al reiniciar y no incluye stack, contexto ni las
líneas de log de la ejecución. Para diagnosticar hay que ir a Grafana/Loki.

Queremos que hacer click en «Error» abra un modal con el log de esa ejecución,
sin salir del dashboard y sin depender de Loki.

## Alcance

- Guardar en Postgres las últimas ejecuciones de cada tarea programada, con su
  resultado, error detallado y las líneas de log capturadas durante la
  ejecución.
- Capturar los logs emitidos durante la tarea (pino en proceso y salida de
  procesos hijo de tareas) sin cambiar los logs actuales.
- Endpoint para consultar la última ejecución de una tarea.
- Modal en `/admin/estado` al hacer click en el chip «Error».
- Mantener el chip «Error» tras reiniciar la API hidratando el estado de tareas
  con la última ejecución persistida.
- Tests de API y frontend.
- Documentación en el repo y en `EdificioElite/docs`.

## Fuera de alcance

- Consultar Loki desde la API.
- Histórico completo en la interfaz o filtros/búsqueda de logs; solo se muestra
  la última ejecución.
- Hacer clicable el chip «OK» u «Omitida».
- Cambiar la lógica de negocio de las tareas, las alertas o las métricas de
  Grafana.
- Persistir las ejecuciones omitidas por lock (`skipped`).
- Tocar tablas de n8n.

## Estado actual

- `api/src/lib/scheduler.ts` mantiene `EstadoTarea` en memoria: última
  ejecución, duración, outcome y `ultimoError` (solo `err.message`).
- Los logs de pino van a stdout y Alloy los lleva a Loki. La API no consulta
  Loki; además Loki no está en la red `elite_shared` y no tiene autenticación.
- `datadis-consumo` corre en la API; `facturas-email` corre en un proceso hijo
  cuyo stdout/stderr se hereda al contenedor.
- `GET /api/admin/estado` devuelve `tareas: planificador.estado()`.

## Approaches considerados

1. **Tabla de ejecuciones en Postgres + captura de logs (elegido).**
   Sobrevive a reinicios, no depende de Loki y el dashboard es dueño de sus
   tablas. Coste: migración, captura en el planificador, endpoint y modal.
2. **Proxy a Loki.** Enseña los logs exactos de Grafana, pero exige conectar
   Loki a la red de la API, configurarla y asumir su disponibilidad y falta de
   auth.
3. **Buffer en memoria.** Lo más rápido, pero se pierde al reiniciar y no deja
   histórico.

Se elige la 1 porque el panel ya promete ser la vista rápida de operación y el
diagnóstico debe seguir disponible después de un reinicio o de la siguiente
ejecución.

## Decisión

### Base de datos

Migración nueva `api/migrations/019_tareas_ejecuciones.sql`:

```sql
CREATE TABLE IF NOT EXISTS tareas_ejecuciones (
  id             BIGSERIAL PRIMARY KEY,
  tarea          VARCHAR(64) NOT NULL,
  inicio         TIMESTAMPTZ NOT NULL,
  fin            TIMESTAMPTZ NOT NULL,
  duracion_ms    INTEGER NOT NULL,
  outcome        VARCHAR(16) NOT NULL CHECK (outcome IN ('success', 'error')),
  error_mensaje  TEXT,
  error_detalle  JSONB,
  log            JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tareas_ejecuciones_tarea_inicio
  ON tareas_ejecuciones (tarea, inicio DESC);
```

- Propiedad del dashboard. `ALTER TABLE ... OWNER TO dashboard_api` si el rol
  existe (como `013_auditoria.sql`) y `GRANT SELECT, INSERT, DELETE` más
  `USAGE, SELECT` de la secuencia a `dashboard_api` y `dashboard_api_dev` si
  existen.
- Se guardan solo `success` y `error`. `skipped` sigue solo en memoria.
- Retención: tras insertar, borrar las ejecuciones de esa tarea que no estén
  entre las **20 más recientes** (por `inicio DESC`). No hay más histórico ni
  purga por fecha.
- `error_mensaje` es el mensaje corto que ya usa `EstadoTarea.ultimoError`.
- `error_detalle` es `null` en éxito; en error incluye `{ tipo, mensaje, stack }`
  y las propiedades propias serializables del error (por ejemplo `resumen` de
  `ErrorSincronizacionDatadis`), con guardas para errores sin stack o con
  propiedades circulares/grandes.
- `log` es un array JSON de entradas `{ ts, nivel, mensaje, contexto }`:
  - `ts`: ISO 8601.
  - `nivel`: `info` | `warn` | `error` (mapeado desde el nivel numérico de pino;
    otros niveles se guardan como `info`/`warn`/`error` según su rango).
  - `mensaje`: `msg` del log.
  - `contexto`: objeto con el resto del contexto (sin `time`, `pid`,
    `hostname`, `level`, `msg`). Para `err`, se conserva el objeto serializado
    por pino (tipo, mensaje, stack y detalles).
- Límites del log por ejecución: máximo **200 entradas** y **64 KiB** de JSON
  serializado. Cada entrada se limita a 8 KiB por contexto/valor largo
  (truncado con marca). Al superar un límite se deja de capturar y se añade una
  última entrada de aviso «Log truncado» si cabe.

### Captura de logs

- Nuevo módulo `api/src/lib/capturaLog.ts` con un `AsyncLocalStorage` que
  contiene el colector de la ejecución activa.
- `logger.ts` pasa a escribir con `pino.multistream` en dos destinos: stdout
  (como ahora) y un stream de captura que, si hay colector activo en el
  `AsyncLocalStorage`, añade la entrada al colector. El resto de la aplicación
  no cambia su forma de loguear. La redacción de pino ya se aplica antes de
  llegar al stream, así que lo guardado está redactado.
- La captura es por contexto asíncrono: dos tareas concurrentes no mezclan
  líneas. Los logs fuera de una ejecución de tarea no se guardan en la base.
- El scheduler ejecuta la tarea dentro de `ejecutarConCaptura`. Esto captura las
  líneas del propio handler (`logger.info`/`warn`/`error` de Datadis, etc.) y
  las del ciclo de vida del planificador («Tarea iniciada», «Tarea
  completada»/«Tarea fallida»).
- `facturasChild.ts` deja de heredar stdout/stderr del hijo: los captura con
  `pipe`, reenvía los bytes a `process.stdout`/`process.stderr` (Loki sigue
  viendo lo mismo) y, línea a línea, los pasa al capturador activo. El parser
  tolera líneas que no son JSON de pino y las guarda como mensaje plano. Hay que
  manejar bien los buffers partidos entre chunks y vaciar el remanente al cerrar.
- Persistencia desde el scheduler con un repositorio nuevo
  `api/src/lib/tareasEjecuciones.ts` (`guardarEjecucion`,
  `obtenerUltimaEjecucion`, `obtenerUltimasPorTarea`), inyectable en
  `crearPlanificador` para tests. El fallo al guardar no cambia el outcome de la
  tarea ni las métricas: se registra con
  `logger.warn({ err, job }, 'No se pudo guardar la ejecución de la tarea')`.
- El guardado ocurre una vez conocido el resultado (también si el error es al
  obtener el lock) y no retiene el lock de la tarea más de lo necesario.

### Estado hidratado tras reinicio

`GET /api/admin/estado` consulta la última ejecución persistida por tarea
(`DISTINCT ON (tarea) ... ORDER BY tarea, inicio DESC`) y la fusiona con
`planificador.estado()`:

- Si memoria no tiene ejecución o la persistida es más reciente (`inicio` >
  `ultimoIntento` en memoria), se rellenan `ultimaEjecucion`, `ultimoIntento`,
  `duracionMs`, `ultimoOutcome` y `ultimoError` desde la fila.
- `enCurso` siempre sale de memoria.
- Si la consulta falla, el endpoint mantiene el comportamiento actual (500 con
  log de error), igual que el resto de consultas de estado.

Así, tras un reinicio de la API que pierda el estado en memoria, el panel sigue
mostrando el último error y su chip sigue abriendo el log.

### API

`GET /api/admin/tareas/:nombre/ejecuciones/ultima`

- Middlewares: `authMiddleware` + `requireRole('directiva', 'admin')`, los
  mismos que `GET /api/admin/estado` (ambos roles ven el chip «Error»).
- Si `:nombre` no es una tarea registrada en el planificador: `404`
  `{ error: 'Tarea no encontrada' }`.
- Si no hay ejecuciones guardadas para la tarea: `404`
  `{ error: 'No hay ejecuciones registradas para esta tarea' }`.
- Respuesta `200`:

```json
{
  "id": 42,
  "tarea": "datadis-consumo",
  "inicio": "2026-12-15T05:00:00.000Z",
  "fin": "2026-12-15T05:01:01.753Z",
  "duracionMs": 61753,
  "outcome": "error",
  "error": {
    "mensaje": "The operation was aborted due to timeout",
    "tipo": "TimeoutError",
    "stack": "TimeoutError: ...",
    "detalle": {}
  },
  "log": [
    {
      "ts": "2026-12-15T05:00:00.012Z",
      "nivel": "info",
      "mensaje": "Tarea iniciada",
      "contexto": { "job": "datadis-consumo" }
    }
  ]
}
```

- En `success`, `error` es `null` y `error_mensaje`/`error_detalle` son `null`
  en base.

### Interfaz

- En `EstadoPage`, el chip «Error» pasa a ser un `<button>` con el mismo
  aspecto, `title` «Ver log de la última ejecución» y nombre accesible que
  incluya la tarea. El resto de chips no cambia.
- Al pulsar se abre `LogEjecucionModal`:
  - Reutiliza `modal-backdrop` y `modal-panel`, más ancho (aprox. 860–940 px con
    `max-w-[94vw]`), cierre con Escape, backdrop y botón ×, `role="dialog"` y
    `aria-modal="true"`.
  - Al abrir llama a `GET /api/admin/tareas/:nombre/ejecuciones/ultima`.
  - Cabecera con nombre de la tarea, chip de outcome (success/error), inicio,
    fin y duración.
  - Si hay error: mensaje destacado, stack en bloque monoespaciado y detalle
    estructurado legible.
  - Lista de log en bloque monoespaciado con scroll, una entrada por línea con
    hora local de Madrid, nivel y mensaje; el contexto/err se muestra debajo
    con formato legible (JSON indentado o stack), sin volcar objetos enormes.
  - Estados de carga, error de petición con botón de reintentar y vacío («No
    hay log guardado para esta tarea»).
- Solo se pide al abrir; no hay polling ni precarga.
- Estilos con Tailwind y tokens existentes, sin tema nuevo.

## Seguridad y observabilidad

- El contenido guardado ya pasó por la redacción de pino (password, token,
  authorization, cookie, etc.). Aun así el endpoint restringe el acceso a
  `directiva`/`admin`, igual que el panel; los logs pueden contener CUPS o
  emails.
- Sin variables de entorno nuevas ni acceso desde la API a Loki.
- El nuevo GET queda cubierto por `http_request_duration_seconds`; no se
  añaden counters de negocio ni cambios en `grafana/observabilidad.json`.
- Los fallos al persistir una ejecución se loguean como warning con `err` y
  `job`, y no afectan al resultado de la tarea.

## Tests

Backend:

- `tareasEjecuciones`: inserta, limita a 20 por tarea, serializa/lee log y
  error; filtra por tarea.
- `scheduler.test.ts`: guarda éxito y error con log capturado y error detallado;
  no guarda `skipped`; si el repositorio falla, la tarea sigue en
  `success`/`error` y hace warning; dos ejecuciones concurrentes no mezclan log.
- Captura de logs: los logs dentro de la captura se guardan redactados y con
  contexto; los de fuera no; truncado a límites; `facturasChild` reenvía la
  salida al stdout del padre y la captura línea a línea.
- `estado.test.ts`: `/admin/estado` fusiona última ejecución persistida y
  respeta `enCurso` y lo más reciente en memoria.
- `tareasAdmin.test.ts` o `estado.test.ts`: endpoint de última ejecución
  (401/403, tarea desconocida, sin ejecuciones, 200 con log y error).

Frontend:

- `EstadoPage.test.tsx`: el chip Error es un botón; al pulsarlo llama al
  endpoint y muestra el modal con error y log; cierre; estados de carga, vacío
  y error. El chip OK sigue sin ser botón.

No se añade e2e nuevo.

## Documentación

- `docs/specs/` con este diseño y el plan en `docs/plans/`.
- Repo `EdificioElite/docs`: `docs/sistemas/dashboard/api.md` (endpoint y
  hidratación de estado), `observabilidad.md` (dónde se guarda y cómo se ve el
  log en el panel), `esquema.md` (tabla nueva) y `tareas.md` si aplica.
- `README.md`/`AGENTS.md`: añadir `tareas_ejecuciones` a las tablas propiedad
  del dashboard.

## Lo que queda al implementador

- Nombres exactos de helpers y estructura de componentes.
- Formato visual concreto de las entradas de log y del detalle de error.
- Estrategia exacta de serialización segura del error y del parseo de líneas.
- Ajustes finos de estilos y textos del modal.
