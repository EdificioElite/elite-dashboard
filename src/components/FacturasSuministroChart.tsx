import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

import Icon from './Icon';
import ChartTooltip, { chartTooltipWrapperStyle, chartTooltipSpaceClass, ChartTooltipHint } from './ChartTooltip';
import { agruparResumenPorMes } from '../lib/facturas';

/**
 * Fila de `GET /api/facturas-suministros/resumen`: importe agregado por mes
 * (y por línea en Electricidad). `mes` puede ser «2026-12» o un ISO completo.
 */
export interface ResumenMes {
  mes: string;
  importe: number | string | null;
  linea_id?: number | null;
  linea_nombre?: string | null;
  consumo?: number | string | null;
}

function fmtMes(mes: string): string {
  const [anio, numeroMes] = mes.slice(0, 10).split('-').map(Number);
  if (!anio || !numeroMes) return mes;
  return new Date(Date.UTC(anio, numeroMes - 1, 1))
    .toLocaleDateString('es-ES', { month: 'short', year: '2-digit', timeZone: 'UTC' })
    .replace('.', '');
}

interface Props {
  data: ResumenMes[];
  titulo?: string;
  color?: string;
  /** Etiqueta de la serie en el tooltip. */
  serie?: string;
  /**
   * Métrica del resumen que se dibuja. Por defecto el importe; Electricidad
   * reutiliza la misma tarjeta para el consumo (kWh).
   */
  metrica?: 'importe' | 'consumo';
  /** Mensaje cuando no hay datos (por ejemplo, con filtros activos). */
  mensajeVacio?: string;
}

export default function FacturasSuministroChart({
  data,
  titulo = 'Importe mensual',
  color = '#4A5F7A',
  serie = 'Importe',
  metrica = 'importe',
  mensajeVacio = 'No hay datos mensuales disponibles',
}: Props) {
  const unidad = metrica === 'consumo' ? 'kWh' : '€';

  // El resumen llega agrupado por (mes, línea): se suma por mes para tener una
  // sola barra por mes, también con las cuatro líneas de Electricidad.
  const chartData = agruparResumenPorMes(data).map((fila) => ({
    ...fila,
    mesLabel: fmtMes(fila.mes),
  }));

  if (chartData.length === 0) {
    return (
      <div className="glass p-[26px]" aria-label={titulo}>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--accent)' }}>
            <Icon name="barChart" size={14} className="text-cream" />
          </div>
          <span className="eyebrow">{titulo}</span>
        </div>
        <p className="text-sm text-cocoa/44">{mensajeVacio}</p>
      </div>
    );
  }

  return (
    <div className="glass p-[26px]" aria-label={titulo}>
      <div className="flex items-center gap-3 mb-4">
        <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--accent)' }}>
          <Icon name="barChart" size={14} className="text-cream" />
        </div>
        <span className="eyebrow">{titulo}</span>
      </div>

      <div className={chartTooltipSpaceClass}>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={chartData} margin={{ top: 4, right: 8, left: 8, bottom: 4 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="rgba(58,47,36,.06)" vertical={false} />
            <XAxis
              dataKey="mesLabel"
              fontSize={10}
              tick={{ fill: 'rgba(58,47,36,.44)' }}
              axisLine={false}
              tickLine={false}
              interval={0}
              angle={-45}
              textAnchor="end"
              height={40}
            />
            <YAxis
              fontSize={10}
              tick={{ fill: 'rgba(58,47,36,.44)', fontFamily: "'JetBrains Mono', monospace" }}
              axisLine={false}
              tickLine={false}
              width={metrica === 'consumo' ? 62 : 55}
              tickFormatter={(v: number) => `${v.toFixed(0)} ${unidad}`}
            />
            <Tooltip
              cursor={false}
              content={<ChartTooltip unit={{ [serie]: unidad }} />}
              wrapperStyle={chartTooltipWrapperStyle}
            />
            <Bar dataKey={metrica} name={serie} fill={color} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
        <ChartTooltipHint className="h-[72px]" />
      </div>
    </div>
  );
}
