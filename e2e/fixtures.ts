/* eslint-disable react-hooks/rules-of-hooks */
import { test as base, Page, BrowserContext } from '@playwright/test';

interface TestHelpers {
  createWaitForAppReady: () => Promise<void>;
  createClearLocalStorage: () => Promise<void>;
  createLogin: (email?: string, password?: string) => Promise<void>;
}

export const test = base.extend<TestHelpers>({
  page: async ({ page }, use) => {
    await use(page);
  },

  createWaitForAppReady: async ({ page }, use) => {
    const createWaitForAppReady = async () => {
      await page.waitForLoadState('networkidle');
      // Wait for the main app content area to be visible (inside Layout)
      await page.waitForSelector('main.flex-1', { timeout: 30000 });
    };
    await use(createWaitForAppReady);
  },

  createClearLocalStorage: async ({ page }, use) => {
    const createClearLocalStorage = async () => {
      try {
        await page.evaluate(() => localStorage.clear());
      } catch {
        // Ignore security errors in WebKit when localStorage is not accessible
      }
      await page.reload();
      await page.waitForLoadState('networkidle');
    };
    await use(createClearLocalStorage);
  },

  createLogin: async ({ page }, use) => {
    const createLogin = async (email = 'test@example.com', password = 'testpassword') => {
      await page.goto('/login');
      await page.fill('[data-testid="email-input"]', email);
      await page.fill('[data-testid="password-input"]', password);
      await page.click('[data-testid="login-button"]');
      await page.waitForURL('/');
    };
    await use(createLogin);
  },
});

export { expect } from '@playwright/test';
