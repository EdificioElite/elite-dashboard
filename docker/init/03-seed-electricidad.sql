-- Seed de desarrollo/e2e de consumos eléctricos: 4 CUPS × 30 días × 24 h.
INSERT INTO consumos_electricos (cups, fecha, hora, consumption_kwh, obtain_method)
SELECT c.cups, (CURRENT_DATE - d.n)::date, h.n,
       ROUND((1 + (h.n % 5) + (d.n % 3) * 0.5)::numeric, 2),
       CASE WHEN h.n = 3 AND d.n % 7 = 0 THEN 'Estimada' ELSE 'Real' END
FROM (VALUES
  ('ES0022000001264285YP1P'),
  ('ES0022000001333429EZ1P'),
  ('ES0022000001333430ES1P'),
  ('ES0022000001333432EV1P')
) AS c(cups)
CROSS JOIN generate_series(0, 29) AS d(n)
CROSS JOIN generate_series(1, 24) AS h(n)
ON CONFLICT (cups, fecha, hora) DO NOTHING;
