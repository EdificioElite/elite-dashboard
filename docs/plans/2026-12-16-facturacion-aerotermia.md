# Facturación de aerotermia (R-08) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sustituir el workflow `Facturacion Aerotermia` de n8n por un motor de facturación en el dashboard con tablas propias, configuración editable, PDF/Excel propios, reemisión manual y envío de correos desactivado por defecto.

**Architecture:** Cálculo puro en `api/src/lib/facturacion/` (sin dependencias de BD/Drive/SMTP) que replica la aritmética de n8n; repositorio PostgreSQL propio con tablas `facturacion_config`, `facturacion_periodos`, `facturacion_recibos` y `facturacion_incidencias`; servicio en proceso orquestado por el planificador y endpoints admin; la API puede leer de las tablas nuevas o de las legacy mediante `FACTURACION_FUENTE_RECIBOS`. La web añade `/admin/facturacion` y una sección en `/admin/estado`.

**Tech Stack:** Node 24, TypeScript CommonJS, Express 5, PostgreSQL/TimescaleDB, `pdfkit`, `exceljs`, `googleapis` Drive, `nodemailer`, React 19 + Tailwind, Vitest, Playwright.

**Spec:** `docs/specs/2026-12-16-facturacion-aerotermia-design.md`

## Global Constraints

- No modificar el esquema ni escribir en tablas de n8n (`contadores`, `facturas`, `facturaelectrica`, `consumos`) salvo la lectura documentada; la única escritura manual posible es el rollback de `facturaelectrica.facturada`.
- Todos los valores de negocio se leen de `facturacion_config`: porcentajes, `kwh_m3_acs`, `importe_m3_acs`, desplazamiento de días, desfase máximo de lectura, intentos de email y `envio_email_activo`. No hay números de negocio hardcodeados en código; los únicos valores son los de semilla de la migración.
- `envio_email_activo` arranca en `false`; con `false` nunca se llama a SMTP.
- Reproducir la aritmética JavaScript de n8n (`toNum`, `round` con `toFixed`, `roundUp` con `Math.ceil`) para paridad al céntimo.
- Zona de negocio `Europe/Madrid`; las lecturas de `contadores.created` son `timestamptz` UTC.
- Las lecturas nunca se tratan como 0: si falta lectura inicial/final, desfase > `max_desfase_lectura_minutos` o contador sin `vecinos.piso`, el periodo queda bloqueado en `facturacion_incidencias`.
- Sin datos personales reales, emails concretos ni secretos en código, tests, fixtures o repo público.
- TypeScript strict, backend CommonJS, frontend ESM con bundler; tests Vitest; migraciones solo en `api/migrations/`; commits en español con conventional commits.
- Cada página/endpoint/evento relevante debe tener log, métrica prom-client y documentación; el dashboard de Grafana se actualiza en `grafana/observabilidad.json`.
- Al terminar, abrir PR en `EdificioElite/docs` con la página nueva de facturación de aerotermia y actualizaciones de índice/roadmap/datos/esquema/API/observabilidad/tareas/despliegue.

## Review Focus

- **Ventana de lecturas y DST:** meses de marzo/octubre y cambios de hora deben seleccionar `00:00 Europe/Madrid` de inicio y fin, y bloquear si la marca real se aleja más de `max_desfase_lectura_minutos`.
- **Aritmética de n8n:** casos de coma flotante con `toFixed`/`Math.ceil`, `importe_fijo` con redondeo normal, doble `roundUp` de la parte variable y `importe_kwh` redondeado dos veces; los tests deben fijar valores esperados, no solo fórmulas.
- **Índices y unicidad:** contadores sin vecino, con una sola lectura o con dos `device_identification` en el mismo piso no deben romper `UNIQUE (periodo_id, piso)` ni producir recibos fantasma.
- **Atomicidad de emisión/reemisión:** un fallo de Drive a mitad no debe dejar recibos apuntando a PDFs nuevos parciales ni borrar los anteriores; reintentos no deben duplicar PDFs ni correos.
- **Contrato API y correos:** `GET /api/facturas` debe mantener exactamente los campos que usa Home Assistant tanto en modo `legacy` como `nueva`; ningún envío debe salir con `envio_email_activo=false`, ni repetirse a quien ya conste `enviado`.

---

## Fase 1 · Cálculo puro, configuración y validación

### Task 1: Tipos y motor de cálculo puro

**Files:**
- Create: `api/src/lib/facturacion/tipos.ts`
- Create: `api/src/lib/facturacion/calculo.ts`
- Test: `api/src/__tests__/facturacionCalculo.test.ts`

**Interfaces:**
- Consumes: nada (módulo puro).
- Produces:
  - `ParametrosFacturacion { lineaSuministroId:number; porcentajeFijo:number; porcentajeVariable:number; kwhM3Acs:number; importeM3Acs:number; desplazamientoDiasPeriodo:number; maxDesfaseLecturaMinutos:number; maxIntentosEmail:number; envioEmailActivo:boolean }`
  - `FacturaSuministroFacturable { id:string; numeroFactura:string; importe:number; periodoInicio:string; periodoFin:string }`
  - `VecinoFacturacion { piso:string; nombre:string|null; email:string|null; enviarEmail:boolean; coeficiente:string|number|null }`
  - `LecturaDispositivo { deviceIdentification:string; devicePositionIni:string|null; devicePositionFin:string|null; lecturaInicio:Date|null; lecturaFin:Date|null; energyWhCalorInicial:number|null; energyWhCalorFinal:number|null; energyWhFrioInicial:number|null; energyWhFrioFinal:number|null; volumeM3AcsInicial:number|null; volumeM3AcsFinal:number|null }`
  - `ReciboCalculado`, `PeriodoCalculado`, `CodigoIncidencia = 'lecturas_incompletas'|'lecturas_desfasadas'|'contador_sin_vecino'`, `ResultadoCalculo = { ok:true; periodo:PeriodoCalculado } | { ok:false; incidencia:{ codigo:CodigoIncidencia; detalle:string } }`.
  - `derivarFechasPeriodo(periodoInicio:string, periodoFin:string, desplazamientoDias:number): { fechaInicio:string; fechaFin:string }`
  - `ventanaLecturasMadrid(fechaInicio:string, fechaFin:string): { inicio:Date; fin:Date }`
  - `calcularPeriodo(factura:FacturaSuministroFacturable, config:ParametrosFacturacion, lecturas:LecturaDispositivo[], vecinos:VecinoFacturacion[]): ResultadoCalculo`

- [ ] **Step 1: Escribir tests fallidos de fechas y aritmética**

Cubrir en `facturacionCalculo.test.ts`:
- `derivarFechasPeriodo('2026-10-31','2026-11-30',1)` → `{fechaInicio:'2026-11-01',fechaFin:'2026-12-01'}`.
- `ventanaLecturasMadrid('2026-11-01','2026-12-01')` en invierno (`2026-10-31T23:00Z` / `2026-11-30T23:00Z`) y en verano (`2026-06-01` → `2026-05-31T22:00Z`).
- `roundN(1.001,2) === 1`, `roundUp(1.001,2) === 1.01`, caso de resto `0.1 + 0.2` con `Math.ceil` y `toFixed`.
- Un periodo de ejemplo con configuración `0.3/0.7/46.5/2`, un piso con lecturas completas y consumos conocidos: assert exacto de `kwhCalor`, `kwhFrio`, `m3Acs`, `kwhAcs`, `importeFijo` (redondeo normal), `importeVariableCalor/Frio/Acs`, `importeAcs`, `importeTotal` usando los valores calculados con el código de `CalculosVecinos` de n8n.
- Totales del periodo: `importeKwh` sale de totales sin redondear y luego `roundUp(Number(raw.toFixed(6)),6)`; los totales de presentación no se usan para recalcular.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionCalculo.test.ts`
Expected: FAIL porque el módulo no existe.

- [ ] **Step 3: Implementar `tipos.ts` y `calculo.ts`**

Implementar `toNum/roundN/roundUp` como en el workflow; agrupar lecturas por `device_position`→`vecinos.piso`; sumar deltas de varios dispositivos del mismo piso; devolver incidencia para contador sin vecino, faltantes o desfase. No redondear los totales internos antes de calcular `importe_kwh`; guardar en el resultado los valores de presentación y los importes calculados.

- [ ] **Step 4: Añadir tests de casos límite**

Casos: dos dispositivos en el mismo piso suman; lectura inicial o final ausente devuelve `lecturas_incompletas`; desfase > `maxDesfaseLecturaMinutos` devuelve `lecturas_desfasadas`; `device_position` sin `vecinos.piso` devuelve `contador_sin_vecino`; `kwh_total_viviendas=0` deja `importeKwh=0` sin NaN; 28/30/31 días y cambio de hora.

Run: `cd api && npm test -- src/__tests__/facturacionCalculo.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/tipos.ts api/src/lib/facturacion/calculo.ts api/src/__tests__/facturacionCalculo.test.ts
git commit -m "feat(api): añade cálculo puro de facturación de aerotermia"
```

### Task 2: Migración 021 y validación de configuración

**Files:**
- Create: `api/migrations/021_facturacion_aerotermia.sql`
- Create: `api/src/lib/facturacion/configuracion.ts`
- Test: `api/src/__tests__/facturacionConfiguracion.test.ts`

**Interfaces:**
- Consumes: `ParametrosFacturacion` de Task 1.
- Produces: `validarParametrosFacturacion(entrada: unknown): { ok:true; valores:ParametrosFacturacion } | { ok:false; error:string }`.

- [ ] **Step 1: Escribir test de validación**

Casos: entrada válida devuelve valores normalizados a números y boolean; porcentajes fuera de 0..1, suma distinta de 1 (tolerancia 0.0001), `kwhM3Acs<=0`, `importeM3Acs<0`, desplazamiento fuera de 0..31, desfase fuera de 1..10080, intentos fuera de 1..10, `lineaSuministroId` no entero positivo y campos faltantes devuelven `{ok:false,error}`.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionConfiguracion.test.ts`
Expected: FAIL.

- [ ] **Step 3: Crear la migración SQL**

Incluir:
- `facturacion_config` (fila única, columnas del §8.1, checks y validaciones de porcentajes/desplazamiento/desfase/intentos; `linea_suministro_id` FK; `envio_email_activo DEFAULT false`; `updated_at`, `updated_by`).
- `facturacion_periodos`, `facturacion_recibos` y `facturacion_incidencias` con columnas, FKs, checks e índices del §8.2–§8.4 (incluidas columnas `reemision_*`, `admin_email_*`, `email_intentos`).
- Semilla de `facturacion_config`: `0.3000, 0.7000, 46.500, 2.00, 1, 720, 3, false` y `linea_suministro_id` localizada por `tipo='electricidad' AND referencia='898418392'`; fallar con `RAISE EXCEPTION` si no hay exactamente una fila.
- Permisos `dashboard_api`/`dashboard_api_dev` con `ALL`/SELECT/INSERT/UPDATE/DELETE sobre las cuatro tablas según §8; owners según patrón de migraciones 019/020.

- [ ] **Step 4: Implementar validación y ejecutar tests/verificación**

Implementar `configuracion.ts` con errores claros en español. Añadir comprobación estática en el test de que la migración contiene las cuatro tablas y la semilla (lectura del `.sql`), sin ejecutar SQL en unitarios.

Run: `cd api && npm test -- src/__tests__/facturacionConfiguracion.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/migrations/021_facturacion_aerotermia.sql api/src/lib/facturacion/configuracion.ts api/src/__tests__/facturacionConfiguracion.test.ts
git commit -m "feat(api): crea tablas y configuración de facturación de aerotermia"
```

### Task 3: Repositorio de lectura y transacciones de facturación

**Files:**
- Create: `api/src/lib/facturacion/repositorio.ts`
- Test: `api/src/__tests__/facturacionRepositorio.test.ts`

**Interfaces:**
- Consumes: tipos de Task 1 y `query`/`pool` de `api/src/db.ts`.
- Produces:
  - `cargarConfiguracionFacturacion(): Promise<ParametrosFacturacion>`
  - `guardarConfiguracionFacturacion(valores: ParametrosFacturacion, usuarioId: number): Promise<ParametrosFacturacion>`
  - `listarFacturasFacturables(lineaSuministroId: number): Promise<FacturaSuministroFacturable[]>`
  - `cargarVecinosFacturacion(): Promise<VecinoFacturacion[]>`
  - `cargarLecturasDispositivos(inicio: Date, fin: Date): Promise<LecturaDispositivo[]>`
  - `obtenerPeriodoPorFactura(facturaSuministroId: string): Promise<PeriodoGuardado | null>`
  - `guardarPeriodoCalculado(periodo: PeriodoCalculado): Promise<string>`
  - `guardarIncidencia(facturaSuministroId: string, codigo: CodigoIncidencia, detalle: string): Promise<void>`
  - `eliminarIncidencia(facturaSuministroId: string): Promise<void>`
  - `listarIncidenciasFacturacion(): Promise<IncidenciaFacturacion[]>`
  - `listarEstadoFacturacion(): Promise<ResumenFacturacionAdmin[]>`
  - `obtenerDetalleFacturacion(id: string): Promise<DetalleFacturacionAdmin | null>`
  - `obtenerResumenFacturacion(): Promise<ResumenFacturacionEstado>`
  - `listarPeriodosPendientesEmision(): Promise<PeriodoGuardado[]>`
  - `cargarRecibosPeriodo(periodoId: string): Promise<ReciboGuardado[]>`
  - `guardarDrivePeriodo(periodoId: string, driveFolderId: string, driveExcelFileId: string): Promise<void>`
  - `guardarPdfRecibo(reciboId: string, driveFileId: string, nombreArchivo: string): Promise<void>`
  - `marcarPeriodoEmitido(periodoId: string): Promise<void>`
  - `marcarPeriodoErrorEmision(periodoId: string, error: string): Promise<void>`
  - `actualizarEmailRecibo(reciboId: string, estado:string, intentos:number, error:string|null): Promise<void>`
  - `actualizarEmailAdminPeriodo(periodoId: string, estado:string, intentos:number, error:string|null): Promise<void>`
  - `listarPeriodosConCorreosPendientes(maxIntentos:number): Promise<PeriodoGuardado[]>`
  - `reintentarEnviosPeriodo(periodoId: string): Promise<'ok'|'no_encontrado'|'sin_correos'>`
  - `solicitarReemisionPeriodo(periodoId: string, motivo:string|null, reenviarEmail:boolean): Promise<'ok'|'no_encontrado'|'estado_invalido'|'pendiente'>`
  - `listarPeriodosReemisionPendiente(): Promise<PeriodoGuardado[]>`
  - `marcarReemisionError(periodoId:string, error:string): Promise<void>`
  - `guardarReemisionPeriodo(periodoId:string, periodo:PeriodoCalculado, recibos:ReciboReemitido[]): Promise<void>`
  - Tipos `PeriodoGuardado`, `ReciboGuardado`, `ReciboReemitido`, `IncidenciaFacturacion`, `ResumenFacturacionAdmin`, `DetalleFacturacionAdmin`, `ResumenFacturacionEstado` exportados en `repositorio.ts` o `tipos.ts`.

- [ ] **Step 1: Escribir tests del repositorio con `query`/`pool` mockeados**

Verificar SQL y parámetros de: filtro de facturas por `tipo='electricidad'`, `linea_id`, `clase_factura='consumo'`, `estado='procesada'`, importe/periodos/numero no nulos; consulta de lecturas `DISTINCT ON` con primeras/últimas y posición; `guardarPeriodoCalculado` abre transacción, inserta periodo y recibos, borra incidencia y hace rollback en error; lectura de configuración y actualización; `solicitarReemisionPeriodo` solo permite `emitido`/`error` y no pendiente; resumen/estado/detalle; reintento de correos.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionRepositorio.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `repositorio.ts`**

Seguir patrón de `api/src/lib/facturas/repositorio.ts` (snake_case en SQL, camelCase en TS). Para consultas de lecturas usar CTEs `ini`/`fin` con `LEFT JOIN`/`FULL OUTER JOIN` para detectar lados ausentes, `ORDER BY` por `created` y columnas raw `energy_wh_*`, `volume_m3_inst_value_0_1_0`; no sustituir nulos por 0. `guardarPeriodoCalculado` debe usar transacción y `ON CONFLICT (factura_suministro_id)` no sobrescribir un periodo existente. En `guardarReemisionPeriodo`, actualizar periodo/recibos y drive IDs en una transacción.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionRepositorio.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/repositorio.ts api/src/__tests__/facturacionRepositorio.test.ts
git commit -m "feat(api): añade repositorio de facturación de aerotermia"
```

### Task 4: Validador histórico y scripts de operación

**Files:**
- Create: `api/src/lib/facturacion/validacion.ts`
- Create: `api/src/scripts/facturacionValidar.ts`
- Modify: `api/package.json`
- Test: `api/src/__tests__/facturacionValidacion.test.ts`

**Interfaces:**
- Consumes: `calcularPeriodo`, repositorio de Task 3.
- Produces:
  - `validarHistoricoFacturacion(deps?: DepsValidacion): Promise<InformeValidacion>` con resumen `{ totalFacturas, ok, bloqueantes, esperadas, diferencias }` y cada diferencia clasificada (`esperada_por_vecino`, `bloqueante`).
  - Script `facturacion:validar` (solo lectura). El script `facturacion:generar` se añade en Task 11 cuando exista el servicio.

- [ ] **Step 1: Escribir tests de `validarHistoricoFacturacion`**

Con dependencias inyectadas (`listarFacturasFacturables`, `cargarVecinosFacturacion`, `cargarLecturasDispositivos`, `obtenerFacturasHistoricas`, `obtenerFacturaelectrica`, `cargarConfiguracionFacturacion`): comprobar que:
- factura cubierta y resultado igual → ok;
- falta una factura de `facturas_suministro` respecto a `facturas`/`facturaelectrica` → bloqueante;
- `numero_factura` normalizado coincide con `facturaelectrica.id`; si no → bloqueante;
- diferencia de importe explicada porque `facturas.coeficiente_vivienda` difiere del `vecinos` actual → `esperada_por_vecino` (no bloqueante);
- diferencia de importe con mismo coeficiente o de fechas/lecturas → bloqueante;
- se reportan diferencias de `facturas_suministro.consumo` vs `facturaelectrica.kwh_electricos`.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionValidacion.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar validación y scripts**

`validacion.ts` recalcula todos los periodos elegibles sin escribir en BD/Drive; las consultas históricas leen `facturas` y `facturaelectrica` solo con `SELECT`. El script imprime resumen legible y sale con código 1 si hay bloqueantes.

- [ ] **Step 4: Ejecutar tests/tipos**

Run: `cd api && npm test -- src/__tests__/facturacionValidacion.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/validacion.ts api/src/scripts/facturacionValidar.ts api/package.json api/src/__tests__/facturacionValidacion.test.ts
git commit -m "feat(api): añade validación histórica de facturación"
```

## Fase 2 · Ficheros, emisión y tarea

### Task 5: Plantilla PDF del recibo

**Files:**
- Modify: `api/package.json` (añadir `pdfkit` y `@types/pdfkit`)
- Create: `api/src/lib/facturacion/plantillaRecibo.ts`
- Create: `api/src/lib/facturacion/pdf.ts`
- Test: `api/src/__tests__/facturacionPdf.test.ts`

**Interfaces:**
- Consumes: `PeriodoCalculado`, `ReciboCalculado` de Task 1.
- Produces: `generarPdfRecibo(periodo: PeriodoCalculado, recibo: ReciboCalculado): Promise<Buffer>`; `plantillaRecibo.ts` contiene textos/etiquetas/estructura del recibo (sin datos personales reales).

- [ ] **Step 1: Instalar dependencias y escribir tests de PDF**

Run: `cd api && npm install pdfkit && npm install -D @types/pdfkit`
Test: generar PDF con fixture sintético y comprobar: buffer empieza por `%PDF`; texto extraído/contenido contiene cabecera de recibo, `id_factura`, piso, nombre, fechas, coeficiente, contador, conceptos `Término Fijo`, `Calefacción`, `Refrigeración`, `ACS`, `Agua Caliente (ACS)`, total con importe formateado y bloque de lecturas/explicación. Verificar que los valores coinciden con el `ReciboCalculado` y que no aparece el texto literal de marcadores (`_nombre_`, `_importe_..._`). Usar datos de prueba anonimizados.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionPdf.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar plantilla y generador**

Dibujar con `pdfkit` (Helvetica/Times con soporte de acentos/euro y salto de página si hace falta) las secciones del recibo actual: cabecera, datos del titular/piso, tabla de conceptos, total, lecturas inicial/final, importe eléctrico general y explicación; formatear importes con coma decimal y `€`; el contenido debe cubrir los 35 campos que usaba la plantilla de Google Docs (incluidos `kwh_m3_calentar_acs`, `importe_m3_acs`, importes variables, fechas de lectura, `id_factura_electrica`).

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionPdf.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/package.json api/package-lock.json api/src/lib/facturacion/plantillaRecibo.ts api/src/lib/facturacion/pdf.ts api/src/__tests__/facturacionPdf.test.ts
git commit -m "feat(api): genera PDF de recibo de aerotermia"
```

### Task 6: Excel resumen por periodo

**Files:**
- Modify: `api/package.json` (añadir `exceljs`)
- Create: `api/src/lib/facturacion/excel.ts`
- Test: `api/src/__tests__/facturacionExcel.test.ts`

**Interfaces:**
- Consumes: `PeriodoCalculado`, `ReciboCalculado`.
- Produces: `generarExcelResumen(periodo: PeriodoCalculado): Promise<Buffer>`.

- [ ] **Step 1: Instalar dependencia y escribir test**

Run: `cd api && npm install exceljs`
Test: cargar buffer con `ExcelJS.Workbook`; comprobar hoja `Resumen`; primera columna de cabecera `piso`, segunda total a cobrar (`importe_total` o etiqueta acordada `Total a cobrar`) y que las filas tienen el piso y total exactos, además de consumos/importes del periodo. Comprobar que las dos primeras columnas siguen siendo piso y total aunque se añadan columnas al final.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionExcel.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `generarExcelResumen`**

Usar `ExcelJS`, hoja `Resumen`, cabeceras en orden: `piso`, `Total a cobrar`, y después `nombre`, `email`, `coeficiente_vivienda`, `porcentaje_coeficiente_vivienda`, `kwh_calor`, `kwh_frio`, `m3_acs`, `kwh_acs`, `importe_fijo`, `importe_variable_calor`, `importe_variable_frio`, `importe_variable_acs`, `importe_acs`, `importe_total`, `drive_file_id` (las columnas posteriores pueden evolucionar). Formatear importes a 2 decimales y devolver `Buffer`.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionExcel.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/package.json api/package-lock.json api/src/lib/facturacion/excel.ts api/src/__tests__/facturacionExcel.test.ts
git commit -m "feat(api): genera Excel resumen de facturación"
```

### Task 7: Utilidades de Drive para facturación

**Files:**
- Modify: `api/src/lib/googleDrive.ts`
- Create: `api/src/lib/facturacion/drive.ts`
- Test: `api/src/__tests__/facturacionDrive.test.ts` (extender `googleDrive.test.ts` si se prefiere)

**Interfaces:**
- Consumes: `getAuth`/Drive de `googleDrive.ts`.
- Produces:
  - `subirArchivoDrive(buffer: Buffer, nombre: string, carpetaId: string, mimeType: string): Promise<string>`
  - `buscarArchivoEnCarpeta(nombre: string, carpetaId: string): Promise<string | null>`
  - `eliminarArchivoDrive(fileId: string): Promise<void>` (reutiliza `deleteFile`)
  - En `facturacion/drive.ts`: `subirPdfRecibo(buffer, nombre, carpetaId)`, `subirExcelResumen(buffer, nombre, carpetaId)`, `carpetaFacturacionPeriodo(numeroFactura: string, carpetaPadreId?: string)` usando `ensureFolderPath(['Facturacion aerotermia', numeroFactura])`.

- [ ] **Step 1: Escribir tests con googleapis mockeado**

Extender `googleDrive.test.ts`/crear test: `subirArchivoDrive` crea archivo con `parents`, `mimeType` y nombre; `buscarArchivoEnCarpeta` escapa comillas y devuelve id/null; `ensureFolderPath` resuelve carpeta del periodo; `eliminarArchivoDrive` llama a delete; errores de Drive se propagan.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionDrive.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar utilidades**

Reutilizar `getDrive`/`escapeDriveQueryValue` (exportarlo si hace falta); `uploadPDFToFolder` puede delegar en `subirArchivoDrive` sin romper tests existentes. `buscarArchivoEnCarpeta` debe devolver `files[0]?.id ?? null`; `ensureFolderPath` cachea tramos (cuidado: en tests limpiar caché si se añade helper `limpiarCacheCarpetas` o no exponer; no romper `googleDrive.test` existente).

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/googleDrive.test.ts src/__tests__/facturacionDrive.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/googleDrive.ts api/src/lib/facturacion/drive.ts api/src/__tests__/facturacionDrive.test.ts
git commit -m "feat(api): añade utilidades de Drive para facturación"
```

### Task 8: Correos con adjuntos y plantillas de facturación

**Files:**
- Modify: `api/src/lib/email.ts`
- Create: `api/src/lib/facturacion/correos.ts`
- Test: `api/src/__tests__/facturacionCorreos.test.ts`

**Interfaces:**
- Consumes: `config.smtpUser`, `config.smtpPass`, `config.adminEmail`, `config.mockEmail`; `nodemailer` transporter existente.
- Produces:
  - `enviarCorreoConAdjuntos(mensaje: { to:string; subject:string; text:string; html:string; attachments:{filename:string; content:Buffer; contentType:string}[]; cc?:string; replyTo?:string }): Promise<void>` en `email.ts` (si `config.mockEmail`, empujar a `sentEmails` o no llamar a SMTP; extender `SentEmail` con adjuntos/email metadata opcional sin romper tests existentes).
  - En `correos.ts`: `enviarReciboVecino(recibo: ReciboCalculado, pdf: Buffer, periodo: PeriodoCalculado): Promise<void>` y `enviarResumenAdmin(periodo: PeriodoCalculado, excel: Buffer): Promise<void>`, con asuntos/cuerpos equivalentes al export de n8n, `cc`/replyTo desde `config.facturacionAdminCc`/`facturacionAdminEmail` (fallbacks documentados), y sin direcciones hardcodeadas.

- [ ] **Step 1: Escribir tests**

Verificar: con `mockEmail=true` no se llama a `sendMail` y se registra en `sentEmails`; con adjuntos se llama a `transporter.sendMail` con `attachments` correctos; `enviarReciboVecino` usa subject `Recibo Aerotermia <id> del piso <piso>` y adjunta PDF; `enviarResumenAdmin` usa asunto `Recibos Aerotermia - <id>` y adjunta Excel; `cc`/replyTo salen de config; sin `email`/`enviar_email=false` no se envía recibo (la función devuelve sin enviar).

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionCorreos.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `email.ts` y `correos.ts`**

Exportar `transporter` o añadir la función sin romper `sendInviteEmail`/`sendResetEmail`; actualizar `src/api/client.ts`? No, esto es API. En `correos.ts` importar plantillas de textos desde `plantillaCorreo.ts` o constantes locales; no incluir datos personales reales.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionCorreos.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/email.ts api/src/lib/facturacion/correos.ts api/src/__tests__/facturacionCorreos.test.ts
git commit -m "feat(api): añade correos de facturación con adjuntos"
```

### Task 9: Métricas y servicio de emisión de un periodo

**Files:**
- Modify: `api/src/lib/metrics.ts`
- Create: `api/src/lib/facturacion/emision.ts`
- Test: `api/src/__tests__/facturacionEmision.test.ts`

**Interfaces:**
- Consumes: repositorio Task 3, `generarPdfRecibo`, `generarExcelResumen`, utilidades Drive Task 7, `correos.ts` Task 8, `config.envioEmailActivo` (desde parámetros).
- Produces:
  - Métricas: `facturacionPeriodosTotal{outcome}`, `facturacionIncidenciasTotal{codigo}`, `facturacionRecibosTotal{outcome}`, `facturacionReemisionesTotal{outcome}`, `facturacionConfigTotal{action}`.
  - `emitirPeriodo(periodoId: string, deps?: DepsEmision): Promise<{ ok:boolean; error?:string }>`: carga periodo/recibos, crea/reutiliza carpeta Drive `Facturacion aerotermia/<numero_factura>`, genera Excel y sube si falta, genera/sube PDFs de recibos si falta (reutiliza `drive_file_id`), actualiza `drive_file_id`, guarda folder/excel, marca `emitido` o `error` (sin tocar importes). Si el periodo ya está `emitido`, solo procesa correos si `envio_email_activo` y hay `pendiente`/`error` por debajo de `maxIntentosEmail`.

- [ ] **Step 1: Escribir tests de emisión**

Inyectar repositorio/Drive/PDF/Excel/correos mockeados. Verificar:
- periodo `calculado` sin PDFs genera Excel+PDFs, sube con nombres deterministas y marca `emitido`;
- reintento con PDFs ya subidos no vuelve a subirlos (usa `drive_file_id` existente);
- fallo de Drive en un recibo deja periodo `error`, no marca `emitido`, no envía correos;
- con `envioEmailActivo=false` no se llama a correos y los recibos elegibles quedan `omitido` (no `pendiente`);
- con `envioEmailActivo=true` envía recibo a elegibles, resumen admin, actualiza estados `enviado`/`error` y no reenvía `enviado`/`omitido`; respeta `email_intentos < maxIntentosEmail`.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionEmision.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar métricas y `emitirPeriodo`**

Añadir counters a `metrics.ts` con prefijo `dashboard_` y labels bajos; `outcome` valores acotados. Implementar `emision.ts` con `DepsEmision` inyectables (`repositorio`, `drive`, `pdf`, `excel`, `correos`, `logger`) para tests; usar `Promise` secuencial o concurrencia limitada (máx. 4 subidas) sin bloquear el lock de la tarea.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionEmision.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/metrics.ts api/src/lib/facturacion/emision.ts api/src/__tests__/facturacionEmision.test.ts
git commit -m "feat(api): emite recibos de facturación y añade sus métricas"
```

### Task 10: Servicio de reemisión manual y reintento de correos

**Files:**
- Create: `api/src/lib/facturacion/reemision.ts`
- Test: `api/src/__tests__/facturacionReemision.test.ts`

**Interfaces:**
- Consumes: repositorio Task 3, `calcularPeriodo`, `emitirPeriodo`, métricas Task 9.
- Produces:
  - `procesarReemisionesPendientes(deps?: DepsReemision): Promise<{ ok:number; errores:number }>`
  - `procesarPeriodoReemision(periodo: PeriodoGuardado, deps?: DepsReemision): Promise<{ ok:boolean; error?:string }>`

- [ ] **Step 1: Escribir tests**

Casos:
- periodo con `reemision_pendiente=true`: recalcula con configuración/vecinos/lecturas actuales, sube PDFs/Excel nuevos con sufijo `_v2` (sin pisar archivos antiguos), actualiza periodo y recibos, borra archivos antiguos best-effort, guarda `reemitido_at`/incrementa `reemisiones` y limpia error;
- si la validación falla (lectura incompleta) o Drive falla, deja intactos periodo/recibos/archivos anteriores y guarda `reemision_error`;
- con `reenviar_email=false` no toca estados de correo; con `true` y envío activo reencola elegibles y resumen; con envío inactivo no llama a SMTP;
- métrica `facturacionReemisionesTotal{outcome}` ok/error.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionReemision.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar servicio de reemisión**

Reutilizar cálculo puro; para subida usar nombres `<base>_v<n>`; primero generar/subir todo a archivos nuevos; después transacción de actualización; después borrar antiguos; cualquier error previo a transacción limpia lo subido y llama a `marcarReemisionError`.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionReemision.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/reemision.ts api/src/__tests__/facturacionReemision.test.ts
git commit -m "feat(api): implementa reemisión manual y reintento de envíos"
```

### Task 11: Orquestador de la tarea y planificador

**Files:**
- Create: `api/src/lib/facturacion/servicio.ts`
- Create: `api/src/scripts/facturacionGenerar.ts`
- Modify: `api/src/lib/tareas.ts`
- Modify: `api/package.json` (script `facturacion:generar`)
- Modify: `api/src/config.ts`/`api/src/index.ts` (valores `FACTURACION_FUENTE_RECIBOS`, `FACTURACION_ADMIN_EMAIL`, `FACTURACION_ADMIN_CC`)
- Test: `api/src/__tests__/facturacionServicio.test.ts`
- Modify tests: `api/src/__tests__/tareas.test.ts`, `api/src/__tests__/config.test.ts`, `api/src/__tests__/schedulerCaptura.test.ts` si aplica

**Interfaces:**
- Consumes: Task 1–10.
- Produces:
  - `procesarFacturacionAerotermia(deps?: DepsServicioFacturacion): Promise<ResumenFacturacion>`: carga config; lista facturas facturables; para cada factura sin periodo calcula (config vigente) y guarda periodo/recibo o incidencia; procesa periodos pendientes de emisión; si envío activo procesa pagos/correos pendientes; procesa reemisiones pendientes; devuelve contadores y lanza error al final si quedó alguna incidencia o error de emisión/reemisión.
  - En `tareas.ts`: registrar tarea `{ nombre:'facturacion-aerotermia', expresion:'0 8 * * *', handler: () => procesarFacturacionAerotermia() }` cuando `schedulerEnabled` (independiente de credenciales Datadis/IMAP); exportar `registrarTareas` actualizado sin romper firmas existentes.
  - En `api/src/config.ts`: `facturacionFuenteRecibos: 'legacy'|'nueva'` desde `FACTURACION_FUENTE_RECIBOS` (default `legacy`), `facturacionAdminEmail`, `facturacionAdminCc`; `api/src/index.ts` pasa nuevos campos si son necesarios.

- [ ] **Step 1: Escribir tests del orquestador**

Mocks de repositorio/calculo/emision/reemision. Verificar orden y estados: factura nueva válida crea periodo+recibos y elimina incidencia; factura bloqueada guarda incidencia y no crea periodo; factura ya con periodo no se recalcula; al final lanza error si hay incidencias/errores; con `envioEmailActivo=false` no procesa correos; con `true` procesa periodos con correos pendientes; procesa reemisiones pendientes una vez. Test de `registrarTareas` verifica que la tarea aparece con `SCHEDULER_ENABLED=true` aunque no haya Datadis/IMAP.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionServicio.test.ts src/__tests__/tareas.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar servicio y registro**

El orquestador debe ser idempotente: consultar `listarEstadoFacturacion`/repositorio antes de crear; los errores por factura no abortan el resto; terminar en error solo tras procesar todo. `tareas.ts` mantiene guardas de Datadis/IMAP y añade la nueva tarea sin cambios incompatibles. El script `facturacionGenerar.ts` llama a `procesarFacturacionAerotermia()`, imprime el resumen, cierra `pool` y sale con 0/1.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/facturacionServicio.test.ts src/__tests__/tareas.test.ts src/__tests__/config.test.ts src/__tests__/schedulerCaptura.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/servicio.ts api/src/scripts/facturacionGenerar.ts api/src/lib/tareas.ts api/src/config.ts api/src/index.ts api/package.json api/src/__tests__/facturacionServicio.test.ts api/src/__tests__/tareas.test.ts api/src/__tests__/config.test.ts
git commit -m "feat(api): registra la tarea de facturación de aerotermia"
```

## Fase 3 · API de administración y lectura

### Task 12: Rutas de administración de facturación

**Files:**
- Create: `api/src/routes/adminFacturacion.ts`
- Modify: `api/src/app.ts`
- Modify: `api/src/lib/auditoria.ts` (añadir `'facturacion'` a `AuditEntityType` si hace falta)
- Test: `api/src/__tests__/adminFacturacion.test.ts`

**Interfaces:**
- Consumes: `validarParametrosFacturacion`, repositorio Task 3, `planificador` singleton y tarea `facturacion-aerotermia` para encolar trabajos.
- Produces endpoints:
  - `GET /api/admin/facturacion/config` (directiva/admin)
  - `PUT /api/admin/facturacion/config` (admin; valida línea existente `tipo='electricidad'`, guarda, audita `facturacion.config`, métrica `facturacionConfigTotal`)
  - `GET /api/admin/facturacion/periodos?estado=&limite=` (directiva/admin)
  - `GET /api/admin/facturacion/periodos/:id` (directiva/admin)
  - `GET /api/admin/facturacion/resumen` (directiva/admin)
  - `POST /api/admin/facturacion/periodos/:id/reintentar-envios` (admin; exige envío activo, audita `facturacion.reintentar_envios`, encola tarea si hay cambios)
  - `POST /api/admin/facturacion/periodos/:id/reemitir` (admin; body `motivo?:string`, `reenviar_email?:boolean`; audita `facturacion.reemitir`, marca pendiente y encola tarea; 409 si ya pendiente/estado inválido)

- [ ] **Step 1: Escribir tests de rutas con supertest**

Mockear `db`/repositorio/auditoría/planificador como en `adminReglasCorreo.test.ts`. Cubrir: 401 sin token, 403 para directiva en escritura y para usuario; GET config/resumen/periodos permitido a directiva; PUT valida y guarda + audita + métrica; 400 para parámetros inválidos/línea inexistente; GET periodos acepta filtros y limita; detalle 404 si no existe; reintentar-envios 409 si envío desactivado, audita y encola; reemitir valida body, 409 estado/pendiente, audita y encola; id no UUID → 404.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/adminFacturacion.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar rutas y montar en `app.ts`**

Seguir el patrón de `routes/adminReglasCorreo.ts` y `routes/estado.ts`: `authMiddleware`, `requireRole('directiva','admin')`/`requireAdmin`, `rateLimit` para POST; logs con `logger.error({err,...})`; respuestas 400/404/409 claras; para encolar usar helper seguro que busca la tarea en `planificador.tareas()` y llama `planificador.ejecutar` sin romper si no está registrada; no devolver datos personales innecesarios en logs.

- [ ] **Step 4: Ejecutar tests y tipos**

Run: `cd api && npm test -- src/__tests__/adminFacturacion.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/adminFacturacion.ts api/src/app.ts api/src/lib/auditoria.ts api/src/__tests__/adminFacturacion.test.ts
git commit -m "feat(api): añade endpoints de administración de facturación"
```

### Task 13: Lectura de recibos desde las tablas nuevas (`FACTURACION_FUENTE_RECIBOS`)

**Files:**
- Create: `api/src/lib/facturacion/lectura.ts`
- Modify: `api/src/routes/facturas.ts`
- Modify: `api/src/routes/adminAerotermia.ts`
- Modify: `api/src/routes/admin.ts`
- Modify: `api/src/config.ts` (ya en Task 11; completar validación del valor `legacy|nueva`)
- Test: `api/src/__tests__/facturacionLectura.test.ts`, actualizar `routes.test.ts`, `adminAerotermia.test.ts`

**Interfaces:**
- Consumes: `config.facturacionFuenteRecibos`, repositorio/tablas nuevas, `getPDFStream`.
- Produces:
  - `listarFacturasPisoNueva(piso: string): Promise<FacturaApi[]>`
  - `obtenerFacturaDescargaNueva(idFactura:string, piso?:string|null, esAdmin?:boolean): Promise<{piso:string; driveFileId:string|null}|null>`
  - `listarFacturasAdminNueva(): Promise<FacturaAdmin[]>`
  - `obtenerDetalleFacturasAdminNueva(idFactura:string): Promise<FacturaDetalleAdmin[]>`
  - `obtenerCopNueva(): Promise<CopFila[]>`
  - `listarFacturasVecinoAdminNueva(piso:string): Promise<FacturaAdmin[]>`
- Las respuestas mantienen exactamente los alias y tipos de la API actual (`id_factura`, `periodo`, `fecha_factura_inicio/fin`, `importe_total`, `importe_fijo`, consumos, importes variables, `tiene_pdf`, etc.). En `nueva`, `id_factura` es `facturacion_recibos.id_factura`, `piso` de recibo, `fecha_factura_inicio/fin` de `facturacion_periodos.fecha_inicio/fecha_fin` (fechas derivadas) y `drive_file_id` del recibo; el COP usa `facturacion_recibos`/`periodos` y `facturas_suministro.consumo`.

- [ ] **Step 1: Escribir tests de contrato en ambos modos**

Con mocks de `query` y mutando `config.facturacionFuenteRecibos`:
- modo `legacy` mantiene las consultas actuales (tests existentes en verde);
- modo `nueva`: `GET /api/facturas` consulta tablas nuevas y devuelve mismos campos; usuario solo ve su piso y admin/directiva pueden usar `?piso=`;
- descarga en nueva por `id_factura` busca recibo y piso, 404 si no pertenece o no tiene PDF; al descargar cuenta métrica;
- `GET /api/admin/aerotermia/facturas`, detalle, descarga, `/admin/vecinos/:piso/facturas` y COP funcionan en `nueva`; COP calcula térmica/eléctrica y devuelve null si consumo 0;
- `config.facturacionFuenteRecibos` inválido falla al validar o se normaliza a `legacy` (documentar la opción elegida; preferible error de arranque en `validateConfig`).

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `cd api && npm test -- src/__tests__/facturacionLectura.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `lectura.ts` y ramas en las rutas**

Mantener las consultas legacy intactas para no romper compatibilidad; factorizar el mapeo de campos para evitar divergencias. En `facturas.ts`/`adminAerotermia.ts`/`admin.ts` elegir la función según `config.facturacionFuenteRecibos === 'nueva'`. La descarga en `nueva` debe validar `recibo.id_factura` y `piso` igual que en legacy.

- [ ] **Step 4: Ejecutar tests, tipos y build**

Run: `cd api && npm test -- src/__tests__/facturacionLectura.test.ts src/__tests__/routes.test.ts src/__tests__/adminAerotermia.test.ts src/__tests__/facturacionSuministros.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/facturacion/lectura.ts api/src/routes/facturas.ts api/src/routes/adminAerotermia.ts api/src/routes/admin.ts api/src/config.ts api/src/__tests__/facturacionLectura.test.ts
git commit -m "feat(api): lee recibos de facturación desde las tablas nuevas"
```

## Fase 4 · Web de administración

### Task 14: Página `/admin/facturacion`

**Files:**
- Create: `src/pages/AdminFacturacionPage.tsx`
- Create: `src/pages/AdminFacturacionPage.test.tsx`
- Modify: `src/App.tsx`
- Modify: `src/lib/nav.ts`
- Modify: `src/components/Sidebar.test.tsx` si el snapshot/lista de nav lo requiere

**Interfaces:**
- Consumes: `GET/PUT /admin/facturacion/config`, `GET /admin/facturacion/periodos`, `GET /admin/facturacion/periodos/:id`, `POST /admin/facturacion/periodos/:id/reintentar-envios`, `POST /admin/facturacion/periodos/:id/reemitir`, `apiFetch` y `useAuthStore` (rol admin/directiva).
- Produces: página y entrada `Facturación` en `ADMIN_NAV` con ruta protegida `requiredRole={['directiva','admin']}`.

- [ ] **Step 1: Escribir tests de página con Testing Library**

Mockear `apiFetch` y auth. Cubrir: directiva ve configuración y periodos pero no puede guardar editar/reemitir/reintentar; admin puede editar y guardar config con validación de campos; lista muestra estados `pendiente`, `calculado`, `emitido`, `error`, incidencia y error de correo; modal/botón Reemitir pide motivo y checkbox de reenvío (desactivado por defecto) y llama al endpoint; Reintentar envíos llama al endpoint; errores de API se muestran sin romper la página; estado vacío.

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/pages/AdminFacturacionPage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar página y navegación**

Seguir estilos/patrones de `AdminReglasCorreoPage.tsx` y `EstadoPage.tsx` (Tailwind, `glass`, `btn`, `eyebrow`, formularios accesibles con labels/aria). Formulario con todos los campos de `facturacion_config` y aviso claro de envío de correos activado/desactivado; tabla de periodos con acciones visibles solo a admin; modal/confirmación para reemisión. Añadir ruta en `App.tsx` y item en `ADMIN_NAV`.

- [ ] **Step 4: Ejecutar tests y build**

Run: `npm test -- src/pages/AdminFacturacionPage.test.tsx && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/AdminFacturacionPage.tsx src/pages/AdminFacturacionPage.test.tsx src/App.tsx src/lib/nav.ts src/components/Sidebar.test.tsx
git commit -m "feat(web): página de administración de facturación de aerotermia"
```

### Task 15: Sección de facturación en `/admin/estado`

**Files:**
- Modify: `src/pages/EstadoPage.tsx`
- Modify: `src/__tests__/EstadoPage.test.tsx`

**Interfaces:**
- Consumes: `GET /admin/facturacion/resumen` (Task 12); `EstadoPage` mantiene fetch existente de `/admin/estado`.
- Produces: tarjeta/sección **Facturación aerotermia** con última ejecución, pendientes/calculados/emitidos/bloqueados/errores, indicador de envío de correos y enlace a `/admin/facturacion`; la tarea `facturacion-aerotermia` seguirá apareciendo en la tabla de tareas existente.

- [ ] **Step 1: Escribir/actualizar tests de `EstadoPage`**

Añadir mock de `/admin/facturacion/resumen` y comprobar: se pinta la sección con contadores y enlace; indicador de envío activado/desactivado; si el endpoint de resumen falla, la página sigue mostrando el estado de contadores/tareas sin romperse; sin permiso no se muestran acciones de admin (el botón existente de ejecutar tareas ya lo cubre).

- [ ] **Step 2: Ejecutar y ver que falla**

Run: `npm test -- src/__tests__/EstadoPage.test.tsx`
Expected: FAIL (nueva sección no existe).

- [ ] **Step 3: Implementar carga y tarjeta**

Añadir estado local `resumenFacturacion` y fetch adicional con manejo de error aislado; renderizar tarjeta con iconos/tokens existentes y `<Link to="/admin/facturacion">`. No romper los tests existentes que mockean una sola respuesta.

- [ ] **Step 4: Ejecutar tests y build**

Run: `npm test -- src/__tests__/EstadoPage.test.tsx && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/EstadoPage.tsx src/__tests__/EstadoPage.test.tsx
git commit -m "feat(web): muestra estado de facturación en el panel de sistema"
```

## Fase 5 · Observabilidad, E2E y documentación

### Task 16: Grafana y observabilidad local

**Files:**
- Modify: `grafana/observabilidad.json`
- Modify: `AGENTS.md`/`README.md` si se añaden variables o flujos
- Test: comprobación JSON + tests de métricas existentes (`api/src/__tests__/metrics.test.ts`, `metrics.routes.test.ts`)

**Interfaces:** sin interfaces públicas nuevas; consume los endpoints de Task 12 y las métricas de Task 9–10.

- [ ] **Step 1: Actualizar `grafana/observabilidad.json`**

Añadir/quitar paneles para: `dashboard_facturacion_periodos_total{outcome}`, `dashboard_facturacion_incidencias_total{codigo}`, `dashboard_facturacion_recibos_total{outcome}`, `dashboard_facturacion_reemisiones_total{outcome}`, `dashboard_facturacion_config_total{action}` y `dashboard_tareas_*{job="facturacion-aerotermia"}`. Mantener JSON válido y el UID/estructura existente; verificar con `node -e "JSON.parse(require('fs').readFileSync('grafana/observabilidad.json','utf8'))"`.

- [ ] **Step 2: Revisar tests de métricas y documentar alertas**

Run: `cd api && npm test -- src/__tests__/metrics.test.ts src/__tests__/metrics.routes.test.ts && npx tsc --noEmit`
Expected: PASS. Documentar en la spec/PR las alertas propuestas (tarea con error/parada, incidencia/periodo bloqueado, reemisión fallida) para el repo de compose/Grafana.

- [ ] **Step 3: Commit**

```bash
git add grafana/observabilidad.json AGENTS.md README.md
git commit -m "chore(observabilidad): añade paneles de facturación de aerotermia"
```

### Task 17: Seed y E2E de administración de facturación

**Files:**
- Create: `docker/init/06-seed-facturacion.sql`
- Modify: `docker/init.sh`
- Create: `e2e/specs/admin-facturacion.spec.ts`
- Modify: `e2e/fixtures/auth.ts` si hace falta helper

**Interfaces:**
- Consumes: migración 021, seed existente de `05-seed-facturas-suministro.sql`, rutas web de Task 14/15.
- Produces: seed idempotente con un periodo `emitido` de ejemplo (o generado) y recibos para el piso `1A`/`2A`, con configuración visible; E2E que entra como admin y comprueba `/admin/facturacion` y `/admin/estado`.

- [ ] **Step 1: Escribir seed y spec E2E**

Seed idempotente (`ON CONFLICT DO NOTHING`) que puede insertar una factura de suministro ya existente y un `facturacion_periodos` + `facturacion_recibos` de ejemplo, o ejecutar el servicio; evitar datos personales reales. Spec: login admin, navegar a Facturación, ver configuración y periodo; guardar config (o validar campos), ver periodo en tabla; entrar a Estado y ver tarjeta Facturación; directiva no ve botones de edición/reemisión.

- [ ] **Step 2: Ejecutar E2E local**

Run: `npm run e2e:up && npm run e2e:test && npm run e2e:down`
Expected: PASS (si el entorno Docker no está disponible, documentar el comando no ejecutado en el PR; no marcar como verificado).

- [ ] **Step 3: Commit**

```bash
git add docker/init/06-seed-facturacion.sql docker/init.sh e2e/specs/admin-facturacion.spec.ts
git commit -m "test(e2e): añade seed y prueba de facturación de aerotermia"
```

### Task 18: Documentación interna (`EdificioElite/docs`) y verificación final

**Files:**
- Create (repo docs): `docs/sistemas/dashboard/facturacion-aerotermia.md`
- Modify (repo docs): `docs/sistemas/dashboard/index.md`, `.nav.yml`, `roadmap.md`, `datos.md`, `esquema.md`, `api.md`, `arquitectura.md`, `observabilidad.md`, `tareas.md`, `despliegue.md`
- Modify (dashboard): `README.md`, `AGENTS.md` si cambian convenciones/variables; actualizar `docs/specs` con enlaces si aplica.

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: página equivalente a `sistemas/n8n/facturacion-aerotermia.md` en la sección dashboard, con flujo, cálculo exacto, configuración, tablas, endpoints, tarea, PDF/Excel/Drive, correos (interruptor), convivencia con n8n, corte, rollback y reemisión; documentación de variables nuevas `FACTURACION_FUENTE_RECIBOS`, `FACTURACION_ADMIN_EMAIL`, `FACTURACION_ADMIN_CC` (sin valores secretos); corregir en `roadmap.md` que R-08 mantiene la regla de no escribir en `facturas`.

- [ ] **Step 1: Crear/actualizar páginas en `EdificioElite/docs`**

En una rama nueva desde `main` del repo docs (siguiendo flujo de PRs), escribir la página y actualizar índice/nav/roadmap/datos/esquema/API/observabilidad/tareas/despliegue y enlaces en páginas n8n afectadas.

- [ ] **Step 2: Verificar documentación**

En `EdificioElite/docs` ejecutar el build de Zensical indicado en su repositorio (`zensical build --clean --strict` con el entorno virtual disponible) y corregir errores.

- [ ] **Step 3: Verificación final del dashboard**

Run:
`cd api && npm test && npx tsc --noEmit`
`cd .. && npm test && npm run build`
Expected: todos PASS; si E2E no se pudo ejecutar por entorno, dejarlo indicado en la PR.

- [ ] **Step 4: Abrir PRs**

PR en `EdificioElite/elite-dashboard` (rama `feat/r-08-facturacion-aerotermia` → `main`) con enlace a la PR de `EdificioElite/docs`; revisar CI y comentarios de Copilot y resolverlos antes de pedir review humana (según `AGENTS.md`).

- [ ] **Step 5: Commit**

```bash
git add README.md AGENTS.md
git commit -m "docs: documenta facturación de aerotermia en el dashboard"
```
