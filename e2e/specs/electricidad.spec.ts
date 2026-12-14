import { test, expect } from '@playwright/test';
import { loginAsVecino } from '../fixtures/auth';

// Datos de `docker/init/05-seed-facturas-suministro.sql`: una factura de
// noviembre de 2026 por cada linea electrica (Aerotermia, Garaje, Alumbrado y
// Socorro), con kWh e importes distintos y un `drive_file_id` ficticio.
// El spec comprueba el bloque Facturas pero nunca pulsa la descarga: el id no
// existe en Google Drive y la descarga real iria contra Drive.
const FACTURAS_NOVIEMBRE = [
  { linea: 'Aerotermia', importe: '412,35 €' },
  { linea: 'Garaje', importe: '38,20 €' },
  { linea: 'Alumbrado', importe: '51,75 €' },
  { linea: 'Socorro', importe: '12,40 €' },
];

// Suma de las cuatro lineas del seed: 412,35 + 38,20 + 51,75 + 12,40.
const TOTAL_NOVIEMBRE = '514,70 €';
// kWh sumados: 2.180,5 + 210 + 285 + 68 = 2.743,5. Coste medio: 0,188 €/kWh.
const COSTE_MEDIO = '0,188 €/kWh';
// La API devuelve las columnas DATE como texto `YYYY-MM-DD`, asi que el
// periodo se pinta con el dia exacto del seed independientemente de la zona
// horaria del proceso.
const PERIODO_NOVIEMBRE = '1 nov 2026 — 30 nov 2026';

test.describe('Electricidad', () => {
  test('un vecino ve las cuatro líneas', async ({ page }) => {
    await loginAsVecino(page);
    await page.goto('/electricidad');
    const main = page.locator('main');
    await expect(page.getByRole('heading', { name: /electricidad/i })).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Socorro', exact: true })).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Garaje', exact: true })).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Alumbrado', exact: true })).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Aerotermia', exact: true })).toBeVisible();
  });

  test.describe('Facturas', () => {
    test.beforeEach(async ({ page }) => {
      await loginAsVecino(page);
      await page.goto('/electricidad');
    });

    test('lista las cuatro líneas con su periodo e importe', async ({ page }) => {
      const bloque = page.getByRole('region', { name: 'Facturas eléctricas' });
      await expect(bloque).toBeVisible();
      await expect(bloque.getByText('Facturas', { exact: true })).toBeVisible();

      const tabla = bloque.locator('table');
      await expect(tabla).toBeVisible();
      await expect(tabla.locator('tbody tr')).toHaveCount(FACTURAS_NOVIEMBRE.length);
      await expect(tabla.getByText(PERIODO_NOVIEMBRE)).toHaveCount(FACTURAS_NOVIEMBRE.length);

      for (const { linea, importe } of FACTURAS_NOVIEMBRE) {
        await expect(tabla.getByText(linea, { exact: true })).toBeVisible();
        await expect(tabla.getByText(importe, { exact: true })).toBeVisible();
      }
    });

    test('cada factura muestra el control de descarga', async ({ page }) => {
      // `drive_file_id` no nulo => `tiene_pdf` true => el boton existe. No se
      // pulsa a proposito.
      const descargas = page.getByRole('button', { name: /^Descargar factura de .+ — .+$/ });
      await expect(descargas).toHaveCount(FACTURAS_NOVIEMBRE.length);
      await expect(descargas.first()).toBeVisible();
    });

    test('las tarjetas resumen suman las cuatro líneas del mes', async ({ page }) => {
      const ultima = page.locator('article', { hasText: 'Última factura' });
      await expect(ultima).toBeVisible();
      await expect(ultima).toContainText(PERIODO_NOVIEMBRE);

      const total = page.locator('article', { hasText: 'Total del periodo' });
      await expect(total).toContainText(TOTAL_NOVIEMBRE);
      await expect(total).toContainText('1 mes con factura');

      const coste = page.locator('article', { hasText: 'Coste medio' });
      await expect(coste).toContainText(COSTE_MEDIO);
    });

    test('el gráfico mensual agrupa las cuatro líneas en un solo mes', async ({ page }) => {
      const grafico = page.locator('[aria-label="Importe mensual"]');
      await expect(grafico.getByText('nov 26', { exact: true })).toBeVisible();
    });

    test('el filtro de línea deja solo las facturas de esa línea', async ({ page }) => {
      const bloque = page.getByRole('region', { name: 'Facturas eléctricas' });
      const tabla = bloque.locator('table');

      await page.getByRole('button', { name: 'Garaje', exact: true }).click();
      await expect(tabla.locator('tbody tr')).toHaveCount(1);
      await expect(tabla.getByText('38,20 €', { exact: true })).toBeVisible();
      await expect(bloque.getByText('Facturas · Garaje', { exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'Todas', exact: true }).click();
      await expect(tabla.locator('tbody tr')).toHaveCount(FACTURAS_NOVIEMBRE.length);
    });
  });
});
