import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db', () => ({ query: vi.fn() }));

import { query } from '../db';
import { validarParametrosFacturacion } from '../lib/facturacion/configuracion';
import {
  cargarConfiguracionFacturacion,
  guardarConfiguracionFacturacion,
} from '../lib/facturacion/repositorio';
import type { ParametrosFacturacion } from '../lib/facturacion/tipos';

const mockQuery = query as ReturnType<typeof vi.fn>;

const VALIDA: ParametrosFacturacion = {
  lineaSuministroId: 1,
  porcentajeFijo: 0.3,
  porcentajeVariable: 0.7,
  kwhM3Acs: 46.5,
  importeM3Acs: 2,
  desplazamientoDiasPeriodo: 1,
  maxDesfaseLecturaMinutos: 720,
  maxIntentosEmail: 3,
  envioEmailActivo: false,
};

describe('validación de configuración de facturación', () => {
  it('acepta una entrada válida', () => {
    const resultado = validarParametrosFacturacion({ ...VALIDA });

    expect(resultado).toEqual({ ok: true, valores: VALIDA });
  });

  it('rechaza una entrada que no es un objeto', () => {
    expect(validarParametrosFacturacion(null).ok).toBe(false);
    expect(validarParametrosFacturacion('texto').ok).toBe(false);
    expect(validarParametrosFacturacion([]).ok).toBe(false);
  });

  it('rechaza campos faltantes', () => {
    const { kwhM3Acs: _omitido, ...sinKwh } = VALIDA;
    const resultado = validarParametrosFacturacion(sinKwh);

    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.error).toContain('kwhM3Acs');
  });

  it('rechaza porcentajes fuera de 0..1', () => {
    expect(
      validarParametrosFacturacion({ ...VALIDA, porcentajeFijo: -0.1, porcentajeVariable: 1.1 }).ok,
    ).toBe(false);
    expect(
      validarParametrosFacturacion({ ...VALIDA, porcentajeFijo: 1.2, porcentajeVariable: -0.2 }).ok,
    ).toBe(false);
  });

  it('rechaza suma de porcentajes distinta de 1 fuera de tolerancia', () => {
    expect(
      validarParametrosFacturacion({ ...VALIDA, porcentajeFijo: 0.3, porcentajeVariable: 0.699 }).ok,
    ).toBe(false);
    // Diferencia exactamente en la tolerancia: se acepta.
    expect(
      validarParametrosFacturacion({
        ...VALIDA,
        porcentajeFijo: 0.3,
        porcentajeVariable: 0.7001,
      }).ok,
    ).toBe(true);
  });

  it('rechaza kwhM3Acs menor o igual que 0', () => {
    expect(validarParametrosFacturacion({ ...VALIDA, kwhM3Acs: 0 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, kwhM3Acs: -1 }).ok).toBe(false);
  });

  it('rechaza importeM3Acs negativo y acepta 0', () => {
    expect(validarParametrosFacturacion({ ...VALIDA, importeM3Acs: -0.01 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, importeM3Acs: 0 }).ok).toBe(true);
  });

  it('valida desplazamientoDiasPeriodo entre 0 y 31 entero', () => {
    expect(validarParametrosFacturacion({ ...VALIDA, desplazamientoDiasPeriodo: 0 }).ok).toBe(true);
    expect(validarParametrosFacturacion({ ...VALIDA, desplazamientoDiasPeriodo: 31 }).ok).toBe(true);
    expect(validarParametrosFacturacion({ ...VALIDA, desplazamientoDiasPeriodo: 32 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, desplazamientoDiasPeriodo: -1 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, desplazamientoDiasPeriodo: 1.5 }).ok).toBe(false);
  });

  it('valida maxDesfaseLecturaMinutos entre 1 y 10080 entero', () => {
    expect(validarParametrosFacturacion({ ...VALIDA, maxDesfaseLecturaMinutos: 1 }).ok).toBe(true);
    expect(validarParametrosFacturacion({ ...VALIDA, maxDesfaseLecturaMinutos: 10080 }).ok).toBe(true);
    expect(validarParametrosFacturacion({ ...VALIDA, maxDesfaseLecturaMinutos: 0 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, maxDesfaseLecturaMinutos: 10081 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, maxDesfaseLecturaMinutos: 720.5 }).ok).toBe(false);
  });

  it('valida maxIntentosEmail entre 1 y 10 entero', () => {
    expect(validarParametrosFacturacion({ ...VALIDA, maxIntentosEmail: 1 }).ok).toBe(true);
    expect(validarParametrosFacturacion({ ...VALIDA, maxIntentosEmail: 10 }).ok).toBe(true);
    expect(validarParametrosFacturacion({ ...VALIDA, maxIntentosEmail: 0 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, maxIntentosEmail: 11 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, maxIntentosEmail: 2.5 }).ok).toBe(false);
  });

  it('valida lineaSuministroId entera positiva', () => {
    expect(validarParametrosFacturacion({ ...VALIDA, lineaSuministroId: 0 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, lineaSuministroId: -2 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, lineaSuministroId: 1.5 }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, lineaSuministroId: '1' }).ok).toBe(false);
  });

  it('exige envioEmailActivo booleano', () => {
    expect(validarParametrosFacturacion({ ...VALIDA, envioEmailActivo: 'false' }).ok).toBe(false);
    expect(validarParametrosFacturacion({ ...VALIDA, envioEmailActivo: true }).ok).toBe(true);
  });
});

describe('repositorio de configuración de facturación', () => {
  beforeEach(() => vi.resetAllMocks());

  const fila = {
    linea_suministro_id: 1,
    porcentaje_fijo: '0.3000',
    porcentaje_variable: '0.7000',
    kwh_m3_acs: '46.500',
    importe_m3_acs: '2.00',
    desplazamiento_dias_periodo: 1,
    max_desfase_lectura_minutos: 720,
    max_intentos_email: 3,
    envio_email_activo: false,
  };

  it('carga la fila única y la traduce a camelCase', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [fila] });

    const configuracion = await cargarConfiguracionFacturacion();

    const [sql] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturacion_config');
    expect(sql).toContain('WHERE id = 1');
    expect(configuracion).toEqual(VALIDA);
  });

  it('falla si no existe la fila de configuración', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await expect(cargarConfiguracionFacturacion()).rejects.toThrow(/configuraci/i);
  });

  it('guarda la configuración con UPDATE y updated_by', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ ...fila, porcentaje_fijo: '0.4000', porcentaje_variable: '0.6000' }],
    });

    const guardada = await guardarConfiguracionFacturacion(
      { ...VALIDA, porcentajeFijo: 0.4, porcentajeVariable: 0.6 },
      42,
    );

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE facturacion_config');
    expect(sql).toContain('updated_at = NOW()');
    expect(sql).toContain('updated_by = $10');
    expect(sql).toContain('WHERE id = 1');
    expect(params).toEqual([
      1,
      0.4,
      0.6,
      46.5,
      2,
      1,
      720,
      3,
      false,
      42,
    ]);
    expect(guardada).toEqual({ ...VALIDA, porcentajeFijo: 0.4, porcentajeVariable: 0.6 });
  });

  it('rechaza valores inválidos antes de ejecutar el UPDATE', async () => {
    await expect(
      guardarConfiguracionFacturacion({ ...VALIDA, porcentajeFijo: 2 }, 42),
    ).rejects.toThrow(/porcentajeFijo/i);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('falla si el UPDATE no devuelve la fila', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await expect(guardarConfiguracionFacturacion(VALIDA, 42)).rejects.toThrow(/configuraci/i);
  });
});

describe('migración 021: facturación de aerotermia', () => {
  const sql = readFileSync(
    resolve(__dirname, '../../migrations/021_facturacion_aerotermia.sql'),
    'utf8',
  );
  const compacto = sql.replace(/\s+/g, ' ');

  it('define las cuatro tablas de facturación', () => {
    expect(compacto).toMatch(/CREATE TABLE IF NOT EXISTS facturacion_config/i);
    expect(compacto).toMatch(/CREATE TABLE IF NOT EXISTS facturacion_periodos/i);
    expect(compacto).toMatch(/CREATE TABLE IF NOT EXISTS facturacion_recibos/i);
    expect(compacto).toMatch(/CREATE TABLE IF NOT EXISTS facturacion_incidencias/i);
  });

  it('incluye las columnas y checks de configuración', () => {
    for (const columna of [
      'linea_suministro_id',
      'porcentaje_fijo',
      'porcentaje_variable',
      'kwh_m3_acs',
      'importe_m3_acs',
      'desplazamiento_dias_periodo',
      'max_desfase_lectura_minutos',
      'max_intentos_email',
      'envio_email_activo',
      'updated_at',
      'updated_by',
    ]) {
      expect(compacto).toContain(columna);
    }
    expect(compacto).toMatch(/CHECK \(id = 1\)/i);
    expect(compacto).toContain('REFERENCES lineas_suministro(id)');
    expect(compacto).toMatch(/porcentaje_fijo.*>= 0.*<= 1/i);
    expect(compacto).toMatch(/desplazamiento_dias_periodo.*BETWEEN 0 AND 31/i);
    expect(compacto).toMatch(/max_desfase_lectura_minutos.*BETWEEN 1 AND 10080/i);
    expect(compacto).toMatch(/max_intentos_email.*BETWEEN 1 AND 10/i);
    expect(compacto).toContain('envio_email_activo BOOLEAN NOT NULL DEFAULT FALSE');
    expect(compacto).toMatch(/updated_by INTEGER REFERENCES usuarios\(id\) ON DELETE SET NULL/i);
  });

  it('incluye columnas de periodos, recibos e incidencias', () => {
    for (const columna of [
      'factura_suministro_id UUID NOT NULL UNIQUE REFERENCES facturas_suministro(id)',
      'numero_factura_electrica',
      'periodo_impreso_inicio',
      'periodo_impreso_fin',
      'fecha_inicio',
      'fecha_fin',
      'importe_factura_electrica',
      'importe_total_fijo',
      'importe_total_variable',
      'kwh_total_calor',
      'kwh_total_frio',
      'kwh_total_acs',
      'kwh_total_viviendas',
      'm3_total_acs',
      'importe_kwh',
      'parametros JSONB NOT NULL',
      'error_ultimo',
      'admin_email_estado',
      'admin_email_intentos',
      'admin_email_enviado_at',
      'admin_email_error',
      'reemision_pendiente',
      'reemision_reenviar_email',
      'reemision_motivo',
      'reemision_solicitada_at',
      'reemitido_at',
      'reemisiones',
      'reemision_error',
      'drive_folder_id',
      'drive_excel_file_id',
      'calculado_en',
      'emitido_en',
      'updated_at',
      'created_at',
    ]) {
      expect(compacto).toContain(columna);
    }
    for (const columna of [
      'periodo_id UUID NOT NULL REFERENCES facturacion_periodos(id) ON DELETE CASCADE',
      'id_factura VARCHAR(120) NOT NULL UNIQUE',
      'piso VARCHAR(50) NOT NULL',
      'enviar_email BOOLEAN NOT NULL DEFAULT FALSE',
      'coeficiente_vivienda NUMERIC(10,6) NOT NULL',
      'porcentaje_coeficiente_vivienda NUMERIC(8,2) NOT NULL',
      "device_identifications JSONB NOT NULL DEFAULT '[]'::jsonb",
      'lectura_inicio TIMESTAMPTZ NOT NULL',
      'lectura_fin TIMESTAMPTZ NOT NULL',
      'importe_total',
      'drive_file_id',
      'nombre_archivo',
      'email_estado',
      'email_intentos',
      'email_enviado_at',
      'email_error',
    ]) {
      expect(compacto).toContain(columna);
    }
    expect(compacto).toContain('factura_suministro_id UUID PRIMARY KEY REFERENCES facturas_suministro(id) ON DELETE CASCADE');
    expect(compacto).toMatch(/codigo VARCHAR\(40\) NOT NULL/i);
    expect(compacto).toContain('detalle TEXT');
    expect(compacto).toContain("estado IN ('calculado', 'emitido', 'error')");
    expect(compacto).toContain(
      "admin_email_estado IN ('no_aplica', 'omitido', 'pendiente', 'enviado', 'error')",
    );
    expect(compacto).toContain(
      "email_estado IN ('no_aplica', 'omitido', 'pendiente', 'enviado', 'error')",
    );
    expect(compacto).toMatch(/UNIQUE \(periodo_id, piso\)/i);
  });

  it('crea índices de periodos y recibos', () => {
    expect(compacto).toMatch(/CREATE INDEX IF NOT EXISTS idx_facturacion_periodos_estado ON facturacion_periodos \(estado\)/i);
    expect(compacto).toMatch(/CREATE INDEX IF NOT EXISTS idx_facturacion_periodos_fecha_inicio ON facturacion_periodos \(fecha_inicio DESC\)/i);
    expect(compacto).toMatch(/CREATE INDEX IF NOT EXISTS idx_facturacion_recibos_periodo ON facturacion_recibos \(periodo_id\)/i);
    expect(compacto).toMatch(/CREATE INDEX IF NOT EXISTS idx_facturacion_recibos_email_estado ON facturacion_recibos \(email_estado\) WHERE email_estado IN \('pendiente', 'error'\)/i);
  });

  it('aplica permisos a dashboard_api y dashboard_api_dev', () => {
    expect(compacto).toContain("IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api')");
    expect(compacto).toContain("IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_api_dev')");
    for (const tabla of [
      'facturacion_config',
      'facturacion_periodos',
      'facturacion_recibos',
      'facturacion_incidencias',
    ]) {
      expect(compacto).toContain(`ALTER TABLE public.${tabla} OWNER TO dashboard_api`);
      expect(compacto).toContain(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${tabla} TO dashboard_api`);
      expect(compacto).toContain(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${tabla} TO dashboard_api_dev`);
    }
  });

  it('inserta la semilla localizando la línea de Aerotermia y valida que sea única', () => {
    expect(compacto).toContain("tipo = 'electricidad' AND referencia = '898418392'");
    expect(compacto).toMatch(/IF v_count <> 1 THEN[\s\S]*RAISE EXCEPTION/i);
    expect(compacto).toMatch(
      /INSERT INTO facturacion_config[\s\S]*0\.3000,\s*0\.7000,\s*46\.500,\s*2\.00,\s*1,\s*720,\s*3,\s*FALSE/i,
    );
  });
});
