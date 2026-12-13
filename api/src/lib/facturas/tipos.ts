export type TipoSuministro = 'electricidad' | 'internet' | 'agua';
export type ModoExtraccion = 'adjunto' | 'enlace';

export interface ReglaCorreo {
  id: number;
  nombre: string;
  activa: boolean;
  tipo: TipoSuministro;
  proveedor: string;
  remitente: string | null;
  asunto: string | null;
  carpetaImap: string | null;
  modo: ModoExtraccion;
  adjuntoPatron: string | null;
  enlaceSelector: string | null;
  parser: string;
  prioridad: number;
  ultimaSincronizacion: Date | null;
}

export interface LineaSuministro {
  id: number;
  tipo: TipoSuministro;
  referencia: string;
  nombre: string;
  carpetaDrive: string;
  color: string | null;
  activa: boolean;
}

export interface CorreoResumen {
  messageId: string;
  uid: number;
  uidValidity: bigint;
  remitente: string;
  asunto: string;
  fecha: Date;
  carpeta: string;
}

export interface PDFExtraido {
  nombre: string;
  contenido: Buffer;
}

export interface AdjuntoCorreo {
  nombre: string;
  tipo: string;
  contenido: Buffer;
}

export interface MensajeCrudo {
  text: string | null;
  html: string | null;
  attachments: AdjuntoCorreo[];
}

export interface DatosFactura {
  numeroFactura: string | null;
  referencia: string | null;
  periodoInicio: string | null;
  periodoFin: string | null;
  fechaEmision: string | null;
  importe: number | null;
  consumo: number | null;
  unidadConsumo: 'kWh' | 'm3' | null;
  datos: Record<string, unknown>;
  confianza: 'alta' | 'media' | 'baja';
}

export interface ContextoFactura {
  regla: ReglaCorreo;
  linea: LineaSuministro | null;
  email: CorreoResumen;
  nombreArchivo: string;
}

export interface ParserFactura {
  nombre: string;
  parse(pdf: Buffer, ctx: ContextoFactura): Promise<DatosFactura>;
}
