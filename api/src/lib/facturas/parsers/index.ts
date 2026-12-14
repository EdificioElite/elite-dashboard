import type { ParserFactura } from '../tipos';
import { canalAgua } from './canal';
import { excomInternet } from './excom';
import { iberdrolaElectricidad } from './iberdrola';

// `Map` en vez de un objeto literal: así `getParser('constructor')`,
// `getParser('__proto__')` o `getParser('toString')` no devuelven propiedades
// heredadas del prototipo, solo parsers registrados de verdad.
const PARSERS = new Map<string, ParserFactura>([
  [excomInternet.nombre, excomInternet],
  [iberdrolaElectricidad.nombre, iberdrolaElectricidad],
  [canalAgua.nombre, canalAgua],
]);

/** Devuelve el parser registrado con ese nombre o `null` si no existe. */
export function getParser(nombre: string): ParserFactura | null {
  return PARSERS.get(nombre) ?? null;
}
