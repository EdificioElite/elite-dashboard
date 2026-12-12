# Panel de estado del sistema (R-03)

*Diseño · 2026-12-12 · Estado: propuesto*

## Intención

Hoy la única forma de saber si la telelectura está viva es mirar Grafana o
consultar la base a mano. `/api/health` devuelve `{status:'ok'}` y no dice nada
de la ingesta ni de la versión desplegada. R-03 añade una página de admin con
una foto del estado: última ingesta, contadores esperados que faltan, relojes
desactualizados, resets de la última lectura y versión de la API.

Es también el primer paso para sustituir parte de los avisos de n8n: el panel
enseña el problema y enlaza a Grafana para el detalle y el histórico.

## Alcance

- Endpoint `GET /api/admin/estado` para `directiva` y `admin`.
- Página `/admin/estado` en el dashboard, en el menú Admin.
- `/api/health` pasa a devolver también la versión de la API.
- Tests de API y frontend.
- Documentación de operación en `EdificioElite/docs`.

## Fuera de alcance

- Histórico de resets y tendencias: eso se queda en Grafana/Prometheus.
- Guardar el resultado de cada ingesta en una tabla nueva.
- Cambiar la lógica de ingesta, las métricas o las alertas de Grafana.
- Alertas push propias del panel.
- R-02 (secretos) y el resto del roadmap.

## Estado actual

- La ingesta (`POST /api/contadores`) actualiza gauges en memoria:
  `dashboard_contadores_faltantes`, `dashboard_contadores_desactualizados`,
  `dashboard_contadores_resets_total` y
  `dashboard_contadores_ultima_ingesta_timestamp_seconds`.
- Esos gauges se pierden al reiniciar la API y el contador de resets vuelve a 0.
- En la base están `contadores` (hypertable, `created` timestamptz, reloj del
  contador en `datetime_inst_value_0_0_0`) y `vecinos`
  (`device_identification`, `serial_number`, `piso`).
- La lógica de detección ya existe y está probada en
  `api/src/lib/contadoresIngest.ts`: `detectarFaltantes`,
  `detectarDesactualizados` y `detectarResets`.

## Decisión

Se calcula el estado **desde la base** en el momento de la petición. No se leen
los gauges de Prometheus porque tras un reinicio están vacíos y darían una foto
falsa. No se crea una tabla de histórico porque el histórico ya está en
Prometheus y R-03 no lo necesita.

Los resets se detectan comparando las **dos últimas lecturas** de cada contador,
igual que hace la ingesta con el lote nuevo y la lectura previa. Un reset que ya
haya sido superado por una lectura posterior no aparece en el panel; para eso
está el contador de Grafana.

## API

### `GET /api/admin/estado`

Middlewares: `authMiddleware` + `requireRole('directiva', 'admin')`.

Respuesta:

```json
{
  "generadoEn": "2026-12-12T21:30:00.000Z",
  "version": "1.24.0",
  "ultimaIngesta": "2026-12-12T21:28:10.000Z",
  "ingestaParada": false,
  "umbrales": { "faltanteMin": 15, "desactualizadoMin": 120, "paradaMin": 30 },
  "resumen": {
    "esperados": 32,
    "conLectura": 31,
    "faltantes": 1,
    "desactualizados": 2,
    "resets": 0
  },
  "contadores": [
    {
      "piso": "1A",
      "device_identification": "…",
      "serial_number": "…",
      "ultimaLectura": "2026-12-12T21:25:00.000Z",
      "desfaseRelojMin": 3,
      "relojContador": "2026-12-12T22:22:00",
      "estados": ["desactualizado"],
      "resets": []
    }
  ]
}
```

Reglas:

- `ultimaIngesta` = `MAX(created)` de `contadores`; `null` si no hay filas.
- `ingestaParada` = `now - ultimaIngesta > paradaMin` (30 min por defecto,
  alineado con la alerta de Grafana). Si no hay ingestas, `true`.
- `faltante` = un vecino con `device_identification` no nulo que no tiene
  lectura, o cuya última lectura es anterior a `ultimaIngesta - faltanteMin`
  (15 min por defecto; el datalogger envía cada 5 min).
- `desactualizado` = `(created convertido a Europe/Madrid) − datetime_inst_value_0_0_0 >= desactualizadoMin`
  (reutiliza `CONTADORES_STALE_MINUTES`, 120 min por defecto). `created` es UTC;
  el reloj del contador va en hora local de Madrid.
- `reset` = cualquier descenso en los cuatro acumulados que ya vigila la
  ingesta (calor, frío, volumen del circuito y ACS), calculado con
  `detectarResets` sobre las dos últimas lecturas.
- `conLectura` = `esperados - faltantes`: contadores con lectura en el ciclo
  actual. La tarjeta se etiqueta «Con lectura reciente» y siempre cumple
  `conLectura + faltantes = esperados`. Un contador con lectura vieja cuenta
  como faltante, no como sano.
- `estados` incluye `reset` cuando `resets` no está vacío. Orden fijo:
  `faltante`, `desactualizado`, `reset`. Un contador puede acumular varios.
- `resets[].campo` usa nombres de negocio, no columnas: `calor`, `frio`,
  `volumen`, `acs`. El endpoint traduce las cuatro columnas de
  `detectarResets` a esas claves.
- `resumen.resets` cuenta **contadores** con al menos un campo con reset, no
  campos sueltos.
- `relojContador` es la hora que reporta el contador, en formato
  `YYYY-MM-DDTHH:mm:ss` y sin zona (hora local de Madrid). La tabla la muestra
  encima del desfase.
- Orden: primero los que tienen algún estado, después por `piso`.

| Columna de `detectarResets` | `campo` en la API |
|---|---|
| `energy_wh_inst_value_0_0_0` | `calor` |
| `energy_manufacturer_specific_02_wh_inst_value_0_0_0` | `frio` |
| `volume_m3_inst_value_0_0_0` | `volumen` |
| `volume_m3_inst_value_0_1_0` | `acs` |

### Consultas

1. Última ingesta:

```sql
SELECT MAX(created) AS ultima_ingesta FROM contadores;
```

2. Últimas dos lecturas por contador esperado:

```sql
SELECT v.piso, v.device_identification, v.serial_number,
       c.created, c.datetime_inst_value_0_0_0,
       c.energy_wh_inst_value_0_0_0,
       c.energy_manufacturer_specific_02_wh_inst_value_0_0_0,
       c.volume_m3_inst_value_0_0_0,
       c.volume_m3_inst_value_0_1_0
FROM vecinos v
LEFT JOIN LATERAL (
  SELECT created, datetime_inst_value_0_0_0,
         energy_wh_inst_value_0_0_0,
         energy_manufacturer_specific_02_wh_inst_value_0_0_0,
         volume_m3_inst_value_0_0_0,
         volume_m3_inst_value_0_1_0
  FROM contadores c
  WHERE c.device_identification = v.device_identification
    AND c.serial_number::text = v.serial_number
  ORDER BY c.created DESC
  LIMIT 2
) c ON true
WHERE v.device_identification IS NOT NULL
ORDER BY v.piso, c.created DESC;
```

La PK de `contadores` es `(device_identification, serial_number, created)`, así
que cada lateral es una búsqueda por índice. Son ~32 contadores, no un escaneo
de la hypertable.

El agrupado y el cálculo de flags se hacen en TypeScript, reutilizando
`detectarResets` y el mismo criterio de redondeo de la ingesta. Un test fija la
equivalencia para el caso de reset.

### `/api/health`

Pasa de `{status:'ok'}` a `{status:'ok', version}`. La versión se inyecta en el
build:

- `config.appVersion = process.env.APP_VERSION || 'dev'`.
- `api/Dockerfile`: `ARG APP_VERSION=dev` + `ENV APP_VERSION=$APP_VERSION` en la
  etapa final.
- `.github/workflows/release.yml`: `build-args: APP_VERSION=${{ needs.release-please.outputs.version }}`.
- Dev, e2e y ejecución local sin variable: `dev`.

No se añade commit: la versión ya identifica el release y el footer del frontend
enseña el commit.

## Interfaz

Ruta `/admin/estado`, protegida con `requiredRole={['directiva','admin']}`.
Entrada en `ADMIN_NAV` después de «Aerotermia» y antes de «Documentación».

Estructura:

1. Cabecera: título «Estado del sistema», botón *Actualizar* y «Actualizado hace
   X» con refresco automático cada 60 s.
2. Aviso si `ingestaParada`: banda de atención con la última ingesta y enlace a
   Grafana.
3. Tarjetas de resumen: última ingesta, contadores con lectura / esperados,
   faltantes, desactualizados, resets en la última lectura.
4. Tabla: piso, contador (`device_identification` y serial abreviados), última
   lectura, desfase de reloj y chips de estado. Los resets muestran los campos
   afectados.
5. Enlace a Grafana:
   `https://grafana.edificioelite.com/d/dashboard-api-observabilidad`.
6. Estados de carga, error y vacío («No hay contadores esperados en
   `vecinos`»).

Estilos: los existentes del dashboard (Tailwind, tarjetas, `eyebrow`, chips).
No se introduce un tema nuevo.

## Seguridad y datos

- Solo lectura; no escribe en ninguna tabla.
- `directiva` y `admin` ya ven piso, `device_identification` y `serial_number`
  en las páginas de admin. El panel no añade datos personales nuevos.
- El endpoint exige token; `/api/health` sigue siendo público y solo añade la
  versión.

## Observabilidad

- El nuevo GET queda cubierto por `express-prom-bundle` (`http_request_duration_seconds`).
  No se crean contadores de negocio para una lectura.
- No se añaden gauges: el panel calcula desde la base y no compite con las
  métricas de la ingesta.
- Si la consulta falla, el endpoint responde 500 y lo registra en Loki con
  `logger.error({ err }, 'Estado sistema error')`.

## Tests

- `api/src/__tests__/estado.test.ts`:
  - 401 sin token y 403 con rol `usuario`;
  - resumen con base vacía (`ultimaIngesta: null`, `ingestaParada: true`);
  - contador al día → sin estados;
  - sin lectura o lectura vieja → `faltante`;
  - reloj retrasado → `desactualizado`;
  - energía que baja entre las dos últimas lecturas → `reset`;
  - ingesta parada → `ingestaParada: true`.
- `src/__tests__/EstadoPage.test.tsx`: carga, tarjetas, tabla, aviso de ingesta
  parada y estado vacío.
- `src/__tests__/Sidebar.test.tsx`: añadir la comprobación de «Estado».
- No se añade e2e nuevo: la página no tiene flujo de escritura y ya hay specs de
  admin que cubren el guard de rol.

## Documentación y despliegue

- `EdificioElite/docs`:
  - `docs/sistemas/dashboard/api.md`: endpoint y `/health` con versión.
  - `docs/sistemas/dashboard/observabilidad.md`: enlace al panel como vista de
    estado; el histórico sigue en Grafana.
  - `docs/sistemas/dashboard/roadmap.md`: R-03 a `Hecho` con la PR.
- Dashboard: `README.md`/`AGENTS.md` solo si cambia el flujo de despliegue.
- Release de la API y subida del tag en `portainer-compose` (PR aparte). El
  frontend va con Vercel.

## Riesgos y decisiones

- **Resets solo de la última lectura.** Es una limitación deliberada; el
  histórico y el contador acumulado están en Grafana.
- **Umbral de faltante.** 15 min asume la cadencia actual de 5 min. Si cambia,
  se ajusta `CONTADORES_MISSING_MINUTES` (nueva variable, por defecto 15).
- **Ingesta parada.** 30 min replica el umbral de la alerta de Grafana. Si se
  cambia allí, hay que cambiarlo aquí.
- **Coste.** Dos consultas por petición y ~32 búsquedas por índice; el refresco
  es de 60 s por pestaña abierta.
- **Zona horaria.** La API devuelve ISO; la página muestra la hora local.
  `created` es UTC y el reloj del contador va en Europe/Madrid: se comparan
  ambos en hora de Madrid (con DST) y el desfase se muestra firmado. Positivo =
  contador atrasado; negativo = adelantado.

## Lo que queda al implementador

- Estructura exacta de componentes y tarjetas, dentro de los estilos actuales.
- Textos y abreviaturas de la tabla.
- Microoptimización de las consultas si el plan se degrada con más contadores.
