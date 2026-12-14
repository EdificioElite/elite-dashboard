import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import ElectricidadChart, { SerieLinea } from '../components/ElectricidadChart';
import DateRangeControls from '../components/DateRangeControls';
import LineFilterControls from '../components/LineFilterControls';
import FacturasElectricidadSection from '../components/FacturasElectricidadSection';
import type { FacturaSuministro } from '../components/FacturasSuministroTable';
import type { ResumenMes } from '../components/FacturasSuministroChart';
import { applyPreset, Preset, toDatetimeLocal } from '../lib/dates';

interface ResumenLinea {
  cups: string;
  nombre: string;
  color: string;
  ultimoDia: string | null;
  kwhUltimoDia: number | null;
  kwhDiaAnterior: number | null;
  kwhMes: number | null;
  kwhMesAnterior: number | null;
  metodo: 'Real' | 'Estimada' | null;
  horasEstimadas: number;
}

interface Resumen {
  generadoEn: string;
  ultimoDato: string | null;
  lineas: ResumenLinea[];
}

interface Series {
  desde: string | null;
  hasta: string | null;
  agregacion: 'hora' | 'dia' | 'mes';
  lineas: SerieLinea[];
}

function diasEntreFechas(desde: string, hasta: string): number {
  const inicio = new Date(`${desde}T00:00:00Z`).getTime();
  const fin = new Date(`${hasta}T00:00:00Z`).getTime();
  return Math.max(1, Math.floor((fin - inicio) / 86_400_000) + 1);
}

const FORMATO_KWH = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

const TIPO_FACTURAS = 'electricidad';

function formatKwh(valor: number | null): string {
  if (valor === null || Number.isNaN(valor)) return '—';
  return `${FORMATO_KWH.format(valor)} kWh`;
}

function fechaCorta(fecha: string | null): string {
  if (!fecha) return '—';
  const [, mes, dia] = fecha.split('-');
  return `${dia}/${mes}`;
}

function fechaCompleta(fecha: string | null): string {
  if (!fecha) return '—';
  const [año, mes, dia] = fecha.split('-');
  return `${dia}/${mes}/${año}`;
}

function Cabecera() {
  return (
    <div>
      <p className="eyebrow">Edificio</p>
      <h1 className="font-display text-[38px] font-medium text-cocoa mt-1" style={{ letterSpacing: '-0.02em' }}>
        Electricidad
      </h1>
      <p className="text-sm text-cocoa/60 mt-1">Consumo eléctrico de las zonas comunes.</p>
    </div>
  );
}

export default function ElectricidadPage() {
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [series, setSeries] = useState<Series | null>(null);
  const [preset, setPreset] = useState<Preset | null>('1a');
  const [desdeInput, setDesdeInput] = useState(() => toDatetimeLocal(applyPreset('1a').desde));
  const [hastaInput, setHastaInput] = useState(() => toDatetimeLocal(applyPreset('1a').hasta));
  const [lineaSeleccionada, setLineaSeleccionada] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const peticionSerie = useRef(0);

  // Facturas de suministros (bloque propio, independiente de Datadis).
  const [facturas, setFacturas] = useState<FacturaSuministro[]>([]);
  const [facturasResumen, setFacturasResumen] = useState<ResumenMes[]>([]);
  const [facturasCargando, setFacturasCargando] = useState(true);
  const [facturasError, setFacturasError] = useState(false);

  const cargarResumen = useCallback(() => {
    setError(false);
    setCargando(true);
    apiFetch<Resumen>('/electricidad/resumen')
      .then(setResumen)
      .catch(() => setError(true))
      .finally(() => setCargando(false));
  }, []);

  const cargarFacturas = useCallback(() => {
    setFacturasError(false);
    setFacturasCargando(true);
    Promise.all([
      apiFetch<FacturaSuministro[]>(`/facturas-suministros?tipo=${TIPO_FACTURAS}`),
      apiFetch<ResumenMes[]>(`/facturas-suministros/resumen?tipo=${TIPO_FACTURAS}`),
    ])
      .then(([lista, mensual]) => {
        setFacturas(Array.isArray(lista) ? lista : []);
        setFacturasResumen(Array.isArray(mensual) ? mensual : []);
      })
      .catch(() => setFacturasError(true))
      .finally(() => setFacturasCargando(false));
  }, []);

  const cargarSeries = useCallback(() => {
    const desde = desdeInput.slice(0, 10);
    const hasta = hastaInput.slice(0, 10);
    if (!desde || !hasta) return;

    // Granularidad adaptativa: por hora hasta 3 días; hasta 7 días si hay una
    // sola línea seleccionada (la gráfica ocupa todo el ancho).
    const dias = diasEntreFechas(desde, hasta);
    // `diasEntreFechas` cuenta días naturales: el preset de 7 días abarca 8
    // fechas (del día 8 al 15, por ejemplo).
    const pedirHora = dias <= 8 && (dias <= 3 || lineaSeleccionada !== null);
    const params = new URLSearchParams({ desde, hasta });
    if (pedirHora) params.set('agregacion', 'hora');

    const peticion = ++peticionSerie.current;
    apiFetch<Series>(`/electricidad/series?${params.toString()}`)
      .then((datos) => {
        if (peticion === peticionSerie.current) setSeries(datos);
      })
      .catch(() => {
        if (peticion === peticionSerie.current) setError(true);
      });
  }, [desdeInput, hastaInput, lineaSeleccionada]);

  const handlePresetChange = (nuevo: Preset) => {
    setPreset(nuevo);
    const { desde, hasta } = applyPreset(nuevo);
    setDesdeInput(toDatetimeLocal(desde));
    setHastaInput(toDatetimeLocal(hasta));
  };

  const handleCustomApply = (desde: string, hasta: string) => {
    setDesdeInput(desde);
    setHastaInput(hasta);
    setPreset(null);
  };

  useEffect(() => {
    cargarResumen();
  }, [cargarResumen]);

  useEffect(() => {
    cargarFacturas();
  }, [cargarFacturas]);

  useEffect(() => {
    cargarSeries();
  }, [cargarSeries]);

  const reintentar = () => {
    cargarResumen();
    cargarSeries();
    cargarFacturas();
  };

  if (error) {
    return (
      <div className="page-in">
        <main className="max-w-[1180px] mx-auto px-6 pb-10">
          <p className="text-sm text-cocoa/60">No se pudo cargar el consumo eléctrico.</p>
          <button
            type="button"
            onClick={reintentar}
            className="mt-4 rounded-lg border border-cocoa/15 bg-transparent px-4 py-2 text-sm text-cocoa/70 hover:text-cocoa cursor-pointer"
          >
            Reintentar
          </button>
        </main>
      </div>
    );
  }

  if (cargando || !resumen) {
    return (
      <div className="page-in">
        <main className="max-w-[1180px] mx-auto px-6 flex items-center justify-center min-h-[60vh]">
          <p className="text-sm text-cocoa/40">Cargando…</p>
        </main>
      </div>
    );
  }

  const sinDatosDatadis = !resumen.ultimoDato;
  const lineasFiltro = resumen.lineas.map(({ nombre, color }) => ({ nombre, color }));
  const lineasResumen = lineaSeleccionada
    ? resumen.lineas.filter((linea) => linea.nombre === lineaSeleccionada)
    : resumen.lineas;
  const lineasSeries = (series?.lineas ?? []).filter(
    (linea) => !lineaSeleccionada || linea.nombre === lineaSeleccionada,
  );

  return (
    <div className="page-in">
      <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
        <Cabecera />

        <DateRangeControls
          preset={preset}
          desdeInput={desdeInput}
          hastaInput={hastaInput}
          onPresetChange={handlePresetChange}
          onCustomApply={handleCustomApply}
          presets={['7d', '30d', '3m', '1a']}
          lineFilter={
            lineasFiltro.length > 0 ? (
              <LineFilterControls
                lineas={lineasFiltro}
                value={lineaSeleccionada}
                onChange={setLineaSeleccionada}
              />
            ) : undefined
          }
        />

        {sinDatosDatadis ? (
          <p className="text-sm text-cocoa/60">Todavía no hay datos de consumo eléctrico.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="eyebrow">Estado actual</span>
              <p className="text-xs text-cocoa/50">
                Datos de Datadis. Último dato: {fechaCompleta(resumen.ultimoDato)}. Se actualiza cada
                día a las 06:00; Datadis publica con 1–2 días de retraso.
              </p>
            </div>

            <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {lineasResumen.map((linea) => (
                <article
                  key={linea.cups}
                  className={`glass p-5 ${lineaSeleccionada ? 'md:col-span-2 xl:col-span-4' : ''}`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ background: linea.color }}
                      aria-hidden="true"
                    />
                    <h2 className="text-sm font-medium text-cocoa">{linea.nombre}</h2>
                    {linea.metodo === 'Estimada' && (
                      <span
                        className="ml-auto inline-flex items-center rounded-full bg-accent-soft/30 px-2 py-0.5 text-[10px] font-semibold text-accent-dark"
                        title={`${linea.horasEstimadas} horas estimadas`}
                      >
                        Estimada
                      </span>
                    )}
                  </div>

                  <p className="mt-4 font-display text-[28px] text-cocoa" style={{ letterSpacing: '-0.02em' }}>
                    {formatKwh(linea.kwhMes)}
                  </p>
                  <p className="text-[11px] uppercase tracking-wider text-cocoa/40">Este mes</p>

                  <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-[10px] uppercase tracking-wider text-cocoa/40">Último día</dt>
                      <dd className="mt-0.5 text-cocoa/80">{formatKwh(linea.kwhUltimoDia)}</dd>
                      <dd className="text-[10px] text-cocoa/40">{fechaCorta(linea.ultimoDia)}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] uppercase tracking-wider text-cocoa/40">Día anterior</dt>
                      <dd className="mt-0.5 text-cocoa/80">{formatKwh(linea.kwhDiaAnterior)}</dd>
                    </div>
                  </dl>
                </article>
              ))}
            </section>

            {series && (
              <section
                className={
                  lineaSeleccionada
                    ? 'grid grid-cols-1 gap-4'
                    : 'grid grid-cols-1 lg:grid-cols-2 gap-4'
                }
              >
                {lineasSeries.map((linea) => (
                  <ElectricidadChart
                    key={linea.cups}
                    linea={linea}
                    agregacion={series.agregacion}
                    height={lineaSeleccionada ? 240 : 180}
                  />
                ))}
              </section>
            )}
          </>
        )}

        <FacturasElectricidadSection
          facturas={facturas}
          resumen={facturasResumen}
          cargando={facturasCargando}
          error={facturasError}
          onReintentar={cargarFacturas}
          lineaSeleccionada={lineaSeleccionada}
          desde={desdeInput}
          hasta={hastaInput}
        />
      </main>
    </div>
  );
}
