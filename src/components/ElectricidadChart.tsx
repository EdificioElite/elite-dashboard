import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import ChartTooltip, {
  chartTooltipWrapperStyle,
  chartTooltipSpaceClass,
  ChartTooltipHint,
} from './ChartTooltip';

export interface SerieLinea {
  cups: string;
  nombre: string;
  color: string;
  datos: Array<{ fecha: string; kwh: number | null }>;
}

function etiqueta(
  fecha: string,
  agregacion: 'hora' | 'dia' | 'mes',
  conFecha = false,
): string {
  if (agregacion === 'hora') {
    const dia = fecha.slice(8, 10);
    const mes = fecha.slice(5, 7);
    const hora = fecha.slice(11, 16);
    if (conFecha) return `${dia}/${mes} ${hora}`;
    return hora === '01:00' ? `${dia}/${mes}` : hora;
  }
  if (agregacion === 'mes') {
    const [año, mes] = fecha.split('-').map(Number);
    return new Intl.DateTimeFormat('es-ES', { month: 'short' })
      .format(new Date(Date.UTC(año, mes - 1, 1)))
      .replace('.', '');
  }
  const [, mes, dia] = fecha.split('-');
  return `${dia}/${mes}`;
}

export default function ElectricidadChart({
  linea,
  agregacion,
  height = 180,
}: {
  linea: SerieLinea;
  agregacion: 'hora' | 'dia' | 'mes';
  height?: number;
}) {
  return (
    <figure className="glass p-4 m-0">
      <figcaption className="eyebrow mb-2">
        {linea.nombre} · {agregacion === 'mes' ? 'mensual' : agregacion === 'hora' ? 'horaria' : 'diaria'}
      </figcaption>
      <div className={chartTooltipSpaceClass}>
        <ResponsiveContainer width="100%" height={height}>
          <BarChart data={linea.datos} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="rgba(58,47,36,.06)" vertical={false} />
            <XAxis
              dataKey="fecha"
              fontSize={10}
              tick={{ fill: 'rgba(58,47,36,.44)' }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              tickFormatter={(fecha) => etiqueta(String(fecha), agregacion)}
            />
            <YAxis
              fontSize={10}
              tick={{ fill: 'rgba(58,47,36,.44)', fontFamily: "'JetBrains Mono', monospace" }}
              axisLine={false}
              tickLine={false}
              width={45}
            />
            <Tooltip
              cursor={false}
              content={<ChartTooltip unit="kWh" labelFormatter={(label) => etiqueta(label, agregacion, true)} />}
              wrapperStyle={chartTooltipWrapperStyle}
            />
            <Bar dataKey="kwh" fill={linea.color} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
        <ChartTooltipHint />
      </div>
    </figure>
  );
}
