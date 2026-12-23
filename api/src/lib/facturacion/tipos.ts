export interface ParametrosFacturacion {
  lineaSuministroId: number;
  porcentajeFijo: number;
  porcentajeVariable: number;
  kwhM3Acs: number;
  importeM3Acs: number;
  desplazamientoDiasPeriodo: number;
  maxDesfaseLecturaMinutos: number;
  maxIntentosEmail: number;
  envioEmailActivo: boolean;
}

export interface FacturaSuministroFacturable {
  id: string;
  numeroFactura: string;
  importe: number;
  periodoInicio: string;
  periodoFin: string;
}

export interface VecinoFacturacion {
  piso: string;
  nombre: string | null;
  email: string | null;
  enviarEmail: boolean;
  coeficiente: string | number | null;
}

export interface VentanaLecturas {
  inicio: Date;
  fin: Date;
}

export interface LecturaDispositivo {
  deviceIdentification: string;
  devicePositionIni: string | null;
  devicePositionFin: string | null;
  lecturaInicio: Date;
  lecturaFin: Date;
  energyWhCalorInicial: number;
  energyWhCalorFinal: number;
  energyWhFrioInicial: number;
  energyWhFrioFinal: number;
  volumeM3AcsInicial: number;
  volumeM3AcsFinal: number;
}

export interface ReciboCalculado {
  idFactura: string;
  piso: string;
  nombre: string | null;
  email: string | null;
  enviarEmail: boolean;
  coeficienteVivienda: number;
  porcentajeCoeficienteVivienda: number;
  deviceIdentifications: string[];
  devicePositionIni: string;
  devicePositionFin: string;
  lecturaInicio: Date;
  lecturaFin: Date;
  kwhCalorInicial: number;
  kwhCalorFinal: number;
  kwhFrioInicial: number;
  kwhFrioFinal: number;
  m3AcsInicial: number;
  m3AcsFinal: number;
  kwhCalor: number;
  kwhFrio: number;
  m3Acs: number;
  kwhAcs: number;
  importeFijo: number;
  importeVariableCalor: number;
  importeVariableFrio: number;
  importeVariableAcs: number;
  importeAcs: number;
  importeTotal: number;
}

export interface PeriodoCalculado {
  numeroFactura: string;
  periodoInicio: string;
  periodoFin: string;
  fechaInicio: string;
  fechaFin: string;
  importeFacturaElectrica: number;
  importeTotalFijo: number;
  importeTotalVariable: number;
  importeKwh: number;
  kwhTotalCalor: number;
  kwhTotalFrio: number;
  kwhTotalAcs: number;
  kwhTotalViviendas: number;
  m3TotalAcs: number;
  parametros: ParametrosFacturacion;
  recibos: ReciboCalculado[];
}

export type CodigoIncidencia =
  | 'lecturas_incompletas'
  | 'lecturas_desfasadas'
  | 'contador_sin_vecino'
  | 'contador_cambio_piso';

export type ResultadoCalculo =
  | { ok: true; periodo: PeriodoCalculado }
  | { ok: false; incidencia: { codigo: CodigoIncidencia; detalle: string } };
