# Runbook: corte de n8n → dashboard y rollback de facturación de aerotermia

> Procedimiento operativo del **corte de la fase 4 de R-08** y de su
> **rollback**. El corte sustituye al workflow `Facturacion Aerotermia` de n8n
> por la tarea `facturacion-aerotermia` del dashboard (motor, PDFs, Excel,
> correos y reemisión).
>
> Ámbito: solo operación. No requiere cambios de código; las fases 1–3
> (cálculo, tablas/motor/emisión y correos/reemisión) deben estar ya
> desplegadas en producción con `envio_email_activo = false` y
> `FACTURACION_FUENTE_RECIBOS = legacy`.
>
> **Nunca** escribir en este runbook emails, nombres, importes reales ni
> credenciales. Los únicos parámetros que aparecen son valores de negocio y
> datos de configuración (no secretos). Las facturas y PDFs de prueba no se
> commitean.

Referencias:

- `EdificioElite/docs`: `docs/sistemas/dashboard/facturacion-aerotermia.md`.
- `EdificioElite/docs`: `docs/sistemas/dashboard/despliegue.md`,
  `docs/sistemas/dashboard/tareas.md` y
  `docs/sistemas/dashboard/observabilidad.md`.
- Especificación en este repo:
  `docs/specs/2026-12-16-facturacion-aerotermia-design.md` (§10.3, §10.4,
  §10.6, §12).

## 0. Preparación y convenciones

Antes de empezar, confirmar en producción:

1. La release desplegada incluye las fases 1–3: migración `021`, tarea
   `facturacion-aerotermia`, página `/admin/facturacion`, envío de correos y
   reemisión manual.
2. `facturacion_config` tiene su fila y el interruptor está apagado:

   ```sql
   SELECT id, linea_suministro_id, envio_email_activo, updated_at
     FROM facturacion_config
    WHERE id = 1;
   ```

3. La API arranca con `FACTURACION_FUENTE_RECIBOS=legacy` (valor por defecto)
   y `/api/health` responde correctamente.
4. SMTP y Google Drive funcionan en producción (`GOOGLE_*` y variables SMTP ya
   existentes) y el destinatario administrativo está configurado en las
   **variables de entorno del stack `elitedashboard` en Portainer**:
   `FACTURACION_ADMIN_EMAIL` con caída a `ADMIN_EMAIL` (destinatario principal)
   y, opcionalmente, `FACTURACION_ADMIN_CC` (copia y `Reply-To` preferente).
   No se comprueba en `GET /api/admin/facturacion/config`: ese endpoint solo
   devuelve la configuración de base de datos y la línea asociada. Revisar las
   variables en Portainer sin imprimir valores.
5. La tarea `facturacion-aerotermia` aparece en `/admin/estado` y ejecuta sin
   errores técnicos de Drive/SMTP.

Convenciones de los comandos:

- Los comandos `docker exec ...` se ejecutan en el host de producción sobre el
  contenedor `dashboard-api`.
- Las consultas SQL se ejecutan en la base `aerotermia` con un rol de lectura
  (para los `SELECT`) o con el rol propietario/superusuario solo en el `UPDATE`
  manual de rollback documentado en el apartado 7. No guardar contraseñas en
  scripts ni en el historial de la shell.
- Las variables usadas en los ejemplos se exportan una vez y no son secretos:

  ```bash
  export LINEA_ID=<linea_suministro_id de facturacion_config>
  export PISO=<piso de prueba>
  export PERIODO_ID=<uuid de un facturacion_periodos histórico>
  export ID_FACTURA=<id_factura del recibo, formato numero-piso>
  export CORTE='<valor exacto de facturacion_config.updated_at>'
  ```

- Los valores de negocio de los flags de `facturacionValidar.js` deben
  coincidir con los de `/admin/facturacion` (o con `facturacion_config`); los
  mostrados abajo son los de la semilla y sirven de ejemplo.
- Hacer los pasos en el orden indicado. No adelantar la activación de correos
  ni el cambio a `nueva`.

## 1. Validación histórica (solo lectura)

Ejecutar en producción el validador, que **no escribe** en la base ni en
Drive. Todos los parámetros son obligatorios y se pasan por flags:

```bash
docker exec dashboard-api node dist/scripts/facturacionValidar.js \
  --linea-id="$LINEA_ID" \
  --porcentaje-fijo=0.3 \
  --porcentaje-variable=0.7 \
  --kwh-m3-acs=46.5 \
  --importe-m3-acs=2 \
  --desplazamiento-dias=1 \
  --max-desfase-minutos=720
```

- Añadir `--json` si se quiere el informe estructurado.
- Sale con código `0` si el resultado es `OK` y `1` si hay bloqueantes o
  diferencias que revisar.
- Revisar el resumen (`Bloqueantes`, `Esperadas por cambio de vecino`,
  `Avisos`, `Incidencias`) y no continuar si quedan bloqueantes sin explicar.
  Las diferencias esperadas por cambio de vecino/coeficiente no bloquean.
- En desarrollo el equivalente es
  `npm run facturacion:validar -- --linea-id=...`.

## 2. Generación histórica con correos desactivados

Con `envio_email_activo = false` confirmado (`SELECT` del apartado 0), lanzar
la generación completa:

```bash
docker exec dashboard-api node dist/scripts/facturacionGenerar.js
```

- El script toma el **mismo advisory lock** que la tarea
  `facturacion-aerotermia`. Si la tarea ya está en ejecución, sale con código
  distinto de 0 y el mensaje «lock ocupado» sin tocar la base ni Drive:
  esperar a que termine la tarea (ver `/admin/estado` o
  `tareas_ejecuciones`) y repetir. No forzar ni borrar locks a mano.
- Es idempotente y reanudable: reutiliza periodos, carpetas, Excel y PDFs ya
  existentes; no duplica ni recalcula importes.
- También se puede ejecutar como tarea manual desde `/admin/estado` o
  `POST /api/admin/tareas/facturacion-aerotermia/ejecutar`.
- El resumen muestra `Periodos creados`, `Incidencias`, `Periodos emitidos`,
  `Errores de emisión`, `Errores de cálculo` y `Resultado`. Debe terminar en
  `OK`; si queda alguna incidencia o error, revisar `/admin/facturacion` y los
  logs antes de continuar.
- Con el envío desactivado, los recibos elegibles quedan en `omitido` y los no
  elegibles en `no_aplica`; el resumen administrativo queda en `omitido` si hay
  destinatario administrativo y en `no_aplica` si no lo hay. No se llama a
  SMTP.

## 3. Verificación visual del PDF (antes del corte)

Hacer esta comprobación en **local/dev** con un periodo histórico real ya
generado en la base local (no en producción) y sin commitear ningún PDF ni
dato personal:

1. Generar el PDF del recibo a partir del snapshot guardado con un script
   temporal en `api/` (borrarlo después; no se commitea):

   ```bash
   cd api
   cat > tmp-recibo-local.ts <<'TS'
   import { writeFileSync } from 'node:fs';
   import { pool } from './src/db';
   import { obtenerDetalleFacturacion } from './src/lib/facturacion/repositorio';
   import { generarPdfRecibo } from './src/lib/facturacion/pdf';

   async function main() {
     const [periodoId, piso] = process.argv.slice(2);
     const d = await obtenerDetalleFacturacion(periodoId);
     if (!d) throw new Error('Periodo no encontrado');
     const r = d.recibos.find((x) => x.piso === piso);
     if (!r) throw new Error('Recibo no encontrado');
     const n = (v: number | null) => {
       if (v === null) throw new Error('Campo nulo');
       return v;
     };
     const periodo = {
       numeroFactura: d.numeroFacturaElectrica,
       periodoInicio: d.periodoImpresoInicio,
       periodoFin: d.periodoImpresoFin,
       fechaInicio: d.fechaInicio,
       fechaFin: d.fechaFin,
       importeFacturaElectrica: d.importeFacturaElectrica,
       importeTotalFijo: d.importeTotalFijo,
       importeTotalVariable: d.importeTotalVariable,
       importeKwh: d.importeKwh,
       kwhTotalCalor: d.kwhTotalCalor,
       kwhTotalFrio: d.kwhTotalFrio,
       kwhTotalAcs: d.kwhTotalAcs,
       kwhTotalViviendas: d.kwhTotalViviendas,
       m3TotalAcs: d.m3TotalAcs,
       parametros: d.parametros,
       recibos: [],
     };
     const recibo = {
       idFactura: r.idFactura,
       piso: r.piso,
       nombre: r.nombre,
       email: r.email,
       enviarEmail: r.enviarEmail,
       coeficienteVivienda: r.coeficienteVivienda,
       porcentajeCoeficienteVivienda: r.porcentajeCoeficienteVivienda,
       deviceIdentifications: r.deviceIdentifications,
       devicePositionIni: r.devicePositionIni ?? '',
       devicePositionFin: r.devicePositionFin ?? '',
       lecturaInicio: r.lecturaInicio,
       lecturaFin: r.lecturaFin,
       kwhCalorInicial: n(r.kwhCalorInicial),
       kwhCalorFinal: n(r.kwhCalorFinal),
       kwhFrioInicial: n(r.kwhFrioInicial),
       kwhFrioFinal: n(r.kwhFrioFinal),
       m3AcsInicial: n(r.m3AcsInicial),
       m3AcsFinal: n(r.m3AcsFinal),
       kwhCalor: n(r.kwhCalor),
       kwhFrio: n(r.kwhFrio),
       m3Acs: n(r.m3Acs),
       kwhAcs: n(r.kwhAcs),
       importeFijo: n(r.importeFijo),
       importeVariableCalor: n(r.importeVariableCalor),
       importeVariableFrio: n(r.importeVariableFrio),
       importeVariableAcs: n(r.importeVariableAcs),
       importeAcs: n(r.importeAcs),
       importeTotal: n(r.importeTotal),
     };
     const pdf = await generarPdfRecibo(periodo, recibo);
     writeFileSync(`/tmp/${r.idFactura}.pdf`, pdf);
     await pool.end();
   }

   void main();
   TS
   npx tsx tmp-recibo-local.ts "$PERIODO_ID" "$PISO"
   rm -f tmp-recibo-local.ts
   ```

2. Abrir `/tmp/<id_factura>.pdf` y compararlo visualmente con el PDF actual de
   n8n en Drive (`Aerotermia/...`): cabecera, nombre y piso, fechas, tabla de
   conceptos (fijo, variable calor/frío/ACS y agua caliente), total y página de
   explicación con lecturas iniciales/finales.
3. Repetir con al menos un periodo de invierno y otro de verano (cambio de
   hora) si es posible. Borrar los PDFs temporales al terminar; nunca
   commitearlos.

## 4. Comprobaciones previas al corte (obligatorias)

**No continuar si cualquiera de estas consultas devuelve filas** (salvo la
excepción indicada en la primera). Ejecutar con la generación histórica ya
terminada y sin incidencias pendientes:

```sql
-- 0. Todos los periodos generados deben estar emitidos.
SELECT id, numero_factura_electrica, estado, error_ultimo
  FROM facturacion_periodos
 WHERE estado <> 'emitido';

-- 1. n8n no debe tener facturas eléctricas sin facturar dentro de su ventana
--    de 6 meses. Si devuelve filas: esperar o lanzar el workflow
--    «Facturacion Aerotermia» en n8n antes de pausarlo.
SELECT fe.id, fe.startdate, fe.enddate, fe.amount, fe.facturada
  FROM facturaelectrica fe
 WHERE fe.facturada = false
   AND fe.startdate >= date_trunc('month', now() - interval '6 months');

-- 2. Toda factura con facturaelectrica.facturada = true del rango generado
--    debe tener su periodo en facturacion_periodos.
WITH rango AS (
  SELECT MIN(fecha_inicio) AS inicio, MAX(fecha_fin) AS fin
    FROM facturacion_periodos
)
SELECT fe.id, fe.startdate, fe.enddate, fe.amount, fe.facturada
  FROM facturaelectrica fe
  CROSS JOIN rango r
  LEFT JOIN facturacion_periodos p
    ON p.numero_factura_electrica = fe.id
 WHERE fe.facturada = true
   AND p.id IS NULL
   AND (r.inicio IS NULL
        OR (fe.startdate >= r.inicio AND fe.enddate <= r.fin));

-- 3. No debe haber incidencias abiertas en facturas que n8n ya facturó.
SELECT i.factura_suministro_id, fs.numero_factura,
       i.codigo, i.detalle, i.updated_at
  FROM facturacion_incidencias i
  JOIN facturas_suministro fs ON fs.id = i.factura_suministro_id
  JOIN facturaelectrica fe ON fe.id = fs.numero_factura
 WHERE fe.facturada = true;
```

Resultado esperado: **0 filas** en las cuatro consultas. Si la 1 devuelve
filas, esperar a que n8n las facture o ejecutar el workflow antes de pausarlo;
si es la 2 o la 3, corregir los datos/generar los periodos que falten y repetir
la generación antes de continuar. No se corta con una incidencia abierta en una
factura ya facturada por n8n.

## 5. Corte ordenado (R2)

Seguir los pasos **en este orden exacto**. No activar correos ni cambiar la
fuente antes de completar el paso 3.

### 5.1. Comprobaciones previas

Confirmar que las cuatro consultas del apartado 4 devuelven 0 filas.

### 5.2. Pausar n8n y su monitor

1. En n8n, pausar el workflow `Facturacion Aerotermia` (desactivar su trigger
   o el workflow) y confirmar que no hay ejecuciones en curso.
2. Pausar/desactivar su monitor en Uptime Kuma para que no alerte durante el
   corte.
3. Anotar la hora de pausa. n8n no debe volver a ejecutarse hasta el rollback o
   la retirada definitiva.

### 5.3. Última pasada de `facturacion-aerotermia` con envío desactivado

Confirmar `envio_email_activo = false` y lanzar la última pasada para
incorporar lo que n8n haya facturado hasta la pausa:

```sql
SELECT id, envio_email_activo, updated_at FROM facturacion_config WHERE id = 1;
```

```bash
docker exec dashboard-api node dist/scripts/facturacionGenerar.js
```

Si el lock está ocupado, esperar a que termine la tarea y repetir. Debe
terminar en `OK`. Después comprobar que **todas** las facturas con
`facturaelectrica.facturada = true` tienen periodo `emitido` y que sus recibos
elegibles están en `omitido` (esperado: 0 filas en ambas consultas):

```sql
-- a) Facturas facturadas por n8n sin periodo emitido.
SELECT p.id, p.numero_factura_electrica, p.estado, p.error_ultimo
  FROM facturacion_periodos p
  JOIN facturaelectrica fe ON fe.id = p.numero_factura_electrica
 WHERE fe.facturada = true
   AND p.estado <> 'emitido';

-- b) Recibos elegibles de esas facturas que no están en omitido.
SELECT p.id, p.numero_factura_electrica, r.piso, r.email_estado
  FROM facturacion_periodos p
  JOIN facturacion_recibos r ON r.periodo_id = p.id
  JOIN facturaelectrica fe ON fe.id = p.numero_factura_electrica
 WHERE fe.facturada = true
   AND r.email IS NOT NULL
   AND r.enviar_email = true
   AND r.email_estado <> 'omitido';
```

Repetir también la consulta 2 del apartado 4 para confirmar que no ha quedado
ninguna factura `facturada=true` sin periodo tras la última pasada.

### 5.4. Activar el envío y cambiar la fuente a `nueva`

1. En `/admin/facturacion`, con un usuario **admin**, activar el interruptor de
   **envío de correos** (`envio_email_activo = true`) y guardar. Alternativa
   equivalente: `PUT /api/admin/facturacion/config` con todos los campos; la UI
   es preferible porque valida y muestra el resultado. No hacer un `UPDATE`
   directo en SQL salvo emergencia: se perdería la auditoría
   `facturacion.config`.
2. Anotar **inmediatamente** la hora exacta del corte:

   ```sql
   SELECT updated_at AS hora_corte, envio_email_activo
     FROM facturacion_config
    WHERE id = 1;
   ```

   Guardar el `timestamptz` completo (con zona/offset) en `CORTE`. Cualquier
   cambio posterior de configuración actualizaría `updated_at`; si ocurre,
   actualizar también `CORTE` o evitar tocar la configuración durante la
   verificación. A partir de este momento, los periodos nuevos calculados se
   crean con el snapshot de envío activo y sus recibos elegibles pasan a
   `pendiente`/`enviado`/`error` en lugar de `omitido`. El histórico ya emitido
   con envío desactivado **no** se reenvía automáticamente (sigue en
   `omitido`).
3. Cambiar en el entorno de producción del stack `elitedashboard`
   (`EdificioElite/portainer-compose`, carpeta `dashboards/`) la variable
   `FACTURACION_FUENTE_RECIBOS` de `legacy` a `nueva` y redesplegar/reiniciar
   la API (en Portainer, actualizar/reiniciar el stack o el contenedor
   `dashboard-api` para que tome la variable). No hace falta desplegar el
   frontend si la release ya está publicada; el contrato de `/api/facturas` es
   el mismo.
4. Verificar que la API arranca (`GET /api/health`) y que
   `/admin/facturacion` muestra el envío activo. Un valor inválido de
   `FACTURACION_FUENTE_RECIBOS` impide arrancar la API; revisar el valor antes
   de reiniciar.

### 5.5. Verificación tras el corte y primera factura nueva

Comprobar en ese momento:

- `GET /api/facturas?piso=$PISO` (autenticado) devuelve el mismo formato y los
  recibos históricos esperados.
- `GET /api/facturas/$ID_FACTURA/descargar?piso=$PISO` devuelve un PDF válido
  del recibo (código 200 y `Content-Type: application/pdf`).
- Home Assistant sigue mostrando los recibos del piso sin errores de
  integración (usa el mismo endpoint `/api/facturas`).
- `/admin/facturacion` y `/admin/estado` muestran el envío activo, la tarea
  `facturacion-aerotermia` presente y su última ejecución con log.
- En Grafana, las métricas `dashboard_facturacion_*` y
  `dashboard_tareas_*{job="facturacion-aerotermia"}` se actualizan sin errores
  técnicos inesperados.

Cuando llegue la **primera factura posterior al corte**, verificar que la tarea
la ha calculado y emitido, que los correos elegibles se han enviado y que
**ningún recibo elegible con `calculado_en` posterior a `CORTE` queda en
`omitido` ni en `no_aplica`** (debe devolver 0 filas). La consulta incluye
`no_aplica` a propósito: un recibo elegible (`email IS NOT NULL` y
`enviar_email = true`) en un periodo calculado con el envío activo nunca debería
quedar como no aplicable; si aparece, es una anomalía que hay que revisar:

```sql
SELECT p.id, p.numero_factura_electrica, r.id_factura, r.piso, r.email_estado
  FROM facturacion_periodos p
  JOIN facturacion_recibos r ON r.periodo_id = p.id
 WHERE p.calculado_en > '<CORTE>'
   AND r.email_estado IN ('omitido', 'no_aplica')
   AND r.email IS NOT NULL
   AND r.enviar_email = true;
```

Los periodos **anteriores** al corte están en `omitido` legítimamente porque
los envió n8n; no es un fallo. Si algún recibo nuevo aparece en `omitido` con
`email_error = 'enviado por n8n'`, significa que su factura sigue con
`facturaelectrica.facturada = true` (revisar si n8n sigue activo o si quedó una
marca manual). Revisar también el resumen administrativo del periodo nuevo:

```sql
SELECT p.id, p.numero_factura_electrica, p.admin_email_estado, p.admin_email_error
  FROM facturacion_periodos p
 WHERE p.calculado_en > '<CORTE>'
   AND p.admin_email_estado IN ('omitido', 'no_aplica');
```

Debe devolver 0 filas si hay destinatario administrativo configurado (variable
`FACTURACION_ADMIN_EMAIL` o `ADMIN_EMAIL` en el stack de Portainer; ver
apartado 0). Si no hay destinatario administrativo configurado, `no_aplica` es
el estado esperado y no hay que corregirlo. Se pueden reintentar envíos fallidos
(`pendiente`/`error`) desde `/admin/facturacion` con **Reintentar envíos
fallidos**; nunca se reintentan `omitido` ni `no_aplica`.

## 6. Reemisión y protección frente a n8n (recordatorio)

- **Protección R1.a:** si una factura tiene `facturaelectrica.facturada = true`,
  el dashboard no envía sus correos aunque `envio_email_activo` esté activo:
  los marca `omitido` con motivo `'enviado por n8n'`. No tocar
  `facturaelectrica.facturada` a `false` para forzar un reenvío.
- Para corregir un recibo ya emitido se usa **Reemitir** en
  `/admin/facturacion` (`POST /api/admin/facturacion/periodos/:id/reemitir`)
  con motivo y, si procede, la casilla **Reenviar correos corregidos**
  (`reenviar_email = true`). Es la única vía que se salta la protección frente
  a n8n, y solo si es un reenvío explícito y auditado; con el envío global
  desactivado no llama a SMTP y avisa en la UI. La reemisión conserva el
  historial de correos si no se reenvía.

## 7. Rollback

El rollback devuelve la emisión a n8n sin perder datos: `facturas` y
`facturaelectrica` siguen intactas y las tablas `facturacion_*` pueden
conservarse (recomendado para auditoría) o limpiarse manualmente después.

### 7.1. Volver a `legacy` y detener el envío del dashboard

1. En `/admin/facturacion`, poner `envio_email_activo = false` y guardar (si no
   se hizo ya). Así la tarea no envía ni reintenta correos mientras se
   restaura n8n; **no dejar nunca el envío activo con n8n activo**.
2. Cambiar `FACTURACION_FUENTE_RECIBOS` a `legacy` y redesplegar/reiniciar la
   API; comprobar `GET /api/health` y que `/api/facturas` vuelve a leer lo
   mismo que antes del corte.
3. No reactivar todavía el workflow ni el monitor de Uptime Kuma. Primero
   resolver el riesgo de reenvío del punto 7.2.

### 7.2. Evitar que n8n reemita facturas ya emitidas por el dashboard

Las facturas que el dashboard emitió tras el corte no tienen
`facturaelectrica.facturada = true` (las tablas nuevas son independientes). Si
se reactiva n8n sin más, las volvería a calcular y a enviar a los vecinos.

1. Si el dashboard **ya envió correos**, documentar el estado antes de tocar
   nada (guardar la salida fuera del repo; contiene datos personales):

   ```sql
   SELECT p.numero_factura_electrica, p.emitido_en,
          COUNT(*) FILTER (WHERE r.email_estado = 'enviado') AS enviados,
          COUNT(*) FILTER (WHERE r.email_estado = 'error') AS errores,
          COUNT(*) FILTER (WHERE r.email_estado = 'pendiente') AS pendientes,
          COUNT(*) FILTER (WHERE r.email_estado = 'omitido') AS omitidos
     FROM facturacion_periodos p
     JOIN facturacion_recibos r ON r.periodo_id = p.id
    WHERE p.calculado_en > '<CORTE>'
    GROUP BY p.id, p.numero_factura_electrica, p.emitido_en
    ORDER BY p.emitido_en;
   ```

   No se debe reenviar a los vecinos que ya consten como `enviado`.

2. Listar las facturas emitidas por el dashboard después del corte y su estado
   en `facturaelectrica`:

   ```sql
   SELECT p.numero_factura_electrica, p.emitido_en, p.estado, fe.facturada
     FROM facturacion_periodos p
     LEFT JOIN facturaelectrica fe ON fe.id = p.numero_factura_electrica
    WHERE p.emitido_en > '<CORTE>'
    ORDER BY p.emitido_en;
   ```

   Guardar y revisar esta lista. Las filas con `fe.facturada = false` son las
   que n8n volvería a facturar/enviar.

3. **Antes de reactivar n8n**, elegir una de estas dos opciones:

   **Opción A (recomendada): marcar `facturaelectrica.facturada = true`** para
   las facturas eléctricas emitidas por el dashboard tras el corte. Es una
   **excepción manual y documentada** a la regla de que el dashboard no escribe
   en tablas de n8n: la API no hace esta escritura; la ejecuta una persona con
   un rol propietario/superusuario sobre `facturaelectrica`, nunca
   `dashboard_api`. Hacerlo en transacción y comprobar que el número de filas
   actualizadas coincide con la lista previa:

   ```sql
   BEGIN;

   UPDATE facturaelectrica fe
      SET facturada = true
     FROM facturacion_periodos p
    WHERE fe.id = p.numero_factura_electrica
      AND p.emitido_en > '<CORTE>'
      AND fe.facturada = false;

   -- Debe devolver el mismo número de filas actualizadas que la lista previa
   -- (solo las que estaban en facturada = false). Revisar y luego COMMIT.

   COMMIT;
   ```

   Si alguna factura emitida por el dashboard no tiene fila en
   `facturaelectrica`, anotarla: n8n no la verá, pero puede indicar un hueco de
   datos que hay que revisar con calma.

   **Opción B (si no se quiere escribir en `facturaelectrica`):** reactivar el
   workflow con el envío a vecinos desactivado (nodo `GmailVecino` desactivado
   y, si procede, `GmailAdmin`) hasta verificar la lista, y decidir después
   qué facturas deben reemitirse o marcarse. No dejarlo así de forma
   permanente sin revisar.

   > **Atención a los correos no enviados por el dashboard:** si el dashboard
   > emitió una factura tras el corte con los correos en `omitido` (enviados
   > por n8n antes del corte o con el envío apagado), marcarla como
   > `facturada = true` impide que n8n la envíe. Antes de decidir, comprobar en
   > la tabla de estados del punto 1 si esos vecinos ya recibieron el correo;
   > si no lo recibieron y se quiere que lo envíe n8n, hacerlo de forma
   > explícita (por ejemplo, reemisión desde n8n solo para esas facturas,
   > dejando constancia y sin reenviar a los `enviado`).

4. Si se reemite después desde n8n, revisar de nuevo los estados `enviado` de
   `facturacion_recibos` para no duplicar correos a vecinos que ya los
   recibieron del dashboard.

### 7.3. Reactivar n8n y verificar

1. Reactivar el workflow `Facturacion Aerotermia` en n8n y su monitor en
   Uptime Kuma.
2. Comprobar que en la siguiente ejecución n8n no reprocesa las facturas del
   punto 7.2 (solo debe ver las nuevas pendientes legítimas) y que los pings a
   Uptime Kuma vuelven.
3. Mantener el dashboard en `FACTURACION_FUENTE_RECIBOS=legacy` y con
   `envio_email_activo = false`. Las tablas `facturacion_*` pueden dejarse como
   histórico/auditoría o limpiarse manualmente más adelante si se decide no
   volver a usarlas.
4. Si el rollback ocurre **antes** de activar correos y sin ninguna factura
   emitida por el dashboard después del corte, no hace falta el `UPDATE` de
   `facturaelectrica`: basta con `legacy`, envío apagado y reactivar n8n y su
   monitor.

## 8. Incidencias persistentes y observabilidad

- La tarea `facturacion-aerotermia` termina en **`error` a propósito** si queda
  cualquier incidencia de cálculo o error de emisión, para que se vea en
  `/admin/estado`, en `tareas_ejecuciones` y en Grafana. No es un fallo técnico
  por sí solo.
- Para separar un **bloqueo de datos** de un **fallo técnico**:
  - `dashboard_facturacion_incidencias_total{codigo}` cuenta incidencias de
    cálculo por código (`lecturas_incompletas`, `lecturas_desfasadas`,
    `contador_sin_vecino`, `contador_cambio_piso`). Son bloqueos de datos:
    corregir `contadores`/`vecinos` y la siguiente pasada las reintenta y borra
    la incidencia al crear el periodo.
  - Un fallo técnico aparece como `dashboard_facturacion_periodos_total{outcome="error"}`
    (`error_ultimo` en el periodo), errores de logs/Drive/SMTP o un log de
    error de la tarea en `/admin/estado`; no se arregla cambiando datos de
    lecturas.
- Revisar `/admin/facturacion` (periodos, incidencias, errores de correo) y el
  log de la última ejecución en `/admin/estado` antes de escalar. Una incidencia
  persistente mantiene la alerta de tarea en error como recordatorio diario
  hasta resolverla; no silenciar la alerta sin arreglar la causa.
- Métricas y logs de apoyo: `dashboard_facturacion_recibos_total{outcome}`,
  `dashboard_facturacion_reemisiones_total{outcome}`,
  `dashboard_facturacion_config_total{action}` y `dashboard_tareas_*{job="facturacion-aerotermia"}`.
  Los logs llevan `job`, `factura`, `periodo`, `recibo` y error, sin PDFs ni
  credenciales.
