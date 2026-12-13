import type { ParserFactura } from '../tipos';
import { excomInternet } from './excom';

const PARSERS: Record<string, ParserFactura> = {
  [excomInternet.nombre]: excomInternet,
};

/** Devuelve el parser registrado con ese nombre o `null` si no existe. */
export function getParser(nombre: string): ParserFactura | null {
  return PARSERS[nombre] ?? null;
}
