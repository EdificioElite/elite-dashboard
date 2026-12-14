-- 017: corrige línea y periodo de facturas sin periodo (cargos puntuales).
--
-- Las facturas de "Actuaciones en la medida" (por ejemplo, un cambio de
-- potencia) no traen periodo de facturación. El parser/Gemini deja el
-- contrato en `datos.contrato` y, a veces, el CUPS en `referencia`; además
-- el periodo queda a NULL. Esta migración:
--   1. Asigna la línea eléctrica cuyo contrato coincide con `datos.contrato`.
--   2. Usa `fecha_emision` como periodo (inicio y fin) para que el cargo
--      aparezca en su mes en la tabla y las gráficas.
--
-- Es idempotente: solo toca filas con línea o periodo nulos.

UPDATE facturas_suministro f
   SET linea_id = l.id,
       updated_at = NOW()
  FROM lineas_suministro l
 WHERE f.linea_id IS NULL
   AND f.tipo = 'electricidad'
   AND l.tipo = 'electricidad'
   AND l.activa = TRUE
   AND f.datos->>'contrato' = l.referencia;

UPDATE facturas_suministro
   SET periodo_inicio = COALESCE(periodo_inicio, fecha_emision),
       periodo_fin = COALESCE(periodo_fin, fecha_emision),
       updated_at = NOW()
 WHERE (periodo_inicio IS NULL OR periodo_fin IS NULL)
   AND fecha_emision IS NOT NULL;
