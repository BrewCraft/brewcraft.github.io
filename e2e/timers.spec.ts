import { test, expect } from './fixtures';

test.describe('Timers', () => {
  test.beforeEach(async ({ page, waitForAppReady, clearLocalStorage }) => {
    await clearLocalStorage();
    await page.goto('/timers');
    await waitForAppReady();
  });

  test('open timers page', async ({ page }) => {
    await expect(page.locator('h1, h2').first()).toContainText(/Gerenciamento Global de Temporizadores|Temporizadores/);
  });

  test('create timer', async ({ page }) => {
    await page.getByRole('button', { name: 'Novo temporizador' }).click();
    await page.getByPlaceholder('Ex: Mostura, Fervura, Dry Hop').fill('Boil Timer');
    await page.locator('input[type="number"]').nth(0).fill('0');
    await page.locator('input[type="number"]').nth(1).fill('60');
    await page.locator('input[type="number"]').nth(2).fill('0');
    await page.getByRole('button', { name: 'Criar' }).click();
    await expect(page.getByText('Boil Timer')).toBeVisible();
  });

  test('start pause resume complete timer', async ({ page }) => {
    await page.getByRole('button', { name: 'Novo temporizador' }).click();
    await page.getByPlaceholder('Ex: Mostura, Fervura, Dry Hop').fill('Test Timer');
    await page.locator('input[type="number"]').nth(0).fill('0');
    await page.locator('input[type="number"]').nth(1).fill('0');
    await page.locator('input[type="number"]').nth(2).fill('5');
    await page.getByRole('button', { name: 'Criar' }).click();
    await page.getByRole('button', { name: 'Iniciar' }).click();
    await expect(page.getByTestId('timer-status').first()).toContainText(/Rodando|Running/);
    await page.getByRole('button', { name: 'Pausar' }).click();
    await expect(page.getByTestId('timer-status').first()).toContainText(/Pausado|Paused/);
    await page.getByRole('button', { name: 'Retomar' }).click();
    await expect(page.getByTestId('timer-status').first()).toContainText(/Rodando|Running/);
    await page.waitForTimeout(6000);
    await expect(page.getByTestId('timer-status').first()).toContainText(/Concluído|Completed/);
  });

  test('reset timer', async ({ page }) => {
    await page.getByRole('button', { name: 'Novo temporizador' }).click();
    await page.getByPlaceholder('Ex: Mostura, Fervura, Dry Hop').fill('Reset Timer');
    await page.locator('input[type="number"]').nth(0).fill('0');
    await page.locator('input[type="number"]').nth(1).fill('0');
    await page.locator('input[type="number"]').nth(2).fill('10');
    await page.getByRole('button', { name: 'Criar' }).click();
    await page.getByRole('button', { name: 'Iniciar' }).click();
    await page.waitForTimeout(2000);
    await page.getByRole('button', { name: 'Reiniciar' }).click();
    await expect(page.getByTestId('timer-status').first()).toContainText(/Ocioso|Idle|Pronto|0:10/);
  });

  test('delete timer', async ({ page }) => {
    await page.getByRole('button', { name: 'Novo temporizador' }).click();
    await page.getByPlaceholder('Ex: Mostura, Fervura, Dry Hop').fill('Delete Timer');
    await page.locator('input[type="number"]').nth(0).fill('0');
    await page.locator('input[type="number"]').nth(1).fill('1');
    await page.locator('input[type="number"]').nth(2).fill('0');
    await page.getByRole('button', { name: 'Criar' }).click();
    await page.getByRole('button', { name: 'Excluir' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Excluir|Confirmar/ }).click();
    await expect(page.getByText('Delete Timer')).not.toBeVisible();
  });

  // TODO: Re-enable when Radix Select interactions are stabilized
  test.skip('create timer with batch association', async ({ page }) => {
    // Skipped due to flaky Radix Select interactions
  });
});
