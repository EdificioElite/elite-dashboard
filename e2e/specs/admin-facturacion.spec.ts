import { test, expect, request, APIRequestContext } from '@playwright/test';
import { loginAsAdmin, loginAsDirectiva } from '../fixtures/auth';

const API_BASE = process.env.API_URL || 'http://localhost:3001';

// Datos de `docker/init/021` (configuración) y
// `docker/init/06-seed-facturacion.sql`: un periodo emitido de Aerotermia
// (factura de suministro de noviembre 2026, 412,35 €) con dos recibos de
// ejemplo (1A y 2A). `enviado_por_n8n` se calcula con EXISTS contra
// `facturaelectrica`, no es una columna; el seed usa `FE-2026-11`.
async function loginApi(api: APIRequestContext, email: string, password: string) {
  const res = await api.post('/api/auth/login', { data: { email, password } });
  expect(res.status()).toBe(200);
  const { token } = await res.json();
  return token as string;
}

test.describe('Admin facturación aerotermia', () => {
  test('admin ve la configuración y el periodo emitido del seed', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/admin/facturacion');

    await expect(page.locator('h1')).toContainText('Facturación');
    await expect(page.getByRole('heading', { name: 'Configuración de facturación' })).toBeVisible();
    await expect(page.getByText(/Línea actual: Aerotermia/)).toBeVisible();
    await expect(page.locator('#fact-fijo')).toHaveValue('0.3');
    await expect(page.locator('#fact-variable')).toHaveValue('0.7');
    await expect(page.locator('#fact-kwh')).toHaveValue('46.5');
    await expect(page.locator('#fact-importe')).toHaveValue('2');
    await expect(page.locator('#fact-desplazamiento')).toHaveValue('1');
    await expect(page.locator('#fact-desfase')).toHaveValue('720');
    await expect(page.locator('#fact-intentos')).toHaveValue('3');
    await expect(page.locator('#fact-fijo')).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Guardar configuración' })).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Estado de generación' })).toBeVisible();
    await expect(page.getByText('1 periodo', { exact: true })).toBeVisible();

    const fila = page.locator('main table tbody tr').filter({ hasText: 'IB-898418392-2026-11' });
    await expect(fila).toHaveCount(1);
    await expect(fila.locator('td').nth(0)).toHaveText('IB-898418392-2026-11');
    await expect(fila.locator('td').nth(1)).toContainText('01/11/2026 – 30/11/2026');
    await expect(fila.locator('td').nth(2)).toContainText('412,35');
    await expect(fila.getByText('Emitido', { exact: true })).toBeVisible();
    await expect(fila.locator('td').nth(4)).toHaveText('2');
    await expect(fila.locator('td').nth(6)).toContainText('Omitido');
    await expect(fila.locator('td').nth(6)).toContainText('Enviado por n8n');
  });

  test('la API expone el periodo emitido y sus recibos de ejemplo', async () => {
    const api = await request.newContext({ baseURL: API_BASE });
    try {
      const token = await loginApi(api, 'admin@elite.com', 'admin123');
      const headers = { Authorization: `Bearer ${token}` };

      const periodosRes = await api.get('/api/admin/facturacion/periodos', { headers });
      expect(periodosRes.status()).toBe(200);
      const periodos = await periodosRes.json();
      const periodo = periodos.find(
        (p: any) => p.numeroFactura === 'IB-898418392-2026-11',
      );
      expect(periodo).toBeDefined();
      expect(periodo.estado).toBe('emitido');
      expect(periodo.numeroRecibos).toBe(2);
      expect(periodo.enviado_por_n8n).toBe(true);
      expect(periodo.adminEmailEstado).toBe('omitido');

      const detalleRes = await api.get(
        `/api/admin/facturacion/periodos/${periodo.periodoId}`,
        { headers },
      );
      expect(detalleRes.status()).toBe(200);
      const detalle = await detalleRes.json();
      const recibo1A = detalle.recibos.find((r: any) => r.piso === '1A');
      const recibo2A = detalle.recibos.find((r: any) => r.piso === '2A');
      expect(recibo1A).toBeDefined();
      expect(recibo1A.importeTotal).toBe(86.79);
      expect(recibo1A.emailEstado).toBe('omitido');
      expect(recibo2A).toBeDefined();
      expect(recibo2A.importeTotal).toBe(86.34);
      expect(recibo2A.emailEstado).toBe('no_aplica');

      const resumenRes = await api.get('/api/admin/facturacion/resumen', { headers });
      expect(resumenRes.status()).toBe(200);
      const resumen = await resumenRes.json();
      expect(resumen.totalFacturas).toBe(1);
      expect(resumen.emitidos).toBe(1);
      expect(resumen.pendientes).toBe(0);
      expect(resumen.envioEmailActivo).toBe(false);
    } finally {
      await api.dispose();
    }
  });

  test('directiva ve solo lectura y no puede modificar la configuración', async ({ page }) => {
    await loginAsDirectiva(page);
    await page.goto('/admin/facturacion');

    await expect(page.locator('h1')).toContainText('Facturación');
    await expect(page.getByText(/Solo lectura/)).toBeVisible();
    await expect(page.locator('#fact-fijo')).toBeDisabled();
    await expect(page.locator('#fact-linea')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Guardar configuración' })).toHaveCount(0);
    await expect(
      page.locator('main table tbody tr').filter({ hasText: 'IB-898418392-2026-11' }),
    ).toBeVisible();

    const api = await request.newContext({ baseURL: API_BASE });
    try {
      const token = await loginApi(api, 'directiva@elite.com', 'directiva123');
      const res = await api.put('/api/admin/facturacion/config', {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          lineaSuministroId: 1,
          porcentajeFijo: 0.3,
          porcentajeVariable: 0.7,
          kwhM3Acs: 46.5,
          importeM3Acs: 2,
          desplazamientoDiasPeriodo: 1,
          maxDesfaseLecturaMinutos: 720,
          maxIntentosEmail: 3,
          envioEmailActivo: false,
        },
      });
      expect(res.status()).toBe(403);
    } finally {
      await api.dispose();
    }
  });

  test('/admin/estado muestra la tarjeta de facturación y la tarea programada', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/admin/estado');

    const tarjeta = page.getByRole('region', { name: 'Facturación aerotermia' });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toContainText('Envío de correos desactivado');
    await expect(tarjeta).toContainText('Total facturas: 1');
    await expect(tarjeta.locator('dt').filter({ hasText: 'Emitidos' })).toBeVisible();
    await expect(tarjeta.locator('dd').nth(2)).toHaveText('1');

    const filaTarea = page
      .locator('table tbody tr')
      .filter({ hasText: 'facturacion-aerotermia' });
    await expect(filaTarea).toHaveCount(1);
    await expect(filaTarea).toContainText('0 8 * * *');

    await tarjeta.getByRole('link', { name: 'Ver facturación' }).click();
    await expect(page).toHaveURL('/admin/facturacion');
  });
});
