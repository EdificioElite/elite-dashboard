import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

interface EntradaAuditoria {
  id: number;
  created_at: string;
  actor_user_id: number | null;
  actor_email: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
}

interface RespuestaAuditoria {
  total: number;
  limit: number;
  offset: number;
  entries: EntradaAuditoria[];
}

const ACCIONES: Record<string, string> = {
  'usuario.invitar': 'Invitación de usuario',
  'vecino.invitar': 'Invitación a vecino',
  'usuario.actualizar': 'Usuario actualizado',
  'usuario.password': 'Contraseña cambiada',
  'usuario.borrar': 'Usuario eliminado',
  'vecino.crear': 'Vecino creado',
  'vecino.actualizar': 'Vecino actualizado',
  'vecino.borrar': 'Vecino eliminado',
  'junta.crear': 'Acta creada',
  'junta.actualizar': 'Acta actualizada',
  'junta.borrar': 'Acta eliminada',
  'tarea.ejecutar': 'Tarea ejecutada manualmente',
};

const ENTIDADES = ['usuario', 'vecino', 'junta', 'tarea'];

const FILTROS_VACIOS = { action: '', entity_type: '', actor: '', desde: '', hasta: '' };
const LIMIT = 50;

function fechaLocal(iso: string): string {
  return new Date(iso).toLocaleString('es-ES', {
    timeZone: 'Europe/Madrid',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function aISO(valor: string, finDeMinuto = false): string {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return valor;
  if (finDeMinuto) fecha.setSeconds(59, 999);
  return fecha.toISOString();
}

function RolChip({ rol }: { rol: string }) {
  const color = rol === 'admin' ? 'var(--accent-2)' : 'var(--sage)';
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream"
      style={{ background: color }}
    >
      {rol}
    </span>
  );
}

export default function AuditoriaPage() {
  const [entradas, setEntradas] = useState<EntradaAuditoria[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [borrador, setBorrador] = useState(FILTROS_VACIOS);

  const cargar = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ limit: String(LIMIT), offset: String(offset) });
    for (const [clave, valor] of Object.entries(filtros)) {
      if (!valor) continue;
      if (clave === 'desde') params.set(clave, aISO(valor));
      else if (clave === 'hasta') params.set(clave, aISO(valor, true));
      else params.set(clave, valor);
    }
    try {
      const data = await apiFetch<RespuestaAuditoria>(`/admin/auditoria?${params.toString()}`);
      setEntradas(data.entries);
      setTotal(data.total);
      setError(null);
    } catch (err: any) {
      setEntradas([]);
      setTotal(0);
      setError(err?.message || 'No se pudo cargar la auditoría');
    } finally {
      setLoading(false);
    }
  }, [filtros, offset]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const aplicarFiltros = () => {
    setFiltros({ ...borrador });
    setOffset(0);
  };

  const limpiar = () => {
    setBorrador(FILTROS_VACIOS);
    setFiltros(FILTROS_VACIOS);
    setOffset(0);
  };

  return (
    <div className="page-in">
      <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
        <div className="pt-2">
          <p className="eyebrow">Panel de administración</p>
          <h1 className="font-display text-[40px] font-medium text-cocoa mt-1" style={{ letterSpacing: '-0.02em' }}>Auditoría</h1>
          <p className="text-sm text-cocoa/60 mt-1.5 max-w-xl">
            Quién hizo qué y cuándo en las acciones de administración.
            {!loading && <span className="ml-1 text-cocoa/40">{total} registros.</span>}
          </p>
        </div>

        <div className="glass p-[20px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-[12px] items-end">
            <label className="flex flex-col gap-1 text-[11px] text-cocoa/50">
              Acción
              <select
                value={borrador.action}
                onChange={(e) => setBorrador({ ...borrador, action: e.target.value })}
                className="bg-transparent border border-cocoa/15 rounded px-2 py-1.5 text-sm text-cocoa"
              >
                <option value="">Todas</option>
                {Object.entries(ACCIONES).map(([valor, texto]) => (
                  <option key={valor} value={valor}>{texto}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-cocoa/50">
              Entidad
              <select
                value={borrador.entity_type}
                onChange={(e) => setBorrador({ ...borrador, entity_type: e.target.value })}
                className="bg-transparent border border-cocoa/15 rounded px-2 py-1.5 text-sm text-cocoa"
              >
                <option value="">Todas</option>
                {ENTIDADES.map((entidad) => (
                  <option key={entidad} value={entidad}>{entidad}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-cocoa/50">
              Actor
              <input
                type="text"
                value={borrador.actor}
                onChange={(e) => setBorrador({ ...borrador, actor: e.target.value })}
                placeholder="Buscar actor..."
                className="bg-transparent border border-cocoa/15 rounded px-2 py-1.5 text-sm text-cocoa placeholder-cocoa/25 outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-cocoa/50">
              Desde
              <input
                type="datetime-local"
                value={borrador.desde}
                onChange={(e) => setBorrador({ ...borrador, desde: e.target.value })}
                className="bg-transparent border border-cocoa/15 rounded px-2 py-1.5 text-sm text-cocoa"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-cocoa/50">
              Hasta
              <input
                type="datetime-local"
                value={borrador.hasta}
                onChange={(e) => setBorrador({ ...borrador, hasta: e.target.value })}
                className="bg-transparent border border-cocoa/15 rounded px-2 py-1.5 text-sm text-cocoa"
              />
            </label>
          </div>
          <div className="flex items-center gap-2 mt-4">
            <button onClick={aplicarFiltros} className="btn btn-primary">Filtrar</button>
            <button onClick={limpiar} className="btn">Limpiar</button>
          </div>
        </div>

        <div className="glass p-[26px]">
          <div className="flex items-center gap-3 mb-5">
            <span className="eyebrow">Registro</span>
            <span className="ml-auto text-[11px] text-cocoa/40">Página {Math.floor(offset / LIMIT) + 1}</span>
          </div>

          {error ? (
            <div role="alert" className="text-sm text-cocoa/70">
              <p className="font-semibold text-accent-2">No se pudo cargar la auditoría.</p>
              <p className="text-cocoa/50 mt-1">{error}</p>
              <button onClick={cargar} className="btn mt-3">Reintentar</button>
            </div>
          ) : loading ? (
            <p className="text-sm text-cocoa/50">Cargando...</p>
          ) : entradas.length === 0 ? (
            <p className="text-sm text-cocoa/50">No hay registros de auditoría.</p>
          ) : (
            <div className="overflow-x-auto -mx-2">
              <table className="table-glass">
                <caption className="sr-only">Registro de auditoría de acciones de administración</caption>
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Acción</th>
                    <th scope="col">Entidad</th>
                    <th scope="col">Detalles</th>
                    <th scope="col">IP</th>
                  </tr>
                </thead>
                <tbody>
                  {entradas.map((entrada) => (
                    <tr key={entrada.id}>
                      <td className="whitespace-nowrap">{fechaLocal(entrada.created_at)}</td>
                      <td>
                        <div className="flex flex-col gap-1">
                          <span>{entrada.actor_email}</span>
                          <RolChip rol={entrada.actor_role} />
                        </div>
                      </td>
                      <td>{ACCIONES[entrada.action] ?? entrada.action}</td>
                      <td className="whitespace-nowrap">
                        {entrada.entity_type} · {entrada.entity_id ?? '—'}
                      </td>
                      <td>
                        {entrada.details ? (
                          <details>
                            <summary className="cursor-pointer text-[12px] text-cocoa/60">Ver</summary>
                            <pre className="mt-1 max-w-[280px] overflow-x-auto text-[11px] text-cocoa/60">
                              {JSON.stringify(entrada.details, null, 2)}
                            </pre>
                          </details>
                        ) : '—'}
                      </td>
                      <td className="font-mono text-[11px] text-cocoa/45">{entrada.ip ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!error && entradas.length > 0 && (
            <div className="flex items-center justify-end gap-2 mt-4">
              <button
                className="btn"
                disabled={offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, offset - LIMIT))}
              >
                Anterior
              </button>
              <button
                className="btn"
                disabled={offset + LIMIT >= total || loading}
                onClick={() => setOffset(offset + LIMIT)}
              >
                Siguiente
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
