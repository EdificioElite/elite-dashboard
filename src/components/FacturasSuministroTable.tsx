import Icon from './Icon';
import { aNumero, fmtMoney } from '../lib/format';

/**
 * Factura de un suministro tal y como la devuelve
 * `GET /api/facturas-suministros`. `importe` y `consumo` llegan como string
 * desde Postgres (NUMERIC) o como número en los tests.
 */
export interface FacturaSuministro {
  id: string;
  tipo?: string;
  proveedor?: string | null;
  /** Nombre de la línea tal y como lo devuelve el listado de la API. */
  linea_id?: number | null;
  linea_nombre?: string | null;
  /** Alias aceptado de `linea_nombre` (mismo dato con otro nombre). */
  linea?: string | null;
  linea_color?: string | null;
  numero_factura?: string | null;
  periodo_inicio: string | null;
  periodo_fin: string | null;
  importe: number | string | null;
  consumo?: number | string | null;
  unidad_consumo?: 'kWh' | 'm3' | null;
  tiene_pdf: boolean;
  estado?: string;
  clase_factura?: 'consumo' | 'especial';
}

/** Importe formateado, o «—» si la factura no trae importe. */
function fmtImporte(valor: number | string | null | undefined): string {
  const numero = aNumero(valor);
  return numero === null ? '—' : fmtMoney(numero);
}

function fmtDia(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const [anio, mes, dia] = iso.slice(0, 10).split('-').map(Number);
  if (!anio || !mes || !dia) return null;
  // Se construye en UTC y se formatea en UTC para que el día no baile según
  // la zona horaria del navegador.
  return new Date(Date.UTC(anio, mes - 1, dia)).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Periodo facturado: «1 dic 2026 — 31 dic 2026». */
export function fmtPeriodoFactura(
  inicio: string | null | undefined,
  fin: string | null | undefined
): string {
  const desde = fmtDia(inicio);
  const hasta = fmtDia(fin);
  if (desde && hasta) return desde === hasta ? desde : `${desde} — ${hasta}`;
  return desde || hasta || '—';
}

interface Props {
  facturas: FacturaSuministro[];
  onDescargar: (id: string) => void;
  /** Id de la factura cuya descarga está en curso. */
  descargandoId?: string | null;
  /** Muestra la línea de suministro (Electricidad). */
  mostrarLinea?: boolean;
  titulo?: string;
  /** Mensaje cuando no hay facturas (por ejemplo, con filtros activos). */
  mensajeVacio?: string;
}

export default function FacturasSuministroTable({
  facturas,
  onDescargar,
  descargandoId = null,
  mostrarLinea = false,
  titulo = 'Facturas',
  mensajeVacio = 'No hay facturas disponibles',
}: Props) {
  return (
    <div className="glass p-[26px]">
      <div className="flex items-center gap-3 mb-5">
        <div
          className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
          style={{ background: 'var(--accent)' }}
        >
          <Icon name="dollar" size={14} className="text-cream" />
        </div>
        <span className="eyebrow">{titulo}</span>
      </div>

      {facturas.length === 0 ? (
        <p className="text-sm text-cocoa/44 py-8">{mensajeVacio}</p>
      ) : (
        <div className="overflow-x-auto -mx-2">
          <table className="table-glass">
            <thead>
              <tr>
                <th>Periodo</th>
                {mostrarLinea && <th>Línea</th>}
                <th className="text-right">Importe</th>
                <th className="text-right">Descarga</th>
              </tr>
            </thead>
            <tbody>
              {facturas.map((factura, i) => (
                <tr key={factura.id} className="row-stagger" style={{ animationDelay: `${i * 40}ms` }}>
                  <td className="font-medium text-cocoa">
                    {fmtPeriodoFactura(factura.periodo_inicio, factura.periodo_fin)}
                  </td>
                  {mostrarLinea && (
                    <td className="text-sm text-cocoa/70">
                      <span className="flex items-center gap-1.5">
                        {factura.linea_color && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ background: factura.linea_color }}
                            aria-hidden="true"
                          />
                        )}
                        {factura.linea_nombre || '—'}
                        {factura.clase_factura === 'especial' && (
                          <span className="ml-1 inline-flex items-center rounded-full bg-accent-soft/40 px-1.5 py-0.5 text-[10px] font-semibold text-accent-dark">
                            Especial
                          </span>
                        )}
                      </span>
                    </td>
                  )}
                  <td className="font-mono text-xs text-right font-medium font-num">
                    {fmtImporte(factura.importe)}
                  </td>
                  <td className="text-right">
                    {factura.tiene_pdf ? (
                      <button
                        type="button"
                        onClick={() => onDescargar(factura.id)}
                        disabled={descargandoId === factura.id}
                        className="btn btn-ghost text-xs"
                        aria-label={`Descargar factura de ${fmtPeriodoFactura(factura.periodo_inicio, factura.periodo_fin)}`}
                      >
                        <Icon name="download" size={12} />
                        {descargandoId === factura.id ? 'Descargando…' : 'Descargar'}
                      </button>
                    ) : (
                      <span className="text-xs text-cocoa/30">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
