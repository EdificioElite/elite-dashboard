import ExcelJS from 'exceljs';
import type { PeriodoCalculado, ReciboCalculado } from './tipos';

interface ColumnaExcel {
  cabecera: string;
  valor: (recibo: ReciboCalculado) => ExcelJS.CellValue;
  formatoImporte?: boolean;
}

const FORMATO_IMPORTE = '0.00';

const COLUMNAS_RESUMEN: readonly ColumnaExcel[] = [
  { cabecera: 'piso', valor: (recibo) => recibo.piso },
  {
    cabecera: 'Total a cobrar',
    valor: (recibo) => recibo.importeTotal,
    formatoImporte: true,
  },
  { cabecera: 'nombre', valor: (recibo) => recibo.nombre },
  { cabecera: 'email', valor: (recibo) => recibo.email },
  { cabecera: 'coeficiente_vivienda', valor: (recibo) => recibo.coeficienteVivienda },
  {
    cabecera: 'porcentaje_coeficiente_vivienda',
    valor: (recibo) => recibo.porcentajeCoeficienteVivienda,
  },
  { cabecera: 'kwh_calor', valor: (recibo) => recibo.kwhCalor },
  { cabecera: 'kwh_frio', valor: (recibo) => recibo.kwhFrio },
  { cabecera: 'm3_acs', valor: (recibo) => recibo.m3Acs },
  { cabecera: 'kwh_acs', valor: (recibo) => recibo.kwhAcs },
  {
    cabecera: 'importe_fijo',
    valor: (recibo) => recibo.importeFijo,
    formatoImporte: true,
  },
  {
    cabecera: 'importe_variable_calor',
    valor: (recibo) => recibo.importeVariableCalor,
    formatoImporte: true,
  },
  {
    cabecera: 'importe_variable_frio',
    valor: (recibo) => recibo.importeVariableFrio,
    formatoImporte: true,
  },
  {
    cabecera: 'importe_variable_acs',
    valor: (recibo) => recibo.importeVariableAcs,
    formatoImporte: true,
  },
  {
    cabecera: 'importe_acs',
    valor: (recibo) => recibo.importeAcs,
    formatoImporte: true,
  },
  {
    cabecera: 'importe_total',
    valor: (recibo) => recibo.importeTotal,
    formatoImporte: true,
  },
  { cabecera: 'drive_file_id', valor: () => null },
];

export async function generarExcelResumen(periodo: PeriodoCalculado): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const hoja = workbook.addWorksheet('Resumen');

  hoja.columns = COLUMNAS_RESUMEN.map((columna) => ({
    header: columna.cabecera,
    key: columna.cabecera,
    width: Math.max(14, columna.cabecera.length + 2),
  }));

  for (const recibo of periodo.recibos) {
    const valores = COLUMNAS_RESUMEN.map((columna) => columna.valor(recibo));
    const fila = hoja.addRow(valores);

    COLUMNAS_RESUMEN.forEach((columna, indice) => {
      if (columna.formatoImporte) {
        fila.getCell(indice + 1).numFmt = FORMATO_IMPORTE;
      }
    });
  }

  const contenido = await workbook.xlsx.writeBuffer();
  return Buffer.from(contenido as ArrayBuffer);
}
