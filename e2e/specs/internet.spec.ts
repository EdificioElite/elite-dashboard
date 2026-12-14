import { test, expect } from '@playwright/test';
import { loginAsVecino } from '../fixtures/auth';

// Datos de `docker/init/05-seed-facturas-suministro.sql`: dos facturas de
// Internet (noviembre y diciembre de 2026) con `drive_file_id` ficticio.
// El spec comprueba que la tabla y el boton de descarga se pintan, pero nunca
// pulsa el boton: la descarga real iria contra Google Drive.
//
// No se afirman los dias exactos del periodo: la API serializa las columnas
// DATE de Postgres como fecha ISO en UTC y `fmtDia` se queda con los 10
// primeros caracteres, asi que el dia depende de la zona horaria del proceso.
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
    await expect(tabla.getByText('59,90 €', { exact: true })).toBeVisible();
    await expect(tabla.getByText('62,70 €', { exact: true })).toBeVisible();
  });

  test('la ultima factura y su importe aparecen en la cabecera', async ({ page }) => {
    const ultimaFactura = page.locator('article', { hasText: 'Última factura' });
    await expect(ultimaFactura).toContainText('62,70 €');
  });

  test('cada factura muestra el control de descarga', async ({ page }) => {
    // `drive_file_id` no nulo => `tiene_pdf` true => el boton existe. No se
    // pulsa a proposito.
    const descargas = page.getByRole('button', { name: /^Descargar factura de .+ — .+$/ });
    await expect(descargas).toHaveCount(2);
    await expect(descargas.first()).toBeVisible();
  });
});
