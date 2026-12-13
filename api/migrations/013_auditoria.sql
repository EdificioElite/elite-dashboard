-- 013: auditoría de acciones de administración.
-- Tabla append-only por convención: la API solo inserta y lee.
-- La aplica el init-container con migrator/migrator_dev.

CREATE TABLE IF NOT EXISTS auditoria (
  id             BIGSERIAL PRIMARY KEY,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_user_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  actor_email    TEXT NOT NULL,
  actor_role     VARCHAR(20) NOT NULL,
  action         VARCHAR(40) NOT NULL,
  entity_type    VARCHAR(20) NOT NULL,
  entity_id      TEXT,
  details        JSONB,
  ip             TEXT
);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    ALTER TABLE public.auditoria OWNER TO dashboard_api;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_auditoria_created_at ON auditoria (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_actor ON auditoria (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_auditoria_entity ON auditoria (entity_type, entity_id);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    GRANT SELECT, INSERT ON TABLE public.auditoria TO dashboard_api;
    GRANT USAGE, SELECT ON SEQUENCE public.auditoria_id_seq TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT ON TABLE public.auditoria TO dashboard_api_dev;
    GRANT USAGE, SELECT ON SEQUENCE public.auditoria_id_seq TO dashboard_api_dev;
  END IF;
END
$$;
