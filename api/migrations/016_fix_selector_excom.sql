-- 016: repara la regla sembrada de Excom.
--
-- La migración 015 sembró `modo = 'enlace'` sin `enlace_selector`, así que la
-- ingesta llamaba a `extraerPDFDeEnlace(html, null, …)` y todos los correos de
-- Excom acababan como `ignorado`/`sin PDF`. El selector es el mismo que usa el
-- workflow de n8n (`Email Factura Internet.json`).

UPDATE reglas_correo
   SET enlace_selector = 'a[title="Ver Factura"]',
       updated_at = NOW()
 WHERE nombre = 'Internet Excom'
   AND modo = 'enlace'
   AND enlace_selector IS NULL;
