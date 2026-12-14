# Importación puntual de facturas de Internet desde Drive

## Contexto

La ingesta por email ya recupera las facturas de Internet cuando el enlace de
Excom sigue vigente. Las facturas antiguas tienen el enlace caducado y no se
pueden volver a descargar desde el correo, pero n8n ya archivó 15 PDFs en la
carpeta compartida `Internet` (`1BmFZCjYDsE8IjzEXWHSbPbhyQRHVEpI4`), de agosto
de 2025 a octubre de 2026.

## Objetivo

Importar **una sola vez** esos PDFs en `facturas_suministro`, con su `fileId` de
Drive, para que aparezcan en la página de Internet sin depender del correo ni
del enlace caducado.

## No objetivos

- No mover, copiar ni borrar los PDFs de la carpeta de n8n. La reorganización
  completa a `Facturas suministros/Internet` es R-17.
- No tocar `emails_procesados` ni las reglas de correo.
- No crear una pantalla de administración ni un botón permanente.
- No reemplazar una factura ya registrada desde un correo por una copia de
  Drive.

## Diseño

- Script CLI `facturasImportarInternet`, dentro de la imagen de la API:
  `node dist/scripts/facturasImportarInternet.js --carpeta <id> [--dry-run]`.
- Lista los PDFs de la carpeta; con `--dry-run` solo cuenta y muestra nombres,
  sin descargar ni escribir en la base.
- Para cada PDF: descarga desde Drive, ejecuta OCR + parser de Excom y hace
  *upsert* en `facturas_suministro` con `drive_file_id` y nombre originales.
  Si falta la extensión en el nombre, se añade `.pdf` en la fila.
- Si tras el OCR faltan el periodo o el importe, se intenta **Gemini** como
  respaldo (el mismo extractor de la ingesta). Si tampoco devuelve ambos
  campos, no se registra una fila incompleta: se cuenta como error y se
  reintenta en otra ejecución. El parser de Excom acepta periodos con guiones
  (`01-08-2025`), habituales en los PDFs de 2025.
- La fila entra con `tipo = 'internet'`, `proveedor = 'excom'`, la línea
  `Internet`, `datos.importado = 'n8n'` / `datos.importadoEn`. Por defecto queda
  en `estado = 'revisar'`; solo pasa a `procesada` si el parser da confianza
  alta y hay una línea identificada (con OCR lo normal es `revisar`).
- Idempotencia: se salta un PDF si ya hay una factura con ese `drive_file_id`;
  si ya existe la misma `clave` (`internet:YYYY-MM`), no se sobrescribe.
- Los errores de un PDF no abortan el resto. El resumen final indica
  `encontrados / importados / saltados / errores`.

## Invocación

El script se ejecuta en la consola del contenedor de la API, después de
desplegar la release que lo incluya. Requiere las mismas variables que la
ingesta: `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y
`GOOGLE_REFRESH_TOKEN`.

## Verificación

- Tests unitarios con Drive, parser y base simulados.
- `--dry-run` contra la carpeta real: 15 PDFs encontrados, 0 escrituras.
- Ejecución real en dev: 15 importados, 0 errores; la página de Internet los
  muestra en `revisar`.
- Repetir la ejecución: 0 importados, 15 saltados.
- En producción, repetir tras validar en dev.

## Riesgos

- El OCR puede no leer algún PDF antiguo: la fila queda en `revisar` con los
  campos que sí se hayan podido extraer, sin inventar datos.
- Los nombres sin extensión (`2026-05`, `2026-07`) se normalizan solo en la
  fila; el archivo de Drive no se renombra.
- Si un PDF ya está registrado desde el correo, se conserva la fila existente.
