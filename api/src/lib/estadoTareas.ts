import type { EstadoTarea } from './scheduler';
import type { ResumenEjecucion } from './tareasEjecuciones';

/**
 * Fusiona la última ejecución persistida por tarea con el estado en memoria.
 * Solo pisa la memoria cuando la ejecución persistida es más reciente.
 * `enCurso` siempre se conserva de memoria.
 */
export function fusionarUltimasEjecuciones(
  tareas: EstadoTarea[],
  persistidas: ResumenEjecucion[],
): void {
  const porTarea = new Map(persistidas.map((p) => [p.tarea, p]));
  for (const t of tareas) {
    const p = porTarea.get(t.nombre);
    if (!p) continue;
    const intentoMemoria = t.ultimoIntento ? new Date(t.ultimoIntento).getTime() : -Infinity;
    if (new Date(p.inicio).getTime() > intentoMemoria) {
      t.ultimaEjecucion = p.fin;
      t.ultimoIntento = p.fin;
      t.duracionMs = p.duracionMs;
      t.ultimoOutcome = p.outcome;
      t.ultimoError = p.error?.mensaje ?? null;
    }
  }
}
