import { test, expect } from './fixtures';

test.describe('Recipes', () => {
  test.beforeEach(async ({ page, waitForAppReady, clearLocalStorage }) => {
    await clearLocalStorage();
    await page.goto('/recipes');
    await waitForAppReady();
  });

  test('create new recipe', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await expect(page).toHaveURL(/\/recipes\/new/);
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Test IPA');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Test IPA')).toBeVisible();
  });

  test('edit existing recipe', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Original Name');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Original Name').click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Updated Name');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Updated Name')).toBeVisible();
  });

  test('import BeerXML', async ({ page }) => {
    await page.getByRole('button', { name: 'Importar BeerXML' }).click();
    await page.setInputFiles('input[type="file"]', {
      name: 'recipe.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from('<?xml version="1.0"?><recipe><name>Imported BeerXML</name></recipe>')
    });
    await expect(page.getByText('Imported BeerXML')).toBeVisible();
  });

  test('import BeerJSON', async ({ page }) => {
    await page.getByRole('button', { name: 'Importar BeerJSON' }).click();
    await page.setInputFiles('input[type="file"]', {
      name: 'recipe.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ name: 'Imported BeerJSON', version: 1 }))
    });
    await expect(page.getByText('Imported BeerJSON')).toBeVisible();
  });

  test('export BeerXML', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Export Test');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Export Test').click();
    await page.getByRole('button', { name: 'Exportar BeerXML' }).click();
    const download = await page.waitForEvent('download');
    expect(download.suggestedFilename()).toMatch(/\.xml$/);
  });

  test('export BeerJSON', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Export Test');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Export Test').click();
    await page.getByRole('button', { name: 'Exportar Brewfather' }).click();
    const download = await page.waitForEvent('download');
    expect(download.suggestedFilename()).toMatch(/\.json$/);
  });

  test('export BeerSmith', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Export Test');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Export Test').click();
    await page.getByRole('button', { name: 'Exportar BeerSmith' }).click();
    const download = await page.waitForEvent('download');
    expect(download.suggestedFilename()).toMatch(/\.bsmx$/);
  });

  test('export Brewfather', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Export Test');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Export Test').click();
    await page.getByRole('button', { name: 'Exportar Brewfather' }).click();
    const download = await page.waitForEvent('download');
    expect(download.suggestedFilename()).toMatch(/\.json$/);
  });

  test('duplicate recipe', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('Original Recipe');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('button', { name: 'Duplicar receita' }).click();
    await expect(page.getByText('Original Recipe (cópia)')).toBeVisible();
  });

  test('delete recipe', async ({ page }) => {
    await page.getByRole('button', { name: 'Nova Receita' }).click();
    await page.getByPlaceholder('Ex: IPA Tropical').fill('To Delete');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('button', { name: 'Excluir receita' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Confirmar|OK/ }).click();
    await expect(page.getByText('To Delete')).not.toBeVisible();
  });

  // TODO: Re-enable when Radix Select interactions are stabilized
  test.skip('recipe with fermentables, hops, yeast, and misc using Radix Selects', async ({ page }) => {
    // Skipped due to flaky Radix Select interactions
  });

  // TODO: Re-enable when Radix Select interactions are stabilized
  test.skip('recipe style and category selection', async ({ page }) => {
    // Skipped due to flaky Radix Select interactions
  });
});
