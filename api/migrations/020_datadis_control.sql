-- 020: control de la ventana de 24 h de Datadis, propiedad del dashboard.
-- Guarda cuándo se consultó consumo por última vez (no las llamadas de login/suministros).

CREATE TABLE IF NOT EXISTS datadis_control (
  id                 SMALLINT PRIMARY KEY CHECK (id = 1),
  ultima_consulta_at TIMESTAMPTZ NOT NULL
);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    ALTER TABLE public.datadis_control OWNER TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE ON TABLE public.datadis_control TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE public.datadis_control TO dashboard_api_dev;
  END IF;
END
$$;
