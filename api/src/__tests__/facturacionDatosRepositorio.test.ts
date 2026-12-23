import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db', () => ({ query: vi.fn() }));

import { query } from '../db';
import {
  cargarFacturaelectricaHistorica,
  cargarFacturasHistoricas,
  cargarLecturasDispositivos,
  cargarVecinosFacturacion,
  facturaYaFacturadaPorN8n,
  listarFacturasFacturables,
  obtenerFacturaFacturable,
  ventanaLecturasMadrid,
} from '../lib/facturacion/repositorio';

const mockQuery = query as ReturnType<typeof vi.fn>;

const ESCRITURA_SQL = /\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CREATE)\b/i;

describe('facturación: ventana de lecturas', () => {
  beforeEach(() => vi.resetAllMocks());

  it('calcula inicio y fin en SQL con Europe/Madrid y ambos parámetros', async () => {
    const inicio = new Date('2026-10-31T23:00:00.000Z');
    const fin = new Date('2026-11-30T23:00:00.000Z');
    mockQuery.mockResolvedValueOnce({ rows: [{ inicio, fin }] });

    const ventana = await ventanaLecturasMadrid('2026-11-01', '2026-12-01');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain("($1::date::timestamp AT TIME ZONE 'Europe/Madrid')");
    expect(sql).toContain("($2::date::timestamp AT TIME ZONE 'Europe/Madrid')");
    expect(params).toEqual(['2026-11-01', '2026-12-01']);
    expect(ventana).toEqual({ inicio, fin });
  });

  it('convierte a Date los valores devueltos como texto', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ inicio: '2026-10-31T23:00:00.000Z', fin: '2026-11-30T23:00:00.000Z' }],
    });

    const ventana = await ventanaLecturasMadrid('2026-11-01', '2026-12-01');

    expect(ventana.inicio).toBeInstanceOf(Date);
    expect(ventana.fin).toBeInstanceOf(Date);
  });
});

describe('facturación: facturas facturables', () => {
  beforeEach(() => vi.resetAllMocks());

  const filaFactura = {
    id: 'factura-1',
    numero_factura: 'F-2026-001',
    importe: 123.45,
    periodo_inicio: '2026-10-31',
    periodo_fin: '2026-11-30',
  };

  it('lista solo facturas de Aerotermia procesadas y completas', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [filaFactura] });

    const facturas = await listarFacturasFacturables(7);

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturas_suministro');
    expect(sql).toContain("tipo = 'electricidad'");
    expect(sql).toContain('linea_id = $1');
    expect(sql).toContain("clase_factura = 'consumo'");
    expect(sql).toContain("estado = 'procesada'");
    expect(sql).toContain('importe IS NOT NULL');
    expect(sql).toContain('periodo_inicio IS NOT NULL');
    expect(sql).toContain('periodo_fin IS NOT NULL');
    expect(sql).toContain('numero_factura IS NOT NULL');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(params).toEqual([7]);
    expect(facturas).toEqual([
      {
        id: 'factura-1',
        numeroFactura: 'F-2026-001',
        importe: 123.45,
        periodoInicio: '2026-10-31',
        periodoFin: '2026-11-30',
      },
    ]);
  });

  it('obtiene una factura facturable por id con el mismo filtro', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [filaFactura] });

    const factura = await obtenerFacturaFacturable('factura-1');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM facturas_suministro');
    expect(sql).toContain('id = $1');
    expect(sql).toContain("tipo = 'electricidad'");
    expect(sql).toContain("clase_factura = 'consumo'");
    expect(sql).toContain("estado = 'procesada'");
    expect(sql).toContain('importe IS NOT NULL');
    expect(sql).toContain('periodo_inicio IS NOT NULL');
    expect(sql).toContain('periodo_fin IS NOT NULL');
    expect(sql).toContain('numero_factura IS NOT NULL');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(params).toEqual(['factura-1']);
    expect(factura).toEqual({
      id: 'factura-1',
      numeroFactura: 'F-2026-001',
      importe: 123.45,
      periodoInicio: '2026-10-31',
      periodoFin: '2026-11-30',
    });
  });

  it('devuelve null si la factura no existe o no es facturable', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await obtenerFacturaFacturable('inexistente')).toBeNull();
  });
});

describe('facturación: vecinos', () => {
  beforeEach(() => vi.resetAllMocks());

  it('carga los vecinos con los campos de facturación', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          piso: '6D',
          nombre: 'Vecino Ejemplo',
          email: 'vecino@example.com',
          enviar_email: true,
          coeficiente: '0.25',
        },
      ],
    });

    const vecinos = await cargarVecinosFacturacion();

    const [sql] = mockQuery.mock.calls[0];
    expect(sql).toContain('FROM vecinos');
    expect(sql).toContain('piso');
    expect(sql).toContain('nombre');
    expect(sql).toContain('email');
    expect(sql).toContain('enviar_email');
    expect(sql).toContain('coeficiente');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(vecinos).toEqual([
      {
        piso: '6D',
        nombre: 'Vecino Ejemplo',
        email: 'vecino@example.com',
        enviarEmail: true,
        coeficiente: '0.25',
      },
    ]);
  });
});

describe('facturación: lecturas de contadores', () => {
  beforeEach(() => vi.resetAllMocks());

  it('consulta solo lecturas dentro de [inicio, fin] con primera y última por contador', async () => {
    const inicio = new Date('2026-11-01T00:00:00.000Z');
    const fin = new Date('2026-12-01T00:00:00.000Z');
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          device_identification: 'dev-1',
          device_position_ini: '6D',
          device_position_fin: '6D',
          lectura_inicio: new Date('2026-11-01T00:05:00.000Z'),
          lectura_fin: new Date('2026-11-30T23:55:00.000Z'),
          energy_wh_calor_inicial: 1000,
          energy_wh_calor_final: 5000,
          energy_wh_frio_inicial: 100,
          energy_wh_frio_final: 400,
          volume_m3_acs_inicial: 1.2,
          volume_m3_acs_final: 2.5,
        },
      ],
    });

    const lecturas = await cargarLecturasDispositivos(inicio, fin);

    const [sql, params] = mockQuery.mock.calls[0];

    // CTE de dispositivos con al menos una lectura dentro del periodo.
    expect(sql).toMatch(/WITH\s+dispositivos\s+AS\s*\(/i);
    expect(sql).toContain('FROM contadores');
    expect(sql).toContain('created >= $1');
    expect(sql).toContain('created <= $2');
    // Primera y última lectura: ambas con el rango cerrado [inicio, fin].
    expect(sql.match(/created >= \$1/g)?.length).toBeGreaterThanOrEqual(3);
    expect(sql.match(/created <= \$2/g)?.length).toBeGreaterThanOrEqual(3);
    expect(sql).not.toMatch(/created\s*[<>]\s*\$[12]/);
    expect(sql.match(/DISTINCT ON \(ct\.device_identification\)/g)).toHaveLength(2);
    expect(sql).toMatch(/ORDER BY ct\.device_identification,\s*ct\.created ASC/i);
    expect(sql).toMatch(/ORDER BY ct\.device_identification,\s*ct\.created DESC/i);
    // Columnas raw sin COALESCE a 0.
    expect(sql).toContain('energy_wh_inst_value_0_0_0');
    expect(sql).toContain('energy_manufacturer_specific_02_wh_inst_value_0_0_0');
    expect(sql).toContain('volume_m3_inst_value_0_1_0');
    expect(sql).not.toMatch(/COALESCE/i);
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(params).toEqual([inicio, fin]);
    expect(lecturas).toEqual([
      {
        deviceIdentification: 'dev-1',
        devicePositionIni: '6D',
        devicePositionFin: '6D',
        lecturaInicio: new Date('2026-11-01T00:05:00.000Z'),
        lecturaFin: new Date('2026-11-30T23:55:00.000Z'),
        energyWhCalorInicial: 1000,
        energyWhCalorFinal: 5000,
        energyWhFrioInicial: 100,
        energyWhFrioFinal: 400,
        volumeM3AcsInicial: 1.2,
        volumeM3AcsFinal: 2.5,
      },
    ]);
  });

  it('devuelve lista vacía si ningún contador tiene lecturas en el periodo', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const lecturas = await cargarLecturasDispositivos(
      new Date('2026-11-01T00:00:00.000Z'),
      new Date('2026-12-01T00:00:00.000Z'),
    );

    expect(lecturas).toEqual([]);
  });
});

describe('facturación: histórico solo lectura', () => {
  beforeEach(() => vi.resetAllMocks());

  it('carga facturas históricas con SELECT y snake_case a camelCase', async () => {
    const fecha = new Date('2026-11-01T00:00:00.000Z');
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id_factura: 'F-2026-001-6D',
          piso: '6D',
          nombre: 'Vecino Ejemplo',
          email: 'vecino@example.com',
          device_position_ini: '6D',
          device_position_fin: '6D',
          device_identification: 'dev-1',
          fecha_factura_creacion: fecha,
          fecha_factura_inicio: fecha,
          fecha_factura_fin: fecha,
          fecha_lectura_inicio: fecha,
          fecha_lectura_fin: fecha,
          importe_vivienda_total: 10.5,
          importe_vivienda_fijo: 3,
          importe_vivienda_variable_calor: 5,
          importe_vivienda_variable_frio: 1,
          importe_vivienda_variable_acs: 1,
          importe_vivienda_acs: 0.5,
          coeficiente_vivienda: 0.25,
          porcentaje_coeficiente_vivienda: 25,
          m3_vivienda_acs_inicial: 1.2,
          m3_vivienda_acs_final: 1.5,
          m3_vivienda_acs: 0.3,
          kwh_vivienda_acs: 14,
          importe_factura_electrica: 100,
          importe_total_fijo: 30,
          importe_total_variable: 70,
          importe_kwh: 0.1,
          importe_m3_acs: 2,
          kwh_vivienda_calor_inicial: 100,
          kwh_vivienda_calor_final: 200,
          kwh_vivienda_frio_inicial: 10,
          kwh_vivienda_frio_final: 20,
          kwh_vivienda_calor: 100,
          kwh_vivienda_frio: 10,
          kwh_total_viviendas: 124,
          enviar_email: true,
          id_factura_electrica: 'F-2026-001',
          drive_file_id: 'pdf-1',
          kwh_m3_calentar_acs: 46.5,
        },
      ],
    });

    const facturas = await cargarFacturasHistoricas();

    const [sql] = mockQuery.mock.calls[0];
    expect(sql.trim().toUpperCase().startsWith('SELECT')).toBe(true);
    expect(sql).toContain('FROM facturas');
    expect(sql).not.toContain('facturaelectrica');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(facturas).toHaveLength(1);
    expect(facturas[0]).toMatchObject({
      idFactura: 'F-2026-001-6D',
      piso: '6D',
      devicePositionIni: '6D',
      devicePositionFin: '6D',
      deviceIdentification: 'dev-1',
      fechaFacturaInicio: fecha,
      fechaFacturaFin: fecha,
      fechaLecturaInicio: fecha,
      fechaLecturaFin: fecha,
      importeViviendaTotal: 10.5,
      coeficienteVivienda: 0.25,
      kwhViviendaAcs: 14,
      kwhViviendaCalorInicial: 100,
      kwhViviendaCalorFinal: 200,
      kwhViviendaFrioInicial: 10,
      kwhViviendaFrioFinal: 20,
      kwhTotalViviendas: 124,
      enviarEmail: true,
      idFacturaElectrica: 'F-2026-001',
      driveFileId: 'pdf-1',
      kwhM3CalentarAcs: 46.5,
    });
  });

  it('carga facturaelectrica histórica con cobertura y consumo de facturas_suministro', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'F-2026-001',
          startdate: '2026-11-01',
          enddate: '2026-12-01',
          amount: 100.5,
          facturada: true,
          kwh_electricos: 450,
          factura_suministro_id: 'factura-1',
          suministro_periodo_inicio: '2026-10-31',
          suministro_periodo_fin: '2026-11-30',
          suministro_importe: 100.5,
          suministro_consumo: 450,
          suministro_unidad_consumo: 'kWh',
          suministro_estado: 'procesada',
          suministro_clase_factura: 'consumo',
        },
      ],
    });

    const historicas = await cargarFacturaelectricaHistorica();

    const [sql] = mockQuery.mock.calls[0];
    expect(sql.trim().toUpperCase().startsWith('SELECT')).toBe(true);
    expect(sql).toContain('FROM facturaelectrica');
    expect(sql).toContain('facturas_suministro');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(historicas).toEqual([
      {
        id: 'F-2026-001',
        startDate: '2026-11-01',
        endDate: '2026-12-01',
        amount: 100.5,
        facturada: true,
        kwhElectricos: 450,
        facturaSuministroId: 'factura-1',
        suministroPeriodoInicio: '2026-10-31',
        suministroPeriodoFin: '2026-11-30',
        suministroImporte: 100.5,
        suministroConsumo: 450,
        suministroUnidadConsumo: 'kWh',
        suministroEstado: 'procesada',
        suministroClaseFactura: 'consumo',
      },
    ]);
  });
});

describe('facturación: protección frente a n8n', () => {
  beforeEach(() => vi.resetAllMocks());

  it('devuelve true si la factura está facturada en facturaelectrica', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ facturada: true }] });

    expect(await facturaYaFacturadaPorN8n('F-2026-001')).toBe(true);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('SELECT EXISTS');
    expect(sql).toContain('FROM facturaelectrica');
    expect(sql).toContain('id = $1');
    expect(sql).toContain('facturada = true');
    expect(sql).not.toMatch(ESCRITURA_SQL);
    expect(params).toEqual(['F-2026-001']);
  });

  it('devuelve false si no está facturada o no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ facturada: false }] });
    expect(await facturaYaFacturadaPorN8n('F-2026-002')).toBe(false);

    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await facturaYaFacturadaPorN8n('F-2026-003')).toBe(false);
  });
});
