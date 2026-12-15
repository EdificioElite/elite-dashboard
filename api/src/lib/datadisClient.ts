import { logger } from './logger';

export interface PoliticaReintentos {
  intentos: number;
  backoffsMs: number[];
}

const SIN_REINTENTOS: PoliticaReintentos = { intentos: 1, backoffsMs: [] };
const REINTENTOS_LOGIN: PoliticaReintentos = { intentos: 3, backoffsMs: [5000, 15000] };

export interface ConsumoDatadis {
  cups: string;
  date: string;
  time: string;
  consumptionKWh: number;
  obtainMethod: string;
  surplusEnergyKWh: number;
  generationEnergyKWh: number;
  selfConsumptionEnergyKWh: number;
}

export interface SupplyDatadis {
  cups: string;
  distributorCode: string;
}

export interface ClienteDatadisDeps {
  baseUrl: string;
  user: string;
  password: string;
  timeoutMs: number;
  distributorCode?: string;
  pointType?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120 Safari/537.36';

async function pedir(
  url: string,
  init: RequestInit,
  deps: ClienteDatadisDeps,
  politica: PoliticaReintentos = SIN_REINTENTOS,
): Promise<Response> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const endpoint = new URL(url).pathname;

  for (let intento = 1; intento <= politica.intentos; intento++) {
    let res: Response;
    try {
      res = await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(deps.timeoutMs),
      });
    } catch (err) {
      if (intento === politica.intentos) throw err;
      logger.warn(
        { endpoint, intento, intentos: politica.intentos, err },
        'Reintento de Datadis tras error de red',
      );
      await deps.sleep?.(politica.backoffsMs[intento - 1] ?? 0);
      continue;
    }

    if (res.ok) return res;

    if (res.status >= 500 && intento < politica.intentos) {
      logger.warn(
        { endpoint, intento, intentos: politica.intentos, status: res.status },
        'Reintento de Datadis tras 5xx',
      );
      await deps.sleep?.(politica.backoffsMs[intento - 1] ?? 0);
      continue;
    }

    throw new Error(`Datadis ${res.status}`);
  }

  throw new Error('Datadis: sin respuesta');
}

export async function login(deps: ClienteDatadisDeps): Promise<string> {
  const body = new URLSearchParams({ username: deps.user, password: deps.password });
  const res = await pedir(
    `${deps.baseUrl}/nikola-auth/tokens/login`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': UA,
      },
      body,
    },
    deps,
    REINTENTOS_LOGIN,
  );
  return res.text();
}

export async function getSupplies(
  token: string,
  deps: ClienteDatadisDeps,
): Promise<SupplyDatadis[]> {
  const res = await pedir(
    `${deps.baseUrl}/api-private/api/get-supplies`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': UA,
      },
    },
    deps,
    REINTENTOS_LOGIN,
  );
  return res.json() as Promise<SupplyDatadis[]>;
}

export async function getConsumption(
  token: string,
  cups: string,
  desde: string,
  hasta: string,
  deps: ClienteDatadisDeps,
): Promise<ConsumoDatadis[]> {
  const url = new URL(`${deps.baseUrl}/api-private/api/get-consumption-data`);
  url.searchParams.set('cups', cups);
  url.searchParams.set('distributorCode', deps.distributorCode ?? '5');
  url.searchParams.set('startDate', desde);
  url.searchParams.set('endDate', hasta);
  url.searchParams.set('measurementType', '0');
  url.searchParams.set('pointType', deps.pointType ?? '4');

  const res = await pedir(
    url.toString(),
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': UA,
      },
    },
    deps,
    SIN_REINTENTOS,
  );
  return res.json() as Promise<ConsumoDatadis[]>;
}
