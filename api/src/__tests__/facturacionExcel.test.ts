import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { generarExcelResumen } from '../lib/facturacion/excel';
import type {
  ParametrosFacturacion,
  PeriodoCalculado,
  ReciboCalculado,
} from '../lib/facturacion/tipos';

const parametros: ParametrosFacturacion = {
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

function recibo(overrides: Partial<ReciboCalculado> = {}): ReciboCalculado {
  return {
    idFactura: 'FACT-2026-0001-6D',
    piso: '6D',
    nombre: 'María Peña Núñez',
    email: 'maria.pena@example.com',
    enviarEmail: true,
    coeficienteVivienda: 0.0263,
    porcentajeCoeficienteVivienda: 2.63,
    deviceIdentifications: ['CONT-0001'],
    devicePositionIni: '6D',
    devicePositionFin: '6D',
    lecturaInicio: new Date('2026-04-01T22:00:00.000Z'),
    lecturaFin: new Date('2026-05-01T22:00:00.000Z'),
    kwhCalorInicial: 5000,
    kwhCalorFinal: 6000,
    kwhFrioInicial: 1000,
    kwhFrioFinal: 1500,
    m3AcsInicial: 10.123,
    m3AcsFinal: 14.6,
    kwhCalor: 1000,
    kwhFrio: 500,
    m3Acs: 4.477,
    kwhAcs: 208,
    importeFijo: 11.51,
    importeVariableCalor: 95.39,
    importeVariableFrio: 47.69,
    importeVariableAcs: 19.85,
    importeAcs: 8.96,
    importeTotal: 183.4,
    ...overrides,
  };
}

function periodoCon(recibos: ReciboCalculado[]): PeriodoCalculado {
  return {
    numeroFactura: 'FACT-2026-0001',
    periodoInicio: '2026-04-01',
    periodoFin: '2026-05-01',
    fechaInicio: '2026-04-02',
    fechaFin: '2026-05-02',
    importeFacturaElectrica: 1458.59,
    importeTotalFijo: 437.58,
    importeTotalVariable: 1021.02,
    importeKwh: 0.095386,
    kwhTotalCalor: 8000,
    kwhTotalFrio: 1000,
    kwhTotalAcs: 1704,
    kwhTotalViviendas: 10704,
    m3TotalAcs: 36.645,
    parametros,
    recibos,
  };
}

const CABECERAS_ESPERADAS = [
  'piso',
  'Total a cobrar',
  'nombre',
  'email',
  'coeficiente_vivienda',
  'porcentaje_coeficiente_vivienda',
  'kwh_calor',
  'kwh_frio',
  'm3_acs',
  'kwh_acs',
  'importe_fijo',
  'importe_variable_calor',
  'importe_variable_frio',
  'importe_variable_acs',
  'importe_acs',
  'importe_total',
  'drive_file_id',
];

async function cargarLibro(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  const datos = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(datos).set(buffer);
  await workbook.xlsx.load(datos);
  return workbook;
}

function cabecerasDe(hoja: ExcelJS.Worksheet): string[] {
  const cabecera = hoja.getRow(1);
  const valores: string[] = [];
  for (let columna = 1; columna <= hoja.columnCount; columna += 1) {
    valores.push(String(cabecera.getCell(columna).value ?? ''));
  }
  return valores;
}

function valorPorCabecera(
  hoja: ExcelJS.Worksheet,
  fila: number,
  cabecera: string,
): ExcelJS.CellValue {
  const indice = cabecerasDe(hoja).indexOf(cabecera) + 1;
  return hoja.getRow(fila).getCell(indice).value;
}

describe('generarExcelResumen', () => {
  it('genera un XLSX con hoja Resumen, cabeceras en orden y filas con valores exactos', async () => {
    const otro = recibo({
      idFactura: 'FACT-2026-0001-5A',
      piso: '5A',
      nombre: null,
      email: null,
      enviarEmail: false,
      coeficienteVivienda: 0.03,
      porcentajeCoeficienteVivienda: 3,
      kwhCalor: 250.5,
      kwhFrio: 120.25,
      m3Acs: 2.5,
      kwhAcs: 116.25,
      importeFijo: 13.13,
      importeVariableCalor: 26.4,
      importeVariableFrio: 13.2,
      importeVariableAcs: 11.1,
      importeAcs: 5,
      importeTotal: 68.83,
    });
    const buffer = await generarExcelResumen(
      periodoCon([recibo(), otro]),
    );

    expect(Buffer.isBuffer(buffer)).toBe(true);

    const workbook = await cargarLibro(buffer);
    expect(workbook.worksheets.map((hoja) => hoja.name)).toEqual(['Resumen']);

    const hoja = workbook.getWorksheet('Resumen');
    expect(hoja).toBeDefined();
    if (!hoja) return;

    expect(cabecerasDe(hoja)).toEqual(CABECERAS_ESPERADAS);
    expect(cabecerasDe(hoja)[0]).toBe('piso');
    expect(cabecerasDe(hoja)[1]).toBe('Total a cobrar');
    expect(hoja.rowCount).toBe(3);

    expect(valorPorCabecera(hoja, 2, 'piso')).toBe('6D');
    expect(valorPorCabecera(hoja, 2, 'Total a cobrar')).toBe(183.4);
    expect(valorPorCabecera(hoja, 2, 'nombre')).toBe('María Peña Núñez');
    expect(valorPorCabecera(hoja, 2, 'email')).toBe('maria.pena@example.com');
    expect(valorPorCabecera(hoja, 2, 'coeficiente_vivienda')).toBe(0.0263);
    expect(valorPorCabecera(hoja, 2, 'porcentaje_coeficiente_vivienda')).toBe(2.63);
    expect(valorPorCabecera(hoja, 2, 'kwh_calor')).toBe(1000);
    expect(valorPorCabecera(hoja, 2, 'kwh_frio')).toBe(500);
    expect(valorPorCabecera(hoja, 2, 'm3_acs')).toBe(4.477);
    expect(valorPorCabecera(hoja, 2, 'kwh_acs')).toBe(208);
    expect(valorPorCabecera(hoja, 2, 'importe_fijo')).toBe(11.51);
    expect(valorPorCabecera(hoja, 2, 'importe_variable_calor')).toBe(95.39);
    expect(valorPorCabecera(hoja, 2, 'importe_variable_frio')).toBe(47.69);
    expect(valorPorCabecera(hoja, 2, 'importe_variable_acs')).toBe(19.85);
    expect(valorPorCabecera(hoja, 2, 'importe_acs')).toBe(8.96);
    expect(valorPorCabecera(hoja, 2, 'importe_total')).toBe(183.4);
    expect(valorPorCabecera(hoja, 2, 'drive_file_id')).toBeNull();

    expect(valorPorCabecera(hoja, 3, 'piso')).toBe('5A');
    expect(valorPorCabecera(hoja, 3, 'Total a cobrar')).toBe(68.83);
    expect(valorPorCabecera(hoja, 3, 'nombre')).toBeNull();
    expect(valorPorCabecera(hoja, 3, 'email')).toBeNull();
    expect(valorPorCabecera(hoja, 3, 'kwh_calor')).toBe(250.5);
    expect(valorPorCabecera(hoja, 3, 'kwh_frio')).toBe(120.25);
    expect(valorPorCabecera(hoja, 3, 'm3_acs')).toBe(2.5);
    expect(valorPorCabecera(hoja, 3, 'kwh_acs')).toBe(116.25);
    expect(valorPorCabecera(hoja, 3, 'importe_fijo')).toBe(13.13);
    expect(valorPorCabecera(hoja, 3, 'importe_variable_calor')).toBe(26.4);
    expect(valorPorCabecera(hoja, 3, 'importe_variable_frio')).toBe(13.2);
    expect(valorPorCabecera(hoja, 3, 'importe_variable_acs')).toBe(11.1);
    expect(valorPorCabecera(hoja, 3, 'importe_acs')).toBe(5);
    expect(valorPorCabecera(hoja, 3, 'importe_total')).toBe(68.83);
    expect(valorPorCabecera(hoja, 3, 'drive_file_id')).toBeNull();
  });

  it('formatea las columnas de importes con dos decimales', async () => {
    const buffer = await generarExcelResumen(periodoCon([recibo()]));
    const hoja = (await cargarLibro(buffer)).getWorksheet('Resumen');
    expect(hoja).toBeDefined();
    if (!hoja) return;

    const cabeceras = cabecerasDe(hoja);
    for (const columna of [
      'Total a cobrar',
      'importe_fijo',
      'importe_variable_calor',
      'importe_variable_frio',
      'importe_variable_acs',
      'importe_acs',
      'importe_total',
    ]) {
      const indice = cabeceras.indexOf(columna) + 1;
      expect(indice).toBeGreaterThan(0);
      const celda = hoja.getRow(2).getCell(indice);
      expect(typeof celda.value).toBe('number');
      expect(celda.numFmt).toBe('0.00');
    }
  });

  it('mantiene piso y Total a cobrar como dos primeras columnas aunque se añadan columnas al final', async () => {
    const buffer = await generarExcelResumen(periodoCon([recibo()]));
    const hoja = (await cargarLibro(buffer)).getWorksheet('Resumen');
    expect(hoja).toBeDefined();
    if (!hoja) return;

    const cabeceras = cabecerasDe(hoja);
    expect(cabeceras.slice(0, 2)).toEqual(['piso', 'Total a cobrar']);
    expect(cabeceras.slice(-3)).toEqual(['importe_acs', 'importe_total', 'drive_file_id']);
    expect(cabeceras).toEqual(CABECERAS_ESPERADAS);
  });

  it('genera una hoja Resumen con solo cabecera cuando no hay recibos', async () => {
    const buffer = await generarExcelResumen(periodoCon([]));
    const hoja = (await cargarLibro(buffer)).getWorksheet('Resumen');
    expect(hoja).toBeDefined();
    if (!hoja) return;

    expect(cabecerasDe(hoja)).toEqual(CABECERAS_ESPERADAS);
    expect(hoja.rowCount).toBe(1);
  });
});
