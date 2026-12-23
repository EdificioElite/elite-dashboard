import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import Icon from '../components/Icon';
import LogEjecucionModal from '../components/LogEjecucionModal';
import { useAuthStore } from '../store/auth';
import { canManage } from '../lib/roles';

type Estado = 'faltante' | 'desactualizado' | 'reset';
type CampoReset = 'calor' | 'frio' | 'volumen' | 'acs';

interface EstadoContador {
  piso: string;
  device_identification: string;
  serial_number: string;
  ultimaLectura: string | null;
  desfaseRelojMin: number | null;
  relojContador: string | null;
  estados: Estado[];
  resets: Array<{ campo: CampoReset }>;
}

interface EstadoTarea {
  nombre: string;
  expresion: string;
  ultimaEjecucion: string | null;
  ultimoIntento: string | null;
  duracionMs: number | null;
  ultimoOutcome: 'success' | 'error' | 'skipped' | null;
  enCurso: boolean;
  ultimoError: string | null;
}

interface ResumenFacturacion {
  totalFacturas: number;
  pendientes: number;
  bloqueados: number;
  calculados: number;
  emitidos: number;
  errores: number;
  reemisionesPendientes: number;
  emailsPendientes: number;
  emailsError: number;
  envioEmailActivo: boolean;
}

function esResumenFacturacion(data: unknown): data is ResumenFacturacion {
  if (!data || typeof data !== 'object') return false;
  const r = data as Record<string, unknown>;
  const numeros = [
    'totalFacturas',
    'pendientes',
    'bloqueados',
    'calculados',
    'emitidos',
    'errores',
    'reemisionesPendientes',
    'emailsPendientes',
    'emailsError',
  ];
  return (
    numeros.every((campo) => typeof r[campo] === 'number') &&
    typeof r.envioEmailActivo === 'boolean'
  );
}

interface EstadoResponse {
  generadoEn: string;
  version: string;
  ultimaIngesta: string | null;
  ingestaParada: boolean;
  umbrales: { faltanteMin: number; desactualizadoMin: number; paradaMin: number };
  resumen: {
    esperados: number;
    conLectura: number;
    faltantes: number;
    desactualizados: number;
    resets: number;
  };
  contadores: EstadoContador[];
  tareas: EstadoTarea[];
  scheduler: { enabled: boolean; timezone: string };
}

const ETIQUETA_ESTADO: Record<Estado, string> = {
  faltante: 'Faltante',
  desactualizado: 'Desactualizado',
  reset: 'Reset',
};

const ETIQUETA_CAMPO: Record<CampoReset, string> = {
  calor: 'Calor',
  frio: 'Frío',
  volumen: 'Volumen',
  acs: 'ACS',
};

function fechaLocal(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-ES', {
    timeZone: 'Europe/Madrid',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatoMinutos(valor: number | null): string {
  if (valor === null) return '—';
  return `${valor > 0 ? '+' : ''}${valor} min`;
}

function duracionTarea(ms: number | null): string {
  if (ms === null) return '—';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function ChipTarea({ tarea, onVerError }: { tarea: EstadoTarea; onVerError: (nombre: string) => void }) {
  if (tarea.enCurso) {
    return (
      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream" style={{ background: 'var(--link)' }}>
        En curso
      </span>
    );
  }
  if (tarea.ultimoOutcome === 'success') {
    return (
      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream" style={{ background: 'var(--sage)' }}>
        OK
      </span>
    );
  }
  if (tarea.ultimoOutcome === 'error') {
    return (
      <button
        type="button"
        onClick={() => onVerError(tarea.nombre)}
        className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream cursor-pointer"
        style={{ background: 'var(--accent-2)' }}
        title="Ver log de la última ejecución"
        aria-label={`Ver log de la última ejecución fallida de ${tarea.nombre}`}
      >
        Error
      </button>
    );
  }
  if (tarea.ultimoOutcome === 'skipped') {
    return (
      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream" style={{ background: 'var(--soft)' }}>
        Omitida
      </span>
    );
  }
  return <span className="text-[11px] text-cocoa/40">Sin ejecutar</span>;
}

function fechaContador(valor: string | null): string {
  if (!valor) return '—';
  const [fecha, hora] = valor.split('T');
  if (!fecha || !hora) return valor;
  const [anio, mes, dia] = fecha.split('-');
  const [hh, mm] = hora.split(':');
  return `${dia}/${mes}/${anio}, ${hh}:${mm}`;
}

function hace(iso: string | null): string {
  if (!iso) return 'Sin datos';
  const minutos = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutos < 1) return 'Ahora mismo';
  if (minutos < 60) return `Hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `Hace ${horas} h`;
  return `Hace ${Math.floor(horas / 24)} días`;
}

function Tarjeta({ label, value, icon, color }: { label: string; value: string | number; icon: string; color: string }) {
  return (
    <div className="glass p-[20px] glass-hover">
      <div className="flex items-center gap-2.5 mb-2">
        <div className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0" style={{ background: color }}>
          <Icon name={icon} size={12} className="text-cream" />
        </div>
        <span className="text-[11px] font-medium uppercase tracking-wider text-cocoa/40">{label}</span>
      </div>
      <span className="font-display text-[28px] font-medium leading-none text-cocoa" style={{ letterSpacing: '-0.02em' }}>{value}</span>
    </div>
  );
}

function ChipEstado({ estado }: { estado: Estado }) {
  const color = estado === 'faltante' ? 'var(--accent-2)' : estado === 'desactualizado' ? 'var(--accent)' : '#b45309';
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream" style={{ background: color }}>
      {ETIQUETA_ESTADO[estado]}
    </span>
  );
}

export default function EstadoPage() {
  const [foto, setFoto] = useState<EstadoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ejecutando, setEjecutando] = useState<string | null>(null);
  const [tareaLog, setTareaLog] = useState<string | null>(null);
  const [resumenFacturacion, setResumenFacturacion] = useState<ResumenFacturacion | null>(null);
  const [errorFacturacion, setErrorFacturacion] = useState<string | null>(null);
  const { user } = useAuthStore();
  const puedeEjecutar = user ? canManage(user.role) : false;

  const cargar = useCallback(async () => {
    setRefrescando(true);
    try {
      const data = await apiFetch<EstadoResponse>('/admin/estado');
      setFoto(data);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar el estado del sistema');
    } finally {
      setLoading(false);
      setRefrescando(false);
    }
  }, []);

  const cargarResumenFacturacion = useCallback(async () => {
    try {
      const data = await apiFetch<ResumenFacturacion>('/admin/facturacion/resumen');
      if (!esResumenFacturacion(data)) {
        throw new Error('Respuesta inválida del resumen de facturación');
      }
      setResumenFacturacion(data);
      setErrorFacturacion(null);
    } catch (err: any) {
      setErrorFacturacion(
        err?.message || 'No se pudo cargar el resumen de facturación',
      );
    }
  }, []);

  const ejecutar = async (nombre: string) => {
    setEjecutando(nombre);
    try {
      await apiFetch<{ status: string }>(`/admin/tareas/${encodeURIComponent(nombre)}/ejecutar`, {
        method: 'POST',
      });
      await cargar();
      await cargarResumenFacturacion();
    } catch (err: any) {
      setError(err?.message || 'No se pudo lanzar la tarea');
    } finally {
      setEjecutando(null);
    }
  };

  useEffect(() => {
    cargar();
    cargarResumenFacturacion();
    const intervalo = setInterval(() => {
      cargar();
      cargarResumenFacturacion();
    }, 60_000);
    return () => clearInterval(intervalo);
  }, [cargar, cargarResumenFacturacion]);

  if (loading) {
    return (
      <main className="max-w-[1180px] mx-auto px-6 flex items-center justify-center min-h-[60vh]">
        <div className="text-cocoa/40 text-sm">Cargando...</div>
      </main>
    );
  }

  return (
    <div className="page-in">
      <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
        <div className="pt-2 flex items-start justify-between flex-wrap gap-4">
          <div>
            <p className="eyebrow">Panel de administración</p>
            <h1 className="font-display text-[40px] font-medium text-cocoa mt-1" style={{ letterSpacing: '-0.02em' }}>Estado del sistema</h1>
            <p className="text-sm text-cocoa/60 mt-1.5 max-w-xl">
              Última ingesta, salud de los contadores y versión de la API.
              {foto && <span className="ml-1 text-cocoa/40">Actualizado {hace(foto.generadoEn).toLowerCase()}.</span>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a href="https://grafana.edificioelite.com/d/dashboard-api-observabilidad" target="_blank" rel="noopener" className="btn">
              <Icon name="activity" size={14} />
              Abrir Grafana
            </a>
            <button
              onClick={() => {
                cargar();
                cargarResumenFacturacion();
              }}
              disabled={refrescando}
              className="btn btn-primary"
            >
              <Icon name="clock" size={14} />
              {refrescando ? 'Actualizando...' : 'Actualizar'}
            </button>
          </div>
        </div>

        {error && (
          <div className="glass p-[18px] text-sm text-cocoa/70" role="alert">
            {error}
          </div>
        )}

        {foto && (
          <>
            {foto.ingestaParada && (
              <div className="glass p-[18px] flex items-start gap-3" style={{ borderLeft: '4px solid var(--accent-2)' }} role="status">
                <Icon name="alertTriangle" size={18} className="text-accent-2 mt-0.5" />
                <div>
                  <p className="font-semibold text-cocoa">Ingesta parada</p>
                  <p className="text-sm text-cocoa/60">
                    La última lectura es de {fechaLocal(foto.ultimaIngesta)}. El umbral es de {foto.umbrales.paradaMin} minutos.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-[16px]">
              <Tarjeta label="Última ingesta" value={hace(foto.ultimaIngesta)} icon="clock" color="var(--accent-2)" />
              <Tarjeta label="Con lectura reciente" value={`${foto.resumen.conLectura}/${foto.resumen.esperados}`} icon="check" color="var(--sage)" />
              <Tarjeta label="Faltantes" value={foto.resumen.faltantes} icon="alertTriangle" color="var(--accent-2)" />
              <Tarjeta label="Desactualizados" value={foto.resumen.desactualizados} icon="clock" color="var(--accent)" />
              <Tarjeta label="Resets" value={foto.resumen.resets} icon="activity" color="#b45309" />
            </div>

            <section aria-labelledby="facturacion-aerotermia-title" className="glass p-[26px]">
              <div className="flex items-center gap-3 mb-5 flex-wrap">
                <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--sage)' }}>
                  <Icon name="dollar" size={14} className="text-cream" />
                </div>
                <h2 id="facturacion-aerotermia-title" className="eyebrow">Facturación aerotermia</h2>
                <Link to="/admin/facturacion" className="ml-auto btn">
                  <Icon name="chart" size={14} />
                  Ver facturación
                </Link>
              </div>

              {errorFacturacion ? (
                <p role="alert" className="text-sm text-cocoa/70">{errorFacturacion}</p>
              ) : !resumenFacturacion ? (
                <p className="text-sm text-cocoa/50">Cargando resumen de facturación…</p>
              ) : (
                <>
                  <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-cream"
                      style={{ background: resumenFacturacion.envioEmailActivo ? 'var(--sage)' : 'var(--calor)' }}
                    >
                      <Icon name="mail" size={12} className="text-cream" />
                      Envío de correos {resumenFacturacion.envioEmailActivo ? 'activado' : 'desactivado'}
                    </span>
                    <span className="text-[11px] text-cocoa/40">
                      Total facturas: {resumenFacturacion.totalFacturas}
                      {resumenFacturacion.reemisionesPendientes > 0 && ` · Reemisiones pendientes: ${resumenFacturacion.reemisionesPendientes}`}
                      {` · Correos pendientes: ${resumenFacturacion.emailsPendientes}`}
                      {resumenFacturacion.emailsError > 0 && ` · Correos con error: ${resumenFacturacion.emailsError}`}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-[12px]">
                    {([
                      ['Pendientes', resumenFacturacion.pendientes],
                      ['Calculados', resumenFacturacion.calculados],
                      ['Emitidos', resumenFacturacion.emitidos],
                      ['Bloqueados', resumenFacturacion.bloqueados],
                      ['Errores', resumenFacturacion.errores],
                    ] as Array<[string, number]>).map(([label, valor]) => (
                      <div key={label} className="rounded-xl border border-cocoa/10 p-[12px]">
                        <dt className="text-[11px] font-medium uppercase tracking-wider text-cocoa/40">{label}</dt>
                        <dd className="mt-1 font-display text-[24px] font-medium leading-none text-cocoa" style={{ letterSpacing: '-0.02em' }}>
                          {valor}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </section>

            <div className="glass p-[26px]">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--accent-2)' }}>
                  <Icon name="activity" size={14} className="text-cream" />
                </div>
                <span className="eyebrow">Contadores</span>
                <span className="ml-auto text-[11px] text-cocoa/40">v{foto.version}</span>
              </div>

              {foto.contadores.length === 0 ? (
                <p className="text-sm text-cocoa/50">No hay contadores esperados en vecinos.</p>
              ) : (
                <div className="overflow-x-auto -mx-2">
                  <table className="table-glass">
                    <caption className="sr-only">Estado de los contadores de telelectura</caption>
                    <thead>
                      <tr>
                        <th scope="col">Piso</th>
                        <th scope="col">Contador</th>
                        <th scope="col">Última lectura</th>
                        <th
                          scope="col"
                          className="text-center"
                          title="Diferencia entre la hora de recepción (Madrid) y el reloj del contador. Positivo = contador atrasado."
                        >
                          Reloj
                        </th>
                        <th scope="col">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {foto.contadores.map((c) => (
                        <tr key={c.piso}>
                          <td className="font-medium">{c.piso}</td>
                          <td className="font-mono text-[12px] text-cocoa/60">
                            {c.device_identification} · {c.serial_number}
                          </td>
                          <td>{fechaLocal(c.ultimaLectura)}</td>
                          <td className="text-center">
                            <div className="flex flex-col items-center gap-0.5">
                              {c.relojContador && (
                                <span className="text-[11px] text-cocoa/50">{fechaContador(c.relojContador)}</span>
                              )}
                              {c.desfaseRelojMin === null ? (
                                <span className="text-cocoa/30">—</span>
                              ) : (
                                <span
                                  className="text-[11px] font-semibold"
                                  style={{
                                    color:
                                      Math.abs(c.desfaseRelojMin) < foto.umbrales.desactualizadoMin
                                        ? 'var(--sage)'
                                        : 'var(--accent-2)',
                                  }}
                                >
                                  {formatoMinutos(c.desfaseRelojMin)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {c.estados.length === 0 ? (
                                <span
                                  className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream"
                                  style={{ background: 'var(--sage)' }}
                                >
                                  OK
                                </span>
                              ) : (
                                c.estados.map((e) => <ChipEstado key={e} estado={e} />)
                              )}
                              {c.resets.length > 0 && (
                                <span className="text-[11px] text-cocoa/45">
                                  {c.resets.map((r) => ETIQUETA_CAMPO[r.campo]).join(', ')}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-3 text-[11px] text-cocoa/40">
                    Reloj: la hora superior es la del contador; el desfase se calcula con la hora local de Madrid.
                    Positivo = contador atrasado; negativo = adelantado.
                  </p>
                </div>
              )}
            </div>

            <div className="glass p-[26px]">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--link)' }}>
                  <Icon name="clock" size={14} className="text-cream" />
                </div>
                <span className="eyebrow">Tareas programadas</span>
                <span className="ml-auto text-[11px] text-cocoa/40">
                  {foto.scheduler.enabled ? 'Activo' : 'Deshabilitado'} · {foto.scheduler.timezone}
                </span>
              </div>

              {foto.tareas.length === 0 ? (
                <p className="text-sm text-cocoa/50">No hay tareas programadas todavía.</p>
              ) : (
                <div className="overflow-x-auto -mx-2">
                  <table className="table-glass">
                    <caption className="sr-only">Tareas programadas de la API</caption>
                    <thead>
                      <tr>
                        <th scope="col">Tarea</th>
                        <th scope="col">Expresión</th>
                        <th scope="col">Última ejecución</th>
                        <th scope="col">Duración</th>
                        <th scope="col">Estado</th>
                        {puedeEjecutar && <th scope="col">Acciones</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {foto.tareas.map((tarea) => (
                        <tr key={tarea.nombre}>
                          <td className="font-medium">{tarea.nombre}</td>
                          <td className="font-mono text-[12px] text-cocoa/60">{tarea.expresion}</td>
                          <td>{fechaLocal(tarea.ultimaEjecucion ?? tarea.ultimoIntento)}</td>
                          <td>{duracionTarea(tarea.duracionMs)}</td>
                          <td><ChipTarea tarea={tarea} onVerError={setTareaLog} /></td>
                          {puedeEjecutar && (
                            <td>
                              <button
                                type="button"
                                onClick={() => ejecutar(tarea.nombre)}
                                disabled={tarea.enCurso || ejecutando === tarea.nombre}
                                className="rounded-lg border border-cocoa/15 px-2.5 py-1 text-[11px] font-medium text-cocoa/70 hover:text-cocoa disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                title={tarea.enCurso ? 'La tarea ya está en ejecución' : 'Ejecutar ahora'}
                              >
                                {tarea.enCurso ? 'En curso' : ejecutando === tarea.nombre ? 'Lanzando…' : 'Ejecutar'}
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-3 text-[11px] text-cocoa/40">
                    Estado en memoria de esta instancia; el histórico y las alertas están en Grafana.
                  </p>
                </div>
              )}
            </div>
          </>
        )}
      </main>
      {tareaLog && <LogEjecucionModal tarea={tareaLog} onClose={() => setTareaLog(null)} />}
    </div>
  );
}
