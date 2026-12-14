# Importar facturas de Internet desde Drive — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Importar una sola vez los 15 PDFs históricos de Internet que n8n archivó en Drive, sin depender de los enlaces caducados del correo.

**Architecture:** Un módulo de importación idempotente descarga cada PDF, lo pasa por el parser de Excom (OCR incluido) y hace *upsert* en `facturas_suministro` conservando el `fileId` y el nombre del archivo. Un script CLI fino permite ejecutarlo desde la consola del contenedor, con `--dry-run`.

**Tech Stack:** TypeScript/Node, `googleapis` (Drive), `pg`, parser `excom-internet`, tests Vitest.

**Spec:** `docs/specs/2026-12-14-importar-facturas-internet-drive-design.md`

## Global Constraints

- No mover, copiar ni borrar PDFs de Drive.
- No tocar `emails_procesados`, `reglas_correo` ni workflows de n8n.
- No crear endpoint ni pantalla de administración.
- La importación debe ser idempotente por `drive_file_id` y por `clave`.
- Los PDFs que no se entiendan quedan en `estado = 'revisar'`, sin inventar datos.
- Logs sin datos personales; solo nombres de archivo, contadores y errores.
- Commits en español; rama desde `main`; PR; no merge directo.

## Review Focus

- Un PDF ya importado no debe duplicarse al repetir el script.
- Un PDF ya registrado desde el correo no debe sobrescribirse con la copia de Drive.
- Un fallo de un PDF no debe abortar los demás.
- `--dry-run` no debe descargar PDFs ni escribir en la base.
- Los nombres sin extensión (`2026-05`, `2026-07`) deben guardarse como `.pdf` en la fila, sin renombrar Drive.

---

### Task 1: Adaptadores de Drive y base de datos

**Files:**
- Modify: `api/src/lib/googleDrive.ts`
- Modify: `api/src/lib/facturas/repositorio.ts`

**Interfaces:**
- Produces: `listarArchivosEnCarpeta(folderId: string): Promise<ArchivoDrive[]>` con `ArchivoDrive { id: string; nombre: string }`.
- Produces: `existeFacturaPorDriveFileId(fileId: string): Promise<boolean>`.
- Produces: `existeFacturaPorClave(clave: string): Promise<boolean>`.

- [ ] **Step 1: Añadir `ArchivoDrive` y `listarArchivosEnCarpeta` en `googleDrive.ts`**

Lista solo `mimeType='application/pdf' and trashed=false`, pagina con `nextPageToken` y devuelve `id` y `name`. No descarga.

- [ ] **Step 2: Añadir las dos consultas de existencia en `repositorio.ts`**

`existeFacturaPorDriveFileId` consulta `SELECT EXISTS (... WHERE drive_file_id = $1)`.
`existeFacturaPorClave` hace lo mismo con `clave = $1`. Ambas devuelven booleano.

- [ ] **Step 3: Verificar tipos**

Run: `cd api && npx tsc --noEmit`
Expected: sin errores.

- [ ] **Step 4: Commit**

```bash
git add api/src/lib/googleDrive.ts api/src/lib/facturas/repositorio.ts
git commit -m "feat(api): adaptadores para importar PDFs de Drive"
```

### Task 2: Lógica de importación idempotente

**Files:**
- Create: `api/src/lib/facturas/importarInternet.ts`
- Test: `api/src/__tests__/facturasImportacionInternet.test.ts`

**Interfaces:**
- Consumes: `construirClave` de `./ingesta`; `excomInternet` de `./parsers/excom`; `FilaFactura` de `./repositorio`.
- Produces: `importarFacturasInternet(carpeta: string, over?: ImportarDeps): Promise<ResultadoImportacion>`.
- `ResultadoImportacion`: `{ encontrados: number; importados: number; saltados: number; errores: number }`.
- `ImportarDeps` inyectables: `listar(carpeta: string): Promise<ArchivoDrive[]>`, `descargar(fileId: string): Promise<Buffer>`, `existeDriveFileId(fileId: string): Promise<boolean>`, `existeClave(clave: string): Promise<boolean>`, `parsear(pdf: Buffer): Promise<DatosFactura>`, `upsert(fila: FilaFactura): Promise<void>`, `linea: LineaSuministro | null`, `ahora(): Date`.

- [ ] **Step 1: Escribir los tests que fallan**

Casos:
1. Un archivo con `drive_file_id` ya registrado → `saltados = 1`, sin descargar.
2. Un archivo cuya `clave` ya existe → `saltados = 1`, sin `upsert`.
3. Un archivo nuevo con periodo `2025-08`, importe `20.6` y confianza `media` → `importados = 1`; la fila tiene `clave = 'internet:2025-08'`, `driveFileId`, `nombreArchivo = '2025-08.pdf'`, `estado = 'revisar'`, `datos.importado = 'n8n'` y `datos.importadoEn`.
4. Un PDF que lanza al parsear → `errores = 1`, y el siguiente archivo se procesa.
5. Nombre `2026-05` sin extensión → `nombreArchivo = '2026-05.pdf'`.

- [ ] **Step 2: Ejecutar los tests y ver que fallan**

Run: `cd api && npx vitest run src/__tests__/facturasImportacionInternet.test.ts`
Expected: FAIL porque el módulo no existe.

- [ ] **Step 3: Implementar `importarFacturasInternet`**

Para cada archivo:
1. Si `existeDriveFileId(id)` → `saltados++`, continuar.
2. Descargar y parsear con el parser inyectado (por defecto `excomInternet.parse` con un contexto mínimo de proveedor `excom` y la línea recibida).
3. Calcular `clave` con `construirClave({ tipo: 'internet', numeroFactura, referencia, periodoInicio, periodoFin, messageId: null, nombrePdf })`.
4. Si `existeClave(clave)` → `saltados++`, continuar.
5. Componer `FilaFactura` con `moneda: 'EUR'`, `estado` `procesada` solo si `confianza === 'alta'` y hay línea; si no, `revisar` con motivo `importado desde Drive`.
6. `datos = { ...datos.datos, importado: 'n8n', importadoEn: ahora().toISOString() }`.
7. `upsert(fila)` y `importados++`.
8. Envolver cada archivo en `try/catch`; un error suma `errores` y sigue.

- [ ] **Step 4: Ejecutar los tests y ver que pasan**

Run: `cd api && npx vitest run src/__tests__/facturasImportacionInternet.test.ts`
Expected: PASS.

- [ ] **Step 5: Ejecutar el backend completo y el typecheck**

Run: `cd api && npm test && npx tsc --noEmit`
Expected: PASS y sin errores.

- [ ] **Step 6: Commit**

```bash
git add api/src/lib/facturas/importarInternet.ts api/src/__tests__/facturasImportacionInternet.test.ts
git commit -m "feat(api): importa facturas históricas de Internet desde Drive"
```

### Task 3: Script CLI, documentación y despliegue

**Files:**
- Create: `api/src/scripts/facturasImportarInternet.ts`
- Test: `api/src/__tests__/facturasImportarInternetCli.test.ts`
- Modify: `docs/sistemas/dashboard/facturas-suministros.md` (repo `EdificioElite/docs`)
- Modify: `docs/sistemas/dashboard/roadmap.md` (R-17, repo `EdificioElite/docs`)

**Interfaces:**
- Consumes: `importarFacturasInternet`, `listarArchivosEnCarpeta`, `cargarLineas`, `ArchivoDrive`.
- Produces: `parseArgs(argv: string[]): { carpeta: string | null; dryRun: boolean }`.
- Produces: `ejecutarImportacionCli(argv: string[], deps?: CliDeps): Promise<number>`, con `CliDeps` inyectables `listar`, `importar`, `cargarLineas` y `logger` para probar el flujo.

- [ ] **Step 1: Escribir los tests que fallan**

`parseArgs`: `['--carpeta','abc']` → `{ carpeta: 'abc', dryRun: false }`; `['--dry-run','--carpeta','abc']` → `dryRun: true`; sin carpeta → `carpeta: null`.
`--dry-run`: `ejecutarImportacionCli` llama a `listar` pero **no** a `importar`, y devuelve 0.
Sin `--carpeta`: devuelve 1 y no llama a Drive.

- [ ] **Step 2: Implementar el script**

`main()`:
- Valida `--carpeta`.
- `dryRun`: llama a `listarArchivosEnCarpeta`, registra `encontrados` y nombres, termina sin tocar DB ni descargar.
- Real: carga líneas, elige la línea `tipo === 'internet'`, llama a `importarFacturasInternet`, registra el resumen.
- Cualquier error fatal: `logger.error` y `process.exit(1)`; errores por archivo ya vienen en el resumen.

- [ ] **Step 3: Añadir el comando a la documentación**

En `facturas-suministros.md`, sección de operación:
```bash
node dist/scripts/facturasImportarInternet.js --carpeta 1BmFZCjYDsE8IjzEXWHSbPbhyQRHVEpI4 --dry-run
node dist/scripts/facturasImportarInternet.js --carpeta 1BmFZCjYDsE8IjzEXWHSbPbhyQRHVEpI4
```
Indicar que no mueve PDFs y que R-17 hará la reorganización. En `roadmap.md`, dejar constancia de que la importación puntual de Internet se hace con este script.

- [ ] **Step 4: Verificar**

Run: `cd api && npx vitest run src/__tests__/facturasImportarInternetCli.test.ts && npm test && npx tsc --noEmit`
Run: `npm test && npm run build` (raíz)
Run: `.venv/bin/zensical build --clean --strict` (repo docs)
Expected: todo en verde.

- [ ] **Step 5: Commit y PR**

```bash
git add api/src/scripts/facturasImportarInternet.ts api/src/__tests__/facturasImportarInternetCli.test.ts
git commit -m "feat(api): script para importar facturas de Internet desde Drive"
```
Docs en su propio repo/PR. Abrir PR del código, esperar CI, revisar Copilot y mergear.

### Task 4: Ejecución real en dev y producción

**Files:** ninguno.

- [ ] **Step 1: Publicar release y desplegar en dev**

Tras mergear el código, mergear la PR de release y actualizar el stack dev. Verificar `up=1`.

- [ ] **Step 2: Ejecutar `--dry-run` en la consola del contenedor dev**

Expected: `encontrados: 15`, sin escrituras.

- [ ] **Step 3: Ejecutar la importación real en dev**

Expected: `encontrados: 15, importados: 15, saltados: 0, errores: 0`. La página de Internet muestra las facturas en `revisar`.

- [ ] **Step 4: Repetir para comprobar idempotencia**

Expected: `importados: 0, saltados: 15, errores: 0`.

- [ ] **Step 5: Repetir en producción**

Actualizar el stack de prod a la nueva release, ejecutar `--dry-run`, importar y repetir la idempotencia. Verificar que la tarea normal sigue `success` y la API `up=1`.
