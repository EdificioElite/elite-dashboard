import { Planificador } from './scheduler';
import { sincronizarConsumoElectrico } from './datadis';

export interface TareasDeps {
  schedulerEnabled: boolean;
  datadisUser?: string;
  datadisPassword?: string;
  imapUser: string;
  imapPass: string;
  /** La tarea de correo queda apagada salvo activación explícita. */
  facturasEmailEnabled?: boolean;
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

  if (deps.facturasEmailEnabled === true && deps.imapUser && deps.imapPass) {
    planificador.registrarTarea({
      nombre: 'facturas-email',
      expresion: '5 * * * *',
      // Import dinámico: `ingesta.ts` arrastra googleapis, imapflow y
      // pdf-parse. Cargarlos al arrancar penaliza los despliegues sin IMAP
      // (o con el planificador apagado), que no ejecutan esta tarea nunca.
      handler: deps.handlerFacturas ?? (async () => {
        const { ingestarFacturas } = await import('./facturas/ingesta');
        await ingestarFacturas();
      }),
    });
  }
}
