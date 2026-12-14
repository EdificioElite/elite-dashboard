-- 018: distingue facturas de consumo de cargos puntuales ("especiales").
--
-- Las facturas de "Actuaciones en la medida" (cambios de potencia, cargos
-- puntuales) no son facturas de consumo y no deben entrar en el reparto de
-- la facturación. Se marcan con `clase_factura = 'especial'`; el resto quedan
-- como `consumo` por defecto.
--
-- La migración 017 ya dejó esas filas con periodo_inicio = periodo_fin =
-- fecha_emision y sin consumo. El concepto de Gemini también permite
-- identificarlas si en el futuro cambia el periodo.

ALTER TABLE facturas_suministro
  ADD COLUMN IF NOT EXISTS clase_factura VARCHAR(12) NOT NULL DEFAULT 'consumo'
  CHECK (clase_factura IN ('consumo', 'especial'));

UPDATE facturas_suministro
   SET clase_factura = 'especial',
       updated_at = NOW()
 WHERE clase_factura = 'consumo'
   AND (
     datos->>'concepto' ILIKE '%actuaciones en la medida%'
     OR (
       tipo = 'electricidad'
       AND consumo IS NULL
       AND fecha_emision IS NOT NULL
       AND periodo_inicio = fecha_emision
       AND periodo_fin = fecha_emision
     )
   );
