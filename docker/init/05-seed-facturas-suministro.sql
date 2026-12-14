-- Seed de facturas de suministros para desarrollo/e2e.
-- NO ejecutar en produccion: solo dev local y docker-compose e2e.
-- Idempotente: `ON CONFLICT (clave) DO NOTHING`.
--
-- `drive_file_id` es ficticio a proposito. La API calcula `tiene_pdf` con
-- `drive_file_id IS NOT NULL`, asi que la tabla pinta el boton de descarga,
-- pero el id no existe en Google Drive. El e2e solo comprueba que el control
-- existe y nunca lo pulsa: la descarga real iria contra Drive.

INSERT INTO facturas_suministro (
  clave, tipo, proveedor, linea_id, numero_factura, referencia,
  periodo_inicio, periodo_fin, fecha_emision, importe, consumo,
  unidad_consumo, drive_file_id, nombre_archivo, estado, datos
)
VALUES
  -- Internet: dos facturas, una por mes, para que el e2e tenga tabla y
  -- resumen. Importes fijos para que el spec pueda afirmarlos.
  ('internet:2026-11', 'internet', 'excom',
   (SELECT id FROM lineas_suministro WHERE tipo = 'internet' AND referencia = ''),
   'EX-2026-11', '',
   '2026-11-01', '2026-11-30', '2026-11-01', 59.90, NULL,
   NULL, 'e2e-drive-internet-2026-11', 'factura-internet-2026-11.pdf',
   'procesada', '{"seed": true}'::jsonb),
  ('internet:2026-12', 'internet', 'excom',
   (SELECT id FROM lineas_suministro WHERE tipo = 'internet' AND referencia = ''),
   'EX-2026-12', '',
   '2026-12-01', '2026-12-31', '2026-12-01', 62.70, NULL,
   NULL, 'e2e-drive-internet-2026-12', 'factura-internet-2026-12.pdf',
   'procesada', '{"seed": true}'::jsonb),

  -- Electricidad: una factura por linea (noviembre de 2026) con `datos`
  -- minimos. Hoy ninguna pagina las pinta, pero la ingesta y el futuro listado
  -- de Electricidad las necesitaran.
  ('electricidad:898418392:2026-11', 'electricidad', 'iberdrola',
   (SELECT id FROM lineas_suministro WHERE tipo = 'electricidad' AND referencia = '898418392'),
   'IB-898418392-2026-11', '898418392',
   '2026-11-01', '2026-11-30', '2026-11-01', 412.35, 2180.500,
   'kWh', 'e2e-drive-aerotermia-2026-11', 'factura-aerotermia-2026-11.pdf',
   'procesada', '{"seed": true}'::jsonb),
  ('electricidad:898417788:2026-11', 'electricidad', 'iberdrola',
   (SELECT id FROM lineas_suministro WHERE tipo = 'electricidad' AND referencia = '898417788'),
   'IB-898417788-2026-11', '898417788',
   '2026-11-01', '2026-11-30', '2026-11-01', 38.20, 210.000,
   'kWh', 'e2e-drive-garaje-2026-11', 'factura-garaje-2026-11.pdf',
   'procesada', '{"seed": true}'::jsonb),
  ('electricidad:898418252:2026-11', 'electricidad', 'iberdrola',
   (SELECT id FROM lineas_suministro WHERE tipo = 'electricidad' AND referencia = '898418252'),
   'IB-898418252-2026-11', '898418252',
   '2026-11-01', '2026-11-30', '2026-11-01', 51.75, 285.000,
   'kWh', 'e2e-drive-alumbrado-2026-11', 'factura-alumbrado-2026-11.pdf',
   'procesada', '{"seed": true}'::jsonb),
  ('electricidad:898417983:2026-11', 'electricidad', 'iberdrola',
   (SELECT id FROM lineas_suministro WHERE tipo = 'electricidad' AND referencia = '898417983'),
   'IB-898417983-2026-11', '898417983',
   '2026-11-01', '2026-11-30', '2026-11-01', 12.40, 68.000,
   'kWh', 'e2e-drive-socorro-2026-11', 'factura-socorro-2026-11.pdf',
   'procesada', '{"seed": true}'::jsonb)
ON CONFLICT (clave) DO NOTHING;
