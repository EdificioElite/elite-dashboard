// Mock local de Datadis (solo dev). Sirve los tres endpoints que usa la API
// con datos deterministas de los cuatro CUPS de la comunidad.
// Uso: npm run mock:datadis   (PORT=4010 por defecto)

import http from 'node:http';
import { ConsumoDatadis } from '../lib/datadisClient';
import { LINEAS } from '../lib/datadis';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function basePorCups(cups: string): number {
  if (cups.endsWith('EV1P')) return 8;
  if (cups.endsWith('YP1P')) return 0.05;
  if (cups.endsWith('EZ1P')) return 1.2;
  if (cups.endsWith('ES1P')) return 1.8;
  return 1;
}

function diasDelMes(año: number, mes: number): number {
  return new Date(Date.UTC(año, mes, 0)).getUTCDate();
}

export function generarFilas(cups: string, desde: string, hasta: string): ConsumoDatadis[] {
  const [añoInicio, mesInicio] = desde.split('/').map(Number);
  const [añoFin, mesFin] = hasta.split('/').map(Number);
  const filas: ConsumoDatadis[] = [];
  const base = basePorCups(cups);

  let año = añoInicio;
  let mes = mesInicio;
  while (año < añoFin || (año === añoFin && mes <= mesFin)) {
    for (let dia = 1; dia <= diasDelMes(año, mes); dia++) {
      for (let hora = 1; hora <= 24; hora++) {
        const factor = 1 + ((dia + hora) % 5) * 0.2;
        filas.push({
          cups,
          date: `${año}/${pad(mes)}/${pad(dia)}`,
          time: `${pad(hora)}:00`,
          consumptionKWh: Math.round(base * factor * 100) / 100,
          obtainMethod: hora === 3 && dia % 7 === 0 ? 'Estimada' : 'Real',
          surplusEnergyKWh: 0,
          generationEnergyKWh: 0,
          selfConsumptionEnergyKWh: 0,
        });
      }
    }

    mes += 1;
    if (mes > 12) {
      mes = 1;
      año += 1;
    }
  }

  return filas;
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

export function crearServidor(): http.Server {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }

    if (req.method === 'POST' && url.pathname === '/nikola-auth/tokens/login') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('mock-token');
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api-private/api/get-supplies') {
      json(res, 200, LINEAS.map((linea) => ({ cups: linea.cups, distributorCode: '5' })));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api-private/api/get-consumption-data') {
      const cups = url.searchParams.get('cups');
      const desde = url.searchParams.get('startDate');
      const hasta = url.searchParams.get('endDate');
      if (!cups || !desde || !hasta) {
        json(res, 400, { error: 'Faltan cups, startDate o endDate' });
        return;
      }
      json(res, 200, generarFilas(cups, desde, hasta));
      return;
    }

    json(res, 404, { error: 'No encontrado' });
  });
}

if (require.main === module) {
  const port = +(process.env.PORT || '4010');
  crearServidor().listen(port, () => {
    console.log(`[mock-datadis] escuchando en http://localhost:${port}`);
  });
}
