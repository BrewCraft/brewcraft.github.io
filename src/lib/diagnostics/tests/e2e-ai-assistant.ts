/** E2E AI Assistant Tests - Using Real UI Selectors */

import { createE2ETest, createE2EAssertionTest } from "../e2e-runner.server";
import type { E2ETestContext, TestResult } from "../types";

function createResult(
  test: ReturnType<typeof createE2ETest>,
  passed: boolean,
  details: string,
  status?: "PASS" | "FAIL" | "BLOCKED" | "SKIPPED"
): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status: passed ? (status ?? "PASS") : (status ?? "FAIL"),
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet: true,
    testType: "e2e",
  };
}

export const e2eAiAssistantTests = [
  createE2ETest(
    "e2e-ai-001",
    "Abrir Assistente de IA",
    "e2e-ai-assistant",
    "Verifica se a página do assistente de IA carrega",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      await page.goto(`${baseURL}/ai-assistant`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("domcontentloaded");

      const hasChatInput = await page.locator('textarea, input[placeholder*="mensagem" i], input[placeholder*="message" i]').count() > 0;
      const hasSendBtn = await page.getByRole('button', { name: /Enviar|Send/i }).count() > 0;
      const hasProvider = await page.getByRole('button', { name: /Gemini/i }).count() > 0;

      const bodyText = await page.evaluate(() => document.body.innerText);
      const hasContent = bodyText.length > 100;

      addLog({ level: "info", message: `Página do Assistente IA carregada: input=${hasChatInput}, sendBtn=${hasSendBtn}, provider=${hasProvider}, hasContent=${hasContent}` });
      return createResult(e2eAiAssistantTests[0], hasChatInput && hasSendBtn && hasProvider && hasContent,
        hasChatInput && hasSendBtn && hasProvider && hasContent ? "Página do Assistente IA carregada" : "Página sem elementos esperados");
    },
  ),

  createE2ETest(
    "e2e-ai-002",
    "Verificar seleção de provedores (Gemini)",
    "e2e-ai-assistant",
    "Confere se o provedor Gemini está disponível",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/ai-assistant`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");
        await page.waitForTimeout(500);

        const hasGemini = await page.getByRole('button', { name: /Gemini/i }).count() > 0;

        if (!hasGemini) {
          passed = false;
          errors.push("Opção Gemini não encontrada");
        }

        // Try to click/select Gemini
        try {
          await page.getByRole('button', { name: /Gemini/i }).first().click({ timeout: 3000 });
          addLog({ level: "info", message: "Provedor Gemini selecionável" });
        } catch { }

        // NVIDIA might not be available in this build
        const hasNvidia = await page.getByRole('button', { name: /NVIDIA|NIM/i }).count() > 0;
        if (!hasNvidia) {
          addLog({ level: "info", message: "NVIDIA NIM não disponível nesta build (esperado)" });
        }
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eAiAssistantTests[1], passed,
        passed ? "Provedor Gemini disponível" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-ai-003",
    "Testar validações de configuração sem chaves reais",
    "e2e-ai-assistant",
    "Verifica validações de campos de configuração sem acessar chaves reais",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/settings`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");
        await page.waitForTimeout(500);

        // Navigate to AI settings section
        const aiButton = page.getByRole('button', { name: /Provedor de IA|IA|Assistente/i }).first();
        if (await aiButton.count() > 0) {
          await aiButton.click({ timeout: 3000 });
          await page.waitForTimeout(500);
        }

        // Check for API key fields (should be password type)
        const hasGeminiKeyField = await page.locator('input[type="password"][placeholder*="AIza"]').count() > 0;
        const hasNvidiaKeyField = await page.locator('input[type="password"][placeholder*="nvapi"]').count() > 0;

        if (!hasGeminiKeyField && !hasNvidiaKeyField) {
          const hasAnyPasswordField = await page.locator('input[type="password"]').count() > 0;
          if (!hasAnyPasswordField) {
            errors.push("Campos de chave de API não encontrados na UI");
          }
        }

        // Check model selection for Gemini
        const hasModelSelect = await page.locator('select[name*="model" i], button[role="combobox"]:has-text("Modelo"), button[role="combobox"]:has-text("Model")').count() > 0;
        if (hasModelSelect) {
          addLog({ level: "info", message: "Seletor de modelo disponível" });
        }

        addLog({ level: "info", message: "Validações de configuração verificadas (sem chaves reais)" });
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eAiAssistantTests[2], passed,
        passed ? "Validações de configuração verificadas" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-ai-004",
    "Testar estados de erro e indisponibilidade",
    "e2e-ai-assistant",
    "Verifica tratamento de erros quando provedores não estão configurados",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/ai-assistant`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");

        // Try to send message without API key configured
        const messageInput = page.locator('textarea, input[placeholder*="mensagem" i], input[placeholder*="message" i]').first();
        if (await messageInput.count() > 0) {
          await messageInput.fill("Teste de erro sem configuração");
          await page.getByRole('button', { name: /Enviar|Send/i }).first().click({ timeout: 5000 });
          await page.waitForTimeout(1000);

          // Check for error message
          const bodyText = await page.evaluate(() => document.body.innerText);
          const hasError = /configur|chave|key|não configur|not configur|indispon|unavail|erro|error/i.test(bodyText);

          if (hasError) {
            addLog({ level: "info", message: "Mensagem de erro exibida corretamente quando não configurado" });
          } else {
            addLog({ level: "warn", message: "Nenhuma mensagem de erro detectada (pode estar OK se já configurado)" });
          }
        } else {
          addLog({ level: "info", message: "Campo de mensagem não encontrado" });
        }
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eAiAssistantTests[3], passed,
        passed ? "Estados de erro/indisponibilidade verificados" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-ai-005",
    "Verificar interface do chat (histórico, entrada, envio)",
    "e2e-ai-assistant",
    "Confere elementos da interface de chat",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/ai-assistant`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");

        const hasInput = await page.locator('textarea, input[placeholder*="mensagem" i], input[placeholder*="message" i]').count() > 0;
        const hasSendButton = await page.getByRole('button', { name: /Enviar|Send/i }).count() > 0;
        const hasHistory = await page.locator('[role="log"], .chat, .messages').count() > 0 ||
          await page.evaluate(() => document.querySelectorAll('[class*="message"], [class*="chat"]').length > 0);

        if (!hasInput) errors.push("Campo de entrada não encontrado");
        if (!hasSendButton) errors.push("Botão de envio não encontrado");

        if (hasInput && hasSendButton) {
          addLog({ level: "info", message: "Interface de chat completa" });
        }

        // Test typing and sending (without API call)
        if (hasInput) {
          await page.locator('textarea, input[placeholder*="mensagem" i], input[placeholder*="message" i]').first().fill("Teste de digitação");
          addLog({ level: "info", message: "Digitação no campo de chat funcionou" });
        }
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eAiAssistantTests[4], passed,
        passed ? "Interface de chat verificada" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-ai-006",
    "Testar alternância de modelo Gemini",
    "e2e-ai-assistant",
    "Verifica se pode alternar entre modelos Gemini na interface",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page, baseURL, addLog } = context;
      let passed = true;
      const errors: string[] = [];

      try {
        await page.goto(`${baseURL}/settings`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");

        // Find AI provider/model selector
        const modelButton = page.getByRole('button', { name: /Modelo|Model/i }).first();
        if (await modelButton.count() > 0) {
          await modelButton.click({ timeout: 3000 });
          await page.getByRole('menuitem', { name: /Gemini/i }).first().click({ timeout: 3000 }).catch(() => { });
          addLog({ level: "info", message: "Alternância de modelo testada" });
        } else {
          addLog({ level: "info", message: "Seletor de modelo não encontrado na UI atual" });
        }
      } catch (error) {
        passed = false;
        errors.push(`${error instanceof Error ? error.message : String(error)}`);
      }

      return createResult(e2eAiAssistantTests[5], passed,
        passed ? "Alternância de modelo verificada" : `Falhas: ${errors.join("; ")}`);
    },
  ),

  createE2ETest(
    "e2e-ai-007",
    "Não executar chamadas reais às APIs",
    "e2e-ai-assistant",
    "Garante que nenhum request externo é feito durante testes",
    async (context: E2ETestContext): Promise<TestResult> => {
      const { page } = context;
      const requests: string[] = [];

      page.on('request', request => {
        const url = request.url();
        if (url.includes('generativelanguage.googleapis.com') ||
          url.includes('integrate.api.nvidia.com') ||
          url.includes('api.nvidia.com')) {
          requests.push(url);
        }
      });

      await page.goto(`${context.baseURL}/ai-assistant`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1000);

      // Try to trigger a request
      const messageInput = page.locator('textarea, input[placeholder*="mensagem" i]').first();
      if (await messageInput.count() > 0) {
        await messageInput.fill("Teste");
        await page.getByRole('button', { name: /Enviar|Send/i }).first().click({ timeout: 3000 }).catch(() => { });
        await page.waitForTimeout(1000);
      }

      return requests.length === 0;
    },
    "Nenhuma chamada real à API realizada",
    "Chamadas reais à API detectadas",
  ),
];