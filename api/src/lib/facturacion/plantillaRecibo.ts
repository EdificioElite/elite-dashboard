import type {
  ParametrosFacturacion,
  PeriodoCalculado,
  ReciboCalculado,
} from './tipos';

/**
 * Campos de la plantilla de Google Docs del recibo original
 * (`FacturaTemplate`). Se mantienen como referencia de paridad: todos se
 * traducen a texto visible en el PDF generado.
 */
export const CAMPOS_PLANTILLA = [
  'id_recibo',
  'fecha_factura_creacion',
  'fecha_factura_inicio',
  'fecha_factura_fin',
  'nombre',
  'piso',
  'email',
  'porcentaje_coeficiente_vivienda',
  'device_identification',
  'importe_factura_electrica',
  'importe_total_fijo',
  'importe_total_variable',
  'kwh_total_viviendas',
  'm3_vivienda_acs_inicial',
  'm3_vivienda_acs_final',
  'kwh_vivienda_calor_inicial',
  'kwh_vivienda_calor_final',
  'kwh_vivienda_frio_inicial',
  'kwh_vivienda_frio_final',
  'importe_vivienda_fijo',
  'm3_vivienda_acs',
  'kwh_vivienda_calor',
  'kwh_vivienda_frio',
  'kwh_vivienda_acs',
  'importe_kwh',
  'importe_m3_acs',
  'importe_vivienda_variable_calor',
  'importe_vivienda_variable_frio',
  'importe_vivienda_variable_acs',
  'importe_vivienda_acs',
  'importe_vivienda_total',
  'fecha_lectura_inicial',
  'fecha_lectura_final',
  'id_factura_electrica',
  'kwh_m3_calentar_acs',
] as const;

export const TEXTOS_PLANTILLA = {
  titulo: 'Recibo Aerotermia',
  emisor: [
    'C.P. Edificio Élite',
    'Calle Pío del Río Hortega 46',
    '28052, Madrid (España)',
    'cpedificioelite@gmail.com',
    'https://edificioelite.com',
  ],
  etiquetas: {
    numeroRecibo: 'Nº de Recibo.:',
    fechaEmision: 'Fecha de emisión:',
    fechaInicio: 'Fecha de inicio:',
    fechaFin: 'Fecha de fin:',
    nombreTitular: 'Titular:',
    direccion: 'Calle Pío del Río Hortega 46',
    ciudad: '28052, Madrid (España)',
    coeficiente: 'Coeficiente:',
    contador: 'Contador:',
  },
  tabla: {
    descripcion: 'Descripción',
    cantidad: 'Cantidad',
    precioUnitario: 'Precio Unitario',
    importe: 'Importe',
    terminoFijo: 'Término Fijo',
    terminoVariable: 'Término Variable:',
    calefaccion: 'Calefacción',
    refrigeracion: 'Refrigeración',
    acs: 'ACS',
    aguaCalienteAcs: 'Agua Caliente (ACS)',
    total: 'Total:',
  },
  explicacion: {
    titulo: '¿Cómo se ha calculado?',
    importesGenerales: 'Importes y Lecturas Generales:',
    facturaElectrica: 'Factura Eléctrica Aerotermia:',
    importeElectrico: 'Importe Eléctrico Aerotermia:',
    importeFijo: 'Importe Fijo',
    importeVariable: 'Importe Variable',
    kwhTotales: 'kWh totales:',
    tusLecturas: 'Tus lecturas:',
    inicial: 'Inicial',
    final: 'Final',
    fechaHora: 'Fecha y Hora',
    m3Acs: 'm³ ACS',
    kwhFrio: 'kWh Frío',
    kwhCalor: 'kWh Calor',
    explicacion: 'Explicación:',
    terminoFijo: 'Término Fijo',
    terminoVariable: 'Término Variable',
    aguaCaliente: 'Agua Caliente (ACS)',
  },
} as const;

function normalizarNumero(valor: number): number {
  return Number.isFinite(valor) ? valor : 0;
}

/** Formatea un número con separador decimal coma y de miles punto. */
export function formatearDecimal(
  valor: number,
  decimalesMax: number,
  decimalesMin = 0,
): string {
  const numero = normalizarNumero(valor);
  const abs = Math.abs(numero);
  let base = abs.toFixed(decimalesMax);

  if (decimalesMax > decimalesMin) {
    const [entera, decimales = ''] = base.split('.');
    let recortados = decimales;
    while (recortados.length > decimalesMin && recortados.endsWith('0')) {
      recortados = recortados.slice(0, -1);
    }
    base = recortados ? `${entera}.${recortados}` : entera;
  }

  const [entera, decimales] = base.split('.');
  const enteraAgrupada = entera.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const texto = decimales ? `${enteraAgrupada},${decimales}` : enteraAgrupada;
  return numero < 0 && Number(base) !== 0 ? `-${texto}` : texto;
}

export function formatearImporte(valor: number): string {
  return `${formatearDecimal(valor, 2, 2)} €`;
}

export function formatearPrecioKwh(valor: number): string {
  return `${formatearDecimal(valor, 6, 2)} €`;
}

export function formatearKwh(valor: number): string {
  return `${formatearDecimal(valor, 0, 0)} kWh`;
}

export function formatearM3(valor: number): string {
  return `${formatearDecimal(valor, 3, 0)} m³`;
}

export function formatearPorcentaje(valor: number): string {
  return `${formatearDecimal(valor, 2, 0)} %`;
}

export function formatearFechaISO(fecha: string): string {
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha);
  if (!coincidencia) return fecha;
  return `${coincidencia[3]}/${coincidencia[2]}/${coincidencia[1]}`;
}

export function formatearFechaHoraMadrid(fecha: Date): string {
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) return '';
  const partes = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha);
  const valor = (tipo: string): string =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';
  return `${valor('day')}/${valor('month')}/${valor('year')} ${valor('hour')}:${valor('minute')}`;
}

export function textoTerminoFijo(porcentajeFijo: string): string {
  return (
    `El Término Fijo se obtiene multiplicando tu coeficiente individual por el ${porcentajeFijo}% ` +
    'del importe total de la factura eléctrica del mes que se va a facturar. ' +
    'Este importe puede cambiar cada mes, ya que depende del coste real de la factura eléctrica, ' +
    'que no siempre es el mismo.'
  );
}

export function textoTerminoVariable(porcentajeVariable: string): string {
  return (
    `El Término Variable corresponde al ${porcentajeVariable}% restante de la factura eléctrica. ` +
    'Este importe se reparte entre las viviendas según su consumo térmico (kWh).'
  );
}

export function textoAguaCaliente(importeM3Acs: string): string {
  return (
    'El consumo de ACS se calcula multiplicando los m³ consumidos por cada vivienda por un ' +
    `importe fijo de ${importeM3Acs} €/m³. Esta cantidad está diseñada para cubrir íntegramente ` +
    'la factura del agua del Canal de Isabel II.'
  );
}

export interface FilaConcepto {
  descripcion: string;
  cantidad: string;
  precioUnitario: string;
  importe: string;
  tipo?: 'normal' | 'subcabecera';
}

export interface FilaLectura {
  concepto: string;
  inicial: string;
  final: string;
}

export interface BloqueExplicacion {
  titulo?: string;
  lineas: string[];
}

export interface DatosPlantillaRecibo {
  titulo: string;
  emisor: readonly string[];
  idRecibo: string;
  fechaEmision: string;
  fechaInicio: string;
  fechaFin: string;
  nombre: string;
  piso: string;
  direccion: string;
  ciudad: string;
  email: string;
  coeficiente: string;
  contador: string;
  filasConcepto: FilaConcepto[];
  total: string;
  explicacion: {
    titulo: string;
    importesGeneralesTitulo: string;
    lineasGenerales: string[];
    lecturasTitulo: string;
    cabeceraLecturas: { inicial: string; final: string };
    filasLectura: FilaLectura[];
    explicacionTitulo: string;
    bloques: BloqueExplicacion[];
  };
}

function resolverParametros(
  periodo: PeriodoCalculado,
  recibo: ReciboCalculado,
): ParametrosFacturacion {
  if (periodo.parametros) return periodo.parametros;

  // Fallback defensivo por si llega un periodo serializado sin `parametros`.
  const importeFactura = normalizarNumero(periodo.importeFacturaElectrica);
  const porcentajeFijo =
    importeFactura > 0 ? periodo.importeTotalFijo / importeFactura : 0;
  const porcentajeVariable =
    importeFactura > 0 ? periodo.importeTotalVariable / importeFactura : 0;
  const kwhM3Acs = recibo.m3Acs !== 0 ? recibo.kwhAcs / recibo.m3Acs : 0;
  const importeM3Acs = recibo.m3Acs !== 0 ? recibo.importeAcs / recibo.m3Acs : 0;

  return {
    lineaSuministroId: 0,
    porcentajeFijo,
    porcentajeVariable,
    kwhM3Acs,
    importeM3Acs,
    desplazamientoDiasPeriodo: 0,
    maxDesfaseLecturaMinutos: 0,
    maxIntentosEmail: 0,
    envioEmailActivo: false,
  };
}

export function crearDatosPlantilla(
  periodo: PeriodoCalculado,
  recibo: ReciboCalculado,
  fechaEmision: Date = new Date(),
): DatosPlantillaRecibo {
  const parametros = resolverParametros(periodo, recibo);
  const porcentajeFijo = formatearDecimal(parametros.porcentajeFijo * 100, 2);
  const porcentajeVariable = formatearDecimal(
    parametros.porcentajeVariable * 100,
    2,
  );
  const factorAcs = formatearDecimal(parametros.kwhM3Acs, 3);
  const importeM3Acs = formatearDecimal(parametros.importeM3Acs, 2, 2);
  const precioKwh = formatearPrecioKwh(periodo.importeKwh);
  const texto = TEXTOS_PLANTILLA;

  const filasConcepto: FilaConcepto[] = [
    {
      descripcion: texto.tabla.terminoFijo,
      cantidad: formatearPorcentaje(recibo.porcentajeCoeficienteVivienda),
      precioUnitario: formatearImporte(periodo.importeTotalFijo),
      importe: formatearImporte(recibo.importeFijo),
    },
    {
      descripcion: texto.tabla.terminoVariable,
      cantidad: '',
      precioUnitario: '',
      importe: '',
      tipo: 'subcabecera',
    },
    {
      descripcion: texto.tabla.calefaccion,
      cantidad: formatearKwh(recibo.kwhCalor),
      precioUnitario: precioKwh,
      importe: formatearImporte(recibo.importeVariableCalor),
    },
    {
      descripcion: texto.tabla.refrigeracion,
      cantidad: formatearKwh(recibo.kwhFrio),
      precioUnitario: precioKwh,
      importe: formatearImporte(recibo.importeVariableFrio),
    },
    {
      descripcion: texto.tabla.acs,
      cantidad: `${formatearDecimal(recibo.m3Acs, 3)} x ${factorAcs} = ${formatearKwh(recibo.kwhAcs)}`,
      precioUnitario: precioKwh,
      importe: formatearImporte(recibo.importeVariableAcs),
    },
    {
      descripcion: texto.tabla.aguaCalienteAcs,
      cantidad: formatearM3(recibo.m3Acs),
      precioUnitario: formatearImporte(parametros.importeM3Acs),
      importe: formatearImporte(recibo.importeAcs),
    },
  ];

  const explicacionEx = texto.explicacion;
  const bloques: BloqueExplicacion[] = [
    {
      titulo: explicacionEx.terminoFijo,
      lineas: [textoTerminoFijo(porcentajeFijo)],
    },
    {
      titulo: explicacionEx.terminoVariable,
      lineas: [
        textoTerminoVariable(porcentajeVariable),
        '1. Cálculo del precio del kWh térmico: se divide el importe variable total entre el total de kWh térmicos consumidos por todos los vecinos.',
        '2. Obtención de los kWh térmicos totales, se suman los consumos de:',
        '- Calefacción: kWh calor final – kWh calor inicial',
        '- Refrigeración: kWh frío final – kWh frío inicial',
        `- ACS: (m³ ACS final – m³ ACS inicial) × ${factorAcs}`,
        `3. Origen del valor ${factorAcs} kWh/m³. Este valor representa la energía necesaria para calentar 1 m³ de agua desde 15 °C hasta 55 °C. Se obtiene mediante la fórmula:`,
        `- Q = m·c·(T2 - T1) = 1000 kg × 4186 J/kg·°C × (55 - 15) °C = 167.440.000 J = ${factorAcs} kWh.`,
      ],
    },
    {
      titulo: explicacionEx.aguaCaliente,
      lineas: [textoAguaCaliente(importeM3Acs)],
    },
  ];

  return {
    titulo: texto.titulo,
    emisor: texto.emisor,
    idRecibo: recibo.idFactura,
    fechaEmision: formatearFechaHoraMadrid(fechaEmision),
    fechaInicio: formatearFechaISO(periodo.fechaInicio),
    fechaFin: formatearFechaISO(periodo.fechaFin),
    nombre: recibo.nombre ?? '',
    piso: recibo.piso,
    direccion: `${texto.etiquetas.direccion}, ${recibo.piso}`,
    ciudad: texto.etiquetas.ciudad,
    email: recibo.email ?? '',
    coeficiente: formatearPorcentaje(recibo.porcentajeCoeficienteVivienda),
    contador: recibo.deviceIdentifications.join(', '),
    filasConcepto,
    total: formatearImporte(recibo.importeTotal),
    explicacion: {
      titulo: explicacionEx.titulo,
      importesGeneralesTitulo: explicacionEx.importesGenerales,
      lineasGenerales: [
        `${explicacionEx.facturaElectrica} ${periodo.numeroFactura}`,
        `${explicacionEx.importeElectrico} ${formatearImporte(periodo.importeFacturaElectrica)}`,
        `${explicacionEx.importeFijo} (${porcentajeFijo}%): ${formatearImporte(periodo.importeTotalFijo)}`,
        `${explicacionEx.importeVariable} (${porcentajeVariable}%): ${formatearImporte(periodo.importeTotalVariable)}`,
        `${explicacionEx.kwhTotales} ${formatearKwh(periodo.kwhTotalViviendas)}`,
      ],
      lecturasTitulo: explicacionEx.tusLecturas,
      cabeceraLecturas: {
        inicial: explicacionEx.inicial,
        final: explicacionEx.final,
      },
      filasLectura: [
        {
          concepto: explicacionEx.fechaHora,
          inicial: formatearFechaHoraMadrid(recibo.lecturaInicio),
          final: formatearFechaHoraMadrid(recibo.lecturaFin),
        },
        {
          concepto: explicacionEx.m3Acs,
          inicial: formatearM3(recibo.m3AcsInicial),
          final: formatearM3(recibo.m3AcsFinal),
        },
        {
          concepto: explicacionEx.kwhFrio,
          inicial: formatearKwh(recibo.kwhFrioInicial),
          final: formatearKwh(recibo.kwhFrioFinal),
        },
        {
          concepto: explicacionEx.kwhCalor,
          inicial: formatearKwh(recibo.kwhCalorInicial),
          final: formatearKwh(recibo.kwhCalorFinal),
        },
      ],
      explicacionTitulo: explicacionEx.explicacion,
      bloques,
    },
  };
}
