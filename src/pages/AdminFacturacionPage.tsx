import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import Icon from '../components/Icon';
import { canManage } from '../lib/roles';
import { useAuthStore } from '../store/auth';

type EstadoFacturacion = 'pendiente' | 'calculado' | 'emitido' | 'error';
type EstadoEmail =
  | 'no_aplica'
  | 'omitido'
  | 'pendiente'
  | 'enviado'
  | 'error';

interface LineaFacturacion {
  id: number;
  tipo?: string;
  referencia?: string;
  nombre?: string;
}

interface ConfiguracionFacturacion {
  lineaSuministroId: number;
  porcentajeFijo: number;
  porcentajeVariable: number;
  kwhM3Acs: number;
  importeM3Acs: number;
  desplazamientoDiasPeriodo: number;
  maxDesfaseLecturaMinutos: number;
  maxIntentosEmail: number;
  envioEmailActivo: boolean;
  linea?: LineaFacturacion | null;
}

interface PeriodoFacturacion {
  facturaSuministroId: string;
  numeroFactura: string;
  periodoInicio: string;
  periodoFin: string;
  importe: number;
  estado: EstadoFacturacion;
  periodoId: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  importeFacturaElectrica: number | null;
  importeTotalFijo: number | null;
  importeTotalVariable: number | null;
  kwhTotalCalor: number | null;
  kwhTotalFrio: number | null;
  kwhTotalAcs: number | null;
  kwhTotalViviendas: number | null;
  m3TotalAcs: number | null;
  importeKwh: number | null;
  numeroRecibos: number;
  incidenciaCodigo: string | null;
  incidenciaDetalle: string | null;
  errorUltimo: string | null;
  adminEmailEstado: EstadoEmail;
  adminEmailIntentos: number;
  adminEmailError: string | null;
  recibosEmailError: number;
  recibosEmailPendiente: number;
  reemisionPendiente: boolean;
  reemisionError: string | null;
  reemisiones: number;
  driveFolderId: string | null;
  driveExcelFileId: string | null;
  enviado_por_n8n: boolean;
}

interface FormularioConfiguracion {
  lineaSuministroId: string;
  porcentajeFijo: string;
  porcentajeVariable: string;
  kwhM3Acs: string;
  importeM3Acs: string;
  desplazamientoDiasPeriodo: string;
  maxDesfaseLecturaMinutos: string;
  maxIntentosEmail: string;
  envioEmailActivo: boolean;
}

const ETIQUETA_ESTADO: Record<EstadoFacturacion, string> = {
  pendiente: 'Pendiente',
  calculado: 'Calculado',
  emitido: 'Emitido',
  error: 'Error',
};

const ETIQUETA_EMAIL: Record<EstadoEmail, string> = {
  no_aplica: 'No aplica',
  omitido: 'Omitido',
  pendiente: 'Pendiente',
  enviado: 'Enviado',
  error: 'Error de correo',
};

const TOLERANCIA_SUMA = 0.0001;

function aFormulario(config: ConfiguracionFacturacion): FormularioConfiguracion {
  return {
    lineaSuministroId: String(config.lineaSuministroId),
    porcentajeFijo: String(config.porcentajeFijo),
    porcentajeVariable: String(config.porcentajeVariable),
    kwhM3Acs: String(config.kwhM3Acs),
    importeM3Acs: String(config.importeM3Acs),
    desplazamientoDiasPeriodo: String(config.desplazamientoDiasPeriodo),
    maxDesfaseLecturaMinutos: String(config.maxDesfaseLecturaMinutos),
    maxIntentosEmail: String(config.maxIntentosEmail),
    envioEmailActivo: config.envioEmailActivo,
  };
}

function numero(valor: string): number {
  return Number(valor.trim());
}

/** Valida en cliente las mismas reglas que la API. */
function validar(form: FormularioConfiguracion): string | null {
  const linea = numero(form.lineaSuministroId);
  if (!Number.isInteger(linea) || linea <= 0) {
    return 'La línea de suministro debe ser un entero positivo.';
  }

  const fijo = numero(form.porcentajeFijo);
  if (!Number.isFinite(fijo) || fijo < 0 || fijo > 1) {
    return 'porcentaje fijo debe estar entre 0 y 1.';
  }

  const variable = numero(form.porcentajeVariable);
  if (!Number.isFinite(variable) || variable < 0 || variable > 1) {
    return 'porcentaje variable debe estar entre 0 y 1.';
  }

  if (Math.abs(fijo + variable - 1) > TOLERANCIA_SUMA) {
    return 'porcentaje fijo y porcentaje variable deben sumar 1.';
  }

  const kwh = numero(form.kwhM3Acs);
  if (!Number.isFinite(kwh) || kwh <= 0) {
    return 'kWh por m³ ACS debe ser mayor que 0.';
  }

  const importe = numero(form.importeM3Acs);
  if (!Number.isFinite(importe) || importe < 0) {
    return 'importe por m³ ACS debe ser mayor o igual que 0.';
  }

  const desplazamiento = numero(form.desplazamientoDiasPeriodo);
  if (!Number.isInteger(desplazamiento) || desplazamiento < 0 || desplazamiento > 31) {
    return 'El desplazamiento de días debe ser un entero entre 0 y 31.';
  }

  const desfase = numero(form.maxDesfaseLecturaMinutos);
  if (!Number.isInteger(desfase) || desfase < 1 || desfase > 10080) {
    return 'El desfase máximo de lectura debe ser un entero entre 1 y 10080.';
  }

  const intentos = numero(form.maxIntentosEmail);
  if (!Number.isInteger(intentos) || intentos < 1 || intentos > 10) {
    return 'Los intentos máximos de correo deben ser un entero entre 1 y 10.';
  }

  return null;
}

function aPayload(form: FormularioConfiguracion) {
  return {
    lineaSuministroId: numero(form.lineaSuministroId),
    porcentajeFijo: numero(form.porcentajeFijo),
    porcentajeVariable: numero(form.porcentajeVariable),
    kwhM3Acs: numero(form.kwhM3Acs),
    importeM3Acs: numero(form.importeM3Acs),
    desplazamientoDiasPeriodo: numero(form.desplazamientoDiasPeriodo),
    maxDesfaseLecturaMinutos: numero(form.maxDesfaseLecturaMinutos),
    maxIntentosEmail: numero(form.maxIntentosEmail),
    envioEmailActivo: form.envioEmailActivo,
  };
}

function mensajeError(err: unknown, porDefecto: string): string {
  return err instanceof Error && err.message ? err.message : porDefecto;
}

/** El motivo `enviado por n8n` es informativo, no un error de envío. */
function esMotivoN8n(valor: string | null | undefined): boolean {
  return typeof valor === 'string' && valor.trim().toLowerCase() === 'enviado por n8n';
}

function fecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [anio, mes, dia] = iso.slice(0, 10).split('-');
  if (!anio || !mes || !dia) return iso;
  return `${dia}/${mes}/${anio}`;
}

function euros(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return '—';
  return valor.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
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

function ChipEstado({ estado }: { estado: EstadoFacturacion }) {
  const color =
    estado === 'emitido'
      ? 'var(--sage)'
      : estado === 'error'
        ? 'var(--accent-2)'
        : estado === 'calculado'
          ? 'var(--link)'
          : 'var(--soft)';
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream"
      style={{ background: color }}
    >
      {ETIQUETA_ESTADO[estado] ?? estado}
    </span>
  );
}

function ChipEmail({ estado }: { estado: EstadoEmail }) {
  const esError = estado === 'error';
  const color =
    estado === 'enviado'
      ? 'var(--sage)'
      : esError
        ? 'var(--accent-2)'
        : estado === 'pendiente'
          ? 'var(--accent)'
          : 'var(--soft)';
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream"
      style={{ background: color }}
    >
      {ETIQUETA_EMAIL[estado] ?? estado}
    </span>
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
        <span className="text-cocoa/60">Facturación</span>
      </div>
      <p className="eyebrow">Panel de administración</p>
      <h1
        className="font-display text-[40px] font-medium text-cocoa mt-1"
        style={{ letterSpacing: '-0.02em' }}
      >
        Facturación
      </h1>
      <p className="text-sm text-cocoa/60 mt-1.5 max-w-xl">
        Configuración del reparto de la factura eléctrica de Aerotermia y estado
        de generación de recibos por periodo.
      </p>
    </div>
  );
}

export default function AdminFacturacionPage() {
  const rol = useAuthStore((s) => s.user?.role);
  // La API reserva las escrituras a `admin`: sin rol (tests, primer render)
  // se mantienen los controles. Directiva solo consulta.
  const soloLectura = rol !== undefined && !canManage(rol);

  const [config, setConfig] = useState<ConfiguracionFacturacion | null>(null);
  const [formulario, setFormulario] = useState<FormularioConfiguracion | null>(null);
  const [errorConfig, setErrorConfig] = useState<string | null>(null);
  const [errorFormulario, setErrorFormulario] = useState('');
  const [avisoGuardado, setAvisoGuardado] = useState('');
  const [guardando, setGuardando] = useState(false);

  const [periodos, setPeriodos] = useState<PeriodoFacturacion[]>([]);
  const [errorPeriodos, setErrorPeriodos] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [avisoAccion, setAvisoAccion] = useState<string | null>(null);
  const [accionEnCurso, setAccionEnCurso] = useState<string | null>(null);

  const [reemisionPeriodo, setReemisionPeriodo] = useState<PeriodoFacturacion | null>(null);
  const [motivoReemision, setMotivoReemision] = useState('');
  const [reenviarReemision, setReenviarReemision] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    const [resConfig, resPeriodos] = await Promise.allSettled([
      apiFetch<ConfiguracionFacturacion>('/admin/facturacion/config'),
      apiFetch<PeriodoFacturacion[]>('/admin/facturacion/periodos'),
    ]);

    if (resConfig.status === 'fulfilled') {
      setConfig(resConfig.value);
      setFormulario(aFormulario(resConfig.value));
      setErrorConfig(null);
    } else {
      setConfig(null);
      setFormulario(null);
      setErrorConfig(
        mensajeError(resConfig.reason, 'No se pudo cargar la configuración.'),
      );
    }

    if (resPeriodos.status === 'fulfilled') {
      setPeriodos(Array.isArray(resPeriodos.value) ? resPeriodos.value : []);
      setErrorPeriodos(null);
    } else {
      setPeriodos([]);
      setErrorPeriodos(
        mensajeError(resPeriodos.reason, 'No se pudieron cargar los periodos.'),
      );
    }

    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (!reemisionPeriodo) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReemisionPeriodo(null);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [reemisionPeriodo]);

  const abrirReemision = (periodo: PeriodoFacturacion) => {
    setErrorAccion(null);
    setAvisoAccion(null);
    setMotivoReemision('');
    setReenviarReemision(false);
    setReemisionPeriodo(periodo);
  };

  const confirmarReemision = async (e: FormEvent) => {
    e.preventDefault();
    if (!reemisionPeriodo?.periodoId) return;

    const periodoId = reemisionPeriodo.periodoId;
    setErrorAccion(null);
    setAvisoAccion(null);
    setAccionEnCurso(periodoId);
    try {
      const respuesta = await apiFetch<{ status?: string; mensaje?: string }>(
        `/admin/facturacion/periodos/${periodoId}/reemitir`,
        {
          method: 'POST',
          body: JSON.stringify({
            motivo: motivoReemision.trim() || null,
            reenviar_email: reenviarReemision,
          }),
        },
      );
      setReemisionPeriodo(null);
      setAvisoAccion(
        respuesta?.mensaje ??
          'Reemisión solicitada. Si ya hay una ejecución en curso, se procesará en la próxima ejecución.',
      );
      await cargar();
    } catch (err) {
      setErrorAccion(
        mensajeError(err, 'No se pudo solicitar la reemisión del periodo.'),
      );
    } finally {
      setAccionEnCurso(null);
    }
  };

  const reintentarEnvios = async (periodo: PeriodoFacturacion) => {
    if (!periodo.periodoId) return;

    const periodoId = periodo.periodoId;
    setErrorAccion(null);
    setAvisoAccion(null);
    setAccionEnCurso(periodoId);
    try {
      const respuesta = await apiFetch<{ status?: string; mensaje?: string }>(
        `/admin/facturacion/periodos/${periodoId}/reintentar-envios`,
        { method: 'POST' },
      );
      setAvisoAccion(
        respuesta?.mensaje ??
          'Reintento de envíos encolado. Si ya hay una ejecución en curso, se procesará en la próxima ejecución.',
      );
      await cargar();
    } catch (err) {
      setErrorAccion(
        mensajeError(err, 'No se pudieron reintentar los envíos del periodo.'),
      );
    } finally {
      setAccionEnCurso(null);
    }
  };

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!formulario) return;

    const errorValidacion = validar(formulario);
    if (errorValidacion) {
      setErrorFormulario(errorValidacion);
      setAvisoGuardado('');
      return;
    }

    setErrorFormulario('');
    setAvisoGuardado('');
    setGuardando(true);
    try {
      const guardada = await apiFetch<ConfiguracionFacturacion>(
        '/admin/facturacion/config',
        { method: 'PUT', body: JSON.stringify(aPayload(formulario)) },
      );
      const nueva = guardada ?? { ...config, ...aPayload(formulario) };
      const conLinea: ConfiguracionFacturacion = {
        ...nueva,
        linea: (nueva as ConfiguracionFacturacion).linea ?? config?.linea ?? null,
      };
      setConfig(conLinea);
      setFormulario(aFormulario(conLinea));
      setAvisoGuardado('Configuración guardada.');
    } catch (err) {
      setErrorFormulario(
        mensajeError(err, 'No se pudo guardar la configuración.'),
      );
    } finally {
      setGuardando(false);
    }
  };

  const envioActivo = config?.envioEmailActivo === true;

  if (cargando) {
    return (
      <div className="page-in">
        <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
          <Cabecera />
          <p className="text-sm text-cocoa/40">Cargando facturación…</p>
        </main>
      </div>
    );
  }

  return (
    <div className="page-in">
      <main className="max-w-[1180px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
        <Cabecera />

        {soloLectura && (
          <p className="text-xs text-cocoa/50">
            Solo lectura: modificar la configuración está reservado a los
            administradores.
          </p>
        )}

        <section className="glass p-[26px]" aria-labelledby="facturacion-config-titulo">
          <div className="flex items-center gap-3 mb-5">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent)' }}
            >
              <Icon name="settings" size={14} className="text-cream" />
            </div>
            <h2 id="facturacion-config-titulo" className="eyebrow">
              Configuración de facturación
            </h2>
          </div>

          {errorConfig ? (
            <div
              role="alert"
              className="flex items-center gap-2 py-3 text-sm"
              style={{ color: '#a3402a' }}
            >
              <Icon name="alertTriangle" size={14} />
              <span>
                No se pudo cargar la configuración. {errorConfig}
              </span>
              <button type="button" onClick={cargar} className="btn btn-ghost ml-auto">
                Reintentar
              </button>
            </div>
          ) : !formulario ? (
            <p className="text-sm text-cocoa/40 py-6">
              No hay configuración de facturación.
            </p>
          ) : (
            <form onSubmit={guardar} noValidate className="flex flex-col gap-5">
              {errorFormulario && (
                <div
                  role="alert"
                  className="px-4 py-3 rounded-xl text-sm flex items-center gap-2"
                  style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
                >
                  <Icon name="alertTriangle" size={14} />
                  {errorFormulario}
                </div>
              )}
              {avisoGuardado && (
                <div
                  role="status"
                  className="px-4 py-3 rounded-xl text-sm flex items-center gap-2"
                  style={{ background: 'rgba(90,120,90,.10)', color: 'var(--sage)' }}
                >
                  <Icon name="check" size={14} />
                  {avisoGuardado}
                </div>
              )}

              {config?.linea && (
                <p className="text-xs text-cocoa/50">
                  Línea actual: {config.linea.nombre ?? `#${config.linea.id}`}
                  {config.linea.referencia ? ` · ${config.linea.referencia}` : ''}
                  {config.linea.tipo ? ` · ${config.linea.tipo}` : ''}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <Campo id="fact-linea" etiqueta="Línea de suministro (ID)">
                  <input
                    id="fact-linea"
                    type="number"
                    min={1}
                    step={1}
                    value={formulario.lineaSuministroId}
                    onChange={(e) =>
                      setFormulario({ ...formulario, lineaSuministroId: e.target.value })
                    }
                    className="input-card"
                    disabled={soloLectura}
                  />
                </Campo>
                <Campo id="fact-fijo" etiqueta="Porcentaje fijo (0–1)">
                  <input
                    id="fact-fijo"
                    type="number"
                    min={0}
                    max={1}
                    step="0.0001"
                    value={formulario.porcentajeFijo}
                    onChange={(e) =>
                      setFormulario({ ...formulario, porcentajeFijo: e.target.value })
                    }
                    className="input-card"
                    disabled={soloLectura}
                  />
                </Campo>
                <Campo id="fact-variable" etiqueta="Porcentaje variable (0–1)">
                  <input
                    id="fact-variable"
                    type="number"
                    min={0}
                    max={1}
                    step="0.0001"
                    value={formulario.porcentajeVariable}
                    onChange={(e) =>
                      setFormulario({ ...formulario, porcentajeVariable: e.target.value })
                    }
                    className="input-card"
                    disabled={soloLectura}
                  />
                </Campo>
                <Campo id="fact-kwh" etiqueta="kWh por m³ ACS">
                  <input
                    id="fact-kwh"
                    type="number"
                    min={0}
                    step="any"
                    value={formulario.kwhM3Acs}
                    onChange={(e) =>
                      setFormulario({ ...formulario, kwhM3Acs: e.target.value })
                    }
                    className="input-card"
                    disabled={soloLectura}
                  />
                </Campo>
                <Campo id="fact-importe" etiqueta="Importe por m³ ACS (€)">
                  <input
                    id="fact-importe"
                    type="number"
                    min={0}
                    step="any"
                    value={formulario.importeM3Acs}
                    onChange={(e) =>
                      setFormulario({ ...formulario, importeM3Acs: e.target.value })
                    }
                    className="input-card"
                    disabled={soloLectura}
                  />
                </Campo>
                <Campo id="fact-desplazamiento" etiqueta="Desplazamiento de días del periodo">
                  <input
                    id="fact-desplazamiento"
                    type="number"
                    min={0}
                    max={31}
                    step={1}
                    value={formulario.desplazamientoDiasPeriodo}
                    onChange={(e) =>
                      setFormulario({
                        ...formulario,
                        desplazamientoDiasPeriodo: e.target.value,
                      })
                    }
                    className="input-card"
                    disabled={soloLectura}
                  />
                </Campo>
                <Campo id="fact-desfase" etiqueta="Desfase máximo de lectura (minutos)">
                  <input
                    id="fact-desfase"
                    type="number"
                    min={1}
                    max={10080}
                    step={1}
                    value={formulario.maxDesfaseLecturaMinutos}
                    onChange={(e) =>
                      setFormulario({
                        ...formulario,
                        maxDesfaseLecturaMinutos: e.target.value,
                      })
                    }
                    className="input-card"
                    disabled={soloLectura}
                  />
                </Campo>
                <Campo id="fact-intentos" etiqueta="Intentos máximos de correo">
                  <input
                    id="fact-intentos"
                    type="number"
                    min={1}
                    max={10}
                    step={1}
                    value={formulario.maxIntentosEmail}
                    onChange={(e) =>
                      setFormulario({ ...formulario, maxIntentosEmail: e.target.value })
                    }
                    className="input-card"
                    disabled={soloLectura}
                  />
                </Campo>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-3 text-sm text-cocoa/70">
                  <label
                    htmlFor="fact-envio-email"
                    className="text-xs font-semibold uppercase tracking-wider text-cocoa/40"
                  >
                    Envío de correos
                  </label>
                  <input
                    id="fact-envio-email"
                    type="checkbox"
                    checked={formulario.envioEmailActivo}
                    onChange={(e) =>
                      setFormulario({
                        ...formulario,
                        envioEmailActivo: e.target.checked,
                      })
                    }
                    disabled={soloLectura}
                    className="w-4 h-4 rounded accent-[var(--accent)]"
                  />
                  <span
                    className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold text-cream"
                    style={{ background: envioActivo ? 'var(--sage)' : 'var(--soft)' }}
                  >
                    {envioActivo ? 'Activado' : 'Desactivado'}
                  </span>
                </div>
                <p className="text-xs text-cocoa/60" role="note">
                  {envioActivo
                    ? 'Envío de correos activado: los recibos y el resumen de administración se enviarán por correo.'
                    : 'Envío de correos desactivado: no se enviarán correos automáticamente.'}
                </p>
              </div>

              {!soloLectura && (
                <div className="flex justify-end">
                  <button type="submit" disabled={guardando} className="btn btn-primary">
                    <Icon name="check" size={14} />
                    {guardando ? 'Guardando…' : 'Guardar configuración'}
                  </button>
                </div>
              )}
            </form>
          )}
        </section>

        <section className="glass p-[26px]" aria-labelledby="facturacion-periodos-titulo">
          <div className="flex items-center gap-3 mb-5">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-2)' }}
            >
              <Icon name="barChart" size={14} className="text-cream" />
            </div>
            <h2 id="facturacion-periodos-titulo" className="eyebrow">
              Estado de generación
            </h2>
            {!errorPeriodos && (
              <span className="text-xs text-cocoa/40">
                {periodos.length} {periodos.length === 1 ? 'periodo' : 'periodos'}
              </span>
            )}
          </div>

          {errorAccion && !reemisionPeriodo && (
            <div
              role="alert"
              className="mb-4 px-4 py-3 rounded-xl text-sm flex items-center gap-2"
              style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
            >
              <Icon name="alertTriangle" size={14} />
              {errorAccion}
            </div>
          )}
          {avisoAccion && (
            <div
              role="status"
              className="mb-4 px-4 py-3 rounded-xl text-sm flex items-center gap-2"
              style={{ background: 'rgba(90,120,90,.10)', color: 'var(--sage)' }}
            >
              <Icon name="check" size={14} />
              {avisoAccion}
            </div>
          )}

          {errorPeriodos ? (
            <div
              role="alert"
              className="flex items-center gap-2 py-3 text-sm"
              style={{ color: '#a3402a' }}
            >
              <Icon name="alertTriangle" size={14} />
              <span>No se pudieron cargar los periodos. {errorPeriodos}</span>
              <button type="button" onClick={cargar} className="btn btn-ghost ml-auto">
                Reintentar
              </button>
            </div>
          ) : periodos.length === 0 ? (
            <p className="text-sm text-cocoa/40 py-6">
              No hay periodos de facturación todavía.
            </p>
          ) : (
            <div className="overflow-x-auto -mx-2">
              <table className="table-glass">
                <caption className="sr-only">
                  Periodos de facturación de Aerotermia y su estado
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Factura</th>
                    <th scope="col">Periodo</th>
                    <th scope="col">Importe</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Recibos</th>
                    <th scope="col">Incidencia / Error</th>
                    <th scope="col">Correo</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {periodos.map((periodo) => {
                    const adminErrorEsN8n = esMotivoN8n(periodo.adminEmailError);
                    const adminErrorVisible =
                      periodo.adminEmailError && !adminErrorEsN8n
                        ? periodo.adminEmailError
                        : null;
                    const correoConError =
                      periodo.adminEmailEstado === 'error' ||
                      periodo.recibosEmailError > 0 ||
                      Boolean(adminErrorVisible);
                    const puedeReemitir =
                      !soloLectura &&
                      Boolean(periodo.periodoId) &&
                      (periodo.estado === 'emitido' || periodo.estado === 'error') &&
                      !periodo.reemisionPendiente;
                    const puedeReintentar =
                      !soloLectura &&
                      Boolean(periodo.periodoId) &&
                      (periodo.adminEmailEstado === 'error' ||
                        periodo.recibosEmailError > 0);
                    const ocupado = accionEnCurso === periodo.periodoId;
                    return (
                      <tr key={periodo.facturaSuministroId}>
                        <td className="text-sm font-semibold text-cocoa font-mono">
                          {periodo.numeroFactura}
                        </td>
                        <td className="text-xs text-cocoa/60 whitespace-nowrap">
                          {fecha(periodo.periodoInicio)} – {fecha(periodo.periodoFin)}
                        </td>
                        <td className="text-sm text-cocoa/70 whitespace-nowrap">
                          {euros(periodo.importe)}
                        </td>
                        <td>
                          <ChipEstado estado={periodo.estado} />
                        </td>
                        <td className="text-sm text-cocoa/60">{periodo.numeroRecibos}</td>
                        <td className="text-xs text-cocoa/60 max-w-[260px]">
                          {periodo.incidenciaCodigo && (
                            <span className="block">
                              Incidencia: {periodo.incidenciaCodigo}
                              {periodo.incidenciaDetalle
                                ? ` — ${periodo.incidenciaDetalle}`
                                : ''}
                            </span>
                          )}
                          {periodo.errorUltimo && (
                            <span className="block" style={{ color: '#a3402a' }}>
                              Error: {periodo.errorUltimo}
                            </span>
                          )}
                          {!periodo.incidenciaCodigo && !periodo.errorUltimo && (
                            <span className="text-cocoa/30">—</span>
                          )}
                        </td>
                        <td className="text-xs text-cocoa/60 max-w-[220px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ChipEmail estado={periodo.adminEmailEstado} />
                            {periodo.adminEmailIntentos > 0 && (
                              <span className="text-cocoa/40">
                                {periodo.adminEmailIntentos}{' '}
                                {periodo.adminEmailIntentos === 1 ? 'intento' : 'intentos'}
                              </span>
                            )}
                          </div>
                          {adminErrorEsN8n && (
                            <span
                              data-testid="admin-email-motivo-neutral"
                              className="block mt-1 text-cocoa/60"
                            >
                              {periodo.adminEmailError}
                            </span>
                          )}
                          {correoConError && (
                            <span className="block mt-1" style={{ color: '#a3402a' }}>
                              {adminErrorVisible ?? 'Error al enviar el correo'}
                            </span>
                          )}
                          {periodo.recibosEmailError > 0 && (
                            <span className="block mt-1" style={{ color: '#a3402a' }}>
                              {periodo.recibosEmailError}{' '}
                              {periodo.recibosEmailError === 1
                                ? 'recibo con error de correo'
                                : 'recibos con error de correo'}
                            </span>
                          )}
                          {periodo.recibosEmailPendiente > 0 && (
                            <span className="block mt-1 text-cocoa/50">
                              {periodo.recibosEmailPendiente}{' '}
                              {periodo.recibosEmailPendiente === 1
                                ? 'recibo pendiente de envío'
                                : 'recibos pendientes de envío'}
                            </span>
                          )}
                          {periodo.enviado_por_n8n && (
                            <span className="block mt-1 text-cocoa/60">
                              Enviado por n8n
                            </span>
                          )}
                        </td>
                        <td className="text-xs text-cocoa/60">
                          {periodo.reemisionPendiente && (
                            <span
                              className="block text-[11px] font-semibold"
                              style={{ color: 'var(--accent)' }}
                            >
                              Reemisión pendiente
                            </span>
                          )}
                          {periodo.reemisionError && (
                            <span className="block" style={{ color: '#a3402a' }}>
                              Error de reemisión: {periodo.reemisionError}
                            </span>
                          )}
                          {(puedeReemitir || puedeReintentar) && (
                            <div className="flex flex-wrap gap-2 mt-1.5">
                              {puedeReemitir && (
                                <button
                                  type="button"
                                  onClick={() => abrirReemision(periodo)}
                                  disabled={ocupado}
                                  aria-label={`Reemitir ${periodo.numeroFactura}`}
                                  className="btn btn-ghost text-xs"
                                >
                                  Reemitir
                                </button>
                              )}
                              {puedeReintentar && (
                                <button
                                  type="button"
                                  onClick={() => reintentarEnvios(periodo)}
                                  disabled={ocupado}
                                  aria-label={`Reintentar envíos fallidos ${periodo.numeroFactura}`}
                                  className="btn btn-ghost text-xs"
                                >
                                  Reintentar envíos fallidos
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {reemisionPeriodo && (
          <div
            className="modal-backdrop"
            onClick={() => setReemisionPeriodo(null)}
          >
            <div
              className="modal-panel w-[460px] max-w-[90vw] p-6"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="reemision-titulo"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 id="reemision-titulo" className="eyebrow">
                  Reemitir periodo
                </h2>
                <button
                  type="button"
                  onClick={() => setReemisionPeriodo(null)}
                  aria-label="Cerrar"
                  className="btn btn-ghost p-2 text-cocoa/40 hover:text-cocoa"
                >
                  <Icon name="x" size={16} />
                </button>
              </div>

              <p className="text-sm text-cocoa/70 mb-4">
                Se recalculará el periodo {reemisionPeriodo.numeroFactura} con la
                configuración vigente y se generarán recibos corregidos.
              </p>

              {errorAccion && (
                <div
                  role="alert"
                  className="mb-4 px-4 py-3 rounded-xl text-sm flex items-center gap-2"
                  style={{ background: 'rgba(163,64,42,.08)', color: '#a3402a' }}
                >
                  <Icon name="alertTriangle" size={14} />
                  {errorAccion}
                </div>
              )}

              <form onSubmit={confirmarReemision} className="flex flex-col gap-4">
                <div>
                  <label
                    htmlFor="reemision-motivo"
                    className="block text-xs font-semibold uppercase tracking-wider text-cocoa/40 mb-1.5"
                  >
                    Motivo (opcional)
                  </label>
                  <textarea
                    id="reemision-motivo"
                    value={motivoReemision}
                    onChange={(e) => setMotivoReemision(e.target.value)}
                    maxLength={500}
                    rows={3}
                    className="input-card w-full"
                  />
                </div>

                <label className="flex items-center gap-2 text-sm text-cocoa/70">
                  <input
                    type="checkbox"
                    checked={reenviarReemision}
                    onChange={(e) => setReenviarReemision(e.target.checked)}
                    className="w-4 h-4 rounded accent-[var(--accent)]"
                  />
                  Reenviar correos corregidos
                </label>

                {reenviarReemision && !envioActivo && (
                  <p
                    role="note"
                    className="px-4 py-3 rounded-xl text-sm"
                    style={{ background: 'rgba(180,130,50,.12)', color: 'var(--cocoa)' }}
                  >
                    Envío de correos desactivado: no se enviarán correos; los recibos quedarán como omitidos.
                  </p>
                )}

                {reenviarReemision && reemisionPeriodo.enviado_por_n8n && (
                  <p
                    role="note"
                    className="px-4 py-3 rounded-xl text-sm"
                    style={{ background: 'rgba(180,130,50,.12)', color: 'var(--cocoa)' }}
                  >
                    Este periodo lo envió n8n; se mandará un recibo corregido.
                  </p>
                )}

                <div className="flex justify-end gap-3 mt-1">
                  <button
                    type="button"
                    onClick={() => setReemisionPeriodo(null)}
                    disabled={Boolean(accionEnCurso)}
                    className="btn btn-ghost"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(accionEnCurso)}
                    className="btn btn-primary"
                  >
                    <Icon name="check" size={14} />
                    {accionEnCurso ? 'Enviando…' : 'Confirmar reemisión'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
