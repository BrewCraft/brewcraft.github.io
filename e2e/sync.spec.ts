import { test, expect } from './fixtures';

test.describe('Cloud Sync', () => {
  test.beforeEach(async ({ page, waitForAppReady, clearLocalStorage }) => {
    await clearLocalStorage();
    await page.goto('/cloud-sync');
    await waitForAppReady();
  });

  test('open cloud sync page', async ({ page }) => {
    await expect(page.locator('h1, h2').first()).toContainText(/Nuvem e sincronização|Sincronização/);
  });

  test('configure provider mock', async ({ page }) => {
    await page.click('button:has-text("Conectar")');
    await page.selectOption('select[aria-label*="provedor" i], select[name="provider"]', 'mock');
    await page.fill('input[name="apiKey"], input[aria-label*="api" i]', 'test-api-key');
    await page.fill('input[name="endpoint"], input[aria-label*="endpoint" i]', 'https://mock.example.com');
    await page.click('button:has-text("Salvar")');
    await expect(page.locator('text=mock')).toBeVisible();
  });

  test('test connection', async ({ page }) => {
    await page.click('button:has-text("Conectar")');
    await page.selectOption('select[aria-label*="provedor" i], select[name="provider"]', 'mock');
    await page.fill('input[name="apiKey"], input[aria-label*="api" i]', 'test-api-key');
    await page.click('button:has-text("Salvar")');
    await page.click('button:has-text("Testar Conexão")');
    await expect(page.locator('[data-testid="connection-status"], text=Conectado, text=Connected')).toBeVisible();
  });

  test('trigger manual sync', async ({ page }) => {
    await page.click('button:has-text("Conectar")');
    await page.selectOption('select[aria-label*="provedor" i], select[name="provider"]', 'mock');
    await page.fill('input[name="apiKey"], input[aria-label*="api" i]', 'test-api-key');
    await page.click('button:has-text("Salvar")');
    await page.click('button:has-text("Sincronizar")');
    await expect(page.locator('[data-testid="sync-status"], text=Sincronização Concluída, text=Sync Complete')).toBeVisible();
  });
});
