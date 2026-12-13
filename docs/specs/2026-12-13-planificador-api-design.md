# Planificador de tareas en la API (R-05)

*Diseño · 2026-12-13 · Estado: propuesto*

## Intención

La API no tiene tareas programadas. Los workflows de n8n con webhook los lanza
un planificador externo que ni siquiera está documentado. Para migrar Datadis
(R-07), la facturación (R-08), los avisos (R-11) y los jobs de facturas
(R-13/R-14) hace falta un planificador dentro del dashboard.

R-05 deja la infraestructura: registro de tareas, ejecución con logs y métricas,
y un lock en Postgres para que no se solapen dos ejecuciones aunque haya más de
una réplica.

## Alcance

- `node-cron` dentro de la API, arrancado desde `index.ts`.
- Registro de tareas con expresión cron, handler y nombre.
- Lock por tarea con advisory lock de Postgres.
- Métricas y logs por ejecución.
- Parada limpia en `SIGTERM`/`SIGINT`.
- Variables `SCHEDULER_ENABLED` y `SCHEDULER_TIMEZONE`.
- Paneles en Grafana y documentación.

## Fuera de alcance

- Tareas de negocio concretas: la primera la añade R-07.
- Reintentos, colas, prioridades o historial en base de datos.
- Repetición de ejecuciones perdidas si la API estaba caída.
- Un worker aparte o un cron del host.
- Cambiar el planificador externo de n8n (R-16).

## Decisión

Se usa `node-cron` en el proceso de la API. Hoy hay **una sola réplica**, así que
no hace falta un worker. El lock se hace en Postgres para que la solución siga
siendo correcta si algún día se escala la API.

### Lock

Por cada ejecución:

1. Pedir un cliente dedicado a `pool`.
2. `SELECT pg_try_advisory_lock(hashtext('dashboard-tareas'), hashtext($1))`.
3. Si devuelve `false`, la tarea se omite: otra réplica (o la misma ejecución
   anterior) la tiene.
4. Si devuelve `true`, ejecutar el handler y, en `finally`,
   `pg_advisory_unlock` y liberar el cliente.

El lock es de sesión: si el proceso muere, la conexión se cierra y Postgres lo
libera. Es por tarea, así que dos tareas distintas pueden correr a la vez; las
ejecuciones de la misma tarea nunca se solapan.

Coste: una conexión del pool mientras dura la tarea. Con pocas tareas y un pool
de 10 es aceptable; los handlers deben tener sus propios timeouts.

## Interfaz

`api/src/lib/scheduler.ts` exporta una fábrica para poder probarla sin arrancar
`node-cron` ni tocar la base:

```ts
export interface TareaProgramada {
  nombre: string;
  expresion: string;
  handler: () => Promise<void>;
}

export interface Planificador {
  registrarTarea(tarea: TareaProgramada): void;
  iniciar(): void;
  detener(): void;
  ejecutar(tarea: TareaProgramada): Promise<void>;
  tareas(): TareaProgramada[];
}

export function crearPlanificador(deps?: {
  pool?: { connect: () => Promise<ClienteLock> };
  cron?: typeof cron;
  timezone?: string;
  habilitado?: boolean;
}): Planificador;
```

- `registrarTarea` valida nombre único y expresión con `cron.validate`; una
  expresión inválida o un nombre repetido lanzan al arrancar (fallo rápido).
- `iniciar` programa cada tarea con la zona horaria configurada y registra
  cuántas hay.
- `detener` para los `ScheduledTask` de `node-cron`.
- `ejecutar` es la unidad que usan los tests y el callback programado.

En `index.ts`:

```ts
const planificador = crearPlanificador();
// ...
if (config.schedulerEnabled) planificador.iniciar();
```

`SIGTERM`/`SIGINT` llaman a `planificador.detener()` y cierran el servidor.

## Métricas

En `api/src/lib/metrics.ts`:

| Métrica | Tipo | Labels | Para qué |
|---|---|---|---|
| `dashboard_tareas_ejecuciones_total` | counter | `job`, `outcome` (`success`, `error`, `skipped`) | Volumen y resultado |
| `dashboard_tareas_ultima_ejecucion_timestamp_seconds` | gauge | `job` | Antigüedad de la última ejecución |
| `dashboard_tareas_duracion_segundos` | gauge | `job` | Duración de la última ejecución |
| `dashboard_tareas_en_curso` | gauge | `job` | 1 mientras corre |

`skipped` no actualiza «última ejecución»: no ha sido una ejecución real.

## Logs

- Inicio: `logger.info({ job }, 'Tarea iniciada')`.
- Fin: `logger.info({ job, durationMs }, 'Tarea completada')`.
- Error: `logger.error({ err, job, durationMs }, 'Tarea fallida')`.
- Omitida: `logger.warn({ job }, 'Tarea omitida: ya en ejecución')`.
- Arranque: `logger.info({ tareas, timezone }, 'Planificador iniciado')`.

## Configuración

| Variable | Por defecto | Notas |
|---|---|---|
| `SCHEDULER_ENABLED` | `true` | `false` no arranca ninguna tarea (tests, mantenimiento) |
| `SCHEDULER_TIMEZONE` | `Europe/Madrid` | Zona de las expresiones cron |

La API ya corre con `TZ=Europe/Madrid` en el compose, pero la zona del
planificador se pasa explícita para no depender del entorno.

## Añadir una tarea

1. Crear un módulo de tarea con un handler `async` idempotente.
2. Registrar:

```ts
planificador.registrarTarea({
  nombre: 'datadis-consumo',
  expresion: '0 6 * * *',
  handler: importarConsumoDatadis,
});
```

3. Añadir su panel/alerta si procede y documentarla.

R-07 será el primer consumidor.

## Tests

- `crearPlanificador` con pool/cron falsos:
  - lock obtenido → handler ejecutado y unlock llamado;
  - lock no obtenido → handler no ejecutado y `skipped`;
  - handler falla → unlock igualmente y `error`;
  - `registrarTarea` rechaza nombre duplicado y expresión inválida;
  - `iniciar` programa con la zona correcta y `detener` para las tareas.
- No se arranca `node-cron` real en los tests.

## Grafana

Añadir al dashboard `grafana/observabilidad.json`:

- fila «Tareas programadas»;
- ejecuciones en 24 h por `job`/`outcome`;
- minutos desde la última ejecución;
- duración de la última ejecución.

## Documentación

- Nueva página `docs/sistemas/dashboard/tareas.md`.
- `despliegue.md`: variables nuevas.
- `observabilidad.md`: métricas/paneles.
- `roadmap.md`: R-05 a `Hecho`.
- `AGENTS.md` del dashboard: nota de dónde se registran las tareas.

## Riesgos

- **Una conexión ocupada por tarea**: aceptable con pocas tareas; si una tarea
  se cuelga, el lock se mantiene hasta que termine o muera el proceso. Los
  handlers deben tener timeouts.
- **Sin repetición de ejecuciones perdidas**: si la API está caída a la hora del
  cron, no se recupera. Se puede añadir más adelante.
- **Expresiones inválidas tumban el arranque**: es intencional para no desplegar
  un planificador roto.
- **Reinicio de la API**: las tareas se reprograman al arrancar; el lock evita
  solapes con una ejecución que siguiera viva en otra réplica.
- **Sin tarea real todavía**: R-05 se valida con tests; R-07 añade la primera y
  se comprueba en producción.
