# Facturación de aerotermia (R-08) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sustituir el workflow `Facturacion Aerotermia` de n8n por un motor de facturación en el dashboard con tablas propias, configuración editable, PDF/Excel propios, reemisión manual y envío de correos desactivado por defecto.

**Architecture:** Cálculo puro en `api/src/lib/facturacion/` que replica la aritmética de n8n; repositorio PostgreSQL dividido por dominio; servicio en proceso orquestado por el planificador y endpoints admin; la API lee las tablas nuevas o las legacy según `FACTURACION_FUENTE_RECIBOS`. La web añade `/admin/facturacion` y una sección en `/admin/estado`. La entrega se organiza en 4 fases/PRs alineadas con la spec §10.5.

**Tech Stack:** Node 24, TypeScript CommonJS, Express 5, PostgreSQL/TimescaleDB, `pdfkit`, `exceljs`, `googleapis` Drive, `nodemailer`, React 19 + Tailwind, Vitest, Playwright.

**Spec:** `docs/specs/2026-12-16-facturacion-aerotermia-design.md`

## Global Constraints

- No modificar el esquema ni escribir en tablas de n8n (`contadores`, `facturas`, `facturaelectrica`, `consumos`) salvo la lectura documentada; la única escritura manual posible es el rollback de `facturaelectrica.facturada`.
- Todos los valores de negocio se leen de `facturacion_config`: porcentajes, `kwh_m3_acs`, `importe_m3_acs`, desplazamiento de días, desfase máximo de lectura, intentos de email y `envio_email_activo`. No hay números de negocio hardcodeados en código; los únicos valores son los de semilla de la migración o argumentos explícitos del validador de fase 1.
- `envio_email_activo` arranca en `false`; con `false` nunca se llama a SMTP.
- Reproducir la aritmética JavaScript de n8n (`toNum`, `round` con `toFixed`, `roundUp` con `Math.ceil`) para paridad al céntimo.
- Zona de negocio `Europe/Madrid`; la conversión de fechas a ventana de lecturas se hace en SQL (`$1::date::timestamp AT TIME ZONE 'Europe/Madrid'`), no en JS. El cálculo puro recibe la ventana ya calculada.
- Las lecturas nunca se tratan como 0: un contador sin lecturas en el periodo no aparece; un contador con una sola marca, un piso sin cobertura de inicio/fin dentro de `max_desfase_lectura_minutos` o una lectura sin `vecinos.piso` bloquean el periodo en `facturacion_incidencias`.
- Sin datos personales reales, emails concretos ni secretos en código, tests, fixtures o repo público.
- TypeScript strict, backend CommonJS, frontend ESM con bundler; tests Vitest; migraciones solo en `api/migrations/`; commits en español con conventional commits.
- Cada página/endpoint/evento relevante debe tener log, métrica prom-client y documentación; el dashboard de Grafana se actualiza en `grafana/observabilidad.json`.
- Cada fase termina con su PR y su actualización de documentación en `EdificioElite/docs`; la fase 1 no incluye migración ni tablas nuevas.

## Review Focus

- **Ventana de lecturas, DST y cambio de contador:** `00:00 Europe/Madrid` de inicio/fin en SQL; un contador retirado antes del periodo no aparece; un cambio de contador a mitad de periodo con viejo al inicio y nuevo al fin se suma sin bloquear; si falta cobertura del piso se bloquea.
- **Aritmética de n8n:** comparar contra el código JS real de `CalculosGenerales`/`CalculosVecinos` con casos aleatorios con semilla fija; `importe_fijo` con redondeo normal, doble `roundUp` de la parte variable y `importe_kwh` con totales sin redondear y doble redondeo.
- **Atomicidad de emisión/reemisión:** fallo de Drive a mitad no deja recibos con PDFs parciales ni borra los anteriores; reintentos no duplican PDFs ni correos; una reemisión mantiene historial de correos si no se reenvía y usa versiones deterministas.
- **Activar correos tras el histórico:** generar periodos con `envio_email_activo=false` deja recibos y resumen admin en `omitido`/`no_aplica`; activar después el interruptor y ejecutar la tarea no debe llamar a SMTP ni una vez.
- **Contrato API y SQL real:** `GET /api/facturas` mantiene las mismas claves/tipos para Home Assistant en `legacy` y `nueva`; migración, ventana SQL, búsquedas acotadas, transacciones y permisos se ejecutan contra un Postgres real antes de desplegar.

---

## Fase 1 · Cálculo puro y validador sin migración (PR 1)

> Puerta de salida: ejecutar `facturacion:validar` contra producción (solo lectura) y no empezar la fase 2 mientras haya bloqueantes sin explicar. No se añade ninguna tabla ni migración en esta fase.

### Task 1: Tipos y motor de cálculo puro

**Files:**
- Create: `api/src/lib/facturacion/tipos.ts`
- Create: `api/src/lib/facturacion/calculo.ts`
- Create: `api/src/__tests__/fixtures/calculoN8n.ts` (copia adaptada de los nodos `CalculosGenerales` y `CalculosVecinos` sin datos personales)
- Test: `api/src/__tests__/facturacionCalculo.test.ts`

**Interfaces:**
- Consumes: nada (módulo puro).
- Produces:
  - `ParametrosFacturacion { lineaSuministroId:number; porcentajeFijo:number; porcentajeVariable:number; kwhM3Acs:number; importeM3Acs:number; desplazamientoDiasPeriodo:number; maxDesfaseLecturaMinutos:number; maxIntentosEmail:number; envioEmailActivo:boolean }`
  - `FacturaSuministroFacturable { id:string; numeroFactura:string; importe:number; periodoInicio:string; periodoFin:string }`
  - `VecinoFacturacion { piso:string; nombre:string|null; email:string|null; enviarEmail:boolean; coeficiente:string|number|null }`
  - `VentanaLecturas { inicio:Date; fin:Date }`
  - `LecturaDispositivo { deviceIdentification:string; devicePositionIni:string|null; devicePositionFin:string|null; lecturaInicio:Date; lecturaFin:Date; energyWhCalorInicial:number; energyWhCalorFinal:number; energyWhFrioInicial:number; energyWhFrioFinal:number; volumeM3AcsInicial:number; volumeM3AcsFinal:number }` (el repositorio solo devuelve contadores con al menos una lectura en el periodo; la validación de marca única/desfase va en el cálculo).
  - `ReciboCalculado`, `PeriodoCalculado`, `CodigoIncidencia = 'lecturas_incompletas'|'lecturas_desfasadas'|'contador_sin_vecino'|'contador_cambio_piso'`, `ResultadoCalculo = { ok:true; periodo:PeriodoCalculado } | { ok:false; incidencia:{ codigo:CodigoIncidencia; detalle:string } }`.
  - `derivarFechasPeriodo(periodoInicio:string, periodoFin:string, desplazamientoDias:number): { fechaInicio:string; fechaFin:string }`
  - `calcularPeriodo(factura:FacturaSuministroFacturable, config:ParametrosFacturacion, lecturas:LecturaDispositivo[], vecinos:VecinoFacturacion[], ventana:VentanaLecturas): ResultadoCalculo`

- [ ] **Step 1: Escribir tests fallidos de fechas, aritmética y casos reales**

En `facturacionCalculo.test.ts`:
- `derivarFechasPeriodo('2026-10-31','2026-11-30',1)` → `{fechaInicio:'2026-11-01',fechaFin:'2026-12-01'}`.
- `roundN(1.001,2) === 1`, `roundUp(1.001,2) === 1.01`, caso de `0.1+0.2` con `Math.ceil`/`toFixed`.
- Periodo de ejemplo con configuración `0.3/0.7/46.5/2`, un piso con lecturas completas y consumos conocidos: assert exacto de `kwhCalor`, `kwhFrio`, `m3Acs`, `kwhAcs`, `importeFijo` (redondeo normal), `importeVariableCalor/Frio/Acs`, `importeAcs`, `importeTotal`, `importeKwh`, totales de periodo.
- **Test diferencial (P7):** generar 500–1000 casos aleatorios con semilla fija (importes, coeficientes, lecturas, cero consumos) y comparar campo por campo `calcularPeriodo` con `fixtures/calculoN8n.ts` (funciones copiadas de los nodos reales de n8n); cualquier diferencia falla.
- Casos límite: dos contadores en el mismo piso (viejo con lecturas hasta mitad y nuevo desde mitad, cobertura del piso completa) suman y no bloquean; contador con una sola marca → `lecturas_incompletas`; piso con primera lectura más tarde de `inicio + maxDesfase` o última antes de `fin - maxDesfase` → `lecturas_desfasadas`; `device_position` nulo o sin `vecinos.piso` → `contador_sin_vecino`; `devicePositionIni !== devicePositionFin` → `contador_cambio_piso`; `kwhTotalViviendas=0` → `importeKwh=0`; ventana de marzo/octubre con `Date` UTC de Madrid pasada en `VentanaLecturas`.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionCalculo.test.ts`
Expected: FAIL porque el módulo no existe.

- [ ] **Step 3: Implementar `tipos.ts` y `calculo.ts`**

Implementar `toNum/roundN/roundUp` como en el workflow; agrupar lecturas por `device_position`→`vecinos.piso`; validar cobertura de desfase **por piso** (mínima lectura inicial y máxima final del piso); sumar deltas por dispositivo dentro del piso; validar marca única, contador sin vecino y cambio de piso (`devicePositionIni !== devicePositionFin` → `contador_cambio_piso` sin agrupar a ciegas); usar totales sin redondear para `importe_kwh` y valores de presentación como en la spec §9.3. No hacer conversiones de zona horaria en JS.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionCalculo.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/tipos.ts api/src/lib/facturacion/calculo.ts api/src/__tests__/fixtures/calculoN8n.ts api/src/__tests__/facturacionCalculo.test.ts
git commit -m "feat(api): añade cálculo puro de facturación de aerotermia"
```

### Task 2: Lecturas de datos existentes y ventana SQL

**Files:**
- Create: `api/src/lib/facturacion/repositorio/datos.ts`
- Create: `api/src/lib/facturacion/repositorio/index.ts` (re-exporta lo que exista en cada fase)
- Test: `api/src/__tests__/facturacionDatosRepositorio.test.ts`

**Interfaces:**
- Consumes: `query` de `api/src/db.ts`, tipos de Task 1.
- Produces:
  - `ventanaLecturasMadrid(fechaInicio:string, fechaFin:string): Promise<VentanaLecturas>` (una query SQL con `($1::date::timestamp AT TIME ZONE 'Europe/Madrid')` y `($2::date::timestamp AT TIME ZONE 'Europe/Madrid')`).
  - `listarFacturasFacturables(lineaSuministroId:number): Promise<FacturaSuministroFacturable[]>`
  - `obtenerFacturaFacturable(id:string): Promise<FacturaSuministroFacturable | null>`
  - `cargarVecinosFacturacion(): Promise<VecinoFacturacion[]>`
  - `cargarLecturasDispositivos(inicio:Date, fin:Date): Promise<LecturaDispositivo[]>`
  - `cargarFacturasHistoricas(): Promise<FacturaHistorica[]>` (solo `SELECT` a `facturas`)
  - `cargarFacturaelectricaHistorica(): Promise<FacturaElectricaHistorica[]>` (solo `SELECT` a `facturaelectrica` y `facturas_suministro` para cobertura/consumo)
  - `facturaYaFacturadaPorN8n(numeroFactura:string): Promise<boolean>` (`SELECT EXISTS` en `facturaelectrica` por `id = $1 AND facturada = true`)
  - Las consultas admin de Task 6 exponen `enviadoPorN8n` para que la UI decida el aviso de reemisión y muestre `'enviado por n8n'` como información neutral.

- [ ] **Step 1: Escribir tests con `query` mockeado**

Verificar SQL y parámetros:
- filtro de facturas por `tipo='electricidad'`, `linea_id`, `clase_factura='consumo'`, `estado='procesada'`, `importe`/`periodos`/`numero_factura` no nulos;
- `ventanaLecturasMadrid` contiene `AT TIME ZONE 'Europe/Madrid'` y ambos parámetros;
- consulta de lecturas: CTE de dispositivos con al menos una lectura en `[inicio, fin]`, `DISTINCT ON` para primera y última **dentro** de `[inicio, fin]` (sin límites abiertos a lecturas fuera del periodo), columnas raw `energy_wh_*` y `volume_m3_inst_value_0_1_0`, sin `COALESCE` a 0; contadores retirados fuera del periodo no aparecen;
- `facturaYaFacturadaPorN8n` devuelve true/false y consulta solo `SELECT` a `facturaelectrica` con `facturada = true`;
- consultas históricas solo `SELECT`, sin escrituras; mapeo snake_case→camelCase.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionDatosRepositorio.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `repositorio/datos.ts` e `index.ts`**

Reutilizar patrones de `api/src/lib/facturas/repositorio.ts`. `cargarLecturasDispositivos` debe consultar solo el rango `[inicio, fin]`, agrupar por `device_identification` con primera/última lectura y `device_position` ini/fin. No copiar datos de `contadores` ni tocar tablas de n8n.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionDatosRepositorio.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/repositorio/datos.ts api/src/lib/facturacion/repositorio/index.ts api/src/__tests__/facturacionDatosRepositorio.test.ts
git commit -m "feat(api): lee fuentes existentes para validar facturación"
```

### Task 3: Validador histórico y script de solo lectura

**Files:**
- Create: `api/src/lib/facturacion/validacion.ts`
- Create: `api/src/scripts/facturacionValidar.ts`
- Modify: `api/package.json` (script `facturacion:validar` con `tsx` para desarrollo; en producción se ejecuta `node dist/scripts/facturacionValidar.js`)
- Test: `api/src/__tests__/facturacionValidacion.test.ts`

**Interfaces:**
- Consumes: Task 1/2.
- Produces:
  - `validarHistoricoFacturacion(parametros: ParametrosFacturacion, deps?: DepsValidacion): Promise<InformeValidacion>` con `{ totalFacturas, ok, bloqueantes, esperadas, diferencias, incidencias }`; cada diferencia `esperada_por_vecino` | `bloqueante`; cada incidencia de cálculo incluida con factura/código/detalle.
  - CLI de `facturacionValidar.ts`: acepta `--linea-id`, `--porcentaje-fijo`, `--porcentaje-variable`, `--kwh-m3-acs`, `--importe-m3-acs`, `--desplazamiento-dias`, `--max-desfase-minutos` (sin valores de negocio hardcodeados en código); imprime resumen y `process.exit(1)` si hay bloqueantes o incidencias.

- [ ] **Step 1: Escribir tests de validación**

Con mocks de las funciones de Task 2:
- factura cubierta y resultado igual → ok;
- falta factura de `facturas_suministro` respecto a `facturas`/`facturaelectrica` → bloqueante;
- `numero_factura` no coincide con `facturaelectrica.id` o formato distinto → bloqueante;
- diferencia de importe por coeficiente histórico de `facturas` distinto del actual `vecinos` → `esperada_por_vecino` (no bloqueante);
- diferencia de importe con mismo coeficiente, fechas o marcas de lectura distintas → bloqueante;
- incidencia de cálculo (`lecturas_incompletas`, `contador_sin_vecino`, etc.) aparece en `incidencias` y bloquea;
- diferencia `facturas_suministro.consumo` vs `facturaelectrica.kwh_electricos` se reporta.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionValidacion.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar validación y script**

`validacion.ts` recalcula todos los periodos elegibles sin escribir en BD/Drive; compara por `id_factura` (`<numero_factura>-<piso>`); lee `facturas`/`facturaelectrica` solo con `SELECT`. `facturacionValidar.ts` parsea flags obligatorios, llama a `ventanaLecturasMadrid`/datos, imprime resumen legible y `JSON` opcional sin datos personales; documenta que en producción se lanza con `node dist/scripts/facturacionValidar.js`.

- [ ] **Step 4: Ejecutar tests/tipos**

Run: `cd api && npm test -- src/__tests__/facturacionValidacion.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/validacion.ts api/src/scripts/facturacionValidar.ts api/package.json api/src/__tests__/facturacionValidacion.test.ts
git commit -m "feat(api): añade validador histórico de facturación"
```

### Task 4: Verificación con Postgres real y puerta de fase 1

**Files:**
- Create: `api/src/__tests__/facturacionDatosIntegracion.test.ts` (se ejecuta solo si existe `FACTURACION_TEST_DATABASE_URL`; si no, `describe.skip`)

**Interfaces:**
- Consumes: Task 2/3.
- Produces: test de integración real de `ventanaLecturasMadrid` y `cargarLecturasDispositivos` contra el Postgres del compose e2e (incluye cambio de hora de marzo/octubre, contador retirado fuera de periodo no aparece, contador con una sola lectura, cambio de contador dentro del periodo, contador que cambia de `device_position`).

- [ ] **Step 1: Escribir test de integración opcional**

Usar `process.env.FACTURACION_TEST_DATABASE_URL`; si está definido, crear Pool, insertar/limpiar fixtures en una transacción temporal o usar datos del seed e2e; verificar los casos anteriores, que `cargarLecturasDispositivos` solo devuelve contadores con lectura en `[inicio, fin]` y que un contador con `device_position` distinto al inicio/fin devuelve `devicePositionIni`/`devicePositionFin` distintos para que el cálculo marque `contador_cambio_piso`.

- [ ] **Step 2: Ejecutar contra el compose e2e**

Run:
`docker compose -f docker-compose.e2e.yml up -d postgres init`
`cd api && FACTURACION_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/elite npm test -- src/__tests__/facturacionDatosIntegracion.test.ts`
Expected: PASS; si Docker no está disponible, dejar constancia en la PR y ejecutarlo antes de fusionar.

- [ ] **Step 3: Ejecutar validador contra base real y revisar informe**

Run: `cd api && DATABASE_URL=postgres://postgres:postgres@localhost:5432/elite npx tsx src/scripts/facturacionValidar.ts --linea-id=1 --porcentaje-fijo=0.3 --porcentaje-variable=0.7 --kwh-m3-acs=46.5 --importe-m3-acs=2 --desplazamiento-dias=1 --max-desfase-minutos=720`
Expected: informe sin errores de ejecución; revisar `incidencias` y `bloqueantes`. En producción el operador ejecutará `node dist/scripts/facturacionValidar.js` con los mismos flags (solo lectura) y guardará el resumen sin datos personales en la PR; **no se inicia la fase 2 con bloqueantes sin explicar**.

- [ ] **Step 4: Commit**

```bash
git add api/src/__tests__/facturacionDatosIntegracion.test.ts
git commit -m "test(api): verifica lecturas de facturación contra Postgres real"
```

- [ ] **Step 5: Cierre de fase 1 (PRs)**

Abrir PR en `elite-dashboard` resumiendo el resultado del validador ejecutado contra producción (solo agregados, sin datos personales) y PR breve en `EdificioElite/docs` actualizando `roadmap.md` (R-08 en curso) y documentando la existencia/uso de `facturacion:validar`. No iniciar la fase 2 mientras queden bloqueantes sin explicar.

## Fase 2 · Tablas, ficheros, emisión, tarea y administración (PR 2; correos apagados)

> Esta fase deja el motor generando y validando el histórico sin enviar ningún correo. La activación de correos y la reemisión manual van en la fase 4.

### Task 5: Migración 021, validación y repositorio de configuración

**Files:**
- Create: `api/migrations/021_facturacion_aerotermia.sql`
- Create: `api/src/lib/facturacion/configuracion.ts`
- Create: `api/src/lib/facturacion/repositorio/configuracion.ts`
- Modify: `api/src/lib/facturacion/repositorio/index.ts`
- Test: `api/src/__tests__/facturacionConfiguracion.test.ts`

**Interfaces:**
- Consumes: `ParametrosFacturacion` de Task 1.
- Produces:
  - `validarParametrosFacturacion(entrada: unknown): { ok:true; valores:ParametrosFacturacion } | { ok:false; error:string }`
  - `cargarConfiguracionFacturacion(): Promise<ParametrosFacturacion>`
  - `guardarConfiguracionFacturacion(valores:ParametrosFacturacion, usuarioId:number): Promise<ParametrosFacturacion>`

- [ ] **Step 1: Escribir tests de validación y SQL**

Casos de validación: entrada válida; porcentajes fuera de 0..1; suma distinta de 1 (tolerancia 0.0001); `kwhM3Acs<=0`; `importeM3Acs<0`; desplazamiento 0..31; desfase 1..10080; intentos 1..10; línea entera positiva; campos faltantes. Repositorio: SELECT/UPDATE y parámetros de configuración; test estático de que la migración define las cuatro tablas, checks, permisos y semilla.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionConfiguracion.test.ts`
Expected: FAIL.

- [ ] **Step 3: Crear migración y módulos**

Migración `021` con `facturacion_config`, `facturacion_periodos`, `facturacion_recibos`, `facturacion_incidencias` (columnas/checks/índices de la spec §8.1–§8.4, incluidas `reemision_*`, `admin_email_*`, `email_intentos`), permisos `dashboard_api`/`dashboard_api_dev` y semilla de configuración (`0.3000, 0.7000, 46.500, 2.00, 1, 720, 3, false`) localizando Aerotermia por `tipo='electricidad' AND referencia='898418392'`; `RAISE EXCEPTION` si no hay exactamente una línea. Implementar validación y repositorio siguiendo el patrón de migraciones 019/020 y `facturas/repositorio.ts`.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionConfiguracion.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/migrations/021_facturacion_aerotermia.sql api/src/lib/facturacion/configuracion.ts api/src/lib/facturacion/repositorio/configuracion.ts api/src/lib/facturacion/repositorio/index.ts api/src/__tests__/facturacionConfiguracion.test.ts
git commit -m "feat(api): crea tablas y configuración de facturación"
```

### Task 6: Repositorio de periodos, recibos, incidencias y estado admin

**Files:**
- Create: `api/src/lib/facturacion/repositorio/periodos.ts`
- Modify: `api/src/lib/facturacion/repositorio/index.ts`
- Test: `api/src/__tests__/facturacionPeriodosRepositorio.test.ts`

**Interfaces:**
- Consumes: tipos Task 1, `pool`/`query` de `api/src/db.ts`.
- Produces:
  - `obtenerPeriodoPorFactura(facturaSuministroId:string): Promise<PeriodoGuardado|null>`
  - `guardarPeriodoCalculado(periodo:PeriodoCalculado): Promise<string>`
  - `guardarIncidencia(facturaSuministroId:string, codigo:CodigoIncidencia, detalle:string): Promise<void>`
  - `eliminarIncidencia(facturaSuministroId:string): Promise<void>`
  - `listarIncidenciasFacturacion(): Promise<IncidenciaFacturacion[]>`
  - `listarEstadoFacturacion(filtros?: { estado?:string; limite?:number }): Promise<ResumenFacturacionAdmin[]>`
  - `obtenerDetalleFacturacion(id:string): Promise<DetalleFacturacionAdmin|null>`
  - `obtenerResumenFacturacion(): Promise<ResumenFacturacionEstado>`
  - `listarPeriodosPendientesEmision(): Promise<PeriodoGuardado[]>`
  - `cargarRecibosPeriodo(periodoId:string): Promise<ReciboGuardado[]>`
  - `guardarDrivePeriodo(periodoId:string, driveFolderId:string, driveExcelFileId:string): Promise<void>`
  - `guardarPdfRecibo(reciboId:string, driveFileId:string, nombreArchivo:string): Promise<void>`
  - `marcarPeriodoEmitido(periodoId:string): Promise<void>`
  - `marcarPeriodoErrorEmision(periodoId:string, error:string): Promise<void>`
  - `marcarCorreosOmitidosPeriodo(periodoId:string, adminConfigurado:boolean): Promise<void>`
  - Tipos `PeriodoGuardado`, `ReciboGuardado`, `IncidenciaFacturacion`, `ResumenFacturacionAdmin`, `DetalleFacturacionAdmin`, `ResumenFacturacionEstado`; los dos de admin incluyen `enviadoPorN8n:boolean` calculado con `EXISTS (SELECT 1 FROM facturaelectrica WHERE id = p.numero_factura_electrica AND facturada = true)`.

- [ ] **Step 1: Escribir tests con `query`/`pool` mockeados**

Cubrir: `guardarPeriodoCalculado` abre transacción, inserta periodo+recibos, borra incidencia y hace rollback en error; `ON CONFLICT`/unique no sobrescribe periodo existente; `guardarIncidencia` es upsert; listados admin incluyen facturas elegibles con su estado (`pendiente`/`calculado`/`emitido`/`error`), incidencias y `enviadoPorN8n` (true/false según `facturaelectrica.facturada`); `marcarCorreosOmitidosPeriodo` deja `omitido` en recibos elegibles y en resumen admin solo si `adminConfigurado`, `no_aplica` en no elegibles; `marcarPeriodoErrorEmision` no cambia recibos ni importes.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionPeriodosRepositorio.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `repositorio/periodos.ts`**

Consultas en snake_case y mapeo a camelCase; transacciones con `pool.connect()`; separar función de lectura admin para devolver importes/fechas como texto cuando corresponda; no tocar datos de n8n.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionPeriodosRepositorio.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/repositorio/periodos.ts api/src/lib/facturacion/repositorio/index.ts api/src/__tests__/facturacionPeriodosRepositorio.test.ts
git commit -m "feat(api): añade repositorio de periodos y recibos de facturación"
```

### Task 7: Plantilla PDF del recibo

**Files:**
- Modify: `api/package.json` (`pdfkit` y `@types/pdfkit`)
- Create: `api/src/lib/facturacion/plantillaRecibo.ts`
- Create: `api/src/lib/facturacion/pdf.ts`
- Test: `api/src/__tests__/facturacionPdf.test.ts`

**Interfaces:**
- Consumes: `PeriodoCalculado`, `ReciboCalculado` de Task 1.
- Produces: `generarPdfRecibo(periodo:PeriodoCalculado, recibo:ReciboCalculado): Promise<Buffer>`; `plantillaRecibo.ts` contiene textos/etiquetas/estructura (sin datos personales reales).

- [ ] **Step 1: Instalar dependencia y escribir tests**

Run: `cd api && npm install pdfkit && npm install -D @types/pdfkit`
Test: fixture sintético con nombre con `ñ`/tildes y moneda `€`; extraer texto del PDF con `pdf-parse` (importando `pdf-parse/lib/pdf-parse.js` como en el resto del repo) y comprobar `%PDF`, cabecera, `id_factura`, piso, nombre, fechas, coeficiente, contador, `Término Fijo`, `Calefacción`, `Refrigeración`, `ACS`, `Agua Caliente (ACS)`, total, importes/consumos formateados, bloque de lecturas/explicación y que no aparecen marcadores literales `_nombre_`, `_importe_..._`. Verificar que `€`, `ñ` y tildes se extraen correctamente; si la fuente estándar no los soporta, incluir una TTF libre en el repo.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionPdf.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `plantillaRecibo.ts` y `pdf.ts`**

Dibujar con `pdfkit` las secciones del recibo actual: cabecera, datos del titular/piso, tabla de conceptos, total, lecturas inicial/final, importe eléctrico general y explicación; cubrir los 35 campos de la plantilla de Google Docs; formato europeo de importes.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionPdf.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/package.json api/package-lock.json api/src/lib/facturacion/plantillaRecibo.ts api/src/lib/facturacion/pdf.ts api/src/__tests__/facturacionPdf.test.ts
git commit -m "feat(api): genera PDF de recibo de aerotermia"
```

### Task 8: Excel resumen por periodo

**Files:**
- Modify: `api/package.json` (`exceljs`)
- Create: `api/src/lib/facturacion/excel.ts`
- Test: `api/src/__tests__/facturacionExcel.test.ts`

**Interfaces:**
- Consumes: `PeriodoCalculado`, `ReciboCalculado`.
- Produces: `generarExcelResumen(periodo:PeriodoCalculado): Promise<Buffer>`.

- [ ] **Step 1: Instalar dependencia y escribir test**

Run: `cd api && npm install exceljs`
Test: cargar buffer con `ExcelJS.Workbook`; hoja `Resumen`; cabecera primera `piso`, segunda `Total a cobrar`; filas con piso/total exactos y consumos/importes; comprobar que las dos primeras columnas siguen siendo piso y total aunque se añadan columnas al final.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionExcel.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `generarExcelResumen`**

Orden de columnas: `piso`, `Total a cobrar` (`importe_total`), y después `nombre`, `email`, `coeficiente_vivienda`, `porcentaje_coeficiente_vivienda`, `kwh_calor`, `kwh_frio`, `m3_acs`, `kwh_acs`, `importe_fijo`, `importe_variable_calor`, `importe_variable_frio`, `importe_variable_acs`, `importe_acs`, `importe_total`, `drive_file_id`; formato de importes a 2 decimales; devolver Buffer.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionExcel.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/package.json api/package-lock.json api/src/lib/facturacion/excel.ts api/src/__tests__/facturacionExcel.test.ts
git commit -m "feat(api): genera Excel resumen de facturación"
```

### Task 9: Utilidades de Drive para facturación

**Files:**
- Modify: `api/src/lib/googleDrive.ts`
- Create: `api/src/lib/facturacion/drive.ts`
- Test: `api/src/__tests__/facturacionDrive.test.ts`

**Interfaces:**
- Consumes: `getAuth`/Drive de `googleDrive.ts`.
- Produces:
  - `subirArchivoDrive(buffer:Buffer, nombre:string, carpetaId:string, mimeType:string): Promise<string>`
  - `buscarArchivoEnCarpeta(nombre:string, carpetaId:string): Promise<string|null>`
  - `actualizarContenidoArchivoDrive(fileId:string, buffer:Buffer, mimeType:string): Promise<void>` (para reintentos/reemisión determinista)
  - En `facturacion/drive.ts`: `carpetaFacturacionPeriodo(numeroFactura:string, carpetaPadreId?:string): Promise<string>` usando `ensureFolderPath(['Facturacion aerotermia', numeroFactura])`, `subirPdfRecibo`, `subirExcelResumen`, `actualizarPdfRecibo`, `actualizarExcelResumen`.

- [ ] **Step 1: Escribir tests con googleapis mockeado**

`subirArchivoDrive` crea con `parents`, `name` y `mimeType`; `buscarArchivoEnCarpeta` escapa comillas y devuelve id/null; `actualizarContenidoArchivoDrive` llama a `files.update` con `media`; `ensureFolderPath` crea/resuelve carpeta del periodo; errores se propagan.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionDrive.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar utilidades**

Reutilizar `getDrive`/`escapeDriveQueryValue`; mantener compatibilidad de `uploadPDF`/`uploadFacturaPDF` existentes.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/googleDrive.test.ts src/__tests__/facturacionDrive.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/googleDrive.ts api/src/lib/facturacion/drive.ts api/src/__tests__/facturacionDrive.test.ts
git commit -m "feat(api): añade utilidades de Drive para facturación"
```

### Task 10: Métricas y servicio de emisión (sin correos)

**Files:**
- Modify: `api/src/lib/metrics.ts`
- Create: `api/src/lib/facturacion/emision.ts`
- Test: `api/src/__tests__/facturacionEmision.test.ts`

**Interfaces:**
- Consumes: repositorio Task 6, `generarPdfRecibo`, `generarExcelResumen`, Drive Task 9, `config.facturacionAdminEmail`/`facturacionAdminCc` de Task 11 (o función de comprobación de destinatario administrador inyectada).
- Produces:
  - Métricas: `facturacionPeriodosTotal{outcome}`, `facturacionIncidenciasTotal{codigo}`, `facturacionRecibosTotal{outcome}`, `facturacionReemisionesTotal{outcome}`, `facturacionConfigTotal{action}`.
  - `emitirPeriodo(periodoId:string, deps?:DepsEmision): Promise<{ok:boolean; error?:string}>`: carga periodo/recibos; crea/reutiliza `facturacionPeriodos`; sube Excel y PDFs con nombres deterministas reutilizando `drive_file_id`; guarda folder/excel/file ids; marca `emitido` o `error`. Con `envioEmailActivo=false` marca elegibles `omitido`, no elegibles `no_aplica` y resumen admin `omitido`/`no_aplica` mediante `marcarCorreosOmitidosPeriodo`, sin llamar a SMTP. Si estado `emitido`, no recalcula importes.

- [ ] **Step 1: Escribir tests de emisión**

Con repo/Drive/PDF/Excel mockeados:
- periodo `calculado` sin PDFs genera Excel+PDFs, sube con nombres deterministas y marca `emitido`;
- reintento con PDFs ya subidos no vuelve a subirlos;
- fallo de Drive en un recibo deja periodo `error`, no marca `emitido` ni borra los PDFs existentes;
- con `envioEmailActivo=false`: recibos elegibles `omitido`, no elegibles `no_aplica`, resumen admin `omitido` si hay destinatario configurado y `no_aplica` si no; **no existe ninguna llamada a SMTP**;
- los totales/importes no se recalculan al reintentar.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionEmision.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar métricas y `emitirPeriodo`**

Counters con prefijo `dashboard_` y labels acotados. `DepsEmision` inyectable para tests; concurrencia limitada (máx. 4 subidas); logs con `job`, `periodo`, `recibo` y error sin datos sensibles.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionEmision.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/metrics.ts api/src/lib/facturacion/emision.ts api/src/__tests__/facturacionEmision.test.ts
git commit -m "feat(api): emite recibos de facturación y métricas"
```

### Task 11: Orquestador, planificador, lock compartido y generador

**Files:**
- Create: `api/src/lib/facturacion/servicio.ts`
- Create: `api/src/scripts/facturacionGenerar.ts`
- Modify: `api/src/lib/scheduler.ts` (helper `conLockDeTarea` reutilizable y `planificador.ejecutar` refactorizado para usarlo)
- Modify: `api/src/lib/tareas.ts` (registrar `facturacion-aerotermia` con cron `0 8 * * *`)
- Modify: `api/src/config.ts`/`api/src/index.ts` (`facturacionFuenteRecibos` desde `FACTURACION_FUENTE_RECIBOS` default `legacy`, `facturacionAdminEmail`, `facturacionAdminCc`)
- Modify: `api/package.json` (script `facturacion:generar`; en prod `node dist/scripts/facturacionGenerar.js`)
- Test: `api/src/__tests__/facturacionServicio.test.ts`, `api/src/__tests__/facturacionGenerar.test.ts`, modificar `tareas.test.ts`/`config.test.ts`

**Interfaces:**
- Consumes: Task 1/2/5/6/10.
- Produces:
  - `procesarFacturacionAerotermia(deps?:DepsServicioFacturacion): Promise<ResumenFacturacion>`: carga config; lista facturas facturables; para cada una sin periodo calcula con config y guarda periodo/recibos o incidencia; procesa periodos pendientes de emisión; devuelve resumen y lanza error al final si queda incidencia o error de emisión/reemisión.
  - `conLockDeTarea<T>(nombre:string, fn:()=>Promise<T>, deps?:{pool?:Pool}): Promise<{ejecutada:true; resultado:T}|{ejecutada:false}>` que toma el mismo advisory lock `pg_try_advisory_lock(hashtext('dashboard-tareas'), hashtext(nombre))`, libera siempre (si falla el unlock destruye la conexión como hace el scheduler) y devuelve `ejecutada:false` si está ocupado.
  - `planificador.ejecutar` usa `conLockDeTarea` internamente y conserva `tareas_ejecuciones`, estados `skipped`/`success`/`error` y métricas.
  - `facturacionGenerar.ts` usa `conLockDeTarea('facturacion-aerotermia', ...)`; si el lock está ocupado imprime mensaje claro y sale con código distinto de 0 sin tocar Drive.

- [ ] **Step 1: Escribir tests del orquestador, lock y config**

Cubrir: factura válida crea periodo/recibos y borra incidencia; bloqueada guarda incidencia y no crea periodo; periodo existente no se recalcula; incidencia/error de emisión hacen terminar en error tras procesar el resto; con `envioEmailActivo=false` no se envía nada (no hay cliente SMTP en deps); tarea registrada aunque no haya credenciales Datadis/IMAP; config inválida de `FACTURACION_FUENTE_RECIBOS` falla en `validateConfig`; `conLockDeTarea` devuelve `{ejecutada:false}` si el lock está ocupado y el script `facturacionGenerar` no ejecuta el servicio en ese caso; **exclusión mutua**: con `planificador.ejecutar` y `conLockDeTarea` sobre el mismo nombre, el segundo queda bloqueado/skipped; mantener tests de unlock fallido del scheduler.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionServicio.test.ts src/__tests__/facturacionGenerar.test.ts src/__tests__/tareas.test.ts src/__tests__/config.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

El orquestador es idempotente y no aborta el resto ante error de una factura; al final agrega errores y lanza un error con resumen. Registrar la tarea sin guardas de credenciales ajenas. Refactorizar `scheduler.ejecutar` para que use `conLockDeTarea` como única implementación del lock, manteniendo su registro de ejecuciones y manejo de unlock fallido; el script usa el mismo helper.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionServicio.test.ts src/__tests__/facturacionGenerar.test.ts src/__tests__/tareas.test.ts src/__tests__/config.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/servicio.ts api/src/scripts/facturacionGenerar.ts api/src/lib/scheduler.ts api/src/lib/tareas.ts api/src/config.ts api/src/index.ts api/package.json api/src/__tests__/facturacionServicio.test.ts api/src/__tests__/facturacionGenerar.test.ts api/src/__tests__/tareas.test.ts api/src/__tests__/config.test.ts
git commit -m "feat(api): orquesta y programa la facturación de aerotermia"
```

### Task 12: API de administración de facturación (fase 2)

**Files:**
- Create: `api/src/routes/adminFacturacion.ts`
- Modify: `api/src/app.ts`
- Modify: `api/src/lib/auditoria.ts` (añadir `'facturacion'` a `AuditEntityType`)
- Test: `api/src/__tests__/adminFacturacion.test.ts`

**Interfaces:**
- Consumes: Task 3/4/5/6/11.
- Produces endpoints (sin correos/reemisión todavía):
  - `GET /api/admin/facturacion/config` (directiva/admin)
  - `PUT /api/admin/facturacion/config` (admin; valida línea `tipo='electricidad'`, guarda, audita `facturacion.config`, métrica `facturacionConfigTotal`; en fase 2 rechaza `envioEmailActivo=true` con 400 hasta fase 4)
  - `GET /api/admin/facturacion/periodos?estado=&limite=` (directiva/admin; incluye incidencias/pendientes)
  - `GET /api/admin/facturacion/periodos/:id` (directiva/admin)
  - `GET /api/admin/facturacion/resumen` (directiva/admin; para `/admin/estado`)

- [ ] **Step 1: Escribir tests de rutas**

Mockear repositorio/auditoría/planificador. Cubrir 401/403 (directiva no escribe, usuario no lee), GET config/resumen/periodos, PUT validaciones + auditoría + métrica, PUT con `envioEmailActivo:true` rechazado en fase 2, filtros de periodos, 404 UUID inexistente, errores 500 controlados, logs sin secretos.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/adminFacturacion.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar rutas y montar en `app.ts`**

Patrón de `adminReglasCorreo.ts`: `authMiddleware`, `requireRole`, `requireAdmin`, `rateLimit` en escritura; no exponer datos personales en logs.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/adminFacturacion.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/adminFacturacion.ts api/src/app.ts api/src/lib/auditoria.ts api/src/__tests__/adminFacturacion.test.ts
git commit -m "feat(api): añade endpoints de administración de facturación"
```

### Task 13: Página `/admin/facturacion` (fase 2)

**Files:**
- Create: `src/pages/AdminFacturacionPage.tsx`
- Create: `src/pages/AdminFacturacionPage.test.tsx`
- Modify: `src/App.tsx`
- Modify: `src/lib/nav.ts`
- Modify: `src/components/Sidebar.test.tsx` si hace falta

**Interfaces:**
- Consumes: endpoints Task 12; `apiFetch`, `useAuthStore`.
- Produces: página y entrada `Facturación` en `ADMIN_NAV` con ruta protegida `directiva`/`admin`; formulario de configuración sin interruptor de correo editable (muestra estado desactivado/pendiente fase 4) y tabla de periodos con estados/incidencias/errores; sin acciones de reemisión/reintento hasta fase 4.

- [ ] **Step 1: Escribir tests**

Mockear `apiFetch` y auth. Directiva ve configuración/periodos sin acciones de edición; admin valida/guarda configuración numérica; lista muestra `pendiente`, `calculado`, `emitido`, `error`, incidencia y error de correo; estado vacío; error de API visible.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/pages/AdminFacturacionPage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar página y navegación**

Seguir estilos/patrones de `AdminReglasCorreoPage.tsx` y `EstadoPage.tsx`; formulario accesible; añadir ruta en `App.tsx`, nav y (si aplica) test de Sidebar.

- [ ] **Step 4: Ejecutar tests y build**

Run: `npm test -- src/pages/AdminFacturacionPage.test.tsx && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/AdminFacturacionPage.tsx src/pages/AdminFacturacionPage.test.tsx src/App.tsx src/lib/nav.ts src/components/Sidebar.test.tsx
git commit -m "feat(web): página de administración de facturación"
```

### Task 14: Sección de facturación en `/admin/estado`

**Files:**
- Modify: `src/pages/EstadoPage.tsx`
- Modify: `src/__tests__/EstadoPage.test.tsx`

**Interfaces:**
- Consumes: `GET /admin/facturacion/resumen` de Task 12.
- Produces: tarjeta **Facturación aerotermia** con pendientes/calculados/emitidos/bloqueados/errores, indicador de envío de correos, enlace a `/admin/facturacion`; la tarea `facturacion-aerotermia` sale en la tabla de tareas existente.

- [ ] **Step 1: Escribir/actualizar tests**

Añadir mock de `/admin/facturacion/resumen`: sección con contadores/enlace; indicador correos activado/desactivado; si el resumen falla, la página sigue funcionando; tests existentes de contadores/tareas sin cambios.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/__tests__/EstadoPage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar carga aislada y tarjeta**

Fetch adicional con manejo de error propio; usar tokens/iconos existentes.

- [ ] **Step 4: Ejecutar tests y build**

Run: `npm test -- src/__tests__/EstadoPage.test.tsx && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/EstadoPage.tsx src/__tests__/EstadoPage.test.tsx
git commit -m "feat(web): muestra estado de facturación en el panel de sistema"
```

### Task 15: Lectura API desde tablas nuevas y contrato Home Assistant

**Files:**
- Create: `api/src/lib/facturacion/lectura.ts`
- Modify: `api/src/routes/facturas.ts`
- Modify: `api/src/routes/adminAerotermia.ts`
- Modify: `api/src/routes/admin.ts`
- Test: `api/src/__tests__/facturacionLectura.test.ts`; actualizar `routes.test.ts`/`adminAerotermia.test.ts`

**Interfaces:**
- Consumes: `config.facturacionFuenteRecibos` (`legacy`|`nueva`), tablas nuevas, `getPDFStream`.
- Produces:
  - `listarFacturasPiso(piso:string): Promise<FacturaApi[]>`
  - `obtenerFacturaDescarga(idFactura:string, piso?:string|null, esAdmin?:boolean): Promise<{piso:string; driveFileId:string|null}|null>`
  - `listarFacturasAdmin(): Promise<FacturaAdmin[]>`
  - `obtenerDetalleFacturasAdmin(idFactura:string): Promise<FacturaDetalleAdmin[]>`
  - `obtenerCop(): Promise<CopFila[]>`
  - `listarFacturasVecinoAdmin(piso:string): Promise<FacturaAdmin[]>`
- En modo `nueva`: recibos/periodos nuevos; `id_factura`, `fecha_factura_inicio/fin`, importes/consumos, `tiene_pdf` y descarga; COP térmica desde recibos/periodos y eléctrica desde `facturas_suministro.consumo` (`unidad_consumo='kWh'`, factura de Aerotermia procesada; `null` si consumo nulo/0). Los nombres de campos y tipos deben ser **idénticos** a modo `legacy`.

- [ ] **Step 1: Escribir tests de contrato diferencial**

Con fixtures equivalentes en ambos modos: comparar conjunto de claves y tipo (`number`/`string`/`boolean`/`null`) de cada fila de `GET /api/facturas`; incluir los campos que consume Home Assistant (`importe_total`, `importe_fijo`, `kwh_calor`, `kwh_frio`, `kwh_acs`, `m3_acs`, `importe_calor`, `importe_frio`, `importe_variable_acs`, `importe_acs`, fechas e `id_factura`). Probar además: usuario solo ve su piso; admin/directiva `?piso=`; descarga 404 sin PDF o piso ajeno; y en modo `nueva` los endpoints admin/COP y `admin/vecinos/:piso/facturas`; en `legacy` las consultas actuales siguen intactas.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionLectura.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `lectura.ts` y ramas en rutas**

Mantener SQL legacy existente; elegir función según `config.facturacionFuenteRecibos === 'nueva'`; factorizar mapeo de respuesta; validar `FACTURACION_FUENTE_RECIBOS` en `config` (Task 11). `api/src/db.ts` ya configura `types.setTypeParser(1700, parseFloat)`, por lo que las columnas `numeric` de las tablas nuevas llegan como `number`; declarar los campos numéricos de los tipos de repositorio como `number` y no debilitar el test de contrato. Si en el futuro se quita ese parser o se consulta por otra vía, convertir en SQL (`::float8`) o en un único punto del mapeo, manteniendo `null` como `null`; aplicar el mismo criterio a endpoints admin y COP.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionLectura.test.ts src/__tests__/routes.test.ts src/__tests__/adminAerotermia.test.ts src/__tests__/facturasSuministros.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/lectura.ts api/src/routes/facturas.ts api/src/routes/adminAerotermia.ts api/src/routes/admin.ts api/src/__tests__/facturacionLectura.test.ts
git commit -m "feat(api): lee recibos de facturación desde las tablas nuevas"
```

### Task 16: Grafana, métricas y documentación local

**Files:**
- Modify: `grafana/observabilidad.json` (solo añadir paneles nuevos; no eliminar paneles existentes)
- Modify: `AGENTS.md`, `README.md` si cambian variables/convenciones
- Test: `api/src/__tests__/metrics.test.ts`, `api/src/__tests__/metrics.routes.test.ts`

**Interfaces:** consume las métricas de Task 10 y `dashboard_tareas_*`.

- [ ] **Step 1: Añadir paneles y validar JSON**

Añadir paneles para `dashboard_facturacion_periodos_total{outcome}`, `dashboard_facturacion_incidencias_total{codigo}`, `dashboard_facturacion_recibos_total{outcome}`, `dashboard_facturacion_reemisiones_total{outcome}`, `dashboard_facturacion_config_total{action}` y `dashboard_tareas_*{job="facturacion-aerotermia"}`. Verificar con `node -e "JSON.parse(require('fs').readFileSync('grafana/observabilidad.json','utf8'))"`. Las alertas de Grafana viven en el repo `EdificioElite/portainer-compose` (`monitoring/provisioning/alerting`); dejar el seguimiento/PR allí documentado en la PR, no inventar otro sitio.

- [ ] **Step 2: Tests de métricas y documentación local**

Run: `cd api && npm test -- src/__tests__/metrics.test.ts src/__tests__/metrics.routes.test.ts && npx tsc --noEmit`
Expected: PASS. Documentar variables nuevas en `AGENTS.md`/README si aplica y dejar nota de alertas propuestas (tarea con error/parada, incidencia/bloqueo, reemisión fallida) en el PR/runbook.

- [ ] **Step 3: Commit**

```bash
git add grafana/observabilidad.json AGENTS.md README.md
git commit -m "chore(observabilidad): añade paneles de facturación"
```

### Task 17: Seed, E2E y verificación Postgres real de fase 2

**Files:**
- Create: `docker/init/06-seed-facturacion.sql`
- Modify: `docker/init.sh`
- Create: `e2e/specs/admin-facturacion.spec.ts`
- Modify: `e2e/fixtures/auth.ts` si hace falta

**Interfaces:**
- Consumes: migración 021, seed `05-seed-facturas-suministro.sql`, web Tasks 13/14.
- Produces: seed idempotente con configuración y un periodo/recibos de ejemplo para e2e; spec que verifica `/admin/facturacion` y la tarjeta de `/admin/estado`.

- [ ] **Step 1: Crear seed E2E y spec**

Seed idempotente (`ON CONFLICT DO NOTHING`) con periodo emitido/recibos de ejemplo; sin datos personales reales. Spec admin: navega a `/facturacion`, ve configuración y periodo; directiva no ve controles de edición; `/admin/estado` muestra tarjeta Facturación.

- [ ] **Step 2: Ejecutar E2E y verificar SQL real**

Run: `npm run e2e:up && npm run e2e:test && npm run e2e:down`
Expected: PASS. Esta ejecución aplica la migración 021 sobre Postgres real, siembra y verifica permisos/consultas/transacciones básicas. Si Docker no está disponible, dejar el comando pendiente documentado en la PR (no marcar como verificado).

- [ ] **Step 3: Commit**

```bash
git add docker/init/06-seed-facturacion.sql docker/init.sh e2e/specs/admin-facturacion.spec.ts
git commit -m "test(e2e): añade seed y prueba de facturación"
```

### Task 18: Documentación de fase 2 en `EdificioElite/docs`

**Files (repo `EdificioElite/docs`, rama desde `main`):**
- Create: `docs/sistemas/dashboard/facturacion-aerotermia.md` (secciones implementadas hasta fase 2; dejar claramente marcado lo de fase 4)
- Modify: `docs/sistemas/dashboard/index.md`, `.nav.yml`, `roadmap.md`, `datos.md`, `esquema.md`, `api.md`, `arquitectura.md`, `observabilidad.md`, `tareas.md`, `despliegue.md`

**Interfaces:** consume implementación fase 2.

- [ ] **Step 1: Escribir página y actualizaciones**

Documentar flujo, cálculo exacto, configuración, tablas, endpoints, tarea, PDF/Excel/Drive, convivencia n8n y `FACTURACION_FUENTE_RECIBOS`; corregir en `roadmap.md` que R-08 mantiene la regla de no escribir en `facturas`.

- [ ] **Step 2: Verificar build de docs**

Run: `.venv/bin/zensical build --clean --strict` (o el comando del repo docs)
Expected: sin errores.

- [ ] **Step 3: Commit y PR en docs**

Commit en rama de docs y abrir PR correspondiente.

## Fase 3 · Correos, reintentos, reemisión y activación (PR 3)

> Se despliega con `envio_email_activo=false` mientras n8n sigue siendo quien envía los correos. El interruptor se activa en el mismo paso del corte (fase 4), de modo que no queda ningún periodo nuevo sin envío entre el cese de n8n y la activación.

### Task 19: Correos con adjuntos y plantillas

**Files:**
- Modify: `api/src/lib/email.ts`
- Create: `api/src/lib/facturacion/correos.ts`
- Test: `api/src/__tests__/facturacionCorreos.test.ts`

**Interfaces:**
- Consumes: `config.smtpUser`/`smtpPass`/`adminEmail`/`mockEmail`; `nodemailer`.
- Produces:
  - `enviarCorreoConAdjuntos(mensaje:{to:string; subject:string; text:string; html:string; attachments:{filename:string; content:Buffer; contentType:string}[]; cc?:string; replyTo?:string}): Promise<void>` en `email.ts` (con `mockEmail=true` registra en `sentEmails` sin llamar a SMTP; extender `SentEmail` opcionalmente sin romper tests).
  - En `correos.ts`: `enviarReciboVecino(recibo:ReciboCalculado, pdf:Buffer, periodo:PeriodoCalculado): Promise<void>` y `enviarResumenAdmin(periodo:PeriodoCalculado, excel:Buffer): Promise<void>`; asuntos/cuerpos equivalentes al export de n8n; `cc`/replyTo desde `config.facturacionAdminCc`/`facturacionAdminEmail` con fallback documentado; sin direcciones hardcodeadas.

- [ ] **Step 1: Escribir tests**

Verificar `mockEmail` no llama a `sendMail`, adjuntos correctos, subjects `Recibo Aerotermia <id> del piso <piso>` y `Recibos Aerotermia - <id>`, `cc`/replyTo desde config, no envío si no hay email o `enviar_email=false`.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionCorreos.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `email.ts` y `correos.ts`**

Sin tocar `sendInviteEmail`/`sendResetEmail`; sin datos personales reales en plantillas.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionCorreos.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/email.ts api/src/lib/facturacion/correos.ts api/src/__tests__/facturacionCorreos.test.ts
git commit -m "feat(api): añade correos de facturación con adjuntos"
```

### Task 20: Repositorio de correos y reemisión (actualización en sitio)

**Files:**
- Create: `api/src/lib/facturacion/repositorio/correos.ts`
- Create: `api/src/lib/facturacion/repositorio/reemision.ts`
- Modify: `api/src/lib/facturacion/repositorio/index.ts`
- Test: `api/src/__tests__/facturacionCorreosReemisionRepositorio.test.ts`

**Interfaces:**
- Consumes: Task 6 tipos/tablas.
- Produces:
  - En `correos.ts`: `actualizarEmailRecibo(reciboId, estado, intentos, error:null|string): Promise<void>`, `actualizarEmailAdminPeriodo(periodoId, estado, intentos, error:null|string): Promise<void>`, `listarPeriodosConCorreosPendientes(maxIntentos:number): Promise<PeriodoGuardado[]>`, `reintentarEnviosPeriodo(periodoId): Promise<'ok'|'no_encontrado'|'sin_correos'>`.
  - En `reemision.ts`: `solicitarReemisionPeriodo(periodoId, motivo, reenviarEmail): Promise<'ok'|'no_encontrado'|'estado_invalido'|'pendiente'>`, `listarPeriodosReemisionPendiente(): Promise<PeriodoGuardado[]>`, `marcarReemisionError(periodoId, error): Promise<void>`, `guardarReemisionPeriodo(periodoId, periodo:PeriodoCalculado, recibos:ReciboReemitido[]): Promise<void>`.

- [ ] **Step 1: Escribir tests**

Cubrir: estados de correo transicionan y persisten intentos/errores; `listarPeriodosConCorreosPendientes` solo devuelve `pendiente`/`error` por debajo de `maxIntentos` y deja fuera `omitido`/`no_aplica`/`enviado`; `reintentarEnviosPeriodo` solo reencola `pendiente`/`error` y reinicia intentos, nunca `omitido`/`enviado`; `solicitarReemisionPeriodo` solo permite `emitido`/`error`, rechaza pendientes; `guardarReemisionPeriodo` **actualiza en sitio** los recibos existentes por `(periodo_id, piso)` y conserva `email_estado`/`email_enviado_at`/`email_intentos`/error cuando `reenviar_email=false`, inserta pisos nuevos y borra los que desaparecen; cuando `reenviar_email=true`, deja `pendiente` los elegibles y conserva los no elegibles; si falla la transacción hace rollback.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionCorreosReemisionRepositorio.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar repositorios separados**

No mezclar con `periodos.ts`; usar transacciones y SQL explícito.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionCorreosReemisionRepositorio.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/repositorio/correos.ts api/src/lib/facturacion/repositorio/reemision.ts api/src/lib/facturacion/repositorio/index.ts api/src/__tests__/facturacionCorreosReemisionRepositorio.test.ts
git commit -m "feat(api): añade persistencia de correos y reemisión"
```

### Task 21: Emisión con correos, reintentos y prueba de activación histórica

**Files:**
- Modify: `api/src/lib/facturacion/emision.ts`
- Modify: `api/src/lib/facturacion/servicio.ts` (procesar correos pendientes de periodos ya emitidos)
- Test: `api/src/__tests__/facturacionEmision.test.ts`, `api/src/__tests__/facturacionServicio.test.ts`

**Interfaces:**
- Consumes: Task 19/20/2 (`facturaYaFacturadaPorN8n`).
- Produces: `emitirPeriodo(periodoId:string, deps?:DepsEmision, opciones?:{forzarEnvioN8n?:boolean}): Promise<{ok:boolean; error?:string}>`; envía correos si `envioEmailActivo=true` y la factura no consta `facturada=true` en `facturaelectrica` (salvo `opciones.forzarEnvioN8n=true`, usado solo por reemisión explícita con reenvío), respetando `enviar_email`, `maxIntentosEmail`, `email_estado` y `admin_email_estado`; reintenta `pendiente`/`error` (también de periodos `emitido`); nunca reenvía `enviado`/`omitido`/`no_aplica`; `procesarFacturacionAerotermia` procesa esos reintentos.

- [ ] **Step 1: Escribir tests (incluye P5 y R1.a)**

- Con `envioEmailActivo=true`: envía a elegibles y resumen admin, actualiza `enviado`/`error` e intentos; un fallo no revierte PDFs; reintento de `error` hasta `maxIntentosEmail`; `omitido`/`enviado` no se reenvían.
- **R1.a:** con `envioEmailActivo=true` y `facturaelectrica.facturada=true` para ese `numero_factura_electrica`, no se llama a SMTP y los recibos elegibles y el resumen admin quedan en `omitido` con `email_error`/`admin_email_error` = `'enviado por n8n'`. Con `facturada=false` o sin fila en `facturaelectrica`, sí se envía. Con `opciones.forzarEnvioN8n=true` y `facturada=true` se envía (se prueba desde reemisión en Task 22).
- **Test de extremo a extremo del orquestador (P5):** simular un histórico generado con `envioEmailActivo=false` (recibos y resumen admin en `omitido`), cambiar la configuración a `true`, ejecutar `procesarFacturacionAerotermia` y comprobar que `correos`/SMTP recibe **0 llamadas** para esos periodos. Después crear un periodo nuevo con `true` y comprobar que sí se envía.
- `reenviar_email=false` en reemisión no reenvía; probar en Task 22.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionEmision.test.ts src/__tests__/facturacionServicio.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar envío/reintentos**

Inyectar `correos` en `DepsEmision`/`DepsServicio`; nunca importar SMTP en tests; estados `error` agotados quedan visibles; logs sin adjuntos.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionEmision.test.ts src/__tests__/facturacionServicio.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/emision.ts api/src/lib/facturacion/servicio.ts api/src/__tests__/facturacionEmision.test.ts api/src/__tests__/facturacionServicio.test.ts
git commit -m "feat(api): envía y reintenta correos de facturación"
```

### Task 22: Servicio de reemisión manual

**Files:**
- Create: `api/src/lib/facturacion/reemision.ts`
- Modify: `api/src/lib/facturacion/servicio.ts` (procesar reemisiones pendientes)
- Test: `api/src/__tests__/facturacionReemision.test.ts`

**Interfaces:**
- Consumes: Task 1/2/5/6/7/8/9/19/20/21.
- Produces: `procesarPeriodoReemision(periodo:PeriodoGuardado, deps?:DepsReemision): Promise<{ok:boolean; error?:string}>`; el orquestador llama a `listarPeriodosReemisionPendiente` y procesa cada uno.

- [ ] **Step 1: Escribir tests (incluye P11)**

- Recalcula con config, `vecinos`, `contadores` y factura de suministro vigentes; actualiza snapshot/recibos en sitio; usa versión determinista `_v<reemisiones+1>`; si existe archivo de versión de un intento fallido, lo reutiliza/actualiza; después de transacción borra antiguos best-effort.
- Fallo de validación o Drive deja intactos periodo, recibos y archivos anteriores, guarda `reemision_error` y `reemision_pendiente=false`.
- Con `reenviar_email=false` un recibo `enviado` sigue `enviado`; con `true` y envío activo reencola elegibles y resumen; con envío inactivo no llama a SMTP.
- Si la factura está `facturada=true` en `facturaelectrica`, `reenviar_email=true` con envío activo **se salta la protección** (`emitirPeriodo` con `forzarEnvioN8n=true`) y envía el recibo corregido; con `reenviar_email=false` no envía y conserva el historial. Se prueba que la autorización de reenvío queda en la previsualización/auditoría.
- Métrica `facturacionReemisionesTotal{outcome}` ok/error.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionReemision.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar servicio de reemisión**

Reutilizar cálculo puro y helpers; cualquier error previo a la transacción limpia archivos nuevos y conserva los anteriores. No tocar `facturacion_periodos.estado` anterior hasta completar.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionReemision.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/reemision.ts api/src/lib/facturacion/servicio.ts api/src/__tests__/facturacionReemision.test.ts
git commit -m "feat(api): implementa reemisión manual de facturación"
```

### Task 23: API y UI de reintentos, reemisión y activación de correos

**Files:**
- Modify: `api/src/routes/adminFacturacion.ts`
- Modify: `src/pages/AdminFacturacionPage.tsx`
- Modify: `src/pages/AdminFacturacionPage.test.tsx`
- Modify: `api/src/__tests__/adminFacturacion.test.ts`
- Modify: `api/src/config.ts`/tests si añade helpers de encolado

**Interfaces:**
- Consumes: Task 12/19–22.
- Produces:
  - `PUT /api/admin/facturacion/config` permite ya `envioEmailActivo` (validado, auditado).
  - `POST /api/admin/facturacion/periodos/:id/reintentar-envios` (admin; exige envío activo; audita y encola tarea).
  - `POST /api/admin/facturacion/periodos/:id/reemitir` (admin; `{motivo?, reenviar_email?}`; audita `facturacion.reemitir`; marca pendiente y encola tarea; 409 si estado inválido o ya pendiente; si lock ocupado la respuesta/UI indica que se procesará en la próxima ejecución).
  - UI admin: interruptor de correo editable con aviso visible; botones **Reemitir** (modal motivo + checkbox reenvío desactivado) y **Reintentar envíos fallidos**; muestra reemisión pendiente/error. Si el periodo tiene `enviado_por_n8n=true` y se marca reenviar, el modal avisa antes de confirmar: «Este periodo lo envió n8n; se mandará un recibo corregido». `email_error = 'enviado por n8n'` se pinta como información neutral (no como error/rojo).

- [ ] **Step 1: Actualizar tests de API y UI**

API: permitir `envioEmailActivo` true/false y auditar; retry 409 si envío desactivado, audita/encola; reemitir valida body, estados/pendiente, audita/encola, mensaje lock ocupado; permisos. UI: directiva no ve acciones de escritura; admin guarda toggle; modal reemitir llama endpoint con payload y checkbox; cuando `enviado_por_n8n=true` y se marca reenviar muestra el aviso; `email_error='enviado por n8n'` se muestra como texto informativo sin clase de error; reintentar envíos; estados de reemisión pendiente/error visibles.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/adminFacturacion.test.ts && cd .. && npm test -- src/pages/AdminFacturacionPage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar API y UI**

Encolar tarea con helper seguro que busca `facturacion-aerotermia` en `planificador.tareas()` y llama `planificador.ejecutar`; si no está registrada (scheduler disabled) responder `202` indicando pendiente para ejecución manual. UI con confirmación/modal accesible. En este despliegue el interruptor sigue `false` hasta el corte de la fase 4.

- [ ] **Step 4: Ejecutar tests y build**

Run: `cd api && npm test -- src/__tests__/adminFacturacion.test.ts && npx tsc --noEmit && cd .. && npm test -- src/pages/AdminFacturacionPage.test.tsx && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/adminFacturacion.ts src/pages/AdminFacturacionPage.tsx src/pages/AdminFacturacionPage.test.tsx api/src/__tests__/adminFacturacion.test.ts api/src/config.ts
git commit -m "feat: añade reemisión, reintentos y activación de correos"
```

## Fase 4 · Corte y rollback (PR 4)

### Task 24: Runbook de corte y rollback

**Files:**
- Create: `docs/runbooks/facturacion-aerotermia-corte.md`
- Modify (repo docs): `docs/sistemas/dashboard/facturacion-aerotermia.md` (enlazar runbook y completar corte/rollback)

**Interfaces:** consume scripts de Task 3/11, variables Task 11, configuración de correos Task 23, SQL de `facturaelectrica`/`facturacion_periodos`.

- [ ] **Step 1: Escribir runbook operativo**

Incluir comandos exactos:
- validación en producción (solo lectura): `docker exec dashboard-api node dist/scripts/facturacionValidar.js ...` (valores por flags, sin secretos);
- generación histórica con correos desactivados: `node dist/scripts/facturacionGenerar.js` (toma el lock de la tarea; si está ocupado, esperar);
- **comprobaciones previas al corte (no cortar si alguna devuelve filas):** las tres consultas SQL del §10.3 de la spec:
  1. `facturaelectrica` con `facturada=false` y `startdate >= date_trunc('month', now() - interval '6 months')`;
  2. `facturaelectrica` con `facturada=true` sin periodo en `facturacion_periodos` (limitar al rango generado; ajustar nombres de columnas a la migración 021);
  3. `facturacion_incidencias` abiertas para facturas que `facturaelectrica` marca `facturada=true`.
  Si la 1 devuelve filas, esperar o lanzar `Facturacion Aerotermia` en n8n antes de pausarlo.
- **orden exacto del corte (R2):**
  1. pasar las comprobaciones previas;
  2. pausar el workflow `Facturacion Aerotermia` y su monitor de Uptime Kuma;
  3. ejecutar la **última pasada de `facturacion-aerotermia` con `envio_email_activo=false`** (incorpora lo que n8n ya facturó) y comprobar que las facturas con `facturaelectrica.facturada=true` tienen periodo `emitido` y recibos elegibles en `omitido`;
  4. activar `envio_email_activo` desde `/admin/facturacion`, anotar la hora del corte (`SELECT updated_at FROM facturacion_config`), cambiar `FACTURACION_FUENTE_RECIBOS=nueva` y redesplegar/reiniciar la API;
  5. a partir de aquí, cada factura nueva sale por correo; con la primera factura posterior al corte ejecutar la comprobación:
     ```sql
     SELECT p.id, p.numero_factura_electrica, r.piso
     FROM facturacion_periodos p
     JOIN facturacion_recibos r ON r.periodo_id = p.id
     WHERE p.calculado_en > '<hora de corte>'
       AND r.email_estado = 'omitido'
       AND r.email IS NOT NULL AND r.enviar_email = true;
     ```
     Debe devolver 0 filas; los periodos anteriores al corte están en `omitido` legítimamente porque los envió n8n;
- comprobaciones: `GET /api/facturas` de un piso, descarga de PDF, Home Assistant y que la configuración muestra envío activo y la tarea `facturacion-aerotermia` aparece en `/admin/estado`;
- verificación manual antes del corte: generar un PDF de un periodo histórico real en local (sin commitearlo) y compararlo visualmente con el PDF actual de Drive;
- rollback: volver a `legacy`, reactivar n8n, **antes** marcar `facturaelectrica.facturada = true` para las facturas emitidas por el dashboard con `SELECT` previo por `numero_factura_electrica`/`emitido_en` y `UPDATE` documentado, o reactivar con envío a vecinos desactivado; excepción manual documentada. Si se hubieran enviado correos desde el dashboard, documentar el estado antes de reactivar y no reenviar a los que consten `enviado`;
- si hay incidencias persistentes, recordar que la tarea termina en error a propósito y que la alerta de incidencias/`dashboard_facturacion_incidencias_total` las separa de fallos técnicos.

- [ ] **Step 2: Validar enlaces/ortografía y commit**

Run: `git diff --check`
Expected: sin errores. Commit:

```bash
git add docs/runbooks/facturacion-aerotermia-corte.md
git commit -m "docs: añade runbook de corte y rollback de facturación"
```

  Abrir PR en `EdificioElite/docs` con la actualización correspondiente.

### Task 25: Documentación final, alertas y verificación completa

**Files:**
- Modify (repo docs): `docs/sistemas/dashboard/facturacion-aerotermia.md`, `docs/sistemas/dashboard/observabilidad.md`, `docs/sistemas/dashboard/tareas.md`, `docs/sistemas/dashboard/despliegue.md`, `docs/sistemas/dashboard/roadmap.md`, `.nav.yml`, páginas de n8n afectadas
- Modify: `README.md`, `AGENTS.md` si aplica
- Seguimiento/PR en `EdificioElite/portainer-compose` para alertas (`monitoring/provisioning/alerting`), o nota explícita en la PR si el repo no está accesible

**Interfaces:** consume todo lo anterior.

- [ ] **Step 1: Completar página de dashboard y variables**

Añadir a `facturacion-aerotermia.md` correos (interruptor y estados), reintentos, reemisión manual, activación en el corte, alertas (tarea con error/parada, incidencias persistentes separadas de fallos técnicos, reemisión fallida), variables `FACTURACION_FUENTE_RECIBOS`, `FACTURACION_ADMIN_EMAIL`, `FACTURACION_ADMIN_CC`, y enlazar runbook de corte. Corregir roadmap: R-08 mantiene la regla de no escribir en `facturas`.

- [ ] **Step 2: Verificación final**

Run:
`cd api && npm test && npx tsc --noEmit`
`cd .. && npm test && npm run build`
`npm run e2e:up` / `npm run e2e:test` / `npm run e2e:down` (si Docker disponible)
Expected: todo PASS.

- [ ] **Step 3: PRs**

Abrir PR de dashboard con enlace a PR de docs y seguimiento de alertas; revisar CI, comentarios de Copilot y resolverlos antes de pedir review humana.

- [ ] **Step 4: Commit**

```bash
git add README.md AGENTS.md
git commit -m "docs: completa la documentación de facturación de aerotermia"
```
