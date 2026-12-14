import { test, expect } from '@playwright/test';
import { loginAsVecino } from '../fixtures/auth';

// Datos de `docker/init/05-seed-facturas-suministro.sql`: dos facturas de
// Internet (noviembre y diciembre de 2026) con `drive_file_id` ficticio.
// El spec comprueba que la tabla y el boton de descarga se pintan, pero nunca
// pulsa el boton: la descarga real iria contra Google Drive.
//
// La API devuelve las columnas DATE como texto `YYYY-MM-DD`, asi que el
// periodo se pinta con el dia exacto del seed independientemente de la zona
// horaria del proceso.
test.describe('Internet', () => {
  test.beforeEach(async ({ page }) => {
    await loginAsVecino(page);
    await page.goto('/internet');
  });

  test('un vecino ve la tabla de facturas de Internet', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Internet', exact: true })).toBeVisible();
    await expect(page.getByText('Facturas de Internet')).toBeVisible();

    const tabla = page.locator('main table');
    await expect(tabla).toBeVisible();
    await expect(tabla.locator('tbody tr')).toHaveCount(2);
    await expect(tabla.getByText('1 nov 2026 — 30 nov 2026')).toBeVisible();
    await expect(tabla.getByText('1 dic 2026 — 31 dic 2026')).toBeVisible();
    await expect(tabla.getByText('59,90 €', { exact: true })).toBeVisible();
    await expect(tabla.getByText('62,70 €', { exact: true })).toBeVisible();
  });

  test('la ultima factura y su importe aparecen en la cabecera', async ({ page }) => {
    const ultimaFactura = page.locator('article', { hasText: 'Última factura' });
    await expect(ultimaFactura).toContainText('62,70 €');
    await expect(ultimaFactura).toContainText('1 dic 2026 — 31 dic 2026');
  });

  test('el grafico mensual muestra los meses del seed', async ({ page }) => {
    const grafico = page.locator('[aria-label="Importe mensual"]');
    await expect(grafico.getByText('nov 26', { exact: true })).toBeVisible();
    await expect(grafico.getByText('dic 26', { exact: true })).toBeVisible();
  });

  test('cada factura muestra el control de descarga', async ({ page }) => {
    // `drive_file_id` no nulo => `tiene_pdf` true => el boton existe. No se
    // pulsa a proposito.
    const descargas = page.getByRole('button', { name: /^Descargar factura de .+ — .+$/ });
    await expect(descargas).toHaveCount(2);
    await expect(descargas.first()).toBeVisible();
  });
});
