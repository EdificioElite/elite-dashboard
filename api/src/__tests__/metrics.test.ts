import { describe, it, expect, beforeEach } from 'vitest';
import { register } from '@prometheus-io/client';
import type { Request } from 'express';
import { etiquetasDe } from './etiquetas';
import {
  loginsTotal,
  passwordResetRequestsTotal,
  facturasDescargasTotal,
  clientFromRequest,
  contadoresIngestTotal,
  contadoresFaltantes,
  contadoresDesactualizados,
  contadoresResetsTotal,
  contadoresUltimaIngestaTimestamp,
  facturasEmailsTotal,
  facturasIngestasTotal,
  facturasParserErroresTotal,
  facturasPdfsTotal,
  facturasSuministrosDescargasTotal,
  adminReglasTotal,
  tareasEjecucionesTotal,
  facturacionPeriodosTotal,
  facturacionIncidenciasTotal,
  facturacionRecibosTotal,
  facturacionReemisionesTotal,
  facturacionConfigTotal,
  exportarContadoresFacturas,
  aplicarContadoresFacturas,
} from '../lib/metrics';

describe('metrics', () => {
  beforeEach(() => {
    register.resetMetrics();
  });

  it('clientFromRequest distingue home-assistant del resto', () => {
    const ha = { headers: { 'user-agent': 'HomeAssistant/2025.1.0 aiohttp/3.9.1 Python/3.12' } } as Request;
    const web = { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/120' } } as Request;
    const none = { headers: {} } as Request;

    expect(clientFromRequest(ha)).toBe('home-assistant');
    expect(clientFromRequest(web)).toBe('dashboard');
    expect(clientFromRequest(none)).toBe('dashboard');
  });

  it('incrementa el contador de logins con labels', async () => {
    loginsTotal.inc({ client: 'dashboard', outcome: 'success', reason: '' });
    loginsTotal.inc({ client: 'dashboard', outcome: 'failure', reason: 'invalid_credentials' });

    const values = (await loginsTotal.get()).values;
    expect(values).toHaveLength(2);
    expect(
      values.find(
        (v) =>
          etiquetasDe(v).outcome === 'failure' &&
          etiquetasDe(v).reason === 'invalid_credentials',
      )?.value
    ).toBe(1);
  });

  it('incrementa el contador de solicitudes de reset con email_found', async () => {
    passwordResetRequestsTotal.inc({ client: 'dashboard', email_found: 'true' });

    const values = (await passwordResetRequestsTotal.get()).values;
    expect(values.find((v) => etiquetasDe(v).email_found === 'true')?.value).toBe(1);
  });

  it('incrementa el contador de descargas de facturas con scope', async () => {
    facturasDescargasTotal.inc({ client: 'dashboard', scope: 'admin' });

    const values = (await facturasDescargasTotal.get()).values;
    expect(values.find((v) => etiquetasDe(v).scope === 'admin')?.value).toBe(1);
  });

  it('expone las métricas de ingesta de contadores', async () => {
    contadoresIngestTotal.inc({ outcome: 'success' });
    contadoresFaltantes.set({ device_identification: '72569463' }, 1);
    contadoresDesactualizados.set({ device_identification: '72569464' }, 0);
    contadoresResetsTotal.inc({ device_identification: '72569463' });
    contadoresUltimaIngestaTimestamp.set(1700000000);

    const ingest = (await contadoresIngestTotal.get()).values;
    expect(ingest.find((v) => v.labels.outcome === 'success')?.value).toBe(1);

    const faltantes = (await contadoresFaltantes.get()).values;
    expect(faltantes.find((v) => v.labels.device_identification === '72569463')?.value).toBe(1);
  });

  it('expone las métricas del pipeline de facturas', async () => {
    facturasEmailsTotal.inc({ resultado: 'procesado' });
    facturasEmailsTotal.inc({ resultado: 'ignorado' });
    facturasIngestasTotal.inc({ tipo: 'internet' });
    facturasParserErroresTotal.inc({ tipo: 'electricidad', parser: 'iberdrola-electricidad' });
    facturasPdfsTotal.inc({ resultado: 'subido' });
    facturasPdfsTotal.inc({ resultado: 'reutilizado' });

    const emails = (await facturasEmailsTotal.get()).values;
    expect(emails.find((v) => v.labels.resultado === 'procesado')?.value).toBe(1);
    expect(emails.find((v) => v.labels.resultado === 'ignorado')?.value).toBe(1);

    const ingestas = (await facturasIngestasTotal.get()).values;
    expect(ingestas.find((v) => v.labels.tipo === 'internet')?.value).toBe(1);

    const errores = (await facturasParserErroresTotal.get()).values;
    expect(
      errores.find(
        (v) =>
          etiquetasDe(v).tipo === 'electricidad' &&
          etiquetasDe(v).parser === 'iberdrola-electricidad',
      )?.value,
    ).toBe(1);

    const pdfs = (await facturasPdfsTotal.get()).values;
    expect(pdfs.find((v) => v.labels.resultado === 'subido')?.value).toBe(1);
    expect(pdfs.find((v) => v.labels.resultado === 'reutilizado')?.value).toBe(1);
  });

  it('expone descargas de facturas de suministros y acciones sobre reglas', async () => {
    facturasSuministrosDescargasTotal.inc({ client: 'dashboard' });
    adminReglasTotal.inc({ action: 'crear' });
    adminReglasTotal.inc({ action: 'editar' });

    const descargas = (await facturasSuministrosDescargasTotal.get()).values;
    expect(descargas.find((v) => v.labels.client === 'dashboard')?.value).toBe(1);

    const acciones = (await adminReglasTotal.get()).values;
    expect(acciones.find((v) => v.labels.action === 'crear')?.value).toBe(1);
    expect(acciones.find((v) => v.labels.action === 'editar')?.value).toBe(1);
  });

  it('expone las métricas de facturación de aerotermia', async () => {
    facturacionPeriodosTotal.inc({ outcome: 'emitido' });
    facturacionPeriodosTotal.inc({ outcome: 'error' });
    facturacionIncidenciasTotal.inc({ codigo: 'sin_lecturas' });
    facturacionRecibosTotal.inc({ outcome: 'pdf' });
    facturacionRecibosTotal.inc({ outcome: 'email_omitido' }, 2);
    facturacionReemisionesTotal.inc({ outcome: 'error' });
    facturacionConfigTotal.inc({ action: 'actualizar' });

    const periodos = (await facturacionPeriodosTotal.get()).values;
    expect(periodos.find((v) => v.labels.outcome === 'emitido')?.value).toBe(1);
    expect(periodos.find((v) => v.labels.outcome === 'error')?.value).toBe(1);

    const incidencias = (await facturacionIncidenciasTotal.get()).values;
    expect(incidencias.find((v) => v.labels.codigo === 'sin_lecturas')?.value).toBe(1);

    const recibos = (await facturacionRecibosTotal.get()).values;
    expect(recibos.find((v) => v.labels.outcome === 'pdf')?.value).toBe(1);
    expect(recibos.find((v) => v.labels.outcome === 'email_omitido')?.value).toBe(2);

    const reemisiones = (await facturacionReemisionesTotal.get()).values;
    expect(reemisiones.find((v) => v.labels.outcome === 'error')?.value).toBe(1);

    const config = (await facturacionConfigTotal.get()).values;
    expect(config.find((v) => v.labels.action === 'actualizar')?.value).toBe(1);
  });

  it('exporta los cuatro contadores de ingesta de facturas con sus labels', async () => {
    facturasEmailsTotal.inc({ resultado: 'procesado' }, 2);
    facturasIngestasTotal.inc({ tipo: 'internet' }, 3);
    facturasParserErroresTotal.inc({ tipo: 'electricidad', parser: 'iberdrola' }, 4);
    facturasPdfsTotal.inc({ resultado: 'subido' }, 5);
    // Fuera del snapshot: contadores de tareas y de descargas.
    tareasEjecucionesTotal.inc({ job: 'facturas-email', outcome: 'success' });
    facturasSuministrosDescargasTotal.inc({ client: 'dashboard' });
    facturasDescargasTotal.inc({ client: 'dashboard', scope: 'admin' });

    const snapshot = await exportarContadoresFacturas();

    expect(snapshot).toHaveLength(4);
    expect(snapshot).toEqual(
      expect.arrayContaining([
        { name: 'dashboard_facturas_emails_total', labels: { resultado: 'procesado' }, value: 2 },
        { name: 'dashboard_facturas_ingestas_total', labels: { tipo: 'internet' }, value: 3 },
        {
          name: 'dashboard_facturas_parser_errores_total',
          labels: { tipo: 'electricidad', parser: 'iberdrola' },
          value: 4,
        },
        { name: 'dashboard_facturas_pdfs_total', labels: { resultado: 'subido' }, value: 5 },
      ]),
    );
  });

  it('aplica en el padre los contadores exportados sumando el valor recibido', async () => {
    facturasEmailsTotal.inc({ resultado: 'procesado' }, 2);
    facturasIngestasTotal.inc({ tipo: 'internet' }, 3);
    facturasParserErroresTotal.inc({ tipo: 'electricidad', parser: 'iberdrola' }, 4);
    facturasPdfsTotal.inc({ resultado: 'subido' }, 5);
    const snapshot = await exportarContadoresFacturas();

    register.resetMetrics();
    facturasEmailsTotal.inc({ resultado: 'procesado' }, 1);

    aplicarContadoresFacturas(snapshot);
    aplicarContadoresFacturas(snapshot);

    const emails = (await facturasEmailsTotal.get()).values;
    expect(emails.find((v) => v.labels.resultado === 'procesado')?.value).toBe(5);
    const ingestas = (await facturasIngestasTotal.get()).values;
    expect(ingestas.find((v) => v.labels.tipo === 'internet')?.value).toBe(6);
    const errores = (await facturasParserErroresTotal.get()).values;
    expect(
      errores.find(
        (v) => etiquetasDe(v).tipo === 'electricidad' && etiquetasDe(v).parser === 'iberdrola',
      )?.value,
    ).toBe(8);
    const pdfs = (await facturasPdfsTotal.get()).values;
    expect(pdfs.find((v) => v.labels.resultado === 'subido')?.value).toBe(10);
  });

  it('ignora métricas desconocidas y valores o labels inválidos en el snapshot', async () => {
    expect(() =>
      aplicarContadoresFacturas([
        { name: 'dashboard_desconocida_total', labels: { resultado: 'procesado' }, value: 10 },
        { name: 'dashboard_facturas_emails_total', labels: { resultado: 'procesado' }, value: -1 },
        { name: 'dashboard_facturas_emails_total', labels: { resultado: 'procesado' }, value: NaN },
        { name: 'dashboard_facturas_emails_total', labels: { resultado: 'procesado' }, value: '2' },
        { name: 'dashboard_facturas_emails_total', labels: {}, value: 2 },
        { name: 'dashboard_facturas_emails_total', labels: { resultado: 1 }, value: 2 },
        {
          name: 'dashboard_facturas_emails_total',
          labels: { resultado: 'procesado', extra: 'x' },
          value: 2,
        },
        { name: 'dashboard_facturas_ingestas_total', labels: { tipo: 'internet' }, value: 0 },
        null,
        'basura',
        { name: 'dashboard_facturas_pdfs_total', labels: { resultado: 'subido' }, value: 2 },
      ]),
    ).not.toThrow();

    const emails = (await facturasEmailsTotal.get()).values;
    expect(emails).toHaveLength(0);
    const ingestas = (await facturasIngestasTotal.get()).values;
    expect(ingestas).toHaveLength(0);
    const pdfs = (await facturasPdfsTotal.get()).values;
    expect(pdfs.find((v) => v.labels.resultado === 'subido')?.value).toBe(2);

    expect(() => aplicarContadoresFacturas('no-es-un-array')).not.toThrow();
    expect(() => aplicarContadoresFacturas(null)).not.toThrow();
  });
});
