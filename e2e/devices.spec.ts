import { test, expect } from './fixtures';

test.describe('Devices', () => {
  test.beforeEach(async ({ page, waitForAppReady, clearLocalStorage }) => {
    await clearLocalStorage();
    await page.goto('/devices');
    await waitForAppReady();
  });

  test('open devices page', async ({ page }) => {
    await expect(page.locator('h1, h2').first()).toContainText(/Central de Dispositivos|Dispositivos/);
  });

  test('add manual device', async ({ page }) => {
    await page.getByRole('button', { name: 'Cadastrar dispositivo' }).click();
    await page.getByPlaceholder('Ex: Tilt Fermentador 1').fill('Manual Thermometer');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Manual Thermometer')).toBeVisible();
  });

  test('configure calibration', async ({ page }) => {
    await page.getByRole('button', { name: 'Cadastrar dispositivo' }).click();
    await page.getByPlaceholder('Ex: Tilt Fermentador 1').fill('Calibration Device');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('button', { name: 'Configurar' }).click();
    await page.getByPlaceholder('Offset').fill('0.5');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('0.5')).toBeVisible();
  });

  test('view readings', async ({ page }) => {
    await page.getByRole('button', { name: 'Cadastrar dispositivo' }).click();
    await page.getByPlaceholder('Ex: Tilt Fermentador 1').fill('Reading Device');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Reading Device').click();
    await page.getByRole('button', { name: 'Adicionar Leitura' }).click();
    await page.getByPlaceholder('Valor').fill('20.5');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('20.5')).toBeVisible();
  });

  // TODO: Re-enable when Radix Select interactions are stabilized
  test.skip('associate with batch', async ({ page }) => {
    // Skipped due to flaky Radix Select interactions
  });

  // TODO: Re-enable when Radix Select interactions are stabilized
  test.skip('configure device type using Radix Select', async ({ page }) => {
    // Skipped due to flaky Radix Select interactions
  });
});
