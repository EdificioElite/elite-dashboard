import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import Icon from './Icon';

interface EntradaLog {
  ts: string;
  nivel: 'info' | 'warn' | 'error';
  mensaje: string;
  contexto: Record<string, unknown>;
}

interface EjecucionTarea {
  id: number;
  tarea: string;
  inicio: string;
  fin: string;
  duracionMs: number;
  outcome: 'success' | 'error';
  error: {
    mensaje: string;
    tipo: string | null;
    stack: string | null;
    detalle: Record<string, unknown> | null;
  } | null;
  log: EntradaLog[];
}

interface Props {
  tarea: string;
  onClose: () => void;
}

const SIN_EJECUCIONES = 'No hay ejecuciones registradas para esta tarea';

function fechaLocal(iso: string): string {
  return new Date(iso).toLocaleString('es-ES', {
    timeZone: 'Europe/Madrid',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function horaLocal(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-ES', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function duracion(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

const COLOR_NIVEL: Record<EntradaLog['nivel'], string> = {
  info: 'var(--link)',
  warn: 'var(--accent)',
  error: 'var(--accent-2)',
};

export default function LogEjecucionModal({ tarea, onClose }: Props) {
  const [ejecucion, setEjecucion] = useState<EjecucionTarea | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [vacio, setVacio] = useState(false);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    setVacio(false);
    try {
      const data = await apiFetch<EjecucionTarea>(
        `/admin/tareas/${encodeURIComponent(tarea)}/ejecuciones/ultima`,
      );
      setEjecucion(data);
    } catch (err: any) {
      if (err?.message === SIN_EJECUCIONES) {
        setVacio(true);
        setEjecucion(null);
      } else {
        setError(err?.message || 'No se pudo cargar el log de la ejecución');
      }
    } finally {
      setLoading(false);
    }
  }, [tarea]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel w-[900px] max-w-[94vw] p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="log-ejecucion-titulo"
      >
        <div className="flex items-center justify-between mb-5 gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-2)' }}
            >
              <Icon name="activity" size={14} className="text-cream" />
            </div>
            <div className="min-w-0">
              <p className="eyebrow">Log de ejecución</p>
              <h2
                id="log-ejecucion-titulo"
                className="font-display text-[22px] font-medium text-cocoa truncate"
                style={{ letterSpacing: '-0.02em' }}
              >
                {tarea}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="btn btn-ghost p-2 text-cocoa/40 hover:text-cocoa cursor-pointer"
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        {loading && <p className="text-sm text-cocoa/50">Cargando log...</p>}

        {!loading && error && (
          <div className="flex flex-col gap-3" role="alert">
            <div
              className="px-4 py-3 rounded-xl text-sm flex items-center gap-2"
              style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
            >
              <Icon name="alertTriangle" size={14} />
              {error}
            </div>
            <div>
              <button type="button" onClick={cargar} className="btn btn-primary">
                Reintentar
              </button>
            </div>
          </div>
        )}

        {!loading && !error && vacio && (
          <p className="text-sm text-cocoa/50">No hay log guardado para esta tarea.</p>
        )}

        {!loading && !error && ejecucion && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-cocoa/60">
              <span
                className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream"
                style={{ background: ejecucion.outcome === 'error' ? 'var(--accent-2)' : 'var(--sage)' }}
              >
                {ejecucion.outcome === 'error' ? 'Error' : 'OK'}
              </span>
              <span>Inicio: {fechaLocal(ejecucion.inicio)}</span>
              <span>·</span>
              <span>Fin: {fechaLocal(ejecucion.fin)}</span>
              <span>·</span>
              <span>Duración: {duracion(ejecucion.duracionMs)}</span>
            </div>

            {ejecucion.error && (
              <div
                className="rounded-xl p-4 flex flex-col gap-2"
                style={{ background: 'rgba(163,64,42,.08)' }}
              >
                <p className="text-sm font-semibold" style={{ color: '#a3402a' }}>
                  {ejecucion.error.mensaje}
                </p>
                {ejecucion.error.stack && (
                  <pre className="font-mono text-[12px] text-cocoa/70 whitespace-pre-wrap break-words m-0">
                    {ejecucion.error.stack}
                  </pre>
                )}
                {ejecucion.error.detalle && (
                  <pre className="font-mono text-[12px] text-cocoa/60 whitespace-pre-wrap break-words m-0">
                    {JSON.stringify(ejecucion.error.detalle, null, 2)}
                  </pre>
                )}
              </div>
            )}

            <div>
              <p className="eyebrow mb-2">Log</p>
              {ejecucion.log.length === 0 ? (
                <p className="text-sm text-cocoa/50">Sin líneas de log.</p>
              ) : (
                <div className="max-h-[55vh] overflow-auto rounded-xl border border-cocoa/10 bg-cocoa/[0.03] p-3 flex flex-col gap-3">
                  {ejecucion.log.map((entrada, i) => (
                    <div key={`${entrada.ts}-${i}`} className="font-mono text-[12px] flex flex-col gap-1">
                      <div className="flex items-start gap-2">
                        <span className="text-cocoa/40 shrink-0">{horaLocal(entrada.ts)}</span>
                        <span
                          className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase text-cream shrink-0"
                          style={{ background: COLOR_NIVEL[entrada.nivel] ?? 'var(--link)' }}
                        >
                          {entrada.nivel}
                        </span>
                        <span className="text-cocoa whitespace-pre-wrap break-words">{entrada.mensaje}</span>
                      </div>
                      {entrada.contexto && Object.keys(entrada.contexto).length > 0 && (
                        <pre className="text-cocoa/60 whitespace-pre-wrap break-words m-0 pl-10">
                          {JSON.stringify(entrada.contexto, null, 2)}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
