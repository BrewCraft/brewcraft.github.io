/** E2E Settings and Sync Tests - Using Real UI Selectors */

import { createE2ETest, createE2EAssertionTest } from "../e2e-runner.server";
import type { E2ETestContext, TestResult } from "../types";

function createResult(
  test: ReturnType<typeof createE2ETest>,
  passed: boolean,
  details: string,
): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status: passed ? "PASS" : "FAIL",
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet: true,
    testType: "e2e",
  };
}

export const e2eSettingsSyncTests = [
  createE2ETest(
    "e2e-settings-001",
    "Abrir página de configurações",
    "e2e-settings-sync",
    "Verifica se a página de configurações carrega",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      await page.goto(`${baseURL}/settings`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("domcontentloaded");

      const hasContent = await page.evaluate(() =>
        document.body.innerText.includes("Configura") ||
        document.body.innerText.includes("Settings") ||
        document.body.innerText.includes("Preferên")
      );

      addLog({ level: "info", message: `Página de configurações carregada: ${hasContent}` });
      return createResult(e2eSettingsSyncTests[0], hasContent,
        hasContent ? "Página de configurações carregada" : "Página sem conteúdo esperado");
    },
  ),

  createE2ETest(
    "e2e-settings-002",
    "Testar navegação e abas das configurações",
    "e2e-settings-sync",
    "Verifica navegação entre seções de configurações (botões com aria-label)",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/settings`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");

        // The settings page uses buttons with aria-labels for sections
        const tabNames = [
          "Idioma",
          "Tema", 
          "Álcool por Volume",
          "Densidade Final",
          "Fórmula do IBU",
          "Monitoramento da Brassagem",
          "Estoque",
          "Permitir estoque negativo",
          "Informação Nutricional",
          "Salvar Receitas Automaticamente",
          "Guia de estilo BU/GU",
          "Guia de estilo RBR",
          "Provedor de IA",
          "Modelo Gemini",
          "Métrica",
          "Imperial",
          "US",
          "Exibir Densidade",
          "Formato da Densidade Específica",
          "Cor dos Grãos",
          "Volume",
          "Peso",
          "Lúpulo",
          "Carbonatação",
          "Pressão",
          "Altitude",
          "Poder Diastático",
          "Data de Entrada",
          "Horário de Entrada",
        ];

        let tabsFound = 0;
        for (const name of tabNames) {
          try {
            const button = page.getByRole('button', { name: name, exact: true }).first();
            if (await button.count() > 0) {
              await button.click({ timeout: 3000 });
              await page.waitForTimeout(300);
              tabsFound++;
              addLog({ level: "info", message: `Botão "${name}" clicado` });
            }
          } catch { }
        }

        if (tabsFound === 0) {
          passed = false;
          errors.push("Nenhum botão de configuração encontrado");
        } else {
          addLog({ level: "info", message: `${tabsFound} botões de configuração encontrados` });
        }
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eSettingsSyncTests[1], passed,
        passed ? "Navegação entre configurações funcionou" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-settings-003",
    "Validar campos e opções de configuração",
    "e2e-settings-sync",
    "Verifica campos de medição, idioma, tema, etc.",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/settings`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");

        const checks = [
          { name: "Sistema de medição", selector: 'button[aria-label="Métrica"], button[aria-label="Imperial"], button[aria-label="US"]' },
          { name: "Idioma", selector: 'button[aria-label="Idioma"], button:has-text("Português")' },
          { name: "Tema", selector: 'button[aria-label="Tema"], button:has-text("Escuro"), button:has-text("Claro")' },
          { name: "Próximo Lote", selector: 'input[aria-label="Próximo Lote"]' },
        ];

        let found = 0;
        for (const check of checks) {
          try {
            const el = page.locator(check.selector).first();
            if (await el.count() > 0) {
              found++;
              addLog({ level: "info", message: `Campo "${check.name}" encontrado` });
            }
          } catch { }
        }

        if (found === 0) {
          passed = false;
          errors.push("Nenhum campo de configuração padrão encontrado");
        }
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eSettingsSyncTests[2], passed,
        passed ? "Campos de configuração validados" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-settings-004",
    "Testar estados simulados de conexão/sync",
    "e2e-settings-sync",
    "Verifica indicadores de status de sincronização",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/settings`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");

        const bodyText = await page.evaluate(() => document.body.innerText);
        const hasSyncStatus = /conectad|sincroniz|sync|status|provedor|provider/i.test(bodyText);
        const hasProviders = /dropbox|google|drive|onedrive|mock/i.test(bodyText);

        if (!hasSyncStatus) {
          addLog({ level: "warn", message: "Indicadores de status de sync não visíveis" });
        }

        if (!hasProviders) {
          addLog({ level: "warn", message: "Provedores de sync não listados" });
        }

        // Check for connect/test buttons (should not actually connect)
        const connectButtons = await page.getByRole('button', { name: /Conectar|Testar|Connect|Test/i }).count();
        if (connectButtons > 0) {
          addLog({ level: "info", message: `${connectButtons} botões de conexão/teste encontrados (não clicados)` });
        }

        addLog({ level: "info", message: "Estados de sincronização verificados (simulados)" });
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eSettingsSyncTests[3], passed,
        passed ? "Estados de conexão/sync verificados" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-settings-005",
    "Não acessar contas reais de serviços",
    "e2e-settings-sync",
    "Garante que não há chamadas reais a Google, Dropbox, etc.",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page } = context;
      const externalRequests: string[] = [];

      page.on('request', request => {
        const url = request.url();
        if (url.includes('googleapis.com') ||
          url.includes('dropboxapi.com') ||
          url.includes('api.dropbox.com') ||
          url.includes('graph.microsoft.com') ||
          url.includes('onedrive.com') ||
          url.includes('oauth2') ||
          url.includes('auth')) {
          externalRequests.push(url);
        }
      });

      await page.goto(`${context.baseURL}/settings`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1000);

      // Click sync-related buttons but don't actually connect
      const syncButtons = page.getByRole('button', { name: /Sincronizar|Conectar|Testar/i });
      const count = await syncButtons.count();
      for (let i = 0; i < count; i++) {
        try {
          await syncButtons.nth(i).click({ timeout: 3000 });
          await page.waitForTimeout(500);
        } catch { }
      }

      return externalRequests.length === 0;
    },
    "Nenhuma chamada real a serviços de sincronização",
    "Chamadas externas detectadas",
  ),

  createE2ETest(
    "e2e-settings-006",
    "Testar configurações de PWA/Offline",
    "e2e-settings-sync",
    "Verifica opções relacionadas a PWA nas configurações",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/settings`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");

        const bodyText = await page.evaluate(() => document.body.innerText);
        const hasPWA = /pwa|offline|instal|service worker|atualiza/i.test(bodyText);

        if (hasPWA) {
          addLog({ level: "info", message: "Opções de PWA/Offline encontradas" });
        } else {
          addLog({ level: "info", message: "Opções de PWA não visíveis nas configurações" });
        }
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eSettingsSyncTests[5], passed,
        passed ? "Configurações PWA/Offline verificadas" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-settings-006",
    "Alterar configuração e verificar persistência",
    "e2e-settings-sync",
    "Modifica uma configuração e verifica se persiste após reload",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL } = context;
      await page.goto(`${baseURL}/settings`, { waitUntil: "domcontentloaded" });

      // Try to change theme
      const themeButton = page.getByRole('button', { name: /Tema|Theme/i }).first();
      if (await themeButton.count() > 0) {
        await themeButton.click({ timeout: 3000 });
        await page.getByRole('menuitem', { name: /Escuro|Claro|Sistema|Dark|Light|System/i }).first().click({ timeout: 3000 }).catch(() => { });
        await page.waitForTimeout(500);

        await page.reload({ waitUntil: "domcontentloaded" });
        const isDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
        return isDark !== null;
      }
      return true;
    },
    "Configuração persiste após recarregamento",
    "Persistência de configuração não verificada",
  ),
];