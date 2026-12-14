export interface LineaFiltro {
  nombre: string;
  color: string;
}

interface Props {
  lineas: LineaFiltro[];
  value: string | null;
  onChange: (linea: string | null) => void;
}

const CHIP_BASE =
  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium cursor-pointer transition-colors';

export default function LineFilterControls({ lineas, value, onChange }: Props) {
  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label="Filtrar facturas por línea"
    >
      <button
        type="button"
        aria-pressed={value === null}
        onClick={() => onChange(null)}
        className={`${CHIP_BASE} ${
          value === null
            ? 'border-accent bg-accent text-cream'
            : 'border-cocoa/10 bg-cream/40 text-cocoa/55 hover:border-cocoa/25 hover:text-cocoa'
        }`}
      >
        Todas
      </button>
      {lineas.map((linea) => {
        const activa = value === linea.nombre;
        return (
          <button
            key={linea.nombre}
            type="button"
            aria-pressed={activa}
            onClick={() => onChange(linea.nombre)}
            className={`${CHIP_BASE} ${
              activa
                ? 'font-semibold text-cocoa'
                : 'border-cocoa/10 bg-cream/40 text-cocoa/55 hover:border-cocoa/25 hover:text-cocoa'
            }`}
            style={
              activa
                ? { borderColor: linea.color, backgroundColor: `${linea.color}24` }
                : undefined
            }
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: linea.color }}
              aria-hidden="true"
            />
            {linea.nombre}
          </button>
        );
      })}
    </div>
  );
}
