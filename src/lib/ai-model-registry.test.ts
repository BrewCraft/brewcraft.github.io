/// <reference types="node" />
import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import {
  classifyAIModel,
  isChatCapable,
  getChatReadyModels,
  parseGeminiModelList,
  parseNvidiaModelList,
  validateModel,
  fetchNvidiaModelList,
  loadAiModelRegistry,
  runModelValidation,
  readRegistryCache,
  writeRegistryCache,
  isRegistryCacheFresh,
  pickModelForTask,
  getModelOptionsForProvider,
  type AIModelInfo,
  type AIModelStatus,
  type AIModelCapability,
} from "./ai-model-registry";

function installLocalStorage() {
  const store: Record<string, string> = {};
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => { store[k] = String(v); },
    removeItem: (k: string) => { delete store[k]; },
  };
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function geminiOkResponse() {
  return jsonResponse({ candidates: [{ content: { parts: [{ text: "resposta valida" }] } }] });
}

function geminiEmptyResponse() {
  return jsonResponse({ candidates: [] });
}

function nvidiaOkResponse() {
  return jsonResponse({ choices: [{ message: { content: "resposta nvidia" } }] });
}

describe("classifyAIModel", () => {
  test("modelo de texto Gemini é chat", () => {
    const model = classifyAIModel("gemini", "gemini-3.6-flash");
    assert.ok(model.capabilities.includes("chat"));
    assert.ok(!model.capabilities.includes("image"));
    assert.equal(model.status, "discovered");
  });

  test("modelo de imagem não é chat e é incompatível", () => {
    const model = classifyAIModel("gemini", "imagen-3-pro");
    assert.ok(model.capabilities.includes("image"));
    assert.ok(!model.capabilities.includes("chat"));
    assert.equal(model.status, "incompatible");
  });

  test("metadados da API podem declarar capacidade de chat", () => {
    const model = classifyAIModel("gemini", "models/gemini-3.5-flash", "Gemini 3.5 Flash", {
      supportedActions: ["generateContent"],
    });
    assert.ok(model.capabilities.includes("chat"));
  });

  test("modelo TTS não é chat", () => {
    const model = classifyAIModel("gemini", "gemini-tts");
    assert.ok(model.capabilities.includes("audio"));
    assert.ok(!model.capabilities.includes("chat"));
  });

  test("modelo NVIDIA Omni é multimodal e não chat", () => {
    const model = classifyAIModel("nvidia", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning");
    assert.ok(model.capabilities.includes("multimodal"));
    assert.ok(model.capabilities.includes("reasoning"));
    assert.ok(!model.capabilities.includes("chat"));
  });

  test("modelo de raciocínio inclui reasoning", () => {
    const model = classifyAIModel("nvidia", "nvidia/some-model-reasoning");
    assert.ok(model.capabilities.includes("reasoning"));
  });
});

describe("parseGeminiModelList / parseNvidiaModelList", () => {
  test("parseGeminiModelList extrai ids e displayNames", () => {
    const list = parseGeminiModelList({
      models: [
        { name: "models/gemini-3.6-flash", displayName: "Gemini 3.6 Flash" },
        { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro" },
      ],
    });
    assert.equal(list.length, 2);
    assert.equal(list[0].id, "gemini-3.6-flash");
    assert.equal(list[0].displayName, "Gemini 3.6 Flash");
    assert.equal(list[1].id, "gemini-2.5-pro");
    assert.equal(list[0].meta?.supportedActions, undefined);
  });

  test("parseNvidiaModelList extrai ids sem duplicar", () => {
    const list = parseNvidiaModelList({ data: [{ id: "a" }, { id: "b" }, { id: "a" }] });
    assert.deepEqual(list, ["a", "b"]);
  });
});

describe("validateModel - Gemini", () => {
  test("sucesso com texto", async () => {
    const model = classifyAIModel("gemini", "gemini-3.6-flash");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => geminiOkResponse()) as typeof fetch,
    });
    assert.ok(result.ok);
    assert.equal(result.status, "tested_ok");
    assert.equal(result.responsePreview, "resposta valida");
  });

  test("401 -> auth_error", async () => {
    const model = classifyAIModel("gemini", "gemini-3.6-flash");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => jsonResponse({}, 401)) as typeof fetch,
    });
    assert.ok(!result.ok);
    assert.equal(result.status, "auth_error");
  });

  test("404 -> unavailable", async () => {
    const model = classifyAIModel("gemini", "gemini-3.6-flash");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => jsonResponse({}, 404)) as typeof fetch,
    });
    assert.ok(!result.ok);
    assert.equal(result.status, "unavailable");
  });

  test("429 -> quota_exceeded", async () => {
    const model = classifyAIModel("gemini", "gemini-3.6-flash");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => jsonResponse({}, 429)) as typeof fetch,
    });
    assert.ok(!result.ok);
    assert.equal(result.status, "quota_exceeded");
  });

  test("500 -> network_error", async () => {
    const model = classifyAIModel("gemini", "gemini-3.6-flash");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => jsonResponse({}, 500)) as typeof fetch,
    });
    assert.ok(!result.ok);
    assert.equal(result.status, "network_error");
  });

  test("resposta sem conteúdo -> invalid_response", async () => {
    const model = classifyAIModel("gemini", "gemini-3.6-flash");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => geminiEmptyResponse()) as typeof fetch,
    });
    assert.ok(!result.ok);
    assert.equal(result.status, "invalid_response");
  });

  test("falha de rede -> network_error", async () => {
    const model = classifyAIModel("gemini", "gemini-3.6-flash");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => { throw new Error("boom"); }) as typeof fetch,
    });
    assert.ok(!result.ok);
    assert.equal(result.status, "network_error");
  });
});

describe("validateModel - NVIDIA", () => {
  test("sucesso com texto", async () => {
    const model = classifyAIModel("nvidia", "nvidia/foo");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => nvidiaOkResponse()) as typeof fetch,
    });
    assert.ok(result.ok);
    assert.equal(result.status, "tested_ok");
    assert.equal(result.responsePreview, "resposta nvidia");
  });

  test("401 -> auth_error", async () => {
    const model = classifyAIModel("nvidia", "nvidia/foo");
    const result = await validateModel(model, {
      apiKey: "k",
      fetchImpl: (async () => jsonResponse({}, 401)) as typeof fetch,
    });
    assert.ok(!result.ok);
    assert.equal(result.status, "auth_error");
  });
});

describe("fetchNvidiaModelList usa a base URL configurada em nvidia.ts", () => {
  test("a URL de listagem começa com o base do proxy local", async () => {
    let requestedUrl = "";
    const fetchImpl = (async (url: string | URL | Request) => {
      requestedUrl = String(url);
      return jsonResponse({ data: [{ id: "nvidia/foo" }] });
    }) as typeof fetch;
    const list = await fetchNvidiaModelList("k", fetchImpl);
    assert.deepEqual(list, ["nvidia/foo"]);
    assert.ok(requestedUrl.includes("/api/nvidia/v1/models"), `URL inesperada: ${requestedUrl}`);
  });
});

describe("loadAiModelRegistry + getChatReadyModels", () => {
  test("carrega modelos do Gemini e não expõe como chat-ready antes da validação", async () => {
    installLocalStorage();
    const fetchImpl = (async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("/models?")) {
        return jsonResponse({
          models: [
            { name: "models/gemini-3.6-flash", displayName: "Gemini 3.6 Flash" },
            { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro" },
            { name: "models/imagen-3-pro", displayName: "Imagen 3 Pro" },
          ],
        });
      }
      return jsonResponse({});
    }) as typeof fetch;
    const registry = await loadAiModelRegistry({ geminiApiKey: "k", fetchImpl });
    assert.equal(registry.models.length, 3);
    const chatReady = getChatReadyModels(registry);
    assert.equal(chatReady.length, 0);
    const flash = registry.models.find((m) => m.id === "gemini-3.6-flash");
    assert.ok(flash);
    assert.ok(flash!.capabilities.includes("chat"));
    const imagen = registry.models.find((m) => m.id === "imagen-3-pro");
    assert.ok(imagen);
    assert.ok(!imagen!.capabilities.includes("chat"));
  });

  test("runModelValidation marca modelo como tested_ok e o inclui em chat-ready", async () => {
    installLocalStorage();
    const fetchImpl = (async () => geminiOkResponse()) as typeof fetch;
    const result = await runModelValidation({
      provider: "gemini",
      modelId: "gemini-3.6-flash",
      apiKey: "k",
      fetchImpl,
    });
    assert.ok(result.ok);
    assert.equal(result.status, "tested_ok");
    const registry = await loadAiModelRegistry({ force: true, fetchImpl: (async () => jsonResponse({ models: [] })) as typeof fetch });
    const chatReady = getChatReadyModels(registry);
    assert.equal(chatReady.length, 1);
    assert.equal(chatReady[0].id, "gemini-3.6-flash");
  });
});

describe("cache da registry", () => {
  test("writeRegistryCache/readRegistryCache/isRegistryCacheFresh", () => {
    installLocalStorage();
    const registry = { models: [], updatedAt: Date.now() };
    writeRegistryCache(registry);
    const read = readRegistryCache();
    assert.ok(read);
    assert.equal(isRegistryCacheFresh(read!), true);
  });
});

function makeModel(id: string, provider: "gemini" | "nvidia", capabilities: AIModelCapability[], status: AIModelStatus): AIModelInfo {
  return { id, provider, capabilities, status };
}

describe("pickModelForTask", () => {
  test("fast prioriza Gemini Flash validado", () => {
    const registry = {
      models: [
        makeModel("gemini-3.6-flash", "gemini", ["chat"], "tested_ok"),
        makeModel("gemini-2.5-pro", "gemini", ["chat"], "tested_ok"),
      ],
      updatedAt: Date.now(),
    };
    const picked = pickModelForTask("fast", registry);
    assert.equal(picked?.id, "gemini-3.6-flash");
  });

  test("analysis prioriza Gemini Pro com fallback para Flash", () => {
    const registry = {
      models: [
        makeModel("gemini-3.6-flash", "gemini", ["chat"], "tested_ok"),
        makeModel("gemini-2.5-pro", "gemini", ["chat"], "discovered"),
      ],
      updatedAt: Date.now(),
    };
    const picked = pickModelForTask("analysis", registry);
    assert.equal(picked?.id, "gemini-2.5-pro");
  });

  test("vision prioriza modelos multimodal", () => {
    const registry = {
      models: [
        makeModel("gemini-3.6-flash", "gemini", ["chat"], "tested_ok"),
        makeModel("nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia", ["multimodal"], "tested_ok"),
      ],
      updatedAt: Date.now(),
    };
    const picked = pickModelForTask("vision", registry);
    assert.equal(picked?.id, "nvidia/nemotron-3.5-super-vl-120b-a12b");
  });

  test("second-opinion prioriza ordem das preferências NVIDIA", () => {
    const registry = {
      models: [
        makeModel("nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia", ["chat"], "tested_ok"),
        makeModel("moonshotai/kimi-k3.1-pro", "nvidia", ["chat"], "tested_ok"),
        makeModel("qwen/qwen4-35b-a3b", "nvidia", ["chat"], "discovered"),
      ],
      updatedAt: Date.now(),
    };
    const picked = pickModelForTask("second-opinion", registry);
    assert.equal(picked?.id, "nvidia/nemotron-3.5-lightning-30b-a3b");
  });

  test("fallback para modelos discovered quando nenhum testado", () => {
    const registry = {
      models: [makeModel("gemini-2.5-flash", "gemini", ["chat"], "discovered")],
      updatedAt: Date.now(),
    };
    const picked = pickModelForTask("fast", registry);
    assert.equal(picked?.id, "gemini-2.5-flash");
  });

  test("retorna null quando não há modelos", () => {
    assert.equal(pickModelForTask("fast", { models: [], updatedAt: Date.now() }), null);
    assert.equal(pickModelForTask("fast", null), null);
  });
});

describe("getModelOptionsForProvider", () => {
  test("usa apenas modelos tested_ok quando existirem", () => {
    const registry = {
      models: [
        makeModel("gemini-3.6-flash", "gemini", ["chat"], "tested_ok"),
        makeModel("gemini-2.5-pro", "gemini", ["chat"], "discovered"),
        makeModel("imagen-3-pro", "gemini", ["image"], "discovered"),
      ],
      updatedAt: Date.now(),
    };
    const options = getModelOptionsForProvider(registry, "gemini");
    assert.deepEqual(options, ["gemini-3.6-flash"]);
  });

  test("sem tested_ok, lista apenas modelos descobertos seguros (chat-capable)", () => {
    const registry = {
      models: [
        makeModel("gemini-2.5-flash", "gemini", ["chat"], "discovered"),
        makeModel("imagen-3-pro", "gemini", ["image"], "discovered"),
        makeModel("gemini-3.6-flash", "gemini", ["chat"], "unavailable"),
      ],
      updatedAt: Date.now(),
    };
    const options = getModelOptionsForProvider(registry, "gemini");
    assert.deepEqual(options, ["gemini-2.5-flash"]);
  });

  test("registry sem modelos do provedor retorna fallback seguro", () => {
    const registry = { models: [makeModel("nvidia/x", "nvidia", ["chat"], "discovered")], updatedAt: Date.now() };
    assert.deepEqual(getModelOptionsForProvider(registry, "gemini"), ["gemini-flash-latest", "gemini-2.5-flash", "gemini-pro-latest"]);
  });
});

describe("getModelOptionsForProvider - curadoria NVIDIA", () => {
  test("sem tested_ok, lista apenas modelos curados seguros do NVIDIA", () => {
    const registry = {
      models: [
        makeModel("nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia", ["chat"], "discovered"),
        makeModel("nvidia/nemotron-3-ultra-550b-a55b", "nvidia", ["chat"], "discovered"),
        makeModel("moonshotai/kimi-k3.1-pro", "nvidia", ["chat"], "discovered"),
        makeModel("qwen/qwen4-35b-a3b", "nvidia", ["chat"], "discovered"),
      ],
      updatedAt: Date.now(),
    };
    assert.deepEqual(getModelOptionsForProvider(registry, "nvidia"), [
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "moonshotai/kimi-k3.1-pro",
      "qwen/qwen4-35b-a3b",
    ]);
  });

  test("modelos NVIDIA com status inválido são excluídos da lista curada", () => {
    const registry = {
      models: [
        makeModel("nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia", ["chat"], "discovered"),
        makeModel("nvidia/nemotron-3-ultra-550b-a55b", "nvidia", ["chat"], "unavailable"),
        makeModel("moonshotai/kimi-k3.1-pro", "nvidia", ["chat"], "auth_error"),
        makeModel("qwen/qwen4-35b-a3b", "nvidia", ["chat"], "discovered"),
      ],
      updatedAt: Date.now(),
    };
    assert.deepEqual(getModelOptionsForProvider(registry, "nvidia"), [
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "qwen/qwen4-35b-a3b",
    ]);
  });

  test("cuando não há tested_ok nem modelos curados no registry, cai para fallback seguro", () => {
    const registry = {
      models: [
        makeModel("nvidia/nemotron-3-ultra-550b-a55b", "nvidia", ["chat"], "discovered"),
      ],
      updatedAt: Date.now(),
    };
    assert.deepEqual(getModelOptionsForProvider(registry, "nvidia"), ["nvidia/nemotron-3.5-lightning-30b-a3b"]);
  });
});

describe("getModelOptionsForProvider - fallback seguro", () => {
  test("registry nula retorna lista mínima segura (Gemini)", () => {
    assert.deepEqual(getModelOptionsForProvider(null, "gemini"), ["gemini-flash-latest", "gemini-2.5-flash", "gemini-pro-latest"]);
  });

  test("registry nula retorna lista mínima segura (NVIDIA)", () => {
    assert.deepEqual(getModelOptionsForProvider(null, "nvidia"), ["nvidia/nemotron-3.5-lightning-30b-a3b"]);
  });

  test("registry com todos os modelos em erro retorna lista mínima segura", () => {
    const registry = {
      models: [
        makeModel("gemini-3.6-flash", "gemini", ["chat"], "unavailable"),
        makeModel("nvidia/bad", "nvidia", ["chat"], "auth_error"),
      ],
      updatedAt: Date.now(),
    };
    assert.deepEqual(getModelOptionsForProvider(registry, "gemini"), ["gemini-flash-latest", "gemini-2.5-flash", "gemini-pro-latest"]);
    assert.deepEqual(getModelOptionsForProvider(registry, "nvidia"), ["nvidia/nemotron-3.5-lightning-30b-a3b"]);
  });
});
