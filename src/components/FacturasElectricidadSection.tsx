import { useState } from 'react';
import { downloadFacturaSuministroPDF } from '../api/client';
import FacturasSuministroTable, {
  fmtPeriodoFactura,
  type FacturaSuministro,
} from './FacturasSuministroTable';
import FacturasSuministroChart, { type ResumenMes } from './FacturasSuministroChart';
import Icon from './Icon';
import { aNumero } from '../lib/format';
import { agruparResumenPorMes } from '../lib/facturas';

/** Color de las facturas de electricidad (mismo tono cálido de Aerotermia). */
const COLOR_IMPORTE = '#A6754B';
const COLOR_CONSUMO = '#4A5F7A';

/**
 * Importe en grande y con los decimales en pequeño. Mismo formato que las
 * tablas («1.234,56 €»), pero separado en dos tamaños para que la tarjeta
 * respire. El texto directo del párrafo son solo los euros enteros: así el
 * importe exacto no se duplica al buscar en los tests.
 */
function Importe({ valor }: { valor: number | null }) {
  if (valor === null || Number.isNaN(valor)) {
    return <p className="font-display text-[28px] font-medium text-cocoa/40 leading-none">—</p>;
  }
  const [entera, decimales] = valor.toFixed(2).split('.');
  return (
    <p
      className="font-display text-[28px] font-medium text-cocoa leading-none"
      style={{ letterSpacing: '-0.02em' }}
    >
      {Number(entera).toLocaleString('es-ES')}
      <span className="ml-0.5 text-[15px] text-cocoa/55">,{decimales} €</span>
    </p>
  );
}

/** Coste medio por kWh con tres decimales («0,132 €/kWh»). */
function CosteKwh({ valor }: { valor: number | null }) {
  if (valor === null) {
    return <p className="font-display text-[28px] font-medium text-cocoa/40 leading-none">—</p>;
  }
  return (
    <p
      className="font-display text-[28px] font-medium text-cocoa leading-none"
      style={{ letterSpacing: '-0.02em' }}
    >
      {valor.toLocaleString('es-ES', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}
      <span className="ml-0.5 text-[15px] text-cocoa/55"> €/kWh</span>
    </p>
  );
}

interface Props {
  facturas: FacturaSuministro[];
  resumen: ResumenMes[];
  cargando?: boolean;
  error?: boolean;
  onReintentar?: () => void;
  lineaSeleccionada?: string | null;
  /** Rango de fechas en formato ISO (`YYYY-MM-DD` o datetime-local). */
  desde?: string | null;
  hasta?: string | null;
}

/** Una factura entra en el rango si su periodo se solapa con él. */
function facturaEnRango(
  factura: Pick<FacturaSuministro, 'periodo_inicio' | 'periodo_fin'>,
  desde: string | null,
  hasta: string | null,
): boolean {
  if (!desde && !hasta) return true;
  const inicio = factura.periodo_inicio ?? factura.periodo_fin;
  const fin = factura.periodo_fin ?? factura.periodo_inicio;
  if (!inicio || !fin) return false;
  if (desde && fin < desde) return false;
  if (hasta && inicio > hasta) return false;
  return true;
}

function mesEnRango(mes: string, desde: string | null, hasta: string | null): boolean {
  const clave = mes.slice(0, 7);
  if (desde && clave < desde.slice(0, 7)) return false;
  if (hasta && clave > hasta.slice(0, 7)) return false;
  return true;
}

/**
 * Bloque de facturas eléctricas: tarjetas de resumen, tabla por línea/periodo y
 * gráficas mensuales. Se apoya en los componentes reutilizables de suministros
 * (`FacturasSuministroTable` y `FacturasSuministroChart`, creados para
 * Internet) y no toca las gráficas de Datadis de la página.
 */
export default function FacturasElectricidadSection({
  facturas,
  resumen,
  cargando = false,
  error = false,
  onReintentar,
  lineaSeleccionada = null,
  desde = null,
  hasta = null,
}: Props) {
  const [errorDescarga, setErrorDescarga] = useState('');
  const [descargandoId, setDescargandoId] = useState<string | null>(null);

  const lista = Array.isArray(facturas) ? facturas : [];
  const filas = Array.isArray(resumen) ? resumen : [];
  const desdeDia = desde ? desde.slice(0, 10) : null;
  const hastaDia = hasta ? hasta.slice(0, 10) : null;

  // El listado real de la API trae `linea_nombre`; el resumen (y los fixtures)
  // usan `linea`. La tabla pinta siempre `linea_nombre`.
  const facturasTabla = lista.map((factura) =>
    factura.linea_nombre ? factura : { ...factura, linea_nombre: factura.linea ?? null }
  );

  const facturasFiltradas = facturasTabla.filter(
    (factura) =>
      (!lineaSeleccionada || factura.linea_nombre === lineaSeleccionada) &&
      facturaEnRango(factura, desdeDia, hastaDia),
  );

  // El resumen viene por (mes, linea_id). Para filtrar por nombre de línea se
  // usan los ids que aparecen en el listado de facturas.
  const idsLinea = new Set(
    facturasTabla
      .filter(
        (factura) =>
          !lineaSeleccionada || factura.linea_nombre === lineaSeleccionada,
      )
      .map((factura) => factura.linea_id)
      .filter((id): id is number => typeof id === 'number'),
  );
  const resumenFiltrado = filas.filter(
    (fila) =>
      (!lineaSeleccionada ||
        (typeof fila.linea_id === 'number' && idsLinea.has(fila.linea_id))) &&
      mesEnRango(fila.mes, desdeDia, hastaDia),
  );
  const hayFiltros = Boolean(lineaSeleccionada || desdeDia || hastaDia);
  const mensajeVacio = hayFiltros
    ? 'No hay facturas para los filtros seleccionados'
    : 'No hay facturas disponibles';

  const handleDescargar = async (id: string) => {
    setErrorDescarga('');
    setDescargandoId(id);
    try {
      await downloadFacturaSuministroPDF(id);
    } catch {
      setErrorDescarga('No se pudo descargar la factura.');
    } finally {
      setDescargandoId(null);
    }
  };

  if (cargando) {
    return (
      <section className="glass p-[26px]">
        <p className="text-sm text-cocoa/40">Cargando facturas…</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="glass p-[26px]">
        <p className="text-sm text-cocoa/60">No se pudieron cargar las facturas eléctricas.</p>
        {onReintentar && (
          <button type="button" onClick={onReintentar} className="btn btn-ghost mt-3 text-xs">
            Reintentar
          </button>
        )}
      </section>
    );
  }

  if (lista.length === 0 && filas.length === 0) {
    return (
      <section className="glass p-[26px]">
        <div className="flex items-center gap-3 mb-2">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            style={{ background: 'var(--accent)' }}
          >
            <Icon name="dollar" size={14} className="text-cream" />
          </div>
          <span className="eyebrow">Facturas</span>
        </div>
        <p className="text-sm text-cocoa/44">Todavía no hay facturas eléctricas.</p>
      </section>
    );
  }

  // La API devuelve las facturas de la más reciente a la más antigua.
  const ultima = facturasFiltradas[0] ?? null;
  const ultimaImporte = ultima ? aNumero(ultima.importe) : null;

  // Las tarjetas y las gráficas comparten el mismo periodo filtrado. El
  // resumen llega agrupado por (mes, línea); `agruparResumenPorMes` lo deja en
  // una fila por mes.
  const meses = agruparResumenPorMes(resumenFiltrado);
  const totalPeriodo = meses.length > 0 ? meses.reduce((suma, mes) => suma + mes.importe, 0) : null;
  const consumoPeriodo = meses.reduce((suma, mes) => suma + mes.consumo, 0);
  const costeKwh =
    totalPeriodo !== null && consumoPeriodo > 0 ? totalPeriodo / consumoPeriodo : null;

  return (
    <section className="flex flex-col gap-[22px]" aria-label="Facturas eléctricas">
      {errorDescarga && (
        <div
          className="px-4 py-3 rounded-xl text-sm"
          style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
        >
          {errorDescarga}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <article className="glass p-5">
          <p className="text-[10px] uppercase tracking-wider text-cocoa/40">Última factura</p>
          <div className="mt-3">
            <Importe valor={ultimaImporte} />
          </div>
          <p className="mt-2 text-[11px] text-cocoa/50">
            {ultima
              ? [ultima.linea_nombre, fmtPeriodoFactura(ultima.periodo_inicio, ultima.periodo_fin)]
                  .filter(Boolean)
                  .join(' · ')
              : 'Sin facturas'}
          </p>
        </article>

        <article className="glass p-5">
          <p className="text-[10px] uppercase tracking-wider text-cocoa/40">Total del periodo</p>
          <div className="mt-3">
            <Importe valor={totalPeriodo} />
          </div>
          <p className="mt-2 text-[11px] text-cocoa/50">
            {meses.length === 0
              ? 'Sin facturas'
              : `${meses.length} ${meses.length === 1 ? 'mes' : 'meses'} con factura`}
          </p>
        </article>

        <article className="glass p-5">
          <p className="text-[10px] uppercase tracking-wider text-cocoa/40">Coste medio</p>
          <div className="mt-3">
            <CosteKwh valor={costeKwh} />
          </div>
          <p className="mt-2 text-[11px] text-cocoa/50">
            Importe facturado entre kWh consumidos (periodo)
          </p>
        </article>
      </div>

      <FacturasSuministroTable
        facturas={facturasFiltradas}
        onDescargar={handleDescargar}
        descargandoId={descargandoId}
        mostrarLinea={!lineaSeleccionada}
        titulo={lineaSeleccionada ? `Facturas · ${lineaSeleccionada}` : 'Facturas'}
        mensajeVacio={mensajeVacio}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <FacturasSuministroChart
          data={meses}
          titulo="Importe mensual"
          serie="Importe"
          color={COLOR_IMPORTE}
          mensajeVacio={mensajeVacio}
        />
        <FacturasSuministroChart
          data={meses}
          titulo="Consumo mensual"
          serie="Consumo"
          metrica="consumo"
          color={COLOR_CONSUMO}
          mensajeVacio={mensajeVacio}
        />
      </div>
    </section>
  );
}
