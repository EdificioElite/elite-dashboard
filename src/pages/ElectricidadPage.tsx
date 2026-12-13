import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import ElectricidadChart, { SerieLinea } from '../components/ElectricidadChart';

type Rango = '30d' | '90d' | '365d';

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
  rango: Rango;
  desde: string | null;
  hasta: string | null;
  agregacion: 'dia' | 'mes';
  lineas: SerieLinea[];
}

const FORMATO_KWH = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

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
  const [rango, setRango] = useState<Rango>('30d');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const peticionSerie = useRef(0);

  const cargarResumen = useCallback(() => {
    setError(false);
    setCargando(true);
    apiFetch<Resumen>('/electricidad/resumen')
      .then(setResumen)
      .catch(() => setError(true))
      .finally(() => setCargando(false));
  }, []);

  const cargarSeries = useCallback(() => {
    const peticion = ++peticionSerie.current;
    apiFetch<Series>(`/electricidad/series?rango=${rango}`)
      .then((datos) => {
        if (peticion === peticionSerie.current) setSeries(datos);
      })
      .catch(() => {
        if (peticion === peticionSerie.current) setError(true);
      });
  }, [rango]);

  useEffect(() => {
    cargarResumen();
  }, [cargarResumen]);

  useEffect(() => {
    cargarSeries();
  }, [cargarSeries]);

  const reintentar = () => {
    cargarResumen();
    cargarSeries();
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

  if (!resumen.ultimoDato) {
    return (
      <div className="page-in">
        <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
          <Cabecera />
          <p className="text-sm text-cocoa/60">Todavía no hay datos de consumo eléctrico.</p>
        </main>
      </div>
    );
  }

  return (
    <div className="page-in">
      <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
        <Cabecera />

        <p className="text-xs text-cocoa/50">
          Datos de Datadis. Último dato: {fechaCompleta(resumen.ultimoDato)}. Se actualiza cada
          día a las 06:00; Datadis publica con 1–2 días de retraso.
        </p>

        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {resumen.lineas.map((linea) => (
            <article key={linea.cups} className="glass p-5">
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

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Periodo</span>
          {(['30d', '90d', '365d'] as Rango[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRango(r)}
              aria-pressed={rango === r}
              className={`rounded-lg border px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                rango === r
                  ? 'border-accent bg-accent text-cream'
                  : 'border-cocoa/15 bg-transparent text-cocoa/60 hover:text-cocoa'
              }`}
            >
              {r === '30d' ? '30 días' : r === '90d' ? '90 días' : '12 meses'}
            </button>
          ))}
        </div>

        {series && (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {series.lineas.map((linea) => (
              <ElectricidadChart key={linea.cups} linea={linea} agregacion={series.agregacion} />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
