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
}: Props) {
  const [errorDescarga, setErrorDescarga] = useState('');
  const [descargandoId, setDescargandoId] = useState<string | null>(null);
  const [lineaSeleccionada, setLineaSeleccionada] = useState<number | null>(null);

  const lista = Array.isArray(facturas) ? facturas : [];
  const filas = Array.isArray(resumen) ? resumen : [];

  // El listado real de la API trae `linea_nombre`; el resumen (y los fixtures)
  // usan `linea`. La tabla pinta siempre `linea_nombre`.
  const facturasTabla = lista.map((factura) =>
    factura.linea_nombre ? factura : { ...factura, linea_nombre: factura.linea ?? null }
  );

  // Líneas disponibles para el filtro, en el orden estable de `lineas_suministro`.
  const lineas = (() => {
    const porId = new Map<number, { id: number; nombre: string; color: string | null }>();
    for (const factura of facturasTabla) {
      if (typeof factura.linea_id !== 'number' || porId.has(factura.linea_id)) continue;
      porId.set(factura.linea_id, {
        id: factura.linea_id,
        nombre: factura.linea_nombre ?? `Línea ${factura.linea_id}`,
        color: factura.linea_color ?? null,
      });
    }
    return [...porId.values()].sort((a, b) => a.id - b.id);
  })();

  // Si los datos cambian y la línea ya no existe, se vuelve a «Todas».
  const lineaActiva =
    lineaSeleccionada !== null && lineas.some((linea) => linea.id === lineaSeleccionada)
      ? lineaSeleccionada
      : null;
  const facturasFiltradas =
    lineaActiva === null
      ? facturasTabla
      : facturasTabla.filter((factura) => factura.linea_id === lineaActiva);
  const resumenFiltrado =
    lineaActiva === null
      ? filas
      : filas.filter((fila) => fila.linea_id === lineaActiva);

  const chipClass = (activa: boolean) =>
    [
      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium cursor-pointer transition-colors',
      activa
        ? 'border-accent bg-accent text-cream'
        : 'border-cocoa/15 text-cocoa/60 hover:text-cocoa',
    ].join(' ');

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

  // «Últimos 12 meses» se calcula sobre los meses distintos del resumen (que
  // agrupa por mes y línea), no sobre las filas: en Electricidad hay hasta
  // cuatro filas por mes (una por línea) y la ventana debe seguir siendo de 12
  // meses.
  // Las tarjetas y las gráficas comparten la misma ventana: los últimos 12
  // meses agregados por mes. La gráfica vuelve a agrupar por mes (operación
  // idempotente sobre una fila por mes), así que recibe ya el recorte.
  const meses = agruparResumenPorMes(resumenFiltrado).slice(-12);
  const total12 = meses.length > 0 ? meses.reduce((suma, mes) => suma + mes.importe, 0) : null;
  const consumo12 = meses.reduce((suma, mes) => suma + mes.consumo, 0);
  const costeKwh = total12 !== null && consumo12 > 0 ? total12 / consumo12 : null;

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

      {lineas.length > 1 && (
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Filtrar facturas por línea"
        >
          <button
            type="button"
            aria-pressed={lineaActiva === null}
            onClick={() => setLineaSeleccionada(null)}
            className={chipClass(lineaActiva === null)}
          >
            Todas
          </button>
          {lineas.map((linea) => (
            <button
              key={linea.id}
              type="button"
              aria-pressed={lineaActiva === linea.id}
              onClick={() => setLineaSeleccionada(linea.id)}
              className={chipClass(lineaActiva === linea.id)}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: linea.color ?? 'currentColor' }}
                aria-hidden="true"
              />
              {linea.nombre}
            </button>
          ))}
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
          <p className="text-[10px] uppercase tracking-wider text-cocoa/40">Total 12 meses</p>
          <div className="mt-3">
            <Importe valor={total12} />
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
            Importe facturado entre kWh consumidos (12 meses)
          </p>
        </article>
      </div>

      <FacturasSuministroTable
        facturas={facturasFiltradas}
        onDescargar={handleDescargar}
        descargandoId={descargandoId}
        mostrarLinea
        titulo="Facturas"
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <FacturasSuministroChart
          data={meses}
          titulo="Importe mensual"
          serie="Importe"
          color={COLOR_IMPORTE}
        />
        <FacturasSuministroChart
          data={meses}
          titulo="Consumo mensual"
          serie="Consumo"
          metrica="consumo"
          color={COLOR_CONSUMO}
        />
      </div>
    </section>
  );
}
