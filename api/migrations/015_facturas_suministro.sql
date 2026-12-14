-- 015: facturas de suministros por email, propiedad del dashboard.
-- Aditiva: no toca facturaelectrica ni las tablas de n8n.

CREATE TABLE IF NOT EXISTS lineas_suministro (
  id            SERIAL PRIMARY KEY,
  tipo          VARCHAR(20) NOT NULL CHECK (tipo IN ('electricidad','internet','agua')),
  referencia    VARCHAR(80) NOT NULL DEFAULT '',
  nombre        VARCHAR(80) NOT NULL,
  carpeta_drive TEXT NOT NULL,
  color         VARCHAR(7),
  activa        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tipo, referencia)
);

CREATE TABLE IF NOT EXISTS reglas_correo (
  id                    SERIAL PRIMARY KEY,
  nombre                VARCHAR(80) NOT NULL UNIQUE,
  activa                BOOLEAN NOT NULL DEFAULT TRUE,
  tipo                  VARCHAR(20) NOT NULL CHECK (tipo IN ('electricidad','internet','agua')),
  proveedor             VARCHAR(40) NOT NULL,
  remitente             TEXT,
  asunto                TEXT,
  carpeta_imap          TEXT,
  modo                  VARCHAR(10) NOT NULL CHECK (modo IN ('adjunto','enlace')),
  adjunto_patron        TEXT,
  enlace_selector       TEXT,
  parser                VARCHAR(40) NOT NULL,
  prioridad             SMALLINT NOT NULL DEFAULT 100,
  ultima_sincronizacion TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS facturas_suministro (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clave            TEXT NOT NULL UNIQUE,
  tipo             VARCHAR(20) NOT NULL,
  proveedor        VARCHAR(40) NOT NULL,
  linea_id         INTEGER REFERENCES lineas_suministro(id),
  numero_factura   VARCHAR(80),
  referencia       VARCHAR(80),
  periodo_inicio   DATE,
  periodo_fin      DATE,
  fecha_emision    DATE,
  importe          NUMERIC(12,2),
  moneda           CHAR(3) NOT NULL DEFAULT 'EUR',
  consumo          NUMERIC(14,3),
  unidad_consumo   VARCHAR(8) CHECK (unidad_consumo IN ('kWh','m3')),
  drive_file_id    VARCHAR(120),
  nombre_archivo   VARCHAR(200),
  email_message_id TEXT,
  estado           VARCHAR(12) NOT NULL DEFAULT 'procesada'
                   CHECK (estado IN ('procesada','revisar','error')),
  motivo_estado    TEXT,
  datos            JSONB NOT NULL DEFAULT '{}',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facturas_suministro_tipo_periodo
  ON facturas_suministro (tipo, periodo_inicio DESC);
CREATE INDEX IF NOT EXISTS idx_facturas_suministro_linea_periodo
  ON facturas_suministro (linea_id, periodo_inicio DESC);
CREATE INDEX IF NOT EXISTS idx_facturas_suministro_revisar
  ON facturas_suministro (estado) WHERE estado <> 'procesada';
CREATE INDEX IF NOT EXISTS idx_facturas_suministro_datos
  ON facturas_suministro USING GIN (datos);
CREATE INDEX IF NOT EXISTS idx_facturas_suministro_email
  ON facturas_suministro (email_message_id);

CREATE TABLE IF NOT EXISTS emails_procesados (
  message_id   TEXT PRIMARY KEY,
  regla_id     INTEGER REFERENCES reglas_correo(id) ON DELETE SET NULL,
  fecha_correo TIMESTAMPTZ,
  remitente    TEXT,
  asunto       TEXT,
  estado       VARCHAR(12) NOT NULL CHECK (estado IN ('procesado','ignorado','error')),
  motivo       TEXT,
  intentos     SMALLINT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO lineas_suministro (tipo, referencia, nombre, carpeta_drive, color) VALUES
  ('electricidad','898418392','Aerotermia','Electricidad/Aerotermia','#A6754B'),
  ('electricidad','898417788','Garaje','Electricidad/Garaje','#5D7A4A'),
  ('electricidad','898418252','Alumbrado','Electricidad/Alumbrado','#C9A87C'),
  ('electricidad','898417983','Socorro','Electricidad/Socorro','#4A5F7A'),
  ('internet','','Internet','Internet','#4A5F7A')
ON CONFLICT (tipo, referencia) DO NOTHING;

INSERT INTO reglas_correo
  (nombre, activa, tipo, proveedor, remitente, asunto, modo, adjunto_patron,
   enlace_selector, parser, prioridad)
VALUES
  ('Eléctrica Iberdrola', TRUE, 'electricidad', 'iberdrola', 'iberdrola', 'factura',
   'adjunto', '\.pdf$', NULL, 'iberdrola-electricidad', 10),
  ('Internet Excom', TRUE, 'internet', 'excom', 'excom', 'factura',
   'enlace', NULL, 'a[title="Ver Factura"]', 'excom-internet', 20),
  ('Agua Canal', FALSE, 'agua', 'canal', 'canal', 'Notificación factura electrónica',
   'adjunto', '\.pdf$', NULL, 'canal-agua', 30)
ON CONFLICT (nombre) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    GRANT SELECT, INSERT, UPDATE ON public.facturas_suministro TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reglas_correo TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.lineas_suministro TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE ON public.emails_procesados TO dashboard_api;
    GRANT USAGE, SELECT ON SEQUENCE public.reglas_correo_id_seq TO dashboard_api;
    GRANT USAGE, SELECT ON SEQUENCE public.lineas_suministro_id_seq TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON public.facturas_suministro TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reglas_correo TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.lineas_suministro TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE ON public.emails_procesados TO dashboard_api_dev;
    GRANT USAGE, SELECT ON SEQUENCE public.reglas_correo_id_seq TO dashboard_api_dev;
    GRANT USAGE, SELECT ON SEQUENCE public.lineas_suministro_id_seq TO dashboard_api_dev;
  END IF;
END
$$;
