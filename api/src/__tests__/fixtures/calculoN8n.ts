// Copia adaptada de la lógica de los nodos `CalculosGenerales` y
// `CalculosVecinos` del workflow de n8n `Facturacion Aerotermia`, sin acceso a
// nodos de n8n ni datos personales. Se usa como oráculo en los tests
// diferenciales del motor puro.

export interface ConsumoN8n {
  piso: string;
  nombre?: string | null;
  email?: string | null;
  enviar_email?: boolean;
  coeficiente: string | number | null;
  device_identification?: string | null;
  device_position_ini?: string | null;
  device_position_fin?: string | null;
  created_ini?: string;
  created_fin?: string;
  kwh_vivienda_calor_inicial: number;
  kwh_vivienda_calor_final: number;
  kwh_vivienda_frio_inicial: number;
  kwh_vivienda_frio_final: number;
  m3_vivienda_acs_inicial: number;
  m3_vivienda_acs_final: number;
}

export interface FacturaN8nInput {
  id: string;
  amount: number;
}

export interface ConfigN8n {
  porcentaje_fijo: number;
  porcentaje_variable: number;
  kwh_m3_calentar_acs: number;
  importe_m3_acs: number;
}

// Helpers copiados de CalculosVecinos
export const toNum = (v: unknown): number => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') return Number(v.replace(',', '.')) || 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const roundUp = (n: unknown, d = 0): number => {
  const factor = Math.pow(10, d);
  return Number((Math.ceil(toNum(n) * factor) / factor).toFixed(d));
};

export const round = (n: unknown, d = 0): number => Number(toNum(n).toFixed(d));

const round0 = (n: unknown) => round(n, 0);
const round2 = (n: unknown) => round(n, 2);
const round2Up = (n: unknown) => roundUp(n, 2);
const round3 = (n: unknown) => round(n, 3);
const round4 = (n: unknown) => round(n, 4);
const round6Up = (n: unknown) => roundUp(n, 6);

export interface CalculosGeneralesN8n {
  id_factura_electrica: string;
  importe_factura_electrica: number;
  importe_total_fijo: number;
  importe_total_variable: number;
  m3_total_acs: number;
  kwh_total_calor: number;
  kwh_total_frio: number;
  kwh_total_acs: number;
  kwh_total_viviendas: number;
  importe_kwh: number;
}

// Nodo CalculosGenerales
export function calculosGeneralesN8n(
  factura: FacturaN8nInput,
  config: ConfigN8n,
  consumos: ConsumoN8n[],
): CalculosGeneralesN8n {
  const amount = Number(factura.amount) || 0;
  const porcentajeFijo = Number(config.porcentaje_fijo) || 0;
  const porcentajeVariable = Number(config.porcentaje_variable) || 0;
  const kwhPorM3Acs = Number(config.kwh_m3_calentar_acs) || 0;

  const importe_total_fijo = amount * porcentajeFijo;
  const importe_total_variable = amount * porcentajeVariable;

  let total_m3_vivienda_acs_inicial = 0;
  let total_m3_vivienda_acs_fin = 0;
  let total_kwh_vivienda_calor_inicial = 0;
  let total_kwh_vivienda_calor_fin = 0;
  let total_kwh_vivienda_frio_inicial = 0;
  let total_kwh_vivienda_frio_fin = 0;

  for (const j of consumos) {
    total_m3_vivienda_acs_inicial += Number(j.m3_vivienda_acs_inicial) || 0;
    total_m3_vivienda_acs_fin += Number(j.m3_vivienda_acs_final) || 0;
    total_kwh_vivienda_calor_inicial += Number(j.kwh_vivienda_calor_inicial) || 0;
    total_kwh_vivienda_calor_fin += Number(j.kwh_vivienda_calor_final) || 0;
    total_kwh_vivienda_frio_inicial += Number(j.kwh_vivienda_frio_inicial) || 0;
    total_kwh_vivienda_frio_fin += Number(j.kwh_vivienda_frio_final) || 0;
  }

  const m3_total_acs = total_m3_vivienda_acs_fin - total_m3_vivienda_acs_inicial;
  const kwh_total_calor = total_kwh_vivienda_calor_fin - total_kwh_vivienda_calor_inicial;
  const kwh_total_frio = total_kwh_vivienda_frio_fin - total_kwh_vivienda_frio_inicial;
  const kwh_total_acs = m3_total_acs * kwhPorM3Acs;
  const kwh_total_viviendas = kwh_total_calor + kwh_total_frio + kwh_total_acs;

  const importe_kwh = kwh_total_viviendas > 0 ? importe_total_variable / kwh_total_viviendas : 0;

  return {
    id_factura_electrica: factura.id,
    importe_factura_electrica: amount,
    importe_total_fijo,
    importe_total_variable,
    m3_total_acs: Number(m3_total_acs.toFixed(3)),
    kwh_total_calor,
    kwh_total_frio,
    kwh_total_acs: Number(kwh_total_acs.toFixed(0)),
    kwh_total_viviendas: Number(kwh_total_viviendas.toFixed(0)),
    importe_kwh: Number(importe_kwh.toFixed(6)),
  };
}

export interface FacturaVecinoN8n {
  piso: string;
  nombre: string | null;
  email: string | null;
  importe_vivienda_total: number;
  importe_vivienda_fijo: number;
  importe_vivienda_variable_calor: number;
  importe_vivienda_variable_frio: number;
  importe_vivienda_variable_acs: number;
  importe_vivienda_acs: number;
  id_factura: string;
  id_factura_electrica: string;
  device_position_ini: string | null | undefined;
  device_position_fin: string | null | undefined;
  coeficiente_vivienda: number;
  porcentaje_coeficiente_vivienda: number;
  device_identification: string | null | undefined;
  m3_vivienda_acs_inicial: number;
  m3_vivienda_acs_final: number;
  kwh_vivienda_calor_inicial: number;
  kwh_vivienda_calor_final: number;
  kwh_vivienda_frio_inicial: number;
  kwh_vivienda_frio_final: number;
  m3_vivienda_acs: number;
  kwh_vivienda_calor: number;
  kwh_vivienda_frio: number;
  kwh_vivienda_acs: number;
  importe_factura_electrica: number;
  importe_total_fijo: number;
  importe_total_variable: number;
  kwh_total_viviendas: number;
  importe_kwh: number;
  importe_m3_acs: number;
  kwh_m3_calentar_acs: number;
  enviar_email: boolean | undefined;
}

// Nodo CalculosVecinos
export function calculosVecinosN8n(
  calc: CalculosGeneralesN8n,
  config: ConfigN8n,
  consumos: ConsumoN8n[],
): FacturaVecinoN8n[] {
  const importe_total_fijo = round2Up(calc.importe_total_fijo);
  const importe_kwh = round6Up(calc.importe_kwh);
  const id_factura_electrica = calc.id_factura_electrica ?? '';
  const importe_factura_electrica = toNum(calc.importe_factura_electrica);
  const importe_total_variable = round2Up(calc.importe_total_variable);
  const kwh_total_viviendas = toNum(calc.kwh_total_viviendas);

  const kwh_m3_calentar_acs = toNum(config.kwh_m3_calentar_acs);
  const importe_m3_acs = toNum(config.importe_m3_acs);

  const facturas: FacturaVecinoN8n[] = [];

  for (const j of consumos) {
    const coeficiente_vivienda = round4(j.coeficiente);
    const porcentaje_coeficiente_vivienda = round2(coeficiente_vivienda * 100);
    const importe_vivienda_fijo = round2(coeficiente_vivienda * importe_total_fijo);

    const m3_vivienda_acs_inicial = round3(j.m3_vivienda_acs_inicial);
    const m3_vivienda_acs_final = round3(j.m3_vivienda_acs_final);
    const kwh_vivienda_calor_inicial = toNum(j.kwh_vivienda_calor_inicial);
    const kwh_vivienda_calor_final = toNum(j.kwh_vivienda_calor_final);
    const kwh_vivienda_frio_inicial = toNum(j.kwh_vivienda_frio_inicial);
    const kwh_vivienda_frio_final = toNum(j.kwh_vivienda_frio_final);

    const m3_vivienda_acs = round3(m3_vivienda_acs_final - m3_vivienda_acs_inicial);
    const kwh_vivienda_calor = toNum(kwh_vivienda_calor_final - kwh_vivienda_calor_inicial);
    const kwh_vivienda_frio = toNum(kwh_vivienda_frio_final - kwh_vivienda_frio_inicial);
    const kwh_vivienda_acs = round0(m3_vivienda_acs * kwh_m3_calentar_acs);

    const importe_vivienda_variable_calor = round2Up(kwh_vivienda_calor * importe_kwh);
    const importe_vivienda_variable_frio = round2Up(kwh_vivienda_frio * importe_kwh);
    const importe_vivienda_variable_acs = round2Up(kwh_vivienda_acs * importe_kwh);
    const importe_vivienda_variable = round2Up(
      importe_vivienda_variable_calor + importe_vivienda_variable_frio + importe_vivienda_variable_acs,
    );

    const importe_vivienda_acs = round2Up(m3_vivienda_acs * importe_m3_acs);
    const importe_vivienda_total = round2Up(
      importe_vivienda_fijo + importe_vivienda_variable + importe_vivienda_acs,
    );

    facturas.push({
      piso: j.piso,
      nombre: j.nombre ?? null,
      email: j.email ?? null,
      importe_vivienda_total,
      importe_vivienda_fijo,
      importe_vivienda_variable_calor,
      importe_vivienda_variable_frio,
      importe_vivienda_variable_acs,
      importe_vivienda_acs,
      id_factura: `${id_factura_electrica}-${j.piso}`,
      id_factura_electrica,
      device_position_ini: j.device_position_ini,
      device_position_fin: j.device_position_fin,
      coeficiente_vivienda,
      porcentaje_coeficiente_vivienda,
      device_identification: j.device_identification,
      m3_vivienda_acs_inicial,
      m3_vivienda_acs_final,
      kwh_vivienda_calor_inicial,
      kwh_vivienda_calor_final,
      kwh_vivienda_frio_inicial,
      kwh_vivienda_frio_final,
      m3_vivienda_acs,
      kwh_vivienda_calor,
      kwh_vivienda_frio,
      kwh_vivienda_acs,
      importe_factura_electrica,
      importe_total_fijo,
      importe_total_variable,
      kwh_total_viviendas,
      importe_kwh,
      importe_m3_acs,
      kwh_m3_calentar_acs,
      enviar_email: j.enviar_email,
    });
  }

  return facturas;
}
