# Datadis y página de Electricidad (R-07) — Diseño

**Fecha:** 2026-12-13
**Estado:** Aprobado
**Ámbito:** `elite-dashboard` (API + web) y `EdificioElite/docs`

## 1. Intención y por qué

El dashboard ya tiene un planificador de tareas (R-05) pero ninguna tarea de
negocio. El consumo eléctrico de los cuatro suministros de la comunidad lo
descarga hoy el workflow de n8n `Lectura Consumo Electrico` y lo guarda en la
tabla `consumos`, propiedad de n8n. El dashboard no la lee y los vecinos no
tienen ninguna página donde ver ese consumo.

R-07 hace dos cosas a la vez:

- Mueve la descarga de Datadis a la API del dashboard, como primera tarea real
  del planificador.
- Publica una página **Edificio → Electricidad** donde cualquier vecino
  autenticado ve el consumo diario de las cuatro líneas comunes.

La fuente de datos deja de ser n8n y pasa a ser una tabla del dashboard. El
histórico existente (70.480 filas, 2024-11-30 a 2026-12-10, 4 CUPS) se copia una
sola vez, a mano, desde pgAdmin.

## 2. Objetivos

- Tarea `datadis-consumo` en la API, diaria a las 06:00 `Europe/Madrid`.
- Tabla `consumos_electricos` propiedad del dashboard, con histórico completo.
- Copia única e idempotente de `public.consumos` a la tabla nueva.
- Endpoints de resumen y series para la página.
- Página `/electricidad` visible para todos los roles autenticados.
- Vigilancia: alerta en Grafana si la tarea falla o deja de ejecutarse.
- Retirar el workflow de n8n una vez verificada la primera sincronización.
- Documentar la tabla, los endpoints, la tarea, las variables y la operación.

## 3. No objetivos

- No hay vista horaria en la web: se guarda la hora, pero la página muestra día
  y mes.
- No se muestran euros, tarifas, facturas ni reparto por vivienda.
- No se toca el esquema de `consumos` ni se le conceden permisos nuevos.
- No hay gestión de CUPS desde el panel: el mapa CUPS → línea vive en código.
- No hay tiempo real: Datadis publica con 1–2 días de retraso.
- No se migra el bot de Telegram (está inactivo).
- El mock de Datadis no se despliega en producción.

## 4. Anti-objetivos

- Dos sistemas escribiendo el mismo dato a diario (dashboard y n8n).
- Duplicar para siempre las llamadas a Datadis.
- Contar la hora `24:00` como si fuera del día siguiente.
- Presentar el último dato como si fuera «hoy» en tiempo real.
- Depender de la tabla de n8n para leer el histórico.

## 5. Restricciones

- **Misma base de datos:** dashboard y n8n comparten `aerotermia` en
  TimescaleDB. `consumos` es de `n8nuser`; el dashboard no tiene `SELECT`.
- **Migraciones:** las ejecuta `migrator` (superusuario) con
  `api/src/migrate.ts`, que registra cada archivo en `schema_migrations`.
- **Runtime:** la API usa `dashboard_api` (prod) y `dashboard_api_dev` (dev).
- **Datadis:** login por formulario, token Bearer, `User-Agent` de navegador
  obligatorio (sin él devuelve 400/401), 4 CUPS, respuesta horaria.
- **Credenciales:** no se commitean. Van en el entorno del stack de Portainer
  como `DATADIS_USER` y `DATADIS_PASSWORD`.
- **Dev/e2e:** en e2e/CI no hay credenciales y la tarea no se registra; la
  tabla se llena con un seed. En dev desplegado se usa un mock de Datadis y
  credenciales dummy. Las alertas van filtradas por `env="prod"`.
- **Retraso:** el 2026-12-13 el último dato disponible era 2026-12-11.

## 6. Enfoques considerados

### A. El dashboard lee `consumos` de n8n

Ventaja: no hay copia y el histórico ya está. Inconvenientes: la tabla es de
n8n, el rol de runtime no tiene `SELECT`, no se le pueden añadir índices ni
columnas y el dashboard queda acoplado a un servicio que se quiere retirar.
**Descartado.**

### B. El dashboard escribe en `consumos`

Es la tabla de n8n y el `AGENTS.md` del stack prohíbe usarla desde otro
servicio. **Descartado.**

### C. Tabla nueva del dashboard + copia única (elegido)

Ventajas: propiedad clara, histórico completo, esquema propio y cero
dependencia de n8n. Inconveniente: una copia manual y unos días de convivencia
hasta archivar el workflow.

Dentro de C había dos formas de llenar el histórico:

1. **Copia manual desde pgAdmin** (elegida). Es un `INSERT ... SELECT` de una
   sola vez, idempotente, con los 70.480 registros que ya existen. El usuario
   la lanza cuando quiere.
2. **Backfill automático desde Datadis** (descartado). Serían ~24 meses × 4
   CUPS, con límites de la API y datos que ya tenemos. Más lento y redundante.

### D. Worker separado

Descartado en R-05: hay una sola réplica de la API y `node-cron` dentro de ella
es suficiente.

## 7. Modelo de datos

### 7.1 Tabla `consumos_electricos`

```sql
CREATE TABLE IF NOT EXISTS consumos_electricos (
  cups                        VARCHAR(32) NOT NULL,
  fecha                       DATE NOT NULL,
  hora                        SMALLINT NOT NULL CHECK (hora BETWEEN 1 AND 24),
  consumption_kwh             NUMERIC(12,4),
  obtain_method               VARCHAR(32),
  surplus_energy_kwh          NUMERIC(12,4),
  generation_energy_kwh       NUMERIC(12,4),
  self_consumption_energy_kwh NUMERIC(12,4),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (cups, fecha, hora)
);

CREATE INDEX IF NOT EXISTS idx_consumos_electricos_fecha
  ON consumos_electricos (fecha DESC, cups);
```

Permisos (patrón de la migración 013):

```sql
GRANT SELECT, INSERT, UPDATE ON public.consumos_electricos TO dashboard_api;
GRANT SELECT, INSERT, UPDATE ON public.consumos_electricos TO dashboard_api_dev;
```

La tabla la crea `migrator` y sigue siendo suya; los roles de runtime reciben
los permisos. No se cambia el propietario. Los `GRANT` van dentro de un
`DO $$` que comprueba que el rol existe, como la migración 013: en dev/e2e
puede no existir `dashboard_api` y un `GRANT` directo rompería la migración.

### 7.2 Por qué `fecha` + `hora` y no `datetime`

Datadis devuelve `date` (`YYYY/MM/DD`) y `time` (`01:00`…`24:00`). La hora
`24:00` es la última del día. n8n guarda `date + time` en un `timestamp`, y
Postgres convierte `24:00` en las **00:00 del día siguiente**. Si se agrupa por
`date(datetime)`, cada día pierde su última hora y se queda con la del día
anterior.

La tabla nueva guarda el día de consumo (`fecha`) y la hora 1–24 (`hora`), sin
conversiones de zona horaria. Así `SUM(consumption_kwh) GROUP BY fecha` es
exacto y el job nuevo escribe los mismos valores que Datadis. La API devuelve
`fecha` como texto (`YYYY-MM-DD`) para que `pg` no la convierta a `Date` y
desplace el día.

### 7.3 Líneas

| CUPS | Nombre | Color |
|---|---|---|
| `ES0022000001264285YP1P` | Socorro | `#4A5F7A` (`--accent-2`) |
| `ES0022000001333429EZ1P` | Garaje | `#5D7A4A` (`--sage`) |
| `ES0022000001333430ES1P` | Alumbrado | `#C9A87C` (`--accent-soft`) |
| `ES0022000001333432EV1P` | Aerotermia | `#A6754B` (`--accent`) |

El mapa vive en `api/src/lib/datadis.ts` (`LINEAS`). La sincronización recorre
`get-supplies` (la cuenta es la fuente de verdad), no el mapa. Si Datadis
devuelve un CUPS que no está en el mapa, se usa `CUPS <últimos 4>` como nombre,
color neutro y se registra un `warn`; no se descarta el dato. Si uno de los
cuatro CUPS del mapa no aparece en `get-supplies`, se registra un `warn` y se
conserva lo que ya hubiera en la tabla; no se borra. `--link` no se usa: no está
definido en `src/index.css`.

## 8. Copia única del histórico

### 8.1 Comprobación previa

Antes de copiar, confirmar que las `00:00` de `consumos` son las `24:00` del
día anterior:

```sql
SELECT
  count(*) FILTER (WHERE datetime::time = '00:00:00') AS medianoches,
  count(*) AS total,
  min(datetime) AS desde,
  max(datetime) AS hasta
FROM public.consumos;
```

Esperado: `total` ≈ 70.480 y `medianoches` ≈ días × 4 (una por CUPS y día).
Si `medianoches` es 0 o no cuadra, **parar** y revisar antes de copiar.

### 8.2 Copia

Ejecutar en pgAdmin sobre `aerotermia` con un rol que pueda leer `consumos` y
escribir la tabla nueva (`postgres` o `migrator`), **después** de que la
migración 014 haya creado la tabla:

```sql
WITH origen AS (
  SELECT
    cups,
    CASE WHEN datetime::time = '00:00:00'
         THEN datetime::date - 1
         ELSE datetime::date
    END AS fecha,
    CASE WHEN datetime::time = '00:00:00'
         THEN 24
         ELSE EXTRACT(HOUR FROM datetime)::int
    END AS hora,
    consumptionkwh,
    obtainmethod,
    surplusenergykwh,
    generationenergykwh,
    selfconsumptionenergykwh
  FROM public.consumos
)
INSERT INTO public.consumos_electricos
  (cups, fecha, hora, consumption_kwh, obtain_method,
   surplus_energy_kwh, generation_energy_kwh, self_consumption_energy_kwh)
SELECT
  cups, fecha, hora, consumptionkwh, obtainmethod,
  surplusenergykwh, generationenergykwh, selfconsumptionenergykwh
FROM origen
ON CONFLICT (cups, fecha, hora) DO NOTHING;
```

Es idempotente: repetirla no duplica. Si el job ya ha escrito los días más
recientes, `ON CONFLICT` los respeta.

### 8.3 Verificación

```sql
SELECT count(*) FROM public.consumos_electricos;
SELECT cups, count(*), min(fecha), max(fecha)
FROM public.consumos_electricos
GROUP BY cups ORDER BY cups;
SELECT cups, sum(consumptionkwh) FROM public.consumos GROUP BY cups ORDER BY cups;
SELECT cups, sum(consumption_kwh) FROM public.consumos_electricos GROUP BY cups ORDER BY cups;
```

Los dos últimos `sum` deben coincidir por CUPS. El rango esperado es
2024-11-30 a 2026-12-10 y 4 CUPS.

## 9. Cliente Datadis

### 9.1 Configuración

Nuevas variables en `api/src/config.ts` y `api/.env.example`:

| Variable | Defecto | Uso |
|---|---|---|
| `DATADIS_USER` | — | Usuario de Datadis |
| `DATADIS_PASSWORD` | — | Contraseña de Datadis |
| `DATADIS_BASE_URL` | `https://datadis.es` | Base de la API |
| `DATADIS_DISTRIBUTOR_CODE` | `5` | UFD |
| `DATADIS_POINT_TYPE` | `4` | Punto de suministro |
| `DATADIS_TIMEOUT_MS` | `30000` | Timeout por petición |

En producción, `DATADIS_USER` y `DATADIS_PASSWORD` son obligatorias;
`validateConfig` falla al arrancar si faltan. Además, en producción
`DATADIS_BASE_URL` solo puede ser `https://datadis.es`: si apunta a otro sitio,
la API no arranca. Es la guarda que impide activar el mock por accidente.

En e2e/CI no hay credenciales y la tarea no se registra. En dev desplegado se
usan credenciales dummy y `DATADIS_BASE_URL=http://mock-datadis:4010` (ver
9.3); las alertas siguen filtradas por `env="prod"`.

### 9.2 Módulo `api/src/lib/datadis.ts`

```ts
export interface LineaDatadis {
  cups: string;
  nombre: string;
  color: string;
}

export interface ResumenSincronizacion {
  cups: number;
  filas: number;
  desde: string;
  hasta: string;
  errores: Array<{ cups: string; mensaje: string }>;
}

export function sincronizarConsumoElectrico(opciones?: {
  desde?: string;      // YYYY/MM; si no, se deduce de MAX(fecha)
  maxMeses?: number;   // por defecto 12
  ahora?: Date;
}): Promise<ResumenSincronizacion>;
```

Pasos:

1. `login()`: `POST {base}/nikola-auth/tokens/login` con
   `Content-Type: application/x-www-form-urlencoded`, `username` y `password`
   en el cuerpo, y `User-Agent` de navegador. Devuelve el token en texto.
2. `getSupplies(token)`: `GET {base}/api-private/api/get-supplies` con
   `Authorization: Bearer <token>` y el mismo `User-Agent`. La lista de
   suministros es la que se recorre; no se itera sobre `LINEAS`.
3. `getConsumption(token, cups, desde, hasta)`: `GET
   {base}/api-private/api/get-consumption-data` con `cups`,
   `distributorCode`, `startDate` (`YYYY/MM`), `endDate` (`YYYY/MM`),
   `measurementType=0`, `pointType=4`.
4. Normalizar cada fila:
   - `fecha = date` (`YYYY/MM/DD` → `DATE`).
   - `hora = parseInt(time, 10)` (1–24).
   - `consumption_kwh = consumptionKWh`.
   - `obtain_method = obtainMethod` (`Real` o `Estimada`; Datadis usa el
     femenino).
   - `surplus...`, `generation...`, `selfConsumption...`.
5. Upsert por lotes de 500 filas:
   ```sql
   INSERT INTO consumos_electricos (...)
   VALUES ...
   ON CONFLICT (cups, fecha, hora) DO UPDATE SET
     consumption_kwh = EXCLUDED.consumption_kwh,
     obtain_method = EXCLUDED.obtain_method,
     surplus_energy_kwh = EXCLUDED.surplus_energy_kwh,
     generation_energy_kwh = EXCLUDED.generation_energy_kwh,
     self_consumption_energy_kwh = EXCLUDED.self_consumption_energy_kwh,
     updated_at = NOW();
   ```

Detalles:

- **Ventana móvil:** `hasta` es el mes actual. `desde` es el primer día del mes
  de `MAX(fecha)`; si la tabla está vacía, `hasta - 11 meses`. Se recorta a
  `maxMeses` (12 por defecto) para que una avería larga no dispare decenas de
  llamadas. La opción `desde` (`YYYY/MM`) permite un backfill manual mayor.
- **Reintentos:** 2 intentos con 1 s de espera para red, 5xx y 429; sin
  reintento para otros 4xx. Timeout con `AbortSignal.timeout`.
- **Ritmo:** 500 ms entre CUPS para no encadenar cuatro llamadas seguidas.
- **Errores por CUPS:** si un CUPS falla tras reintentos, se registra, se
  continúan los demás y al final se lanza un error con el resumen. Así la tarea
  queda en `error` y salta la alerta, pero las otras líneas se actualizan.
- **CUPS ausente:** si uno de los cuatro del mapa no aparece en
  `get-supplies`, se registra un `warn` y no se falla la tarea; la línea
  conserva sus datos y el resumen muestra su propio último día.
- **Sin secretos en logs:** nunca se loguea el token ni la contraseña.
- **Nada de `fetch` global en tests:** se inyecta `fetch` o se mockea.

### 9.3 Mock de Datadis (solo dev)

`api/src/scripts/mockDatadis.ts` es un servidor HTTP sin dependencias nuevas
(`node:http`) que imita los tres endpoints:

| Método | Ruta | Respuesta |
|---|---|---|
| POST | `/nikola-auth/tokens/login` | `mock-token` |
| GET | `/api-private/api/get-supplies` | los 4 CUPS |
| GET | `/api-private/api/get-consumption-data` | filas horarias del rango pedido |

- Puerto `PORT` (4010 por defecto); `GET /health` para el healthcheck.
- Genera datos deterministas por CUPS, fecha y hora: cada línea tiene su
  perfil y la aerotermia consume más. Marca como `Estimada` la hora 03:00 de
  los días múltiplos de 7 para probar el badge.
- Formatea `date` (`YYYY/MM/DD`) y `time` (`01:00`…`24:00`) como Datadis.
- No toca la base de datos ni Datadis.

Uso local:

```bash
cd api
npm run mock:datadis
# en otra terminal
DATADIS_BASE_URL=http://localhost:4010 \
  DATADIS_USER=demo DATADIS_PASSWORD=demo \
  npm run datadis:sync
```

En dev desplegado, el servicio `mock-datadis` de
`dashboards/docker-compose.dev.yml` usa la misma imagen `api:dev` con
`command: ["node", "dist/scripts/mockDatadis.js"]`, sin puerto público. La API
dev apunta a `http://mock-datadis:4010` con credenciales dummy. Así la tarea se
registra y corre a las 06:00 sin llamar a Datadis.

El mock no se despliega en producción y `validateConfig` rechaza un
`DATADIS_BASE_URL` distinto del real.

## 10. Planificador

### 10.1 Registro

En `api/src/index.ts`, antes de `app.listen`:

```ts
import { planificador } from './lib/scheduler';
import { sincronizarConsumoElectrico } from './lib/datadis';

if (config.schedulerEnabled && config.datadisUser && config.datadisPassword) {
  planificador.registrarTarea({
    nombre: 'datadis-consumo',
    expresion: '0 6 * * *',
    handler: () => sincronizarConsumoElectrico(),
  });
}
```

Se registra solo si el planificador está activo y hay credenciales. En
producción `validateConfig` ya garantiza las credenciales; en dev/e2e sin
ellas no hay tarea ni llamadas a Datadis. Si el planificador está desactivado,
la tarea no aparece en `/admin/estado`; es coherente con «no hay
planificador».

### 10.2 Sincronización manual

`api/src/scripts/datadisSync.ts` (compila a `dist/scripts/datadisSync.js`):

- Llama a `sincronizarConsumoElectrico()`.
- Loguea el resumen y cierra el pool.
- Sale con 0 si no hay errores y con 1 si los hay.
- `package.json`: `"datadis:sync": "tsx src/scripts/datadisSync.ts"`.
- En producción: `node dist/scripts/datadisSync.js` dentro del contenedor
  (`docker exec` o consola de Portainer).

Sirve para la primera carga tras el despliegue sin esperar a las 06:00 y para
repetir una sincronización puntual.

## 11. API

Router `api/src/routes/electricidad.ts`, montado en `api/src/app.ts` con
`app.use('/api', electricidadRoutes)`. Todas las rutas llevan
`authMiddleware`; cualquier rol autenticado puede leerlas.

### 11.1 `GET /api/electricidad/resumen`

```json
{
  "generadoEn": "2026-12-13T12:00:00.000Z",
  "ultimoDato": "2026-12-11",
  "lineas": [
    {
      "cups": "ES0022000001333432EV1P",
      "nombre": "Aerotermia",
      "color": "#A6754B",
      "ultimoDia": "2026-12-11",
      "kwhUltimoDia": 226.4,
      "kwhDiaAnterior": 231.8,
      "kwhMes": 3120.5,
      "kwhMesAnterior": 2980.1,
      "metodo": "Real",
      "horasEstimadas": 0
    }
  ]
}
```

- `ultimoDato = MAX(fecha)` de la tabla.
- Cada línea tiene su propio `ultimoDia` (puede ser anterior si un CUPS dejó de
  llegar). La suma del último día y del anterior se calcula sobre ese
  `ultimoDia`.
- `metodo`: `Real` si todas las filas del último día son `Real`; `Estimada` si
  alguna es `Estimada`; `null` si no hay datos. `horasEstimadas` cuenta las
  horas `Estimada` de ese día (0–24).
- Si la tabla está vacía: `ultimoDato: null`, `lineas: []`.
- Devuelve las cuatro líneas del mapa más cualquier CUPS desconocido presente
  en la tabla. Las que no tengan datos van con `null` y `metodo: null`.

### 11.2 `GET /api/electricidad/series?rango=30d|90d|365d`

- `rango` validado contra `30d`, `90d`, `365d`; por defecto `30d`; otro valor
  → `400`.
- `hasta = MAX(fecha)`.
- `30d` y `90d`: agregación diaria, `desde = hasta - (días - 1)`.
- `365d`: agregación mensual, 12 cubos desde
  `date_trunc('month', hasta) - interval '11 months'`.
- Rellena con `null` los días/meses sin filas: un día sin dato no es un día de
  consumo cero. Recharts deja el hueco.

```json
{
  "rango": "30d",
  "desde": "2026-11-12",
  "hasta": "2026-12-11",
  "agregacion": "dia",
  "lineas": [
    {
      "cups": "ES0022000001333432EV1P",
      "nombre": "Aerotermia",
      "color": "#A6754B",
      "datos": [{ "fecha": "2026-11-12", "kwh": 210.3 }]
    }
  ]
}
```

### 11.3 SQL

Resumen: una consulta con CTEs para el último día, el anterior, el mes y el mes
anterior, agregando por `cups`. Series: `SUM(consumption_kwh)` agrupado por
`cups` y `fecha` (o `date_trunc('month', fecha)`), filtrado por el rango. La
tabla es pequeña (70.480 filas), no hace falta materializar nada.

## 12. Página web

### 12.1 Ruta y navegación

- `src/pages/ElectricidadPage.tsx`.
- Ruta `/electricidad` en `src/App.tsx`, dentro de `ProtectedRoute` (sin
  `requiredRole`) y `AuthLayout`.
- `EDIFICIO_NAV` en `src/lib/nav.ts`: añadir
  `{ label: 'Electricidad', path: '/electricidad' }` después de Aerotermia.

### 12.2 Contenido

1. Cabecera: `eyebrow` «Edificio», título «Electricidad» y una línea de
   contexto: «Consumo eléctrico de las zonas comunes».
2. Aviso de frescura: «Datos de Datadis. Último dato: 11/12/2026. Se actualiza
   cada día a las 06:00; Datadis publica con 1–2 días de retraso.»
3. Cuatro tarjetas (una por línea):
   - Punto de color + nombre.
   - Total del mes en grande (`kWh`).
   - «Último día (11/12)» y «Día anterior»; si la línea no tiene datos, «—».
   - Comparación con el mes anterior (opcional, en pequeño).
   - Badge «Estimada» solo si `metodo === 'Estimada'`, con el número de horas
     estimadas en el `title`.
4. Cuatro gráficos pequeños (2×2 en escritorio, 1 columna en móvil), uno por
   línea, con selector **30 días / 90 días / 12 meses**.
   - `BarChart` de Recharts, altura 180.
   - Eje X con `dd/MM` o `MMM`; eje Y con `kWh`.
   - `ChartTooltip` existente.
   - Cada gráfico con `<figure>` y `<figcaption>` con el nombre de la línea.
5. Estados:
   - Cargando: esqueletos o «Cargando…».
   - Error: «No se pudo cargar el consumo eléctrico» + botón «Reintentar».
   - Vacío: «Todavía no hay datos de consumo eléctrico».

### 12.3 Datos

- Al montar: `Promise.all` de `/electricidad/resumen` y
  `/electricidad/series?rango=30d`.
- Al cambiar el rango: solo se recarga la serie.
- `apiFetch` existente; sin estado global nuevo.
- Formato de números: `Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 })`.
- Un valor `null` se muestra «—»; no se convierte en `0`.

### 12.4 Estilo

- Reutilizar `glass`, `eyebrow`, `table-glass` y la paleta de `index.css`.
- Colores de línea desde la API (`color`), no hardcodeados en el componente.
- Sin nuevas librerías: Recharts ya está.

## 13. Seguridad

- Todas las rutas y la página exigen usuario autenticado. Son datos de la
  comunidad, no personales.
- `DATADIS_USER` y `DATADIS_PASSWORD` viven en el entorno del stack de
  Portainer (`${DATADIS_USER}` / `${DATADIS_PASSWORD}` en el compose); no se
  commitean valores.
- El token de Datadis solo vive en memoria durante la sincronización. No se
  guarda ni se loguea.
- La copia la ejecuta un superusuario; no se conceden permisos sobre
  `consumos` al runtime.
- La tabla nueva no se expone fuera de la API.

## 14. Operación

### 14.1 Migración y copia

1. Desplegar la versión con la migración 014. El init-container crea
   `consumos_electricos` vacía.
2. Comprobar la tabla y ejecutar la copia de la sección 8 desde pgAdmin.
3. Verificar conteos y sumas.

### 14.2 Primera sincronización

- Ejecutar `node dist/scripts/datadisSync.js` en el contenedor de producción
  (o `npm run datadis:sync` en dev).
- Comprobar que entran los días 2026-12-11 en adelante y que los totales
  cuadran con Datadis.
- A partir de ahí, la tarea de las 06:00 mantiene la tabla.

### 14.3 Retirada de n8n

- Archivar `Lectura Consumo Electrico` en n8n.
- Pausar/eliminar su monitor de Uptime Kuma.
- Dejar `consumos` intacta como histórico; no se borra.
- El bot de Telegram sigue inactivo; cuando se reactive, se le apunta a la
  tabla nueva o a la API (fuera de R-07).

### 14.4 Alertas

Dos reglas en Grafana, carpeta «Alertas», datasource Prometheus
`eezd2pur0jy80e`, receptor «Telegram Alertas Elite»:

1. **Tarea datadis-consumo con error**
   `increase(dashboard_tareas_ejecuciones_total{job="datadis-consumo",outcome="error",env="prod"}[2h]) > 0`
   durante 0 m.
2. **Tarea datadis-consumo parada (>36 h)**
   `time() - max(dashboard_tareas_ultima_ejecucion_timestamp_seconds{job="datadis-consumo",env="prod"}) > 129600`
   con `no_data_state: Alerting` y `for: 10m`.

Ambas filtran `env="prod"`: Alloy marca dev con `env="dev"` y un fallo de dev
no debe avisar por Telegram ni tapar una parada de producción.

La segunda cubre que la tarea no se ejecute; la primera, que se ejecute y
falle. Sin ellas, al archivar n8n se pierde el aviso de Uptime Kuma.

### 14.5 Despliegue

- API: nueva versión (release-please), tag en
  `elite-portainer-compose/dashboards/docker-compose.yml`.
- **Primero** mergear la PR de `portainer-compose` que trae `DATADIS_USER` y
  `DATADIS_PASSWORD` en el compose de producción; **después** cambiar el tag.
  La API no arranca sin ellas con el planificador activo: desplegar la imagen
  antes deja el contenedor en crash-loop y tumba toda la API, no solo la
  electricidad.
- Dev: nuevo servicio `mock-datadis` en `dashboards/docker-compose.dev.yml` y
  `DATADIS_BASE_URL=http://mock-datadis:4010` con credenciales dummy en la API
  dev.
- Frontend: Vercel despliega al mergear.
- Docs: PR en `EdificioElite/docs`.

### 14.6 Rollback

- La tabla y los datos quedan; revertir la página es quitar la ruta y el nav.
- El workflow de n8n se puede reactivar si la tarea nueva falla.
- La migración 014 es aditiva; no hay que revertirla.

## 15. Pruebas

- **Cliente Datadis** (`api/src/__tests__/datadis.test.ts`):
  - login, supplies y consumption con `fetch` mockeado;
  - normalización de `24:00` → `hora: 24`, `fecha` del mismo día;
  - `obtainMethod` `Real`/`Estimada` y regla del badge;
  - ventana desde `MAX(fecha)`, tope de 12 meses y `desde` manual;
  - CUPS desconocido → nombre de respaldo y `warn`;
  - error 4xx, 5xx con reintento y fallo final;
  - un CUPS falla y los demás se guardan; el resultado lleva `errores`.
- **Scheduler**: la tarea se registra con `0 6 * * *`; `estado()` la muestra.
- **API** (`api/src/__tests__/electricidad.test.ts`):
  - 401 sin token;
  - resumen con datos, con un CUPS sin datos y vacío;
  - series 30d/90d/365d, rango inválido → 400, huecos como `null`;
  - `fecha` serializada como `YYYY-MM-DD`.
- **Web** (`src/__tests__/ElectricidadPage.test.tsx`):
  - tarjetas y nombres;
  - cambio de rango vuelve a pedir la serie;
  - badge solo con `Estimada`;
  - vacío, error y valores `null` como «—».
- **e2e**: `docker/init/03-seed-electricidad.sql` después de las migraciones
  (4 CUPS × 30 días) y comprobación de la página.
- **Mock**: `/health`, login, supplies y consumption de 2 meses; 24 filas/día
  y `Estimada` en la hora 03:00 de los días múltiplos de 7.
- `npm test`, `npm --prefix api test`, `npx tsc --noEmit`, `npm run build`,
  `zensical build --strict` en docs.

## 16. Documentación

Repo `EdificioElite/docs`:

- `docs/sistemas/dashboard/electricidad.md` (nueva): página, endpoints,
  tarea, frescura y enlace a Datadis.
- `docs/sistemas/dashboard/datos.md`: nueva tabla y propiedad.
- `docs/sistemas/dashboard/esquema.md`: DDL, PK, índice, filas y rango.
- `docs/sistemas/dashboard/api.md`: `/electricidad/resumen` y `/series`.
- `docs/sistemas/dashboard/tareas.md`: primera tarea real, horario y alertas.
- `docs/sistemas/dashboard/observabilidad.md`: reglas de alerta.
- `docs/sistemas/dashboard/despliegue.md`: variables `DATADIS_*` y guarda de
  producción.
- `docs/sistemas/dashboard/desarrollo.md`: mock de Datadis y uso local.
- `docs/sistemas/dashboard/roadmap.md`: R-07 Hecho.
- `docs/sistemas/plataformas/datadis.md`: la extracción pasa al dashboard.
- `docs/sistemas/n8n/lectura-consumo-electrico.md` y `index.md`: archivado.
- `docs/edificio/electricidad/medida.md`: enlace a la página del dashboard.
- `.nav.yml` de `docs/sistemas/dashboard/`.

Repo `EdificioElite/portainer-compose`:

- `dashboards/docker-compose.yml`: variables de entorno.
- `dashboards/docker-compose.dev.yml`: servicio `mock-datadis` y variables de
  la API dev.
- `dashboards/README.md`: fila de variables y servicio mock.
- PR de docs enlazada.

## 17. Decisiones tomadas

- Tabla `consumos_electricos` (sin prefijo `datadis_`): la fuente ya está en la
  documentación y en el nombre de la tarea.
- `fecha` + `hora` en vez de `datetime`, para no repetir el problema del
  `24:00`.
- Copia manual desde pgAdmin, no backfill automático.
- Ventana móvil desde `MAX(fecha)` con tope de 12 meses; `desde` manual para
  backfills mayores.
- La tarea se registra solo si hay credenciales; e2e/CI sin ellas no llama a
  Datadis y usa un seed. Dev desplegado usa un mock; producción exige el host
  real. Alertas filtradas por `env="prod"`.
- Recorrido de `get-supplies`, no del mapa de líneas; los CUPS desconocidos se
  guardan y se muestran con nombre de respaldo.
- `obtainMethod` es `Real` o `Estimada`; el badge solo aparece con `Estimada`.
- Colores explícitos de la paleta (`--accent-2`, `--sage`, `--accent-soft`,
  `--accent`); no se usa `--link`.
- Tarea diaria a las 06:00 `Europe/Madrid`.
- Página para todos los roles autenticados.
- Selector 30/90/365 días; 365 se agrega por mes.
- Solo kWh.
- Alertas en Grafana; no se añade un push a Uptime Kuma.
- n8n se archiva tras verificar la primera sincronización.

## 18. Pendientes y trabajo futuro

- Migrar el bot de Telegram (inactivo) a la tabla nueva o a la API.
- Vista horaria y comparación interanual.
- Coste en euros y tarifas.
- Límites y frecuencia recomendada de Datadis.
- Gestión de CUPS desde el panel si cambian los suministros.
- Confirmar el titular de la cuenta de Datadis (dato ya pendiente en la
  documentación).
