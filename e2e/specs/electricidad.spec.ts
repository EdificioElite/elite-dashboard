import { test, expect } from '@playwright/test';
import { loginAsVecino } from '../fixtures/auth';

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
});
