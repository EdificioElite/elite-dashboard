-- 019: ejecuciones de tareas programadas, propiedad del dashboard.
-- Guarda las últimas ejecuciones con su error detallado y el log capturado.

CREATE TABLE IF NOT EXISTS tareas_ejecuciones (
  id             BIGSERIAL PRIMARY KEY,
  tarea          VARCHAR(64) NOT NULL,
  inicio         TIMESTAMPTZ NOT NULL,
  fin            TIMESTAMPTZ NOT NULL,
  duracion_ms    INTEGER NOT NULL,
  outcome        VARCHAR(16) NOT NULL CHECK (outcome IN ('success', 'error')),
  error_mensaje  TEXT,
  error_detalle  JSONB,
  log            JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tareas_ejecuciones_tarea_inicio
  ON tareas_ejecuciones (tarea, inicio DESC, id DESC);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    ALTER TABLE public.tareas_ejecuciones OWNER TO dashboard_api;
    GRANT SELECT, INSERT, DELETE ON TABLE public.tareas_ejecuciones TO dashboard_api;
    GRANT USAGE, SELECT ON SEQUENCE public.tareas_ejecuciones_id_seq TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT, DELETE ON TABLE public.tareas_ejecuciones TO dashboard_api_dev;
    GRANT USAGE, SELECT ON SEQUENCE public.tareas_ejecuciones_id_seq TO dashboard_api_dev;
  END IF;
END
$$;
