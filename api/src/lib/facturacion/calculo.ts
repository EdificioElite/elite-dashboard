import type {
  FacturaSuministroFacturable,
  LecturaDispositivo,
  ParametrosFacturacion,
  PeriodoCalculado,
  ReciboCalculado,
  ResultadoCalculo,
  VecinoFacturacion,
  VentanaLecturas,
} from './tipos';

// Replica la aritmética JavaScript de los nodos de n8n (toNum/round/roundUp).
export const toNum = (v: unknown): number => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') return Number(v.replace(',', '.')) || 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const roundN = (n: unknown, d = 0): number => Number(toNum(n).toFixed(d));

export const roundUp = (n: unknown, d = 0): number => {
  const factor = Math.pow(10, d);
  return Number((Math.ceil(toNum(n) * factor) / factor).toFixed(d));
};

const round0 = (n: unknown): number => roundN(n, 0);
const round2 = (n: unknown): number => roundN(n, 2);
const round2Up = (n: unknown): number => roundUp(n, 2);
const round3 = (n: unknown): number => roundN(n, 3);
const round4 = (n: unknown): number => roundN(n, 4);
const round6Up = (n: unknown): number => roundUp(n, 6);

function parseFecha(fecha: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!m) throw new Error(`Fecha inválida: ${fecha}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Fecha inválida: ${fecha}`);
  }
  return { year, month, day };
}

export function derivarFechasPeriodo(
  periodoInicio: string,
  periodoFin: string,
  desplazamientoDias: number,
): { fechaInicio: string; fechaFin: string } {
  if (!Number.isInteger(desplazamientoDias)) {
    throw new Error(`Desplazamiento de días inválido: ${desplazamientoDias}`);
  }
  const desplazar = (fecha: string): string => {
    const { year, month, day } = parseFecha(fecha);
    const d = new Date(Date.UTC(year, month - 1, day + desplazamientoDias));
    return d.toISOString().slice(0, 10);
  };
  return {
    fechaInicio: desplazar(periodoInicio),
    fechaFin: desplazar(periodoFin),
  };
}

interface GrupoPiso {
  piso: string;
  vecino: VecinoFacturacion;
  lecturas: LecturaDispositivo[];
}

interface PisoAgregado {
  piso: string;
  vecino: VecinoFacturacion;
  deviceIdentifications: string[];
  lecturaInicio: Date;
  lecturaFin: Date;
  kwhCalorInicialRaw: number;
  kwhCalorFinalRaw: number;
  kwhFrioInicialRaw: number;
  kwhFrioFinalRaw: number;
  m3AcsInicialRaw: number;
  m3AcsFinalRaw: number;
}

function incidencia(
  codigo: 'lecturas_incompletas' | 'lecturas_desfasadas' | 'contador_sin_vecino' | 'contador_cambio_piso',
  detalle: string,
): ResultadoCalculo {
  return { ok: false, incidencia: { codigo, detalle } };
}

export function calcularPeriodo(
  factura: FacturaSuministroFacturable,
  config: ParametrosFacturacion,
  lecturas: LecturaDispositivo[],
  vecinos: VecinoFacturacion[],
  ventana: VentanaLecturas,
): ResultadoCalculo {
  const grupos = new Map<string, GrupoPiso>();

  for (const lectura of lecturas) {
    const id = lectura.deviceIdentification;

    // Una sola marca en el periodo (o marcas sin intervalo) no es consumo 0.
    if (lectura.lecturaInicio.getTime() >= lectura.lecturaFin.getTime()) {
      return incidencia(
        'lecturas_incompletas',
        `Contador ${id} con una sola marca de lectura en el periodo`,
      );
    }

    if (lectura.devicePositionIni === null || lectura.devicePositionFin === null) {
      return incidencia(
        'contador_sin_vecino',
        `Contador ${id} con posición nula en el periodo`,
      );
    }

    if (lectura.devicePositionIni !== lectura.devicePositionFin) {
      return incidencia(
        'contador_cambio_piso',
        `Contador ${id} cambió de posición ${lectura.devicePositionIni} -> ${lectura.devicePositionFin}`,
      );
    }

    const piso = lectura.devicePositionFin;
    const vecino = vecinos.find((v) => v.piso === piso);
    if (!vecino) {
      return incidencia(
        'contador_sin_vecino',
        `Contador ${id} en posición ${piso} sin vecino correspondiente`,
      );
    }

    const grupo = grupos.get(piso);
    if (grupo) {
      grupo.lecturas.push(lectura);
    } else {
      grupos.set(piso, { piso, vecino, lecturas: [lectura] });
    }
  }

  const maxDesfaseMs = toNum(config.maxDesfaseLecturaMinutos) * 60_000;
  const inicioMs = ventana.inicio.getTime();
  const finMs = ventana.fin.getTime();
  const pisos: PisoAgregado[] = [];

  for (const grupo of grupos.values()) {
    let lecturaInicio = grupo.lecturas[0].lecturaInicio;
    let lecturaFin = grupo.lecturas[0].lecturaFin;
    for (const l of grupo.lecturas) {
      if (l.lecturaInicio.getTime() < lecturaInicio.getTime()) lecturaInicio = l.lecturaInicio;
      if (l.lecturaFin.getTime() > lecturaFin.getTime()) lecturaFin = l.lecturaFin;
    }

    if (
      Math.abs(lecturaInicio.getTime() - inicioMs) > maxDesfaseMs ||
      Math.abs(finMs - lecturaFin.getTime()) > maxDesfaseMs
    ) {
      return incidencia(
        'lecturas_desfasadas',
        `Piso ${grupo.piso}: lecturas fuera del margen de ${config.maxDesfaseLecturaMinutos} minutos`,
      );
    }

    const lecturasOrdenadas = [...grupo.lecturas].sort((a, b) =>
      a.deviceIdentification < b.deviceIdentification ? -1 : a.deviceIdentification > b.deviceIdentification ? 1 : 0,
    );

    let kwhCalorInicialRaw = 0;
    let kwhCalorFinalRaw = 0;
    let kwhFrioInicialRaw = 0;
    let kwhFrioFinalRaw = 0;
    let m3AcsInicialRaw = 0;
    let m3AcsFinalRaw = 0;

    for (const l of lecturasOrdenadas) {
      // ROUND(energía_wh / 1000.0) a kWh enteros, como en ConsumoMensual.
      kwhCalorInicialRaw += round0(toNum(l.energyWhCalorInicial) / 1000);
      kwhCalorFinalRaw += round0(toNum(l.energyWhCalorFinal) / 1000);
      kwhFrioInicialRaw += round0(toNum(l.energyWhFrioInicial) / 1000);
      kwhFrioFinalRaw += round0(toNum(l.energyWhFrioFinal) / 1000);
      m3AcsInicialRaw += toNum(l.volumeM3AcsInicial);
      m3AcsFinalRaw += toNum(l.volumeM3AcsFinal);
    }

    pisos.push({
      piso: grupo.piso,
      vecino: grupo.vecino,
      deviceIdentifications: lecturasOrdenadas.map((l) => l.deviceIdentification),
      lecturaInicio,
      lecturaFin,
      kwhCalorInicialRaw,
      kwhCalorFinalRaw,
      kwhFrioInicialRaw,
      kwhFrioFinalRaw,
      m3AcsInicialRaw,
      m3AcsFinalRaw,
    });
  }

  if (lecturas.length === 0 || pisos.length === 0) {
    return incidencia('lecturas_incompletas', 'Sin lecturas para el periodo');
  }

  // Totales generales con Σfinal − Σinicial sin redondear (CalculosGenerales).
  let totalM3Inicial = 0;
  let totalM3Final = 0;
  let totalKwhCalorInicial = 0;
  let totalKwhCalorFinal = 0;
  let totalKwhFrioInicial = 0;
  let totalKwhFrioFinal = 0;

  for (const p of pisos) {
    totalM3Inicial += p.m3AcsInicialRaw;
    totalM3Final += p.m3AcsFinalRaw;
    totalKwhCalorInicial += p.kwhCalorInicialRaw;
    totalKwhCalorFinal += p.kwhCalorFinalRaw;
    totalKwhFrioInicial += p.kwhFrioInicialRaw;
    totalKwhFrioFinal += p.kwhFrioFinalRaw;
  }

  const m3TotalAcsRaw = totalM3Final - totalM3Inicial;
  const kwhTotalCalorRaw = totalKwhCalorFinal - totalKwhCalorInicial;
  const kwhTotalFrioRaw = totalKwhFrioFinal - totalKwhFrioInicial;
  const kwhM3Acs = toNum(config.kwhM3Acs);
  const importeM3Acs = toNum(config.importeM3Acs);
  const importeFactura = toNum(factura.importe);
  const porcentajeFijo = toNum(config.porcentajeFijo);
  const porcentajeVariable = toNum(config.porcentajeVariable);

  const kwhTotalAcsRaw = m3TotalAcsRaw * kwhM3Acs;
  const kwhTotalViviendasRaw = kwhTotalCalorRaw + kwhTotalFrioRaw + kwhTotalAcsRaw;
  const importeTotalFijoRaw = importeFactura * porcentajeFijo;
  const importeTotalVariableRaw = importeFactura * porcentajeVariable;
  const importeKwhRaw =
    kwhTotalViviendasRaw > 0 ? importeTotalVariableRaw / kwhTotalViviendasRaw : 0;

  const importeTotalFijo = round2Up(importeTotalFijoRaw);
  const importeTotalVariable = round2Up(importeTotalVariableRaw);
  const importeKwh = round6Up(roundN(importeKwhRaw, 6));

  const { fechaInicio, fechaFin } = derivarFechasPeriodo(
    factura.periodoInicio,
    factura.periodoFin,
    config.desplazamientoDiasPeriodo,
  );

  const recibos: ReciboCalculado[] = pisos.map((p) => {
    const coeficienteVivienda = round4(p.vecino.coeficiente);
    const porcentajeCoeficienteVivienda = round2(coeficienteVivienda * 100);
    const importeFijo = round2(coeficienteVivienda * importeTotalFijo);

    const m3AcsInicial = round3(p.m3AcsInicialRaw);
    const m3AcsFinal = round3(p.m3AcsFinalRaw);
    const kwhCalorInicial = toNum(p.kwhCalorInicialRaw);
    const kwhCalorFinal = toNum(p.kwhCalorFinalRaw);
    const kwhFrioInicial = toNum(p.kwhFrioInicialRaw);
    const kwhFrioFinal = toNum(p.kwhFrioFinalRaw);

    const m3Acs = round3(m3AcsFinal - m3AcsInicial);
    const kwhCalor = toNum(kwhCalorFinal - kwhCalorInicial);
    const kwhFrio = toNum(kwhFrioFinal - kwhFrioInicial);
    const kwhAcs = round0(m3Acs * kwhM3Acs);

    const importeVariableCalor = round2Up(kwhCalor * importeKwh);
    const importeVariableFrio = round2Up(kwhFrio * importeKwh);
    const importeVariableAcs = round2Up(kwhAcs * importeKwh);
    // En n8n, CalculosGenerales/CalculosVecinos redondean los importes de cada
    // concepto antes de sumarlos para el total de la vivienda.
    const importeVariableTotal = round2Up(
      importeVariableCalor + importeVariableFrio + importeVariableAcs,
    );
    const importeAcs = round2Up(m3Acs * importeM3Acs);
    const importeTotal = round2Up(importeFijo + importeVariableTotal + importeAcs);

    return {
      idFactura: `${factura.numeroFactura}-${p.piso}`,
      piso: p.piso,
      nombre: p.vecino.nombre,
      email: p.vecino.email,
      enviarEmail: p.vecino.enviarEmail,
      coeficienteVivienda,
      porcentajeCoeficienteVivienda,
      deviceIdentifications: p.deviceIdentifications,
      devicePositionIni: p.piso,
      devicePositionFin: p.piso,
      lecturaInicio: p.lecturaInicio,
      lecturaFin: p.lecturaFin,
      kwhCalorInicial,
      kwhCalorFinal,
      kwhFrioInicial,
      kwhFrioFinal,
      m3AcsInicial,
      m3AcsFinal,
      kwhCalor,
      kwhFrio,
      m3Acs,
      kwhAcs,
      importeFijo,
      importeVariableCalor,
      importeVariableFrio,
      importeVariableAcs,
      importeAcs,
      importeTotal,
    };
  });

  const periodo: PeriodoCalculado = {
    numeroFactura: factura.numeroFactura,
    periodoInicio: factura.periodoInicio,
    periodoFin: factura.periodoFin,
    fechaInicio,
    fechaFin,
    importeFacturaElectrica: importeFactura,
    importeTotalFijo,
    importeTotalVariable,
    importeKwh,
    kwhTotalCalor: kwhTotalCalorRaw,
    kwhTotalFrio: kwhTotalFrioRaw,
    kwhTotalAcs: round0(kwhTotalAcsRaw),
    kwhTotalViviendas: round0(kwhTotalViviendasRaw),
    m3TotalAcs: round3(m3TotalAcsRaw),
    parametros: { ...config },
    recibos,
  };

  return { ok: true, periodo };
}
