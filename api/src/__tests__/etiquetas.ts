/**
 * Lee las etiquetas de un valor de métrica como un mapa plano.
 *
 * `@prometheus-io/client` tipa `labels` con un condicional que se distribuye
 * sobre las etiquetas y, con contadores de varias etiquetas, produce una unión
 * de `Partial<Record<...>>`. Para inspeccionar valores en los tests nos vale
 * con un `Record` plano.
 */
export function etiquetasDe(valor: { labels: unknown }): Record<string, string | number> {
  return valor.labels as Record<string, string | number>;
}
