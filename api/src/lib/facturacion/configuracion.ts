import type { ParametrosFacturacion } from './tipos';

export type ResultadoValidacionConfiguracion =
  | { ok: true; valores: ParametrosFacturacion }
  | { ok: false; error: string };

const CAMPOS_REQUERIDOS: Array<keyof ParametrosFacturacion> = [
  'lineaSuministroId',
  'porcentajeFijo',
  'porcentajeVariable',
  'kwhM3Acs',
  'importeM3Acs',
  'desplazamientoDiasPeriodo',
  'maxDesfaseLecturaMinutos',
  'maxIntentosEmail',
  'envioEmailActivo',
];

const TOLERANCIA_SUMA_PORCENTAJES = 0.0001;

function esNumero(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isFinite(valor);
}

function esEnteroEnRango(valor: unknown, min: number, max: number): valor is number {
  return esNumero(valor) && Number.isInteger(valor) && valor >= min && valor <= max;
}

export function validarParametrosFacturacion(
  entrada: unknown,
): ResultadoValidacionConfiguracion {
  if (typeof entrada !== 'object' || entrada === null || Array.isArray(entrada)) {
    return { ok: false, error: 'Los parámetros de facturación deben ser un objeto' };
  }

  const datos = entrada as Record<string, unknown>;
  const faltantes = CAMPOS_REQUERIDOS.filter((campo) => datos[campo] === undefined);
  if (faltantes.length > 0) {
    return {
      ok: false,
      error: `Faltan campos de configuración: ${faltantes.join(', ')}`,
    };
  }

  if (!esNumero(datos.lineaSuministroId) || !Number.isInteger(datos.lineaSuministroId) || datos.lineaSuministroId <= 0) {
    return { ok: false, error: 'lineaSuministroId debe ser un entero positivo' };
  }

  if (!esNumero(datos.porcentajeFijo) || datos.porcentajeFijo < 0 || datos.porcentajeFijo > 1) {
    return { ok: false, error: 'porcentajeFijo debe estar entre 0 y 1' };
  }

  if (!esNumero(datos.porcentajeVariable) || datos.porcentajeVariable < 0 || datos.porcentajeVariable > 1) {
    return { ok: false, error: 'porcentajeVariable debe estar entre 0 y 1' };
  }

  if (
    Math.abs(datos.porcentajeFijo + datos.porcentajeVariable - 1) >
    TOLERANCIA_SUMA_PORCENTAJES
  ) {
    return {
      ok: false,
      error: 'porcentajeFijo y porcentajeVariable deben sumar 1',
    };
  }

  if (!esNumero(datos.kwhM3Acs) || datos.kwhM3Acs <= 0) {
    return { ok: false, error: 'kwhM3Acs debe ser mayor que 0' };
  }

  if (!esNumero(datos.importeM3Acs) || datos.importeM3Acs < 0) {
    return { ok: false, error: 'importeM3Acs debe ser mayor o igual que 0' };
  }

  if (!esEnteroEnRango(datos.desplazamientoDiasPeriodo, 0, 31)) {
    return {
      ok: false,
      error: 'desplazamientoDiasPeriodo debe ser un entero entre 0 y 31',
    };
  }

  if (!esEnteroEnRango(datos.maxDesfaseLecturaMinutos, 1, 10080)) {
    return {
      ok: false,
      error: 'maxDesfaseLecturaMinutos debe ser un entero entre 1 y 10080',
    };
  }

  if (!esEnteroEnRango(datos.maxIntentosEmail, 1, 10)) {
    return {
      ok: false,
      error: 'maxIntentosEmail debe ser un entero entre 1 y 10',
    };
  }

  if (typeof datos.envioEmailActivo !== 'boolean') {
    return { ok: false, error: 'envioEmailActivo debe ser booleano' };
  }

  return {
    ok: true,
    valores: {
      lineaSuministroId: datos.lineaSuministroId,
      porcentajeFijo: datos.porcentajeFijo,
      porcentajeVariable: datos.porcentajeVariable,
      kwhM3Acs: datos.kwhM3Acs,
      importeM3Acs: datos.importeM3Acs,
      desplazamientoDiasPeriodo: datos.desplazamientoDiasPeriodo,
      maxDesfaseLecturaMinutos: datos.maxDesfaseLecturaMinutos,
      maxIntentosEmail: datos.maxIntentosEmail,
      envioEmailActivo: datos.envioEmailActivo,
    },
  };
}
