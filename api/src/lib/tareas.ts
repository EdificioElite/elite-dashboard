import { Planificador } from './scheduler';
import { sincronizarConsumoElectrico } from './datadis';
import { ingestarFacturas } from './facturas/ingesta';

export interface TareasDeps {
  schedulerEnabled: boolean;
  datadisUser?: string;
  datadisPassword?: string;
  imapUser: string;
  imapPass: string;
  handlerDatadis?: () => Promise<void>;
  handlerFacturas?: () => Promise<void>;
}

/**
 * Registra las tareas programadas. Cada tarea tiene su propia guarda de
 * credenciales: sin Datadis se registra la de facturas y viceversa.
 */
export function registrarTareas(planificador: Planificador, deps: TareasDeps): void {
  if (!deps.schedulerEnabled) return;

  if (deps.datadisUser && deps.datadisPassword) {
    planificador.registrarTarea({
      nombre: 'datadis-consumo',
      expresion: '0 6 * * *',
      handler: deps.handlerDatadis ?? (async () => { await sincronizarConsumoElectrico(); }),
    });
  }

  if (deps.imapUser && deps.imapPass) {
    planificador.registrarTarea({
      nombre: 'facturas-email',
      expresion: '5 * * * *',
      handler: deps.handlerFacturas ?? (async () => { await ingestarFacturas(); }),
    });
  }
}
