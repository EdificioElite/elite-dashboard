-- Seed de facturación de aerotermia para desarrollo/e2e.
-- NO ejecutar en producción: solo dev local y docker-compose e2e.
-- Idempotente (`ON CONFLICT DO NOTHING`). Sin datos personales reales.
--
-- Usa la factura de suministro de Aerotermia de
-- `05-seed-facturas-suministro.sql` (noviembre 2026, 412,35 €) y crea un
-- periodo emitido con dos recibos de ejemplo.
--
-- `numero_factura_electrica` = 'FE-2026-11' (fila de
-- `04-seed-facturaelectrica.sql` con `facturada = true`): `enviado_por_n8n` no
-- es una columna, se calcula con EXISTS contra `facturaelectrica`, así que este
-- periodo se pinta como "Enviado por n8n" sin tocar las tablas de n8n.
--
-- `drive_file_id` es ficticio a propósito (igual que en 05); el e2e solo
-- comprueba los datos y nunca descarga el PDF.
--
-- Estados de correo: el envío está desactivado en la configuración semilla,
-- por eso el recibo con `enviar_email = true` queda `omitido` y el resto
-- `no_aplica` (y el resumen admin también `omitido`).

INSERT INTO facturacion_periodos (
  factura_suministro_id,
  numero_factura_electrica,
  periodo_impreso_inicio,
  periodo_impreso_fin,
  fecha_inicio,
  fecha_fin,
  importe_factura_electrica,
  importe_total_fijo,
  importe_total_variable,
  kwh_total_calor,
  kwh_total_frio,
  kwh_total_acs,
  kwh_total_viviendas,
  m3_total_acs,
  importe_kwh,
  parametros,
  estado,
  admin_email_estado,
  drive_folder_id,
  drive_excel_file_id,
  calculado_en,
  emitido_en,
  updated_at
)
SELECT
  fs.id,
  'FE-2026-11',
  fs.periodo_inicio,
  fs.periodo_fin,
  fs.periodo_inicio + c.desplazamiento_dias_periodo,
  fs.periodo_fin + c.desplazamiento_dias_periodo,
  fs.importe,
  123.71,
  288.65,
  1200.000,
  250.000,
  500.000,
  1950,
  10.750,
  0.148033,
  jsonb_build_object(
    'lineaSuministroId', c.linea_suministro_id,
    'porcentajeFijo', c.porcentaje_fijo,
    'porcentajeVariable', c.porcentaje_variable,
    'kwhM3Acs', c.kwh_m3_acs,
    'importeM3Acs', c.importe_m3_acs,
    'desplazamientoDiasPeriodo', c.desplazamiento_dias_periodo,
    'maxDesfaseLecturaMinutos', c.max_desfase_lectura_minutos,
    'maxIntentosEmail', c.max_intentos_email,
    'envioEmailActivo', c.envio_email_activo
  ),
  'emitido',
  'omitido',
  'e2e-drive-facturacion-2026-11',
  'e2e-drive-facturacion-2026-11.xlsx',
  NOW(),
  NOW(),
  NOW()
FROM facturas_suministro fs
JOIN facturacion_config c
  ON c.id = 1
 AND fs.linea_id = c.linea_suministro_id
WHERE fs.clave = 'electricidad:898418392:2026-11'
ON CONFLICT DO NOTHING;

INSERT INTO facturacion_recibos (
  periodo_id,
  id_factura,
  piso,
  nombre,
  email,
  enviar_email,
  coeficiente_vivienda,
  porcentaje_coeficiente_vivienda,
  device_identifications,
  device_position_ini,
  device_position_fin,
  lectura_inicio,
  lectura_fin,
  kwh_calor_inicial,
  kwh_calor_final,
  kwh_frio_inicial,
  kwh_frio_final,
  m3_acs_inicial,
  m3_acs_final,
  kwh_calor,
  kwh_frio,
  m3_acs,
  kwh_acs,
  importe_fijo,
  importe_variable_calor,
  importe_variable_frio,
  importe_variable_acs,
  importe_acs,
  importe_total,
  drive_file_id,
  nombre_archivo,
  email_estado
)
SELECT
  p.id,
  r.id_factura,
  r.piso,
  r.nombre,
  r.email,
  r.enviar_email,
  r.coeficiente_vivienda,
  r.porcentaje_coeficiente_vivienda,
  r.device_identifications,
  r.device_position_ini,
  r.device_position_fin,
  '2026-11-02T00:00:00+01:00'::timestamptz,
  '2026-12-01T00:00:00+01:00'::timestamptz,
  r.kwh_calor_inicial,
  r.kwh_calor_final,
  r.kwh_frio_inicial,
  r.kwh_frio_final,
  r.m3_acs_inicial,
  r.m3_acs_final,
  r.kwh_calor,
  r.kwh_frio,
  r.m3_acs,
  r.kwh_acs,
  r.importe_fijo,
  r.importe_variable_calor,
  r.importe_variable_frio,
  r.importe_variable_acs,
  r.importe_acs,
  r.importe_total,
  r.drive_file_id,
  r.nombre_archivo,
  r.email_estado
FROM facturacion_periodos p
JOIN facturas_suministro fs
  ON fs.id = p.factura_suministro_id
CROSS JOIN (
  VALUES
    (
      'IB-898418392-2026-11-1A', '1A', 'Vecino 1A', 'vecino1a@elite.com', TRUE,
      0.200000, 20.00, '["DEVID001"]'::jsonb, '1A', '1A',
      12000, 12240, 4000, 4050, 100.000, 102.150,
      240, 50, 2.150, 100,
      24.74, 35.53, 7.41, 14.81, 4.30, 86.79,
      'e2e-drive-recibo-aerotermia-1A-2026-11',
      'IB-898418392-2026-11-1A.pdf', 'omitido'
    ),
    (
      'IB-898418392-2026-11-2A', '2A', 'Vecino 2A', 'vecino2a@elite.com', FALSE,
      0.200000, 20.00, '["DEVID002"]'::jsonb, '2A', '2A',
      15000, 15260, 3000, 3045, 80.000, 81.850,
      260, 45, 1.850, 86,
      24.74, 38.49, 6.67, 12.74, 3.70, 86.34,
      'e2e-drive-recibo-aerotermia-2A-2026-11',
      'IB-898418392-2026-11-2A.pdf', 'no_aplica'
    )
) AS r(
  id_factura, piso, nombre, email, enviar_email,
  coeficiente_vivienda, porcentaje_coeficiente_vivienda,
  device_identifications, device_position_ini, device_position_fin,
  kwh_calor_inicial, kwh_calor_final, kwh_frio_inicial, kwh_frio_final,
  m3_acs_inicial, m3_acs_final,
  kwh_calor, kwh_frio, m3_acs, kwh_acs,
  importe_fijo, importe_variable_calor, importe_variable_frio,
  importe_variable_acs, importe_acs, importe_total,
  drive_file_id, nombre_archivo, email_estado
)
WHERE fs.clave = 'electricidad:898418392:2026-11'
ON CONFLICT DO NOTHING;
