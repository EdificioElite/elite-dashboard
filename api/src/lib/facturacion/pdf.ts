import PDFDocument from 'pdfkit';
import type { PeriodoCalculado, ReciboCalculado } from './tipos';
import {
  crearDatosPlantilla,
  TEXTOS_PLANTILLA,
  type DatosPlantillaRecibo,
  type FilaConcepto,
} from './plantillaRecibo';

type DocumentoPdf = InstanceType<typeof PDFDocument>;

const MARGEN = 50;
const ANCHO_PAGINA = 595.28;
const ANCHO_UTIL = ANCHO_PAGINA - MARGEN * 2;
const X_FIN = MARGEN + ANCHO_UTIL;
const COLOR_PRIMARIO = '#005eaa';
const COLOR_LINEA = '#cccccc';

interface ColumnaTabla {
  x: number;
  ancho: number;
  align?: 'left' | 'right';
}

const COLUMNAS_TABLA: Record<'descripcion' | 'cantidad' | 'precio' | 'importe', ColumnaTabla> = {
  descripcion: { x: MARGEN, ancho: 165 },
  cantidad: { x: MARGEN + 165, ancho: 160 },
  precio: { x: MARGEN + 325, ancho: 75, align: 'right' },
  importe: { x: MARGEN + 400, ancho: 95, align: 'right' },
};

function dibujarLineaHorizontal(doc: DocumentoPdf, y: number): void {
  doc
    .moveTo(MARGEN, y)
    .lineTo(X_FIN, y)
    .lineWidth(0.5)
    .strokeColor(COLOR_LINEA)
    .stroke();
}

function escribirCelda(
  doc: DocumentoPdf,
  texto: string,
  columna: ColumnaTabla,
  y: number,
): void {
  doc.text(texto ? `${texto} ` : '', columna.x, y, {
    width: columna.ancho,
    align: columna.align ?? 'left',
  });
}

function dibujarCabeceraPrincipal(doc: DocumentoPdf, datos: DatosPlantillaRecibo): void {
  const etiquetas = TEXTOS_PLANTILLA.etiquetas;

  doc
    .font('Helvetica-Bold')
    .fontSize(20)
    .fillColor(COLOR_PRIMARIO)
    .text(datos.titulo, MARGEN, 45);

  doc.font('Helvetica').fontSize(9).fillColor('#000000');
  let yEmisor = 45;
  for (const linea of datos.emisor) {
    doc.text(linea, 330, yEmisor, { width: 215 });
    yEmisor += 12;
  }

  doc.font('Helvetica-Bold').fontSize(10);
  doc.text(`${etiquetas.numeroRecibo} ${datos.idRecibo}`, MARGEN, 82);

  doc.font('Helvetica').fontSize(10);
  let y = 100;
  doc.text(`${etiquetas.fechaEmision} ${datos.fechaEmision}`, MARGEN, y);
  y += 14;
  doc.text(`${etiquetas.fechaInicio} ${datos.fechaInicio}`, MARGEN, y);
  y += 14;
  doc.text(`${etiquetas.fechaFin} ${datos.fechaFin}`, MARGEN, y);

  dibujarLineaHorizontal(doc, 148);
}

function dibujarDatosTitular(
  doc: DocumentoPdf,
  datos: DatosPlantillaRecibo,
): number {
  const etiquetas = TEXTOS_PLANTILLA.etiquetas;
  let y = 162;

  if (datos.nombre) {
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#000000').text(datos.nombre, MARGEN, y);
    y += 16;
  }

  doc.font('Helvetica').fontSize(10);
  doc.text(datos.direccion, MARGEN, y);
  y += 14;
  doc.text(datos.ciudad, MARGEN, y);
  y += 14;

  if (datos.email) {
    doc.text(datos.email, MARGEN, y);
    y += 14;
  }

  doc.text(`${etiquetas.coeficiente} ${datos.coeficiente}`, MARGEN, y);
  y += 14;
  doc.text(`${etiquetas.contador} ${datos.contador || '—'}`, MARGEN, y);
  y += 14;

  return y;
}

function dibujarTablaConceptos(
  doc: DocumentoPdf,
  datos: DatosPlantillaRecibo,
  yInicial: number,
): number {
  const tabla = TEXTOS_PLANTILLA.tabla;
  let y = yInicial + 8;

  doc.font('Helvetica-Bold').fontSize(9).fillColor(COLOR_PRIMARIO);
  escribirCelda(doc, tabla.descripcion, COLUMNAS_TABLA.descripcion, y);
  escribirCelda(doc, tabla.cantidad, COLUMNAS_TABLA.cantidad, y);
  escribirCelda(doc, tabla.precioUnitario, COLUMNAS_TABLA.precio, y);
  escribirCelda(doc, tabla.importe, COLUMNAS_TABLA.importe, y);

  y += 16;
  dibujarLineaHorizontal(doc, y);
  y += 7;

  for (const fila of datos.filasConcepto) {
    dibujarFilaConcepto(doc, fila, y);
    y += 16;
  }

  y += 3;
  dibujarLineaHorizontal(doc, y);
  y += 8;

  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor('#000000')
    .text(`${tabla.total} ${datos.total}`, MARGEN, y);

  return y + 24;
}

function dibujarFilaConcepto(doc: DocumentoPdf, fila: FilaConcepto, y: number): void {
  if (fila.tipo === 'subcabecera') {
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#000000')
      .text(`${fila.descripcion} `, COLUMNAS_TABLA.descripcion.x, y, {
        width: COLUMNAS_TABLA.descripcion.ancho,
      });
    return;
  }

  doc.font('Helvetica').fontSize(9).fillColor('#000000');
  escribirCelda(doc, fila.descripcion, COLUMNAS_TABLA.descripcion, y);
  escribirCelda(doc, fila.cantidad, COLUMNAS_TABLA.cantidad, y);
  escribirCelda(doc, fila.precioUnitario, COLUMNAS_TABLA.precio, y);
  escribirCelda(doc, fila.importe, COLUMNAS_TABLA.importe, y);
}

function dibujarPaginaExplicacion(doc: DocumentoPdf, datos: DatosPlantillaRecibo): void {
  const explicacion = datos.explicacion;
  doc.addPage();

  let y = 50;
  doc
    .font('Helvetica-Bold')
    .fontSize(16)
    .fillColor(COLOR_PRIMARIO)
    .text(explicacion.titulo, MARGEN, y);
  y += 28;

  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .fillColor('#000000')
    .text(explicacion.importesGeneralesTitulo, MARGEN, y);
  y += 18;

  doc.font('Helvetica').fontSize(10);
  for (const linea of explicacion.lineasGenerales) {
    doc.text(linea, MARGEN, y, { width: ANCHO_UTIL });
    y += 15;
  }

  y += 8;
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .fillColor('#000000')
    .text(explicacion.lecturasTitulo, MARGEN, y);
  y += 18;

  const columnaConcepto = { x: MARGEN, ancho: 160 };
  const columnaInicial = { x: MARGEN + 165, ancho: 160 };
  const columnaFinal = { x: MARGEN + 325, ancho: 160 };

  doc.font('Helvetica-Bold').fontSize(9);
  doc.text(`${explicacion.cabeceraLecturas.inicial} `, columnaInicial.x, y, {
    width: columnaInicial.ancho,
  });
  doc.text(`${explicacion.cabeceraLecturas.final} `, columnaFinal.x, y, {
    width: columnaFinal.ancho,
  });
  y += 14;

  doc.font('Helvetica').fontSize(9);
  for (const fila of explicacion.filasLectura) {
    doc.text(`${fila.concepto} `, columnaConcepto.x, y, { width: columnaConcepto.ancho });
    doc.text(`${fila.inicial} `, columnaInicial.x, y, { width: columnaInicial.ancho });
    doc.text(`${fila.final} `, columnaFinal.x, y, { width: columnaFinal.ancho });
    y += 14;
  }

  y += 10;
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .fillColor('#000000')
    .text(explicacion.explicacionTitulo, MARGEN, y);
  y += 18;

  for (const bloque of explicacion.bloques) {
    if (bloque.titulo) {
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#000000')
        .text(bloque.titulo, MARGEN, y);
      y += 14;
    }

    doc.font('Helvetica').fontSize(9.5).fillColor('#000000');
    for (const linea of bloque.lineas) {
      doc.text(linea, MARGEN, y, { width: ANCHO_UTIL });
      y = doc.y + 4;
    }
    y += 4;
  }
}

function dibujarRecibo(doc: DocumentoPdf, datos: DatosPlantillaRecibo): void {
  dibujarCabeceraPrincipal(doc, datos);
  const yTitular = dibujarDatosTitular(doc, datos);
  dibujarTablaConceptos(doc, datos, yTitular);
  dibujarPaginaExplicacion(doc, datos);
}

export function generarPdfRecibo(
  periodo: PeriodoCalculado,
  recibo: ReciboCalculado,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const datos = crearDatosPlantilla(periodo, recibo);
    const doc = new PDFDocument({
      size: 'A4',
      margin: MARGEN,
      info: {
        Title: `${TEXTOS_PLANTILLA.titulo} ${recibo.idFactura}`,
        Author: 'C.P. Edificio Élite',
      },
    });
    const partes: Buffer[] = [];

    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    dibujarRecibo(doc, datos);
    doc.end();
  });
}
