-- 021: facturación de aerotermia, propiedad del dashboard.
-- Crea configuración, periodos, recibos e incidencias sin tocar tablas de n8n.

CREATE TABLE IF NOT EXISTS facturacion_config (
  id                          SMALLINT PRIMARY KEY CHECK (id = 1),
  linea_suministro_id         INTEGER NOT NULL REFERENCES lineas_suministro(id),
  porcentaje_fijo             NUMERIC(7,4) NOT NULL
                              CHECK (porcentaje_fijo >= 0 AND porcentaje_fijo <= 1),
  porcentaje_variable         NUMERIC(7,4) NOT NULL
                              CHECK (porcentaje_variable >= 0 AND porcentaje_variable <= 1),
  kwh_m3_acs                  NUMERIC(10,3) NOT NULL CHECK (kwh_m3_acs > 0),
  importe_m3_acs              NUMERIC(10,2) NOT NULL CHECK (importe_m3_acs >= 0),
  desplazamiento_dias_periodo SMALLINT NOT NULL
                              CHECK (desplazamiento_dias_periodo BETWEEN 0 AND 31),
  max_desfase_lectura_minutos SMALLINT NOT NULL
                              CHECK (max_desfase_lectura_minutos BETWEEN 1 AND 10080),
  max_intentos_email          SMALLINT NOT NULL
                              CHECK (max_intentos_email BETWEEN 1 AND 10),
  envio_email_activo          BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by                  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  CONSTRAINT facturacion_config_suma_porcentajes
    CHECK (ABS(porcentaje_fijo + porcentaje_variable - 1) <= 0.0001)
);

CREATE TABLE IF NOT EXISTS facturacion_periodos (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  factura_suministro_id      UUID NOT NULL UNIQUE REFERENCES facturas_suministro(id),
  numero_factura_electrica   VARCHAR(80) NOT NULL,
  periodo_impreso_inicio     DATE NOT NULL,
  periodo_impreso_fin        DATE NOT NULL,
  fecha_inicio               DATE NOT NULL,
  fecha_fin                  DATE NOT NULL,
  importe_factura_electrica  NUMERIC(12,2) NOT NULL,
  importe_total_fijo         NUMERIC(12,2) NOT NULL,
  importe_total_variable     NUMERIC(12,2) NOT NULL,
  kwh_total_calor            NUMERIC(14,3) NOT NULL,
  kwh_total_frio             NUMERIC(14,3) NOT NULL,
  kwh_total_acs              NUMERIC(14,3) NOT NULL,
  kwh_total_viviendas        NUMERIC(14,3) NOT NULL,
  m3_total_acs               NUMERIC(14,3) NOT NULL,
  importe_kwh                NUMERIC(12,6) NOT NULL,
  parametros                 JSONB NOT NULL,
  estado                     VARCHAR(12) NOT NULL
                             CHECK (estado IN ('calculado', 'emitido', 'error')),
  error_ultimo               TEXT,
  admin_email_estado         VARCHAR(16) NOT NULL DEFAULT 'no_aplica'
                             CHECK (admin_email_estado IN ('no_aplica', 'omitido', 'pendiente', 'enviado', 'error')),
  admin_email_intentos       SMALLINT NOT NULL DEFAULT 0,
  admin_email_enviado_at     TIMESTAMPTZ,
  admin_email_error          TEXT,
  reemision_pendiente        BOOLEAN NOT NULL DEFAULT FALSE,
  reemision_reenviar_email   BOOLEAN NOT NULL DEFAULT FALSE,
  reemision_motivo           TEXT,
  reemision_solicitada_at    TIMESTAMPTZ,
  reemitido_at               TIMESTAMPTZ,
  reemisiones                SMALLINT NOT NULL DEFAULT 0,
  reemision_error            TEXT,
  drive_folder_id            VARCHAR(120),
  drive_excel_file_id        VARCHAR(120),
  calculado_en               TIMESTAMPTZ,
  emitido_en                 TIMESTAMPTZ,
  updated_at                 TIMESTAMPTZ,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facturacion_periodos_estado
  ON facturacion_periodos (estado);
CREATE INDEX IF NOT EXISTS idx_facturacion_periodos_fecha_inicio
  ON facturacion_periodos (fecha_inicio DESC);

CREATE TABLE IF NOT EXISTS facturacion_recibos (
  id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  periodo_id                      UUID NOT NULL REFERENCES facturacion_periodos(id) ON DELETE CASCADE,
  id_factura                      VARCHAR(120) NOT NULL UNIQUE,
  piso                            VARCHAR(50) NOT NULL,
  nombre                          VARCHAR(255),
  email                           VARCHAR(255),
  enviar_email                    BOOLEAN NOT NULL DEFAULT FALSE,
  coeficiente_vivienda            NUMERIC(10,6) NOT NULL,
  porcentaje_coeficiente_vivienda NUMERIC(8,2) NOT NULL,
  device_identifications          JSONB NOT NULL DEFAULT '[]'::jsonb,
  device_position_ini             VARCHAR(255),
  device_position_fin             VARCHAR(255),
  lectura_inicio                  TIMESTAMPTZ NOT NULL,
  lectura_fin                     TIMESTAMPTZ NOT NULL,
  kwh_calor_inicial               NUMERIC(14,3),
  kwh_calor_final                 NUMERIC(14,3),
  kwh_frio_inicial                NUMERIC(14,3),
  kwh_frio_final                  NUMERIC(14,3),
  m3_acs_inicial                  NUMERIC(14,3),
  m3_acs_final                    NUMERIC(14,3),
  kwh_calor                       NUMERIC(14,3),
  kwh_frio                        NUMERIC(14,3),
  m3_acs                          NUMERIC(14,3),
  kwh_acs                         NUMERIC(14,3),
  importe_fijo                    NUMERIC(12,2),
  importe_variable_calor          NUMERIC(12,2),
  importe_variable_frio           NUMERIC(12,2),
  importe_variable_acs            NUMERIC(12,2),
  importe_acs                     NUMERIC(12,2),
  importe_total                   NUMERIC(12,2),
  drive_file_id                   VARCHAR(120),
  nombre_archivo                  VARCHAR(200),
  email_estado                    VARCHAR(16) NOT NULL DEFAULT 'no_aplica'
                                  CHECK (email_estado IN ('no_aplica', 'omitido', 'pendiente', 'enviado', 'error')),
  email_intentos                  SMALLINT NOT NULL DEFAULT 0,
  email_enviado_at                TIMESTAMPTZ,
  email_error                     TEXT,
  created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (periodo_id, piso)
);

CREATE INDEX IF NOT EXISTS idx_facturacion_recibos_periodo
  ON facturacion_recibos (periodo_id);
CREATE INDEX IF NOT EXISTS idx_facturacion_recibos_email_estado
  ON facturacion_recibos (email_estado)
  WHERE email_estado IN ('pendiente', 'error');

CREATE TABLE IF NOT EXISTS facturacion_incidencias (
  factura_suministro_id UUID PRIMARY KEY REFERENCES facturas_suministro(id) ON DELETE CASCADE,
  codigo                VARCHAR(40) NOT NULL,
  detalle               TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Semilla: valores vigentes en n8n y línea eléctrica de Aerotermia.
DO $$
DECLARE
  v_linea_id INTEGER;
  v_count    INTEGER;
BEGIN
  SELECT COUNT(*)
    INTO v_count
    FROM lineas_suministro
   WHERE tipo = 'electricidad' AND referencia = '898418392';

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Semilla 021: se esperaba exactamente una línea de Aerotermia (tipo=electricidad, referencia=898418392) y hay %', v_count;
  END IF;

  SELECT id
    INTO v_linea_id
    FROM lineas_suministro
   WHERE tipo = 'electricidad' AND referencia = '898418392';

  INSERT INTO facturacion_config
    (id, linea_suministro_id, porcentaje_fijo, porcentaje_variable,
     kwh_m3_acs, importe_m3_acs, desplazamiento_dias_periodo,
     max_desfase_lectura_minutos, max_intentos_email, envio_email_activo)
  VALUES
    (1, v_linea_id, 0.3000, 0.7000, 46.500, 2.00, 1, 720, 3, FALSE)
  ON CONFLICT (id) DO NOTHING;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api') THEN
    ALTER TABLE public.facturacion_config OWNER TO dashboard_api;
    ALTER TABLE public.facturacion_periodos OWNER TO dashboard_api;
    ALTER TABLE public.facturacion_recibos OWNER TO dashboard_api;
    ALTER TABLE public.facturacion_incidencias OWNER TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facturacion_config TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facturacion_periodos TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facturacion_recibos TO dashboard_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facturacion_incidencias TO dashboard_api;
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facturacion_config TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facturacion_periodos TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facturacion_recibos TO dashboard_api_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facturacion_incidencias TO dashboard_api_dev;
  END IF;
END
$$;
