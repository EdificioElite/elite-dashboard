import { Planificador } from './scheduler';
import { sincronizarConsumoElectrico } from './datadis';

export interface TareasDeps {
  schedulerEnabled: boolean;
  datadisUser: string;
  datadisPassword: string;
  handlerDatadis?: () => Promise<void>;
}

export function registrarTareas(planificador: Planificador, deps: TareasDeps): void {
  if (!deps.schedulerEnabled || !deps.datadisUser || !deps.datadisPassword) return;

  planificador.registrarTarea({
    nombre: 'datadis-consumo',
    expresion: '0 6 * * *',
    handler: deps.handlerDatadis ?? (async () => { await sincronizarConsumoElectrico(); }),
  });
}
