import { calcularPeriodo, derivarFechasPeriodo } from './calculo';
import {
  cargarFacturaelectricaHistorica,
  cargarFacturasHistoricas,
  cargarLecturasDispositivos,
  cargarVecinosFacturacion,
  listarFacturasFacturables,
  ventanaLecturasMadrid,
  type FacturaElectricaHistorica,
  type FacturaHistorica,
} from './repositorio';
import type {
  CodigoIncidencia,
  FacturaSuministroFacturable,
  ParametrosFacturacion,
  PeriodoCalculado,
  ReciboCalculado,
} from './tipos';

export type TipoDiferencia = 'esperada_por_vecino' | 'bloqueante';

export interface DiferenciaValidacion {
  tipo: TipoDiferencia;
  campo: string;
  factura: string | null;
  piso: string | null;
  historico: string | number | null;
  calculado: string | number | null;
  detalle: string;
}

/** Diferencia informativa que no bloquea la validación (p. ej. consumo vs kwh_electricos). */
export interface AvisoValidacion {
  campo: string;
  factura: string | null;
  piso: string | null;
  historico: string | number | null;
  calculado: string | number | null;
  detalle: string;
}

export interface IncidenciaValidacion {
  factura: string;
  codigo: CodigoIncidencia;
  detalle: string;
}

export interface InformeValidacion {
  totalFacturas: number;
  ok: boolean;
  bloqueantes: number;
  esperadas: number;
  diferencias: DiferenciaValidacion[];
  avisos: AvisoValidacion[];
  incidencias: IncidenciaValidacion[];
}

export interface DepsValidacion {
  ventanaLecturasMadrid: typeof ventanaLecturasMadrid;
  listarFacturasFacturables: typeof listarFacturasFacturables;
  cargarVecinosFacturacion: typeof cargarVecinosFacturacion;
  cargarLecturasDispositivos: typeof cargarLecturasDispositivos;
  cargarFacturasHistoricas: typeof cargarFacturasHistoricas;
  cargarFacturaelectricaHistorica: typeof cargarFacturaelectricaHistorica;
}

export const depsValidacionPorDefecto: DepsValidacion = {
  ventanaLecturasMadrid,
  listarFacturasFacturables,
  cargarVecinosFacturacion,
  cargarLecturasDispositivos,
  cargarFacturasHistoricas,
  cargarFacturaelectricaHistorica,
};

interface CampoNumerico {
  campo: string;
  historico: (h: FacturaHistorica) => number | null;
  calculado: (p: PeriodoCalculado, r: ReciboCalculado, params: ParametrosFacturacion) => number;
  decimales: number;
  dependienteCoeficiente?: boolean;
}

const CAMPOS_NUMERICOS: CampoNumerico[] = [
  {
    campo: 'importe_vivienda_total',
    historico: (h) => h.importeViviendaTotal,
    calculado: (_p, r) => r.importeTotal,
    decimales: 2,
    dependienteCoeficiente: true,
  },
  {
    campo: 'importe_vivienda_fijo',
    historico: (h) => h.importeViviendaFijo,
    calculado: (_p, r) => r.importeFijo,
    decimales: 2,
    dependienteCoeficiente: true,
  },
  {
    campo: 'importe_vivienda_variable_calor',
    historico: (h) => h.importeViviendaVariableCalor,
    calculado: (_p, r) => r.importeVariableCalor,
    decimales: 2,
  },
  {
    campo: 'importe_vivienda_variable_frio',
    historico: (h) => h.importeViviendaVariableFrio,
    calculado: (_p, r) => r.importeVariableFrio,
    decimales: 2,
  },
  {
    campo: 'importe_vivienda_variable_acs',
    historico: (h) => h.importeViviendaVariableAcs,
    calculado: (_p, r) => r.importeVariableAcs,
    decimales: 2,
  },
  {
    campo: 'importe_vivienda_acs',
    historico: (h) => h.importeViviendaAcs,
    calculado: (_p, r) => r.importeAcs,
    decimales: 2,
  },
  {
    campo: 'coeficiente_vivienda',
    historico: (h) => h.coeficienteVivienda,
    calculado: (_p, r) => r.coeficienteVivienda,
    decimales: 4,
    dependienteCoeficiente: true,
  },
  {
    campo: 'porcentaje_coeficiente_vivienda',
    historico: (h) => h.porcentajeCoeficienteVivienda,
    calculado: (_p, r) => r.porcentajeCoeficienteVivienda,
    decimales: 2,
    dependienteCoeficiente: true,
  },
  {
    campo: 'm3_vivienda_acs_inicial',
    historico: (h) => h.m3ViviendaAcsInicial,
    calculado: (_p, r) => r.m3AcsInicial,
    decimales: 3,
  },
  {
    campo: 'm3_vivienda_acs_final',
    historico: (h) => h.m3ViviendaAcsFinal,
    calculado: (_p, r) => r.m3AcsFinal,
    decimales: 3,
  },
  {
    campo: 'm3_vivienda_acs',
    historico: (h) => h.m3ViviendaAcs,
    calculado: (_p, r) => r.m3Acs,
    decimales: 3,
  },
  {
    campo: 'kwh_vivienda_acs',
    historico: (h) => h.kwhViviendaAcs,
    calculado: (_p, r) => r.kwhAcs,
    decimales: 0,
  },
  {
    campo: 'importe_factura_electrica',
    historico: (h) => h.importeFacturaElectrica,
    calculado: (p) => p.importeFacturaElectrica,
    decimales: 2,
  },
  {
    campo: 'importe_total_fijo',
    historico: (h) => h.importeTotalFijo,
    calculado: (p) => p.importeTotalFijo,
    decimales: 2,
  },
  {
    campo: 'importe_total_variable',
    historico: (h) => h.importeTotalVariable,
    calculado: (p) => p.importeTotalVariable,
    decimales: 2,
  },
  {
    campo: 'importe_kwh',
    historico: (h) => h.importeKwh,
    calculado: (p) => p.importeKwh,
    decimales: 6,
  },
  {
    campo: 'importe_m3_acs',
    historico: (h) => h.importeM3Acs,
    calculado: (_p, _r, params) => params.importeM3Acs,
    decimales: 2,
  },
  {
    campo: 'kwh_vivienda_calor_inicial',
    historico: (h) => h.kwhViviendaCalorInicial,
    calculado: (_p, r) => r.kwhCalorInicial,
    decimales: 0,
  },
  {
    campo: 'kwh_vivienda_calor_final',
    historico: (h) => h.kwhViviendaCalorFinal,
    calculado: (_p, r) => r.kwhCalorFinal,
    decimales: 0,
  },
  {
    campo: 'kwh_vivienda_frio_inicial',
    historico: (h) => h.kwhViviendaFrioInicial,
    calculado: (_p, r) => r.kwhFrioInicial,
    decimales: 0,
  },
  {
    campo: 'kwh_vivienda_frio_final',
    historico: (h) => h.kwhViviendaFrioFinal,
    calculado: (_p, r) => r.kwhFrioFinal,
    decimales: 0,
  },
  {
    campo: 'kwh_vivienda_calor',
    historico: (h) => h.kwhViviendaCalor,
    calculado: (_p, r) => r.kwhCalor,
    decimales: 0,
  },
  {
    campo: 'kwh_vivienda_frio',
    historico: (h) => h.kwhViviendaFrio,
    calculado: (_p, r) => r.kwhFrio,
    decimales: 0,
  },
  {
    campo: 'kwh_total_viviendas',
    historico: (h) => h.kwhTotalViviendas,
    calculado: (p) => p.kwhTotalViviendas,
    decimales: 0,
  },
  {
    campo: 'kwh_m3_calentar_acs',
    historico: (h) => h.kwhM3CalentarAcs,
    calculado: (_p, _r, params) => params.kwhM3Acs,
    decimales: 4,
  },
];

const formateadorFechaMadrid = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function fechaMadridDeDate(fecha: Date): string {
  const partes = formateadorFechaMadrid.formatToParts(fecha);
  const valor = (tipo: Intl.DateTimeFormatPartTypes): string =>
    partes.find((p) => p.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

function normalizarFechaTexto(valor: string | null): string | null {
  if (valor === null) return null;
  const texto = valor.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  if (/^\d{4}-\d{2}-\d{2}[ T]/.test(texto)) {
    const tieneZona = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(texto);
    if (tieneZona) {
      const iso = texto.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
      const fecha = new Date(iso);
      if (!Number.isNaN(fecha.getTime())) return fechaMadridDeDate(fecha);
    }
    return texto.slice(0, 10);
  }
  const fecha = new Date(texto);
  if (!Number.isNaN(fecha.getTime())) return fechaMadridDeDate(fecha);
  return texto;
}

function igualNumero(
  historico: number | null | undefined,
  calculado: number | null | undefined,
  decimales: number,
): boolean {
  if (historico === null || historico === undefined) {
    return calculado === null || calculado === undefined;
  }
  if (calculado === null || calculado === undefined) return false;
  if (!Number.isFinite(historico) || !Number.isFinite(calculado)) return false;
  const tolerancia = 0.5 * Math.pow(10, -decimales) + 1e-9;
  return Math.abs(historico - calculado) <= tolerancia;
}

function formatearValor(valor: string | number | null): string {
  return valor === null ? 'null' : String(valor);
}

export async function validarHistoricoFacturacion(
  parametros: ParametrosFacturacion,
  deps: DepsValidacion = depsValidacionPorDefecto,
): Promise<InformeValidacion> {
  const [facturas, vecinos, historicas, electricas] = await Promise.all([
    deps.listarFacturasFacturables(parametros.lineaSuministroId),
    deps.cargarVecinosFacturacion(),
    deps.cargarFacturasHistoricas(),
    deps.cargarFacturaelectricaHistorica(),
  ]);

  const diferencias: DiferenciaValidacion[] = [];
  const avisos: AvisoValidacion[] = [];
  const incidencias: IncidenciaValidacion[] = [];

  const agregarDiferencia = (
    tipo: TipoDiferencia,
    campo: string,
    factura: string | null,
    piso: string | null,
    historico: string | number | null,
    calculado: string | number | null,
    detalle?: string,
  ): void => {
    diferencias.push({
      tipo,
      campo,
      factura,
      piso,
      historico,
      calculado,
      detalle:
        detalle ??
        `Campo ${campo}: histórico=${formatearValor(historico)}, calculado=${formatearValor(calculado)}`,
    });
  };

  const agregarAviso = (
    campo: string,
    factura: string | null,
    piso: string | null,
    historico: string | number | null,
    calculado: string | number | null,
    detalle: string,
  ): void => {
    avisos.push({ campo, factura, piso, historico, calculado, detalle });
  };

  const facturablesPorNumero = new Map<string, FacturaSuministroFacturable>();
  for (const factura of facturas) {
    facturablesPorNumero.set(factura.numeroFactura, factura);
  }

  const electricasPorId = new Map<string, FacturaElectricaHistorica[]>();
  for (const electrica of electricas) {
    const existentes = electricasPorId.get(electrica.id);
    if (existentes) existentes.push(electrica);
    else electricasPorId.set(electrica.id, [electrica]);
  }

  const historicasPorId = new Map<string, FacturaHistorica>();
  for (const historica of historicas) {
    historicasPorId.set(historica.idFactura, historica);
  }

  // Cobertura: toda facturaelectricidad debe tener su factura de suministro
  // facturable. El consumo de suministro vs kwh_electricos es un aviso no
  // bloqueante (comprobación informativa para futuras COP).
  const coberturaBloqueada = new Set<string>();
  for (const [idElectrica, filas] of electricasPorId) {
    const primera = filas[0];
    if (primera.facturaSuministroId === null) {
      coberturaBloqueada.add(idElectrica);
      agregarDiferencia(
        'bloqueante',
        'cobertura_facturas_suministro',
        idElectrica,
        null,
        null,
        null,
        `Falta factura de facturas_suministro para facturaelectrica ${idElectrica}`,
      );
    } else if (!facturablesPorNumero.has(idElectrica)) {
      coberturaBloqueada.add(idElectrica);
      agregarDiferencia(
        'bloqueante',
        'cobertura_facturas_suministro',
        idElectrica,
        null,
        null,
        null,
        `La factura de facturas_suministro de ${idElectrica} no es facturable o su numero_factura no coincide con facturaelectrica.id`,
      );
    }

    if (primera.facturaSuministroId !== null) {
      const vistas = new Set<string>();
      for (const fila of filas) {
        const clave = `${fila.suministroConsumo ?? 'null'}:${fila.kwhElectricos ?? 'null'}`;
        if (vistas.has(clave)) continue;
        vistas.add(clave);

        if (fila.suministroConsumo === null || fila.kwhElectricos === null) {
          agregarAviso(
            'consumo_factura_suministro',
            idElectrica,
            null,
            fila.suministroConsumo,
            fila.kwhElectricos,
            `Consumo ausente en facturas_suministro/facturaelectrica para ${idElectrica}`,
          );
        } else if (!igualNumero(fila.suministroConsumo, fila.kwhElectricos, 3)) {
          agregarAviso(
            'consumo_factura_suministro',
            idElectrica,
            null,
            fila.suministroConsumo,
            fila.kwhElectricos,
            `facturas_suministro.consumo (${fila.suministroConsumo}) distinto de facturaelectrica.kwh_electricos (${fila.kwhElectricos}) para ${idElectrica}`,
          );
        }
      }
    }
  }

  const sinFacturaElectrica = new Set<string>();
  const formatoIdInvalido = new Set<string>();
  for (const historica of historicas) {
    const idElectrica = historica.idFacturaElectrica;
    if (idElectrica === null) {
      agregarDiferencia(
        'bloqueante',
        'numero_factura',
        historica.idFactura,
        historica.piso,
        null,
        null,
        `Factura histórica ${historica.idFactura} sin id_factura_electrica`,
      );
    } else if (!electricasPorId.has(idElectrica)) {
      sinFacturaElectrica.add(idElectrica);
      agregarDiferencia(
        'bloqueante',
        'numero_factura',
        idElectrica,
        historica.piso,
        idElectrica,
        null,
        `El id_factura_electrica ${idElectrica} de ${historica.idFactura} no existe en facturaelectrica`,
      );
    }

    const idEsperado =
      idElectrica !== null && historica.piso !== null
        ? `${idElectrica}-${historica.piso}`
        : null;
    if (idEsperado === null || historica.idFactura !== idEsperado) {
      formatoIdInvalido.add(historica.idFactura);
      agregarDiferencia(
        'bloqueante',
        'formato_id_factura',
        idElectrica ?? historica.idFactura,
        historica.piso,
        historica.idFactura,
        idEsperado,
        `id_factura ${historica.idFactura} no sigue el formato <numero_factura>-<piso>`,
      );
    }
  }

  const facturasConIncidencia = new Set<string>();
  const facturasConFechasInvalidas = new Set<string>();
  const historicasEmparejadas = new Set<string>();

  for (const factura of facturas) {
    let fechas: { fechaInicio: string; fechaFin: string };
    try {
      fechas = derivarFechasPeriodo(
        factura.periodoInicio,
        factura.periodoFin,
        parametros.desplazamientoDiasPeriodo,
      );
    } catch (err) {
      facturasConFechasInvalidas.add(factura.numeroFactura);
      agregarDiferencia(
        'bloqueante',
        'fechas_invalidas',
        factura.numeroFactura,
        null,
        `${factura.periodoInicio}/${factura.periodoFin}`,
        null,
        err instanceof Error ? err.message : 'Fechas de periodo inválidas',
      );
      continue;
    }

    const filasElectrica = electricasPorId.get(factura.numeroFactura) ?? [];
    for (const electrica of filasElectrica) {
      const fechaInicioElectrica = normalizarFechaTexto(electrica.startDate);
      if (fechaInicioElectrica !== fechas.fechaInicio) {
        agregarDiferencia(
          'bloqueante',
          'facturaelectrica_startdate',
          factura.numeroFactura,
          null,
          fechaInicioElectrica,
          fechas.fechaInicio,
          `facturaelectrica.startdate (${fechaInicioElectrica ?? 'null'}) no coincide con la fecha calculada (${fechas.fechaInicio})`,
        );
      }
      const fechaFinElectrica = normalizarFechaTexto(electrica.endDate);
      if (fechaFinElectrica !== fechas.fechaFin) {
        agregarDiferencia(
          'bloqueante',
          'facturaelectrica_enddate',
          factura.numeroFactura,
          null,
          fechaFinElectrica,
          fechas.fechaFin,
          `facturaelectrica.enddate (${fechaFinElectrica ?? 'null'}) no coincide con la fecha calculada (${fechas.fechaFin})`,
        );
      }
      if (!igualNumero(electrica.amount, factura.importe, 2)) {
        agregarDiferencia(
          'bloqueante',
          'facturaelectrica_amount',
          factura.numeroFactura,
          null,
          electrica.amount,
          factura.importe,
        );
      }
      if (electrica.suministroPeriodoInicio !== factura.periodoInicio) {
        agregarDiferencia(
          'bloqueante',
          'factura_suministro_periodo_inicio',
          factura.numeroFactura,
          null,
          electrica.suministroPeriodoInicio,
          factura.periodoInicio,
        );
      }
      if (electrica.suministroPeriodoFin !== factura.periodoFin) {
        agregarDiferencia(
          'bloqueante',
          'factura_suministro_periodo_fin',
          factura.numeroFactura,
          null,
          electrica.suministroPeriodoFin,
          factura.periodoFin,
        );
      }
      if (!igualNumero(electrica.suministroImporte, factura.importe, 2)) {
        agregarDiferencia(
          'bloqueante',
          'factura_suministro_importe',
          factura.numeroFactura,
          null,
          electrica.suministroImporte,
          factura.importe,
        );
      }
    }

    const ventana = await deps.ventanaLecturasMadrid(fechas.fechaInicio, fechas.fechaFin);
    const lecturas = await deps.cargarLecturasDispositivos(ventana.inicio, ventana.fin);
    const resultado = calcularPeriodo(factura, parametros, lecturas, vecinos, ventana);

    if (!resultado.ok) {
      facturasConIncidencia.add(factura.numeroFactura);
      incidencias.push({
        factura: factura.numeroFactura,
        codigo: resultado.incidencia.codigo,
        detalle: resultado.incidencia.detalle,
      });
      continue;
    }

    const periodo = resultado.periodo;
    for (const recibo of periodo.recibos) {
      const historica = historicasPorId.get(recibo.idFactura);
      if (!historica) {
        agregarDiferencia(
          'bloqueante',
          'factura_historica_ausente',
          factura.numeroFactura,
          recibo.piso,
          null,
          recibo.idFactura,
          `No existe factura histórica ${recibo.idFactura}`,
        );
        continue;
      }
      historicasEmparejadas.add(historica.idFactura);

      const coeficienteCambiado =
        historica.coeficienteVivienda !== null &&
        !igualNumero(historica.coeficienteVivienda, recibo.coeficienteVivienda, 4);

      for (const campo of CAMPOS_NUMERICOS) {
        const valorHistorico = campo.historico(historica);
        const valorCalculado = campo.calculado(periodo, recibo, parametros);
        if (!igualNumero(valorHistorico, valorCalculado, campo.decimales)) {
          const tipo: TipoDiferencia =
            campo.dependienteCoeficiente && coeficienteCambiado
              ? 'esperada_por_vecino'
              : 'bloqueante';
          agregarDiferencia(
            tipo,
            campo.campo,
            factura.numeroFactura,
            recibo.piso,
            valorHistorico,
            valorCalculado,
          );
        }
      }

      const fechasRecibo: Array<{
        campo: string;
        historico: Date | null;
        calculado: string;
      }> = [
        {
          campo: 'fecha_factura_inicio',
          historico: historica.fechaFacturaInicio,
          calculado: periodo.fechaInicio,
        },
        {
          campo: 'fecha_factura_fin',
          historico: historica.fechaFacturaFin,
          calculado: periodo.fechaFin,
        },
      ];
      for (const fecha of fechasRecibo) {
        const fechaHistorica =
          fecha.historico === null ? null : fechaMadridDeDate(fecha.historico);
        if (fechaHistorica !== fecha.calculado) {
          agregarDiferencia(
            'bloqueante',
            fecha.campo,
            factura.numeroFactura,
            recibo.piso,
            fechaHistorica,
            fecha.calculado,
            `Campo ${fecha.campo}: histórico=${fechaHistorica ?? 'null'}, calculado=${fecha.calculado}`,
          );
        }
      }

      const fechasLectura: Array<{
        campo: string;
        historico: Date | null;
        calculado: Date;
      }> = [
        {
          campo: 'fecha_lectura_inicio',
          historico: historica.fechaLecturaInicio,
          calculado: recibo.lecturaInicio,
        },
        {
          campo: 'fecha_lectura_fin',
          historico: historica.fechaLecturaFin,
          calculado: recibo.lecturaFin,
        },
      ];
      for (const fecha of fechasLectura) {
        const mismaMarca =
          fecha.historico !== null &&
          fecha.historico.getTime() === fecha.calculado.getTime();
        if (!mismaMarca) {
          agregarDiferencia(
            'bloqueante',
            fecha.campo,
            factura.numeroFactura,
            recibo.piso,
            fecha.historico === null ? null : fecha.historico.toISOString(),
            fecha.calculado.toISOString(),
            `Campo ${fecha.campo}: histórico=${
              fecha.historico === null ? 'null' : fecha.historico.toISOString()
            }, calculado=${fecha.calculado.toISOString()}`,
          );
        }
      }

      const textos: Array<{
        campo: string;
        historico: string | null;
        calculado: string;
      }> = [
        {
          campo: 'id_factura_electrica',
          historico: historica.idFacturaElectrica,
          calculado: periodo.numeroFactura,
        },
        {
          campo: 'device_position_ini',
          historico: historica.devicePositionIni,
          calculado: recibo.devicePositionIni,
        },
        {
          campo: 'device_position_fin',
          historico: historica.devicePositionFin,
          calculado: recibo.devicePositionFin,
        },
      ];
      for (const texto of textos) {
        if (texto.historico !== texto.calculado) {
          agregarDiferencia(
            'bloqueante',
            texto.campo,
            factura.numeroFactura,
            recibo.piso,
            texto.historico,
            texto.calculado,
          );
        }
      }
    }
  }

  for (const historica of historicas) {
    if (historicasEmparejadas.has(historica.idFactura)) continue;
    const idElectrica = historica.idFacturaElectrica;
    if (
      idElectrica !== null &&
      (facturasConIncidencia.has(idElectrica) ||
        facturasConFechasInvalidas.has(idElectrica) ||
        coberturaBloqueada.has(idElectrica) ||
        sinFacturaElectrica.has(idElectrica))
    ) {
      continue;
    }
    if (formatoIdInvalido.has(historica.idFactura)) continue;

    agregarDiferencia(
      'bloqueante',
      'recibo_historico_sin_calcular',
      idElectrica ?? historica.idFactura,
      historica.piso,
      historica.idFactura,
      null,
      `Factura histórica ${historica.idFactura} sin recibo calculado correspondiente`,
    );
  }

  const bloqueantes = diferencias.filter((d) => d.tipo === 'bloqueante').length;
  const esperadas = diferencias.filter((d) => d.tipo === 'esperada_por_vecino').length;
  const ok = bloqueantes === 0 && incidencias.length === 0;

  return {
    totalFacturas: facturas.length,
    ok,
    bloqueantes,
    esperadas,
    diferencias,
    avisos,
    incidencias,
  };
}
