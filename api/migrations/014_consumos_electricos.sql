-- 014: consumo eléctrico horario de Datadis, propiedad del dashboard.
-- La tabla es aditiva; el histórico se copia a mano desde public.consumos.

CREATE TABLE IF NOT EXISTS consumos_electricos (
  cups                        VARCHAR(32) NOT NULL,
  fecha                       DATE NOT NULL,
  hora                        SMALLINT NOT NULL CHECK (hora BETWEEN 1 AND 24),
  consumption_kwh             NUMERIC(12,4),
  obtain_method               VARCHAR(32),
  surplus_energy_kwh          NUMERIC(12,4),
  generation_energy_kwh       NUMERIC(12,4),
  self_consumption_energy_kwh NUMERIC(12,4),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (cups, fecha, hora)
);

CREATE INDEX IF NOT EXISTS idx_consumos_electricos_fecha
  ON consumos_electricos (fecha DESC, cups);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    GRANT SELECT, INSERT, UPDATE ON public.consumos_electricos TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON public.consumos_electricos TO dashboard_api_dev;
  END IF;
END
$$;
