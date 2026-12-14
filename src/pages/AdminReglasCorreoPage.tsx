import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import Icon from '../components/Icon';
import { useAuthStore } from '../store/auth';

type Tipo = 'electricidad' | 'internet' | 'agua';
type Modo = 'adjunto' | 'enlace';

const TIPOS: Tipo[] = ['electricidad', 'internet', 'agua'];
const MODOS: Modo[] = ['adjunto', 'enlace'];

const ETIQUETA_TIPO: Record<Tipo, string> = {
  electricidad: 'Electricidad',
  internet: 'Internet',
  agua: 'Agua',
};

const ETIQUETA_MODO: Record<Modo, string> = {
  adjunto: 'Adjunto',
  enlace: 'Enlace',
};

interface Regla {
  id: number;
  nombre: string;
  activa: boolean;
  tipo: Tipo;
  proveedor: string;
  remitente: string | null;
  asunto: string | null;
  carpeta_imap: string | null;
  modo: Modo;
  adjunto_patron: string | null;
  enlace_selector: string | null;
  parser: string;
  prioridad: number;
  ultima_sincronizacion?: string | null;
}

interface Linea {
  id: number;
  tipo: Tipo;
  referencia: string;
  nombre: string;
  carpeta_drive: string;
  color: string | null;
}

interface FormularioRegla {
  id: number | null;
  nombre: string;
  activa: boolean;
  tipo: Tipo;
  proveedor: string;
  remitente: string;
  asunto: string;
  carpeta_imap: string;
  modo: Modo;
  adjunto_patron: string;
  enlace_selector: string;
  parser: string;
  prioridad: string;
}

interface FormularioLinea {
  id: number;
  nombre: string;
  carpeta_drive: string;
  color: string;
}

/** Campos editables de una regla, tal y como viajan a la API. */
interface DatosRegla {
  nombre: string;
  activa: boolean;
  tipo: Tipo;
  proveedor: string;
  remitente: string | null;
  asunto: string | null;
  carpeta_imap: string | null;
  modo: Modo;
  adjunto_patron: string | null;
  enlace_selector: string | null;
  parser: string;
  prioridad: number;
}

const CAMPOS_REGLA: (keyof DatosRegla)[] = [
  'nombre',
  'activa',
  'tipo',
  'proveedor',
  'remitente',
  'asunto',
  'carpeta_imap',
  'modo',
  'adjunto_patron',
  'enlace_selector',
  'parser',
  'prioridad',
];

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Listado tolerante: un fallo de red deja la sección vacía, no rompe la página. */
async function cargarLista<T>(url: string): Promise<T[] | null> {
  try {
    const datos = await apiFetch<T[]>(url);
    return Array.isArray(datos) ? datos : null;
  } catch {
    return null;
  }
}

function textoOpcional(valor: string | null | undefined): string | null {
  const texto = (valor ?? '').trim();
  return texto === '' ? null : texto;
}

function esRegexValida(patron: string): boolean {
  if (patron.trim() === '') return true;
  try {
    new RegExp(patron);
    return true;
  } catch {
    return false;
  }
}

function mensajeError(err: unknown, porDefecto: string): string {
  return err instanceof Error && err.message ? err.message : porDefecto;
}

function fechaHora(iso: string | null | undefined): string {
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

function formularioVacio(): FormularioRegla {
  return {
    id: null,
    nombre: '',
    activa: true,
    tipo: 'internet',
    proveedor: '',
    remitente: '',
    asunto: '',
    carpeta_imap: '',
    modo: 'adjunto',
    adjunto_patron: '',
    enlace_selector: '',
    parser: '',
    prioridad: '100',
  };
}

function formularioDeRegla(regla: Regla): FormularioRegla {
  return {
    id: regla.id,
    nombre: regla.nombre ?? '',
    activa: regla.activa,
    tipo: regla.tipo,
    proveedor: regla.proveedor ?? '',
    remitente: regla.remitente ?? '',
    asunto: regla.asunto ?? '',
    carpeta_imap: regla.carpeta_imap ?? '',
    modo: regla.modo,
    adjunto_patron: regla.adjunto_patron ?? '',
    enlace_selector: regla.enlace_selector ?? '',
    parser: regla.parser ?? '',
    prioridad: String(regla.prioridad ?? 100),
  };
}

/** Valida en cliente lo mismo que exige la API, para no gastar un viaje. */
function validarRegla(form: FormularioRegla): string | null {
  const nombre = form.nombre.trim();
  if (!nombre) return 'El nombre es obligatorio.';
  if (nombre.length > 80) return 'El nombre no puede superar 80 caracteres.';

  if (!TIPOS.includes(form.tipo)) return 'El tipo no es válido.';
  if (!MODOS.includes(form.modo)) return 'El modo no es válido.';

  const proveedor = form.proveedor.trim();
  if (!proveedor) return 'El proveedor es obligatorio.';
  if (proveedor.length > 40) return 'El proveedor no puede superar 40 caracteres.';

  const parser = form.parser.trim();
  if (!parser) return 'El parser es obligatorio.';
  if (parser.length > 40) return 'El parser no puede superar 40 caracteres.';

  if (!esRegexValida(form.remitente)) {
    return 'El remitente no es una expresión regular válida.';
  }
  if (!esRegexValida(form.asunto)) {
    return 'El asunto no es una expresión regular válida.';
  }
  if (!esRegexValida(form.adjunto_patron)) {
    return 'El patrón de adjunto no es una expresión regular válida.';
  }
  if (form.modo === 'enlace' && !form.enlace_selector.trim()) {
    return 'El selector de enlace es obligatorio en modo enlace.';
  }

  const prioridad = Number(form.prioridad);
  if (!Number.isInteger(prioridad) || prioridad < 0 || prioridad > 32767) {
    return 'La prioridad debe ser un entero entre 0 y 32767.';
  }
  return null;
}

function aDatosRegla(form: FormularioRegla): DatosRegla {
  return {
    nombre: form.nombre.trim(),
    activa: form.activa,
    tipo: form.tipo,
    proveedor: form.proveedor.trim(),
    remitente: textoOpcional(form.remitente),
    asunto: textoOpcional(form.asunto),
    carpeta_imap: textoOpcional(form.carpeta_imap),
    modo: form.modo,
    adjunto_patron: textoOpcional(form.adjunto_patron),
    enlace_selector: textoOpcional(form.enlace_selector),
    parser: form.parser.trim(),
    prioridad: Number(form.prioridad),
  };
}

function datosDeRegla(regla: Regla): DatosRegla {
  return {
    nombre: regla.nombre,
    activa: regla.activa,
    tipo: regla.tipo,
    proveedor: regla.proveedor,
    remitente: regla.remitente ?? null,
    asunto: regla.asunto ?? null,
    carpeta_imap: regla.carpeta_imap ?? null,
    modo: regla.modo,
    adjunto_patron: regla.adjunto_patron ?? null,
    enlace_selector: regla.enlace_selector ?? null,
    parser: regla.parser,
    prioridad: regla.prioridad,
  };
}

/**
 * Solo los campos que cambian. La API valida el `parser` únicamente cuando
 * viaja en el cuerpo, así que una edición parcial evita que una regla
 * sembrada con un parser aún no desplegado no se pueda activar.
 */
function parcheRegla(form: FormularioRegla, original: Regla): Partial<DatosRegla> {
  const nuevo = aDatosRegla(form);
  const antes = datosDeRegla(original);
  const parche: Partial<DatosRegla> = {};
  for (const campo of CAMPOS_REGLA) {
    if (nuevo[campo] !== antes[campo]) {
      (parche as Record<string, unknown>)[campo] = nuevo[campo];
    }
  }
  return parche;
}

function Campo({
  id,
  etiqueta,
  children,
}: {
  id: string;
  etiqueta: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="block text-xs font-semibold uppercase tracking-wider text-cocoa/40 mb-1.5"
      >
        {etiqueta}
      </label>
      {children}
    </div>
  );
}

function Cabecera() {
  return (
    <div className="pt-2">
      <div className="flex items-center gap-2 text-sm mb-3">
        <Link to="/admin/vecinos" className="text-accent hover:text-accent-dark">
          Admin
        </Link>
        <span className="text-cocoa/30">→</span>
        <span className="text-cocoa/60">Reglas de correo</span>
      </div>
      <p className="eyebrow">Panel de administración</p>
      <h1
        className="font-display text-[40px] font-medium text-cocoa mt-1"
        style={{ letterSpacing: '-0.02em' }}
      >
        Reglas de correo
      </h1>
      <p className="text-sm text-cocoa/60 mt-1.5 max-w-xl">
        Define qué correos se convierten en facturas, de qué proveedor vienen y
        con qué parser se leen. Las líneas de suministro asignan cada factura a
        su carpeta de Drive.
      </p>
    </div>
  );
}

export default function AdminReglasCorreoPage() {
  const rol = useAuthStore((s) => s.user?.role);
  // `directiva` puede consultar las reglas, pero la API reserva las escrituras
  // a `admin`: sin rol (tests, primer render) se mantienen los controles.
  const soloLectura = rol === 'directiva';

  const [reglas, setReglas] = useState<Regla[]>([]);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorReglas, setErrorReglas] = useState(false);
  const [errorLineas, setErrorLineas] = useState(false);
  const [aviso, setAviso] = useState('');

  const [formulario, setFormulario] = useState<FormularioRegla | null>(null);
  const [errorFormulario, setErrorFormulario] = useState('');
  const [guardando, setGuardando] = useState(false);

  const [lineaEditada, setLineaEditada] = useState<FormularioLinea | null>(null);
  const [errorLinea, setErrorLinea] = useState('');
  const [guardandoLinea, setGuardandoLinea] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    const [listaReglas, listaLineas] = await Promise.all([
      cargarLista<Regla>('/admin/reglas-correo'),
      cargarLista<Linea>('/admin/lineas-suministro'),
    ]);
    setReglas(listaReglas ?? []);
    setLineas(listaLineas ?? []);
    setErrorReglas(listaReglas === null);
    setErrorLineas(listaLineas === null);
    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Escape cierra los formularios, como en el resto de modales del proyecto.
  const formularioAbierto = formulario !== null;
  useEffect(() => {
    if (!formularioAbierto) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFormulario(null);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [formularioAbierto]);

  const lineaAbierta = lineaEditada !== null;
  useEffect(() => {
    if (!lineaAbierta) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLineaEditada(null);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [lineaAbierta]);

  const alternarActiva = async (regla: Regla) => {
    const activa = !regla.activa;
    setAviso('');
    setReglas((prev) => prev.map((r) => (r.id === regla.id ? { ...r, activa } : r)));
    try {
      const actualizada = await apiFetch<Regla>(`/admin/reglas-correo/${regla.id}`, {
        method: 'PUT',
        body: JSON.stringify({ activa }),
      });
      if (actualizada) {
        setReglas((prev) => prev.map((r) => (r.id === regla.id ? { ...r, ...actualizada } : r)));
      }
    } catch (err) {
      setReglas((prev) => prev.map((r) => (r.id === regla.id ? { ...r, activa: regla.activa } : r)));
      setAviso(mensajeError(err, 'No se pudo cambiar el estado de la regla.'));
    }
  };

  const abrirNueva = () => {
    setFormulario(formularioVacio());
    setErrorFormulario('');
  };

  const abrirEdicion = (regla: Regla) => {
    setFormulario(formularioDeRegla(regla));
    setErrorFormulario('');
  };

  const guardarRegla = async (e: FormEvent) => {
    e.preventDefault();
    if (!formulario) return;

    const errorValidacion = validarRegla(formulario);
    if (errorValidacion) {
      setErrorFormulario(errorValidacion);
      return;
    }

    setErrorFormulario('');
    setGuardando(true);
    setAviso('');
    try {
      if (formulario.id === null) {
        await apiFetch<Regla>('/admin/reglas-correo', {
          method: 'POST',
          body: JSON.stringify(aDatosRegla(formulario)),
        });
        await cargar();
        setFormulario(null);
      } else {
        const original = reglas.find((r) => r.id === formulario.id);
        if (!original) {
          setFormulario(null);
          return;
        }
        const parche = parcheRegla(formulario, original);
        if (Object.keys(parche).length === 0) {
          setFormulario(null);
          return;
        }
        const actualizada = await apiFetch<Regla>(`/admin/reglas-correo/${formulario.id}`, {
          method: 'PUT',
          body: JSON.stringify(parche),
        });
        const id = formulario.id;
        setReglas((prev) =>
          prev.map((r) => (r.id === id ? { ...r, ...parche, ...(actualizada ?? {}) } : r))
        );
        setFormulario(null);
      }
    } catch (err) {
      setErrorFormulario(mensajeError(err, 'No se pudo guardar la regla.'));
    } finally {
      setGuardando(false);
    }
  };

  const abrirLinea = (linea: Linea) => {
    setLineaEditada({
      id: linea.id,
      nombre: linea.nombre,
      carpeta_drive: linea.carpeta_drive,
      color: linea.color ?? '',
    });
    setErrorLinea('');
  };

  const guardarLinea = async (e: FormEvent) => {
    e.preventDefault();
    if (!lineaEditada) return;

    const original = lineas.find((l) => l.id === lineaEditada.id);
    const nombre = lineaEditada.nombre.trim();
    const carpeta = lineaEditada.carpeta_drive.trim();
    const color = lineaEditada.color.trim();

    if (!nombre) {
      setErrorLinea('El nombre es obligatorio.');
      return;
    }
    if (!carpeta) {
      setErrorLinea('La carpeta de Drive es obligatoria.');
      return;
    }
    if (color !== '' && !COLOR_RE.test(color)) {
      setErrorLinea('El color debe ser un hex #RRGGBB.');
      return;
    }

    const parche: Record<string, string | null> = {};
    if (nombre !== original?.nombre) parche.nombre = nombre;
    if (carpeta !== original?.carpeta_drive) parche.carpeta_drive = carpeta;
    if ((color === '' ? null : color) !== (original?.color ?? null)) {
      parche.color = color === '' ? null : color;
    }
    if (Object.keys(parche).length === 0) {
      setLineaEditada(null);
      return;
    }

    setErrorLinea('');
    setGuardandoLinea(true);
    setAviso('');
    try {
      const actualizada = await apiFetch<Linea>(
        `/admin/lineas-suministro/${lineaEditada.id}`,
        { method: 'PUT', body: JSON.stringify(parche) }
      );
      const id = lineaEditada.id;
      setLineas((prev) =>
        prev.map((l) => (l.id === id ? { ...l, ...parche, ...(actualizada ?? {}) } : l))
      );
      setLineaEditada(null);
    } catch (err) {
      setErrorLinea(mensajeError(err, 'No se pudo guardar la línea.'));
    } finally {
      setGuardandoLinea(false);
    }
  };

  if (cargando) {
    return (
      <div className="page-in">
        <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
          <Cabecera />
          <p className="text-sm text-cocoa/40">Cargando reglas…</p>
        </main>
      </div>
    );
  }

  return (
    <div className="page-in">
      <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <Cabecera />
          {!soloLectura && (
            <button type="button" onClick={abrirNueva} className="btn btn-primary mt-2">
              <Icon name="plus" size={14} />
              Nueva regla
            </button>
          )}
        </div>

        {soloLectura && (
          <p className="text-xs text-cocoa/50">
            Solo lectura: crear, editar o activar reglas está reservado a los
            administradores.
          </p>
        )}

        {aviso && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl text-sm flex items-center gap-2"
            style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
          >
            <Icon name="alertTriangle" size={14} />
            {aviso}
          </div>
        )}

        <section className="glass p-[26px]">
          <div className="flex items-center gap-3 mb-5">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-2)' }}
            >
              <Icon name="mail" size={14} className="text-cream" />
            </div>
            <span className="eyebrow">Reglas</span>
            {!errorReglas && (
              <span className="text-xs text-cocoa/40">
                {reglas.length} {reglas.length === 1 ? 'regla' : 'reglas'}
              </span>
            )}
          </div>

          {errorReglas ? (
            <div
              role="alert"
              className="flex items-center gap-2 py-3 text-sm"
              style={{ color: '#a3402a' }}
            >
              <Icon name="alertTriangle" size={14} />
              No se pudieron cargar las reglas.
              <button type="button" onClick={cargar} className="btn btn-ghost ml-auto">
                Reintentar
              </button>
            </div>
          ) : reglas.length === 0 ? (
            <p className="text-sm text-cocoa/40 py-6">
              {soloLectura
                ? 'No hay reglas definidas.'
                : 'No hay reglas definidas. Crea la primera con «Nueva regla».'}
            </p>
          ) : (
            <div className="overflow-x-auto -mx-2">
              <table className="table-glass">
                <caption className="sr-only">Reglas de correo de facturas</caption>
                <thead>
                  <tr>
                    <th scope="col">Nombre</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Remitente</th>
                    <th scope="col">Asunto</th>
                    <th scope="col">Modo</th>
                    <th scope="col">Parser</th>
                    <th scope="col">Última sincronización</th>
                    <th scope="col" className="text-center min-w-[150px]">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {reglas.map((regla) => (
                    <tr key={regla.id}>
                      <td className="text-sm font-semibold text-cocoa">{regla.nombre}</td>
                      <td className="text-sm text-cocoa/60">{ETIQUETA_TIPO[regla.tipo] ?? regla.tipo}</td>
                      <td>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            regla.activa ? 'bg-sage/10 text-sage' : 'text-cocoa/40'
                          }`}
                        >
                          {regla.activa ? 'Activa' : 'Inactiva'}
                        </span>
                      </td>
                      <td className="text-xs text-cocoa/60 font-mono">{regla.remitente ?? '—'}</td>
                      <td className="text-xs text-cocoa/60 font-mono">{regla.asunto ?? '—'}</td>
                      <td className="text-sm text-cocoa/60">{ETIQUETA_MODO[regla.modo] ?? regla.modo}</td>
                      <td className="text-xs text-cocoa/60 font-mono">{regla.parser}</td>
                      <td className="text-xs text-cocoa/50">{fechaHora(regla.ultima_sincronizacion)}</td>
                      <td>
                        {soloLectura ? (
                          <span className="block text-center text-xs text-cocoa/30">—</span>
                        ) : (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => abrirEdicion(regla)}
                              className="btn btn-ghost p-2 text-cocoa/40 hover:text-cocoa"
                              title="Editar regla"
                            >
                              <Icon name="edit" size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => alternarActiva(regla)}
                              className={`btn btn-ghost text-xs ${
                                regla.activa ? 'text-cocoa/60 hover:text-rise' : 'text-sage'
                              }`}
                            >
                              <Icon name="power" size={13} />
                              {regla.activa ? 'Desactivar' : 'Activar'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="glass p-[26px]">
          <div className="flex items-center gap-3 mb-5">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent)' }}
            >
              <Icon name="building" size={14} className="text-cream" />
            </div>
            <span className="eyebrow">Líneas de suministro</span>
            <span className="text-xs text-cocoa/40">
              Nombre, color y carpeta de Drive de cada línea
            </span>
          </div>

          {errorLineas ? (
            <div
              role="alert"
              className="flex items-center gap-2 py-3 text-sm"
              style={{ color: '#a3402a' }}
            >
              <Icon name="alertTriangle" size={14} />
              No se pudieron cargar las líneas de suministro.
              <button type="button" onClick={cargar} className="btn btn-ghost ml-auto">
                Reintentar
              </button>
            </div>
          ) : lineas.length === 0 ? (
            <p className="text-sm text-cocoa/40 py-6">No hay líneas de suministro definidas.</p>
          ) : (
            <div className="overflow-x-auto -mx-2">
              <table className="table-glass">
                <caption className="sr-only">Líneas de suministro</caption>
                <thead>
                  <tr>
                    <th scope="col">Tipo</th>
                    <th scope="col">Nombre</th>
                    <th scope="col">Referencia</th>
                    <th scope="col">Carpeta de Drive</th>
                    <th scope="col">Color</th>
                    <th scope="col" className="text-center min-w-[80px]">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lineas.map((linea) => (
                    <tr key={linea.id}>
                      <td className="text-sm text-cocoa/60">{ETIQUETA_TIPO[linea.tipo] ?? linea.tipo}</td>
                      <td className="text-sm font-semibold text-cocoa">{linea.nombre}</td>
                      <td className="text-xs text-cocoa/60 font-mono">{linea.referencia || '—'}</td>
                      <td className="text-xs text-cocoa/60 font-mono">{linea.carpeta_drive}</td>
                      <td>
                        {linea.color ? (
                          <span className="inline-flex items-center gap-2 text-xs font-mono text-cocoa/60">
                            <span
                              className="inline-block w-3 h-3 rounded-full border border-cocoa/10"
                              style={{ background: linea.color }}
                              aria-hidden
                            />
                            {linea.color}
                          </span>
                        ) : (
                          <span className="text-xs text-cocoa/40">—</span>
                        )}
                      </td>
                      <td>
                        {soloLectura ? (
                          <span className="block text-center text-xs text-cocoa/30">—</span>
                        ) : (
                          <div className="flex items-center justify-center">
                            <button
                              type="button"
                              onClick={() => abrirLinea(linea)}
                              className="btn btn-ghost p-2 text-cocoa/40 hover:text-cocoa"
                              title={`Editar ${linea.nombre}`}
                            >
                              <Icon name="edit" size={15} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {formulario && (
        <div className="modal-backdrop" onClick={() => setFormulario(null)}>
          <div
            className="modal-panel w-[620px] max-w-[92vw] p-6"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={formulario.id === null ? 'Nueva regla' : 'Editar regla'}
          >
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <div
                  className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: 'var(--accent-2)' }}
                >
                  <Icon name="mail" size={14} className="text-cream" />
                </div>
                <span className="eyebrow">
                  {formulario.id === null ? 'Nueva regla' : 'Editar regla'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFormulario(null)}
                className="btn btn-ghost p-2 text-cocoa/40 hover:text-cocoa"
                title="Cerrar"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            {errorFormulario && (
              <div
                role="alert"
                className="mb-4 px-4 py-3 rounded-xl text-sm flex items-center gap-2"
                style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
              >
                <Icon name="alertTriangle" size={14} />
                {errorFormulario}
              </div>
            )}

            <form onSubmit={guardarRegla} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Campo id="regla-nombre" etiqueta="Nombre">
                  <input
                    id="regla-nombre"
                    type="text"
                    value={formulario.nombre}
                    onChange={(e) => setFormulario({ ...formulario, nombre: e.target.value })}
                    className="input-card"
                    maxLength={80}
                    placeholder="Internet Excom"
                  />
                </Campo>
                <Campo id="regla-proveedor" etiqueta="Proveedor">
                  <input
                    id="regla-proveedor"
                    type="text"
                    value={formulario.proveedor}
                    onChange={(e) => setFormulario({ ...formulario, proveedor: e.target.value })}
                    className="input-card"
                    maxLength={40}
                    placeholder="excom"
                  />
                </Campo>
                <Campo id="regla-tipo" etiqueta="Tipo">
                  <select
                    id="regla-tipo"
                    value={formulario.tipo}
                    onChange={(e) =>
                      setFormulario({ ...formulario, tipo: e.target.value as Tipo })
                    }
                    className="input-card"
                  >
                    {TIPOS.map((tipo) => (
                      <option key={tipo} value={tipo}>
                        {ETIQUETA_TIPO[tipo]}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo id="regla-modo" etiqueta="Modo">
                  <select
                    id="regla-modo"
                    value={formulario.modo}
                    onChange={(e) =>
                      setFormulario({ ...formulario, modo: e.target.value as Modo })
                    }
                    className="input-card"
                  >
                    {MODOS.map((modo) => (
                      <option key={modo} value={modo}>
                        {ETIQUETA_MODO[modo]}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo id="regla-remitente" etiqueta="Remitente (regex)">
                  <input
                    id="regla-remitente"
                    type="text"
                    value={formulario.remitente}
                    onChange={(e) => setFormulario({ ...formulario, remitente: e.target.value })}
                    className="input-card font-mono text-xs"
                    placeholder="excom"
                  />
                </Campo>
                <Campo id="regla-asunto" etiqueta="Asunto (regex)">
                  <input
                    id="regla-asunto"
                    type="text"
                    value={formulario.asunto}
                    onChange={(e) => setFormulario({ ...formulario, asunto: e.target.value })}
                    className="input-card font-mono text-xs"
                    placeholder="factura"
                  />
                </Campo>
                <Campo id="regla-carpeta" etiqueta="Carpeta IMAP">
                  <input
                    id="regla-carpeta"
                    type="text"
                    value={formulario.carpeta_imap}
                    onChange={(e) => setFormulario({ ...formulario, carpeta_imap: e.target.value })}
                    className="input-card font-mono text-xs"
                    placeholder="Vacío = carpeta por defecto"
                  />
                </Campo>
                <Campo id="regla-parser" etiqueta="Parser">
                  <input
                    id="regla-parser"
                    type="text"
                    value={formulario.parser}
                    onChange={(e) => setFormulario({ ...formulario, parser: e.target.value })}
                    className="input-card font-mono text-xs"
                    maxLength={40}
                    placeholder="excom-internet"
                  />
                </Campo>
                {formulario.modo === 'adjunto' ? (
                  <Campo id="regla-adjunto" etiqueta="Patrón de adjunto (regex)">
                    <input
                      id="regla-adjunto"
                      type="text"
                      value={formulario.adjunto_patron}
                      onChange={(e) =>
                        setFormulario({ ...formulario, adjunto_patron: e.target.value })
                      }
                      className="input-card font-mono text-xs"
                      placeholder="\.pdf$"
                    />
                  </Campo>
                ) : (
                  <Campo id="regla-selector" etiqueta="Selector de enlace">
                    <input
                      id="regla-selector"
                      type="text"
                      value={formulario.enlace_selector}
                      onChange={(e) =>
                        setFormulario({ ...formulario, enlace_selector: e.target.value })
                      }
                      className="input-card font-mono text-xs"
                      placeholder="a.enlace-factura"
                    />
                  </Campo>
                )}
                <Campo id="regla-prioridad" etiqueta="Prioridad">
                  <input
                    id="regla-prioridad"
                    type="number"
                    min={0}
                    max={32767}
                    value={formulario.prioridad}
                    onChange={(e) => setFormulario({ ...formulario, prioridad: e.target.value })}
                    className="input-card"
                  />
                </Campo>
              </div>

              <label className="flex items-center gap-2 text-sm text-cocoa/70">
                <input
                  type="checkbox"
                  checked={formulario.activa}
                  onChange={(e) => setFormulario({ ...formulario, activa: e.target.checked })}
                />
                Regla activa
              </label>

              <div className="flex justify-end gap-3 mt-2">
                <button type="button" onClick={() => setFormulario(null)} className="btn btn-ghost">
                  Cancelar
                </button>
                <button type="submit" disabled={guardando} className="btn btn-primary">
                  <Icon name="check" size={14} />
                  {guardando ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {lineaEditada && (
        <div className="modal-backdrop" onClick={() => setLineaEditada(null)}>
          <div
            className="modal-panel w-[420px] max-w-[90vw] p-6"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Editar línea de suministro"
          >
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <div
                  className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: 'var(--accent)' }}
                >
                  <Icon name="edit" size={14} className="text-cream" />
                </div>
                <span className="eyebrow">Editar línea</span>
              </div>
              <button
                type="button"
                onClick={() => setLineaEditada(null)}
                className="btn btn-ghost p-2 text-cocoa/40 hover:text-cocoa"
                title="Cerrar"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            {errorLinea && (
              <div
                role="alert"
                className="mb-4 px-4 py-3 rounded-xl text-sm flex items-center gap-2"
                style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
              >
                <Icon name="alertTriangle" size={14} />
                {errorLinea}
              </div>
            )}

            <form onSubmit={guardarLinea} className="flex flex-col gap-4">
              <Campo id="linea-nombre" etiqueta="Nombre">
                <input
                  id="linea-nombre"
                  type="text"
                  value={lineaEditada.nombre}
                  onChange={(e) => setLineaEditada({ ...lineaEditada, nombre: e.target.value })}
                  className="input-card"
                  maxLength={80}
                />
              </Campo>
              <Campo id="linea-carpeta" etiqueta="Carpeta de Drive">
                <input
                  id="linea-carpeta"
                  type="text"
                  value={lineaEditada.carpeta_drive}
                  onChange={(e) =>
                    setLineaEditada({ ...lineaEditada, carpeta_drive: e.target.value })
                  }
                  className="input-card font-mono text-xs"
                  placeholder="Internet"
                />
              </Campo>
              <Campo id="linea-color" etiqueta="Color (#RRGGBB)">
                <div className="flex items-center gap-2">
                  <input
                    id="linea-color"
                    type="text"
                    value={lineaEditada.color}
                    onChange={(e) => setLineaEditada({ ...lineaEditada, color: e.target.value })}
                    className="input-card font-mono text-xs"
                    placeholder="#4A5F7A"
                  />
                  {COLOR_RE.test(lineaEditada.color) && (
                    <span
                      className="inline-block w-8 h-8 rounded-lg border border-cocoa/10 shrink-0"
                      style={{ background: lineaEditada.color }}
                      aria-hidden
                    />
                  )}
                </div>
              </Campo>

              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setLineaEditada(null)}
                  className="btn btn-ghost"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={guardandoLinea} className="btn btn-primary">
                  <Icon name="check" size={14} />
                  {guardandoLinea ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
