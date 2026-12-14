/** Nombres de parser válidos, sin cargar las implementaciones (ni pdf-parse). */
export const PARSER_NAMES = [
  'excom-internet',
  'iberdrola-electricidad',
  'canal-agua',
] as const;
export type ParserNombre = (typeof PARSER_NAMES)[number];
