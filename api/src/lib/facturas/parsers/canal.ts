import type { DatosFactura, ParserFactura } from '../tipos';

/**
 * Esqueleto del parser de las facturas de agua del Canal de Isabel II.
 *
 * Todavía no hay una factura real con la que validar el formato, así que la
 * regla está inactiva y este parser no intenta extraer nada: devuelve la
 * confianza en `baja` y deja constancia en `datos` de que está pendiente.
 */
export const canalAgua: ParserFactura = {
  nombre: 'canal-agua',
  async parse(): Promise<DatosFactura> {
    return {
      numeroFactura: null,
      referencia: null,
      periodoInicio: null,
      periodoFin: null,
      fechaEmision: null,
      importe: null,
      consumo: null,
      unidadConsumo: null,
      datos: { pendiente: 'formato sin validar' },
      confianza: 'baja',
    };
  },
};
