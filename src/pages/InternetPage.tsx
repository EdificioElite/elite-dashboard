import { useCallback, useEffect, useState } from 'react';
import { apiFetch, downloadFacturaSuministroPDF } from '../api/client';
import FacturasSuministroTable, {
  fmtPeriodoFactura,
  type FacturaSuministro,
} from '../components/FacturasSuministroTable';
import FacturasSuministroChart, { type ResumenMes } from '../components/FacturasSuministroChart';
import { aNumero } from '../lib/format';
import { agruparResumenPorMes } from '../lib/facturas';

const TIPO = 'internet';

/**
 * Importe en grande y con los decimales en pequeño. El formato es el mismo que
 * el de las tablas («1.234,56 €»), pero separado en dos tamaños para que la
 * tarjeta respire.
 */
function Importe({ valor }: { valor: number | null }) {
  if (valor === null) {
    return (
      <p className="font-display text-[28px] font-medium text-cocoa/40 leading-none">—</p>
    );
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

function Cabecera() {
  return (
    <div>
      <p className="eyebrow">Edificio</p>
      <h1
        className="font-display text-[38px] font-medium text-cocoa mt-1"
        style={{ letterSpacing: '-0.02em' }}
      >
        Internet
      </h1>
      <p className="text-sm text-cocoa/60 mt-1">
        Factura de la fibra de la comunidad, recibida por email y archivada automáticamente.
      </p>
    </div>
  );
}

export default function InternetPage() {
  const [facturas, setFacturas] = useState<FacturaSuministro[]>([]);
  const [resumen, setResumen] = useState<ResumenMes[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const [errorDescarga, setErrorDescarga] = useState('');
  const [descargandoId, setDescargandoId] = useState<string | null>(null);

  const cargar = useCallback(() => {
    setError(false);
    setCargando(true);
    Promise.all([
      apiFetch<FacturaSuministro[]>(`/facturas-suministros?tipo=${TIPO}`),
      apiFetch<ResumenMes[]>(`/facturas-suministros/resumen?tipo=${TIPO}`),
    ])
      .then(([lista, mensual]) => {
        setFacturas(lista);
        setResumen(mensual);
      })
      .catch(() => setError(true))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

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
      <div className="page-in">
        <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
          <Cabecera />
          <p className="text-sm text-cocoa/40">Cargando…</p>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-in">
        <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
          <Cabecera />
          <p className="text-sm text-cocoa/60">No se pudieron cargar las facturas de Internet.</p>
          <button type="button" onClick={cargar} className="btn btn-ghost self-start">
            Reintentar
          </button>
        </main>
      </div>
    );
  }

  // La API devuelve las facturas de la más reciente a la más antigua.
  const ultima = facturas[0] ?? null;
  const ultimaImporte = ultima ? aNumero(ultima.importe) : null;

  // «Últimos 12 meses» se calcula sobre los meses distintos que devuelve el
  // resumen (que agrupa por mes y línea) para no depender del reloj del
  // navegador. Con Internet hay una fila por mes; en Electricidad, hasta cuatro
  // (una por línea), y la ventana debe seguir siendo de 12 meses, no de 12 filas.
  const meses = agruparResumenPorMes(resumen).slice(-12);
  const total12 = meses.length > 0 ? meses.reduce((suma, mes) => suma + mes.importe, 0) : null;
  const media = total12 !== null && meses.length > 0 ? total12 / meses.length : null;

  return (
    <div className="page-in">
      <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
        <Cabecera />

        {errorDescarga && (
          <div
            className="px-4 py-3 rounded-xl text-sm"
            style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
          >
            {errorDescarga}
          </div>
        )}

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <article className="glass p-5">
            <p className="text-[10px] uppercase tracking-wider text-cocoa/40">Última factura</p>
            <div className="mt-3">
              <Importe valor={ultimaImporte} />
            </div>
            <p className="mt-2 text-[11px] text-cocoa/50">
              {ultima ? fmtPeriodoFactura(ultima.periodo_inicio, ultima.periodo_fin) : 'Sin facturas'}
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
            <p className="text-[10px] uppercase tracking-wider text-cocoa/40">Media mensual</p>
            <div className="mt-3">
              <Importe valor={media} />
            </div>
            <p className="mt-2 text-[11px] text-cocoa/50">Importe medio de los últimos 12 meses</p>
          </article>
        </section>

        <FacturasSuministroTable
          facturas={facturas}
          onDescargar={handleDescargar}
          descargandoId={descargandoId}
          titulo="Facturas de Internet"
        />

        <FacturasSuministroChart data={resumen} titulo="Importe mensual" color="#4A5F7A" />
      </main>
    </div>
  );
}
