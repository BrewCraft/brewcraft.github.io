/** AI checks never read keys or invoke providers. */

import {
  DEFAULT_GEMINI_3_MODEL,
  GEMINI_3_FALLBACK_MODELS,
  GEMINI_3_LIVE_MODELS,
  GeminiErrorClassification,
  GeminiService,
  GEMINI_LIMITS,
  geminiLimiter,
  resolveGeminiModelName,
  parseRetryDelayMs,
} from "../../gemini";
import {
  DEFAULT_NVIDIA_MODEL,
  isKnownNvidiaModel,
} from "../../nvidia";
import { defaultSettings, normalizeSettings } from "../../settings-model";
import type { TestDefinition, TestResult } from "../types";

function result(test: TestDefinition, passed: boolean, details: string): TestResult {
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
  };
}

function blocked(test: TestDefinition, details: string): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status: "BLOCKED",
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet: false,
  };
}

function verifyConfigurationFixtures(): string {
  const providers = ["gemini", "nvidia"] as const;
  const geminiModels: readonly string[] = [
    ...GEMINI_3_FALLBACK_MODELS,
    ...GEMINI_3_LIVE_MODELS,
  ];
  const defaultFixture = normalizeSettings({});
  const geminiFixture = normalizeSettings({
    aiProvider: "gemini",
    geminiModel: DEFAULT_GEMINI_3_MODEL,
  });
  const nvidiaFixture = normalizeSettings({
    aiProvider: "nvidia",
    nvidiaModel: DEFAULT_NVIDIA_MODEL,
  });
  const invalidProviderFixture = normalizeSettings({ aiProvider: "fixture-invalid-provider" });
  const invalidGeminiFixture = normalizeSettings({ geminiModel: "fixture-invalid-model" });
  const invalidNvidiaFixture = normalizeSettings({ nvidiaModel: "fixture-invalid-model" });

  const valid =
    providers.includes(defaultSettings.aiProvider) &&
    providers.every((provider) => normalizeSettings({ aiProvider: provider }).aiProvider === provider) &&
    defaultFixture.aiProvider === defaultSettings.aiProvider &&
    invalidProviderFixture.aiProvider === defaultSettings.aiProvider &&
    geminiModels.includes(geminiFixture.geminiModel) &&
    isKnownNvidiaModel(nvidiaFixture.nvidiaModel) &&
    resolveGeminiModelName(invalidGeminiFixture.geminiModel) === DEFAULT_GEMINI_3_MODEL &&
    !isKnownNvidiaModel(invalidNvidiaFixture.nvidiaModel);

  if (!valid) throw new Error("A normalização ou validação de configuração IA divergiu dos fixtures.");
  return "Provedores, modelos padrão, fallback de provedor inválido e rejeição de modelos inválidos verificados com fixtures. Nenhuma configuração real, credencial ou API foi acessada.";
}

export const aiAssistantTests: TestDefinition[] = [
  {
    id: "ai-config-001",
    name: "Configuração do provedor de IA",
    module: "ai-assistant",
    description: "Valida provedores, modelos e normalização com fixtures isoladas, sem testar comunicação",
    prerequisites: [],
    isolated: true,
    run: async () => result(aiAssistantTests[0], true, verifyConfigurationFixtures()),
  },
  {
    id: "ai-gemini-key-002",
    name: "Validação de existência da chave Gemini",
    module: "ai-assistant",
    description: "Mantém a presença da chave bloqueada enquanto não existir indicador booleano isolado",
    prerequisites: [],
    isolated: true,
    run: async () => blocked(
      aiAssistantTests[1],
      "Bloqueado: readSettings retorna o objeto completo de preferências, que contém credenciais; não há accessor booleano isolado. Nenhuma configuração real ou chave foi consultada.",
    ),
  },
  {
    id: "ai-gemini-communication-003",
    name: "Comunicação com Gemini (opcional)",
    module: "ai-assistant",
    description: "Teste externo desabilitado; nenhum provedor é chamado",
    prerequisites: [],
    requiresApiKey: true,
    optional: true,
    run: async () => { throw new Error("Chamadas externas não fazem parte do runner isolado."); },
  },
  {
    id: "ai-rate-limit-004",
    name: "Rate limiting do Gemini",
    module: "ai-assistant",
    description: "Verifica parâmetros do limiter sem emitir requisições",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const limits = GEMINI_LIMITS;
      const wait = geminiLimiter.waitTime();
      const passed = limits.maxRequestsPerMinute > 0 && limits.minIntervalMs > 0 && wait >= 0;
      return result(aiAssistantTests[3], passed, `Limites configurados (${limits.maxRequestsPerMinute}/min); nenhuma requisição foi feita.`);
    },
  },
  {
    id: "ai-error-handling-005",
    name: "Classificação de erros e retry delay",
    module: "ai-assistant",
    description: "Verifica classificações exportadas e parsing de intervalo sem chamada externa",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const classifications = ["MODEL_LIMIT", "GLOBAL_QUOTA", "SERVICE_OVERLOAD", "AUTH_INVALID", "NOT_FOUND", "IMAGE_NOT_SUPPORTED", "OTHER"];
      const allPresent = classifications.every((key) => key in GeminiErrorClassification);
      const delayParsed = parseRetryDelayMs({ retryAfter: 2 }) === 2000;
      return result(aiAssistantTests[4], allPresent && delayParsed, "Classificações e conversão de retry delay verificadas sem usar credenciais.");
    },
  },
  {
    id: "ai-streaming-006",
    name: "Suporte a streaming",
    module: "ai-assistant",
    description: "Verifica a presença do método sem instanciar um cliente ou chamar o provedor",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const available = typeof GeminiService.prototype.chatStream === "function";
      return result(aiAssistantTests[5], available, available ? "Método disponível; nenhum cliente foi instanciado." : "Método ausente.");
    },
  },
];
