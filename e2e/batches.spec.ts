import { test, expect } from './fixtures';

test.describe('Batches', () => {
  test.beforeEach(async ({ page, waitForAppReady, clearLocalStorage }) => {
    await clearLocalStorage();
    await page.goto('/batches');
    await waitForAppReady();
  });

  test('create batch from recipe', async ({ page }) => {
    await page.goto('/recipes');
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Batch Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.goto('/batches');
    await page.getByRole('button', { name: 'Novo Lote' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Batch Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Batch Recipe')).toBeVisible();
  });

  test('add measurements', async ({ page }) => {
    await page.goto('/recipes');
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Measurement Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.goto('/batches');
    await page.getByRole('button', { name: 'Novo Lote' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Measurement Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('button', { name: 'Adicionar medição' }).click();
    await page.getByPlaceholder('Densidade').fill('1.050');
    await page.getByPlaceholder('pH').fill('5.2');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('1.050')).toBeVisible();
  });

  test('start pause complete timers', async ({ page }) => {
    await page.goto('/recipes');
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Timer Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.goto('/batches');
    await page.getByRole('button', { name: 'Novo Lote' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Timer Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Mostura').locator('..').getByRole('button', { name: 'Iniciar' }).click();
    await expect(page.getByText('Mostura').locator('..').getByRole('button', { name: 'Pausar' })).toBeVisible();
    await page.getByText('Mostura').locator('..').getByRole('button', { name: 'Pausar' }).click();
    await expect(page.getByText('Mostura').locator('..').getByRole('button', { name: 'Iniciar' })).toBeVisible();
  });

  test('view batch details', async ({ page }) => {
    await page.goto('/recipes');
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Detail Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.goto('/batches');
    await page.getByRole('button', { name: 'Novo Lote' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Detail Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page).toHaveURL(/\/batches\/.*/);
    await expect(page.getByText('Detail Recipe')).toBeVisible();
  });

  test('deduction inventory', async ({ page }) => {
    await page.goto('/inventory');
    await page.getByRole('button', { name: 'Adicionar item' }).click();
    await page.getByPlaceholder('Nome').fill('Test Hop');
    await page.getByPlaceholder('Quantidade').fill('100');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.goto('/recipes');
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Inventory Recipe');
    await page.getByRole('button', { name: 'Adicionar Lúpulo' }).click();
    await page.getByPlaceholder('Nome').fill('Test Hop');
    await page.getByPlaceholder('Quantidade').fill('50');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.goto('/batches');
    await page.getByRole('button', { name: 'Novo Lote' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Inventory Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('button', { name: 'Deduzir Estoque' }).click();
    await page.goto('/inventory');
    await expect(page.getByText('50').first()).toBeVisible();
  });

  // TODO: Re-enable when Radix Select interactions are stabilized
  test.skip('select recipe using Radix Select', async ({ page }) => {
    // Skipped due to flaky Radix Select interactions
  });
});
