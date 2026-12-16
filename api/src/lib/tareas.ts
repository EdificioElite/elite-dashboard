import { Planificador } from './scheduler';
import { sincronizarConsumoElectrico } from './datadis';
import { ejecutarFacturasEnHijo } from './facturasChild';
import { procesarFacturacionAerotermia } from './facturacion/servicio';

export interface TareasDeps {
  schedulerEnabled: boolean;
  datadisUser?: string;
  datadisPassword?: string;
  imapUser: string;
  imapPass: string;
  /** La tarea de correo se activa por defecto; `FACTURAS_EMAIL_ENABLED=false` la pausa. */
  facturasEmailEnabled?: boolean;
  handlerDatadis?: () => Promise<void>;
  handlerFacturas?: () => Promise<void>;
  handlerFacturacion?: () => Promise<void>;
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
      // La ingesta corre en un proceso hijo (`facturasSync.js`): así el parser
      // de PDF (pdf-parse) nunca se carga en la API y un fallo nativo del
      // parser no puede tumbar Express.
      handler: deps.handlerFacturas ?? ejecutarFacturasEnHijo,
    });
  }

  // La tarea de facturación no depende de credenciales de Datadis ni IMAP:
  // si falta configuración/Drive, el propio handler falla y queda visible en
  // `/admin/estado` sin tumbar la API.
  planificador.registrarTarea({
    nombre: 'facturacion-aerotermia',
    expresion: '0 8 * * *',
    handler:
      deps.handlerFacturacion ??
      (async () => {
        await procesarFacturacionAerotermia();
      }),
  });
}
