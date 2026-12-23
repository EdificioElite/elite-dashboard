// Validación histórica de facturación de aerotermia (SOLO LECTURA).
//
// Desarrollo:
//   npm run facturacion:validar -- --linea-id=1 --porcentaje-fijo=0.3 ...
// Producción:
//   node dist/scripts/facturacionValidar.js --linea-id=1 --porcentaje-fijo=0.3 ...
//
// No escribe en la base de datos ni en Drive. Todos los parámetros de negocio
// son obligatorios y se pasan por flags; no hay valores por defecto:
//   --linea-id --porcentaje-fijo --porcentaje-variable --kwh-m3-acs
//   --importe-m3-acs --desplazamiento-dias --max-desfase-minutos [--json]

import { pool } from '../db';
import type { ParametrosFacturacion } from '../lib/facturacion/tipos';
import {
  validarHistoricoFacturacion,
  type InformeValidacion,
} from '../lib/facturacion/validacion';

const CLAVES_VALOR = [
  'linea-id',
  'porcentaje-fijo',
  'porcentaje-variable',
  'kwh-m3-acs',
  'importe-m3-acs',
  'desplazamiento-dias',
  'max-desfase-minutos',
] as const;

export interface ArgumentosValidacion {
  parametros: ParametrosFacturacion;
  json: boolean;
}

export function parsearArgumentos(argv: string[]): ArgumentosValidacion {
  const valores = new Map<string, string>();
  const permitidas = new Set<string>(CLAVES_VALOR);
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      throw new Error(`Argumento inesperado: ${arg}`);
    }

    const resto = arg.slice(2);
    const eq = resto.indexOf('=');
    let clave: string;
    let valor: string | undefined;

    if (eq >= 0) {
      clave = resto.slice(0, eq);
      valor = resto.slice(eq + 1);
    } else {
      clave = resto;
      if (clave === 'json') {
        json = true;
        continue;
      }
      valor = argv[i + 1];
      if (valor === undefined || valor.startsWith('--')) {
        throw new Error(`Falta valor para --${clave}`);
      }
      i++;
    }

    if (!permitidas.has(clave)) {
      throw new Error(`Flag desconocida: --${clave}`);
    }
    if (valores.has(clave)) {
      throw new Error(`Flag repetida: --${clave}`);
    }
    if (valor === '') {
      throw new Error(`Falta valor para --${clave}`);
    }
    valores.set(clave, valor);
  }

  const requerido = (clave: string): string => {
    const valor = valores.get(clave);
    if (valor === undefined) {
      throw new Error(`Falta flag obligatorio --${clave}`);
    }
    return valor;
  };

  const numero = (clave: string): number => {
    const valor = requerido(clave);
    const n = Number(valor);
    if (!Number.isFinite(n)) {
      throw new Error(`Valor numérico inválido para --${clave}: ${valor}`);
    }
    return n;
  };

  const entero = (clave: string): number => {
    const n = numero(clave);
    if (!Number.isInteger(n)) {
      throw new Error(`Valor entero inválido para --${clave}: ${n}`);
    }
    return n;
  };

  const lineaSuministroId = entero('linea-id');
  if (lineaSuministroId <= 0) {
    throw new Error(`--linea-id debe ser un entero positivo: ${lineaSuministroId}`);
  }

  const maxDesfaseLecturaMinutos = numero('max-desfase-minutos');
  if (maxDesfaseLecturaMinutos < 0) {
    throw new Error(
      `--max-desfase-minutos no puede ser negativo: ${maxDesfaseLecturaMinutos}`,
    );
  }

  return {
    parametros: {
      lineaSuministroId,
      porcentajeFijo: numero('porcentaje-fijo'),
      porcentajeVariable: numero('porcentaje-variable'),
      kwhM3Acs: numero('kwh-m3-acs'),
      importeM3Acs: numero('importe-m3-acs'),
      desplazamientoDiasPeriodo: entero('desplazamiento-dias'),
      maxDesfaseLecturaMinutos,
      maxIntentosEmail: 0,
      envioEmailActivo: false,
    },
    json,
  };
}

export function formatearInforme(informe: InformeValidacion): string {
  const lineas = [
    'Validación histórica de facturación (solo lectura)',
    `Facturas elegibles: ${informe.totalFacturas}`,
    `Bloqueantes: ${informe.bloqueantes}`,
    `Esperadas por cambio de vecino: ${informe.esperadas}`,
    `Avisos: ${informe.avisos.length}`,
    `Incidencias: ${informe.incidencias.length}`,
    `Resultado: ${informe.ok ? 'OK' : 'REVISAR'}`,
  ];

  if (informe.diferencias.length > 0) {
    lineas.push('', 'Diferencias:');
    for (const diferencia of informe.diferencias) {
      const factura = diferencia.factura ?? '(sin factura)';
      const piso = diferencia.piso === null ? '' : ` piso=${diferencia.piso}`;
      lineas.push(
        `- [${diferencia.tipo}] ${factura}${piso} ${diferencia.campo}: ${diferencia.detalle}`,
      );
    }
  }

  if (informe.avisos.length > 0) {
    lineas.push('', 'Avisos:');
    for (const aviso of informe.avisos) {
      const factura = aviso.factura ?? '(sin factura)';
      const piso = aviso.piso === null ? '' : ` piso=${aviso.piso}`;
      lineas.push(`- ${factura}${piso} ${aviso.campo}: ${aviso.detalle}`);
    }
  }

  if (informe.incidencias.length > 0) {
    lineas.push('', 'Incidencias:');
    for (const incidencia of informe.incidencias) {
      lineas.push(`- ${incidencia.factura} ${incidencia.codigo}: ${incidencia.detalle}`);
    }
  }

  return lineas.join('\n');
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  let argumentos: ArgumentosValidacion;
  try {
    argumentos = parsearArgumentos(argv);
  } catch (err) {
    console.error(`Error de argumentos: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  try {
    const informe = await validarHistoricoFacturacion(argumentos.parametros);
    if (argumentos.json) {
      console.log(JSON.stringify(informe, null, 2));
    } else {
      console.log(formatearInforme(informe));
    }
    return informe.ok ? 0 : 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main()
    .then((codigo) => process.exit(codigo))
    .catch((err) => {
      console.error(
        `Error ejecutando la validación: ${err instanceof Error ? err.message : String(err)}`,
      );
      process.exit(1);
    });
}
