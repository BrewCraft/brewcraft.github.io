import { getNvidiaBaseUrl } from "./nvidia";
import { buildBrewCraftSystemPrompt } from "./ai-copilot";

export type AIModelProvider = "gemini" | "nvidia";

export type AIModelCapability =
  | "chat"
  | "reasoning"
  | "image"
  | "audio"
  | "transcription"
  | "embeddings"
  | "multimodal"
  | "other";

export type AIModelStatus =
  | "discovered"
  | "tested_ok"
  | "unavailable"
  | "auth_error"
  | "quota_exceeded"
  | "network_error"
  | "invalid_response"
  | "incompatible";

export type AiTaskProfile = "fast" | "analysis" | "vision" | "second-opinion";

export interface ModelValidationResult {
  ok: boolean;
  status: AIModelStatus;
  httpStatus?: number;
  error?: string;
  latencyMs?: number;
  responsePreview?: string;
  model: string;
  provider: AIModelProvider;
  testedAt: number;
}

export interface AIModelMeta {
  supportedGenerationMethods?: string[];
  supportedActions?: string[];
}

export interface AIModelInfo {
  id: string;
  provider: AIModelProvider;
  displayName?: string;
  capabilities: AIModelCapability[];
  status: AIModelStatus;
  validation?: ModelValidationResult;
  meta?: AIModelMeta;
}

export interface AIModelRegistry {
  models: AIModelInfo[];
  updatedAt: number;
}

export const AI_MODEL_REGISTRY_CACHE_KEY = "brewcraft-ai-model-registry";

const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const VALIDATION_PROMPT = "teste de conectividade";
const VALIDATION_MAX_OUTPUT_TOKENS = 128;

const NON_CHAT_PATTERN = /(imagen|image|tts|transcri|embed|omni|vl|vision|live|music|video)/i;
const REASONING_PATTERN = /reasoning/i;

export function classifyAIModel(provider: AIModelProvider, id: string, displayName?: string, meta?: AIModelMeta): AIModelInfo {
  const cleanId = id.trim().replace(/^models\//, "") || id.trim();
  const capabilities: AIModelCapability[] = [];
  const nameIsTextModel = !NON_CHAT_PATTERN.test(cleanId);
  const metaSaysText = (meta?.supportedActions ?? []).some((a) => /generateContent|generateMessage/.test(a)) ||
    (meta?.supportedGenerationMethods ?? []).some((m) => /generateContent|generateMessage/.test(m));
  if (nameIsTextModel || metaSaysText) capabilities.push("chat");
  if (REASONING_PATTERN.test(cleanId)) capabilities.push("reasoning");
  if (/imagen|image/.test(cleanId)) capabilities.push("image");
  if (/tts/.test(cleanId)) capabilities.push("audio");
  if (/transcri/.test(cleanId)) capabilities.push("transcription");
  if (/embed/.test(cleanId)) capabilities.push("embeddings");
  if (/omni|vl|vision|live/.test(cleanId)) capabilities.push("multimodal");
  if (capabilities.length === 0) capabilities.push("other");
  const status: AIModelStatus = capabilities.includes("chat") ? "discovered" : (capabilities.length > 0 ? "incompatible" : "discovered");
  return {
    id: cleanId,
    provider,
    displayName: displayName && displayName.trim() ? displayName.trim() : undefined,
    capabilities,
    status,
    meta,
  };
}

export function isChatCapable(model: AIModelInfo): boolean {
  return model.capabilities.includes("chat");
}

export function getChatReadyModels(registry: AIModelRegistry): AIModelInfo[] {
  return registry.models.filter((m) => isChatCapable(m) && m.status === "tested_ok");
}

const SAFE_FALLBACK_MODEL_IDS: Record<AIModelProvider, string[]> = {
  gemini: ["gemini-flash-latest", "gemini-2.5-flash", "gemini-pro-latest"],
  nvidia: ["nvidia/nemotron-3.5-lightning-30b-a3b"],
};

const CURATED_NVIDIA_MODEL_IDS = [
  "nvidia/nemotron-3.5-lightning-30b-a3b",
  "moonshotai/kimi-k3.1-pro",
  "qwen/qwen4-35b-a3b",
];

const NON_SELECTABLE_STATUSES: ReadonlySet<AIModelStatus> = new Set<AIModelStatus>([
  "unavailable",
  "auth_error",
  "incompatible",
]);

export function getModelOptionsForProvider(registry: AIModelRegistry | null, provider: AIModelProvider): string[] {
  if (!registry) return [...SAFE_FALLBACK_MODEL_IDS[provider]];
  const providerModels = registry.models.filter((m) => m.provider === provider);
  const ready = providerModels.filter((m) => isChatCapable(m) && m.status === "tested_ok");
  if (ready.length > 0) return ready.map((m) => m.id);
  if (provider === "nvidia") {
    const selectable = providerModels.filter((m) => isChatCapable(m) && !NON_SELECTABLE_STATUSES.has(m.status));
    const byId = new Map<string, AIModelInfo>();
    for (const m of selectable) byId.set(m.id, m);
    const options: string[] = [];
    for (const id of CURATED_NVIDIA_MODEL_IDS) {
      const model = byId.get(id) ?? selectable.find((m) => m.id.replace(/^nvidia\//, "") === id.replace(/^nvidia\//, ""));
      if (!model || options.includes(model.id)) continue;
      options.push(model.id);
    }
    if (options.length > 0) return options;
    return [...SAFE_FALLBACK_MODEL_IDS[provider]];
  }
  const discovered = providerModels.filter((m) => isChatCapable(m) && m.status === "discovered");
  if (discovered.length > 0) return discovered.map((m) => m.id);
  return [...SAFE_FALLBACK_MODEL_IDS[provider]];
}

export function parseGeminiModelList(payload: unknown): Array<{ id: string; displayName?: string; meta?: AIModelMeta }> {
  if (!payload || typeof payload !== "object") return [];
  const models = (payload as Record<string, unknown>).models;
  if (!Array.isArray(models)) return [];
  const result: Array<{ id: string; displayName?: string; meta?: AIModelMeta }> = [];
  for (const raw of models) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    const name = String(record.name ?? "").trim();
    if (!name) continue;
    const id = name.split("/").pop() || name;
    if (result.some((r) => r.id === id)) continue;
    const meta: AIModelMeta = {};
    if (Array.isArray(record.supportedGenerationMethods)) meta.supportedGenerationMethods = record.supportedGenerationMethods.map((v) => String(v));
    if (Array.isArray(record.supportedActions)) meta.supportedActions = record.supportedActions.map((v) => String(v));
    const displayName = typeof record.displayName === "string" ? record.displayName : undefined;
    result.push({ id, displayName, meta: Object.keys(meta).length > 0 ? meta : undefined });
  }
  return result;
}

export function parseNvidiaModelList(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as Record<string, unknown>).data;
  if (!Array.isArray(data)) return [];
  const result: string[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue;
    const id = String((raw as Record<string, unknown>).id ?? "").trim();
    if (!id || result.includes(id)) continue;
    result.push(id);
  }
  return result;
}

export async function fetchGeminiModelList(apiKey: string, fetchImpl?: typeof fetch): Promise<Array<{ id: string; displayName?: string; meta?: AIModelMeta }>> {
  if (!apiKey) throw new Error("Chave da API Gemini não configurada");
  const response = await (fetchImpl ?? fetch)(`${DEFAULT_GEMINI_BASE_URL}/models?key=${encodeURIComponent(apiKey)}`);
  if (!response.ok) throw new Error(`Falha ao listar modelos Gemini (HTTP ${response.status})`);
  const payload = await response.json();
  return parseGeminiModelList(payload);
}

function getNvidiaBaseUrlOrNull(): string | null {
  try {
    return getNvidiaBaseUrl();
  } catch {
    return null;
  }
}

export async function fetchNvidiaModelList(apiKey: string, fetchImpl?: typeof fetch): Promise<string[]> {
  if (!apiKey) throw new Error("Chave da API NVIDIA não configurada");
  const baseUrl = getNvidiaBaseUrlOrNull();
  if (!baseUrl) throw new Error("NVIDIA NIM indisponível: configure VITE_NVIDIA_API_URL (backend HTTPS) ou execute em ambiente de desenvolvimento com o proxy local.");
  const response = await (fetchImpl ?? fetch)(`${baseUrl}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) throw new Error(`Falha ao listar modelos NVIDIA (HTTP ${response.status})`);
  const payload = await response.json();
  return parseNvidiaModelList(payload);
}

interface ModelRequestOutcome {
  ok: boolean;
  status: AIModelStatus;
  httpStatus?: number;
  error?: string;
  text?: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAbortError(error: unknown): boolean {
  return Boolean(error) && (error instanceof DOMException ? error.name === "AbortError" : (error instanceof Error && error.name === "AbortError"));
}

function httpErrorOutcome(response: Response): ModelRequestOutcome {
  const status = response.status;
  if (status === 401 || status === 403) {
    return { ok: false, status: "auth_error", httpStatus: status, error: `HTTP ${status}: chave inválida ou sem permissão` };
  }
  if (status === 404 || status === 410) {
    return { ok: false, status: "unavailable", httpStatus: status, error: `HTTP ${status}: modelo não existe ou foi descontinuado` };
  }
  if (status === 429) {
    return { ok: false, status: "quota_exceeded", httpStatus: status, error: "HTTP 429: limite de cota excedido" };
  }
  if (status >= 500) {
    return { ok: false, status: "network_error", httpStatus: status, error: `HTTP ${status}: falha temporária do serviço` };
  }
  return { ok: false, status: "invalid_response", httpStatus: status, error: `HTTP ${status}` };
}

async function requestModelText(model: AIModelInfo, options: ValidateModelOptions): Promise<ModelRequestOutcome> {
  if (model.provider === "gemini") {
    if (!options.apiKey) {
      return { ok: false, status: "unavailable", error: "Chave da API Gemini não configurada" };
    }
    const base = options.baseUrl ?? DEFAULT_GEMINI_BASE_URL;
    const url = `${base}/models/${encodeURIComponent(model.id)}:generateContent`;
    let response: Response;
    try {
      response = await (options.fetchImpl ?? fetch)(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": options.apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: options.prompt ?? VALIDATION_PROMPT }] }],
          config: { generationConfig: { maxOutputTokens: VALIDATION_MAX_OUTPUT_TOKENS } },
        }),
        signal: options.signal,
      });
    } catch (error) {
      if (isAbortError(error)) return { ok: false, status: "network_error", error: "Timeout: requisição excedeu o tempo limite" };
      return { ok: false, status: "network_error", error: errorMessage(error) };
    }
    if (!response.ok) return httpErrorOutcome(response);
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      return { ok: false, status: "invalid_response", error: "Resposta sem JSON" };
    }
    const candidate = (data as { candidates?: Array<Record<string, unknown>> })?.candidates?.[0];
    const parts = ((candidate as { content?: { parts?: Array<Record<string, unknown>> } })?.content ?? {}).parts ?? [];
    const text = parts.map((p) => String(p.text ?? "")).join("").trim();
    if (!text) {
      return { ok: false, status: "invalid_response", error: "Resposta sem conteúdo de texto" };
    }
    return { ok: true, status: "tested_ok", text };
  }

  if (!options.apiKey) {
    return { ok: false, status: "unavailable", error: "Chave da API NVIDIA não configurada" };
  }
  let base = options.baseUrl ?? null;
  if (!base) {
    base = getNvidiaBaseUrlOrNull();
  }
  if (!base) {
    return { ok: false, status: "unavailable", error: "NVIDIA NIM indisponível: configure VITE_NVIDIA_API_URL (backend HTTPS) ou execute em ambiente de desenvolvimento com o proxy local." };
  }
  const baseUrl = base;
  let response: Response;
  try {
    response = await (options.fetchImpl ?? fetch)(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.apiKey}` },
      body: JSON.stringify({
        model: model.id,
        messages: [
          { role: "system", content: buildBrewCraftSystemPrompt() },
          { role: "user", content: options.prompt ?? VALIDATION_PROMPT },
        ],
        temperature: 0.7,
        max_tokens: 4096,
        stream: false,
      }),
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) return { ok: false, status: "network_error", error: "Timeout: requisição excedeu o tempo limite" };
    return { ok: false, status: "network_error", error: errorMessage(error) };
  }
  if (!response.ok) return httpErrorOutcome(response);
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return { ok: false, status: "invalid_response", error: "Resposta sem JSON" };
  }
  const choices = (data as { choices?: Array<Record<string, unknown>> })?.choices ?? [];
  const message = (choices[0] as Record<string, unknown> | undefined)?.message;
  const rawContent = typeof (message as Record<string, unknown> | undefined)?.content === "string"
    ? String((message as Record<string, unknown>).content)
    : "";
  const rawReasoning = typeof (message as Record<string, unknown> | undefined)?.reasoning_content === "string"
    ? String((message as Record<string, unknown>).reasoning_content)
    : "";
  const text = rawContent.trim() || rawReasoning.trim();
  if (!text) {
    return { ok: false, status: "invalid_response", error: "Resposta sem conteúdo de texto" };
  }
  return { ok: true, status: "tested_ok", text };
}

export interface ValidateModelOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  prompt?: string;
}

export async function validateModel(model: AIModelInfo, options: ValidateModelOptions = {}): Promise<ModelValidationResult> {
  const startedAt = Date.now();
  const outcome = await requestModelText(model, options);
  const result: ModelValidationResult = {
    ok: outcome.ok,
    status: outcome.status,
    httpStatus: outcome.httpStatus,
    error: outcome.error,
    latencyMs: Date.now() - startedAt,
    model: model.id,
    provider: model.provider,
    testedAt: startedAt,
  };
  if (outcome.text) result.responsePreview = outcome.text.slice(0, 200);
  return result;
}

export function readRegistryCache(): AIModelRegistry | null {
  try {
    const raw = localStorage.getItem(AI_MODEL_REGISTRY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AIModelRegistry;
    if (!parsed || !Array.isArray(parsed.models)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeRegistryCache(registry: AIModelRegistry): void {
  try {
    localStorage.setItem(AI_MODEL_REGISTRY_CACHE_KEY, JSON.stringify(registry));
  } catch {
    // ignore storage errors
  }
}

export function isRegistryCacheFresh(registry: AIModelRegistry, ttlMs: number = 12 * 60 * 60 * 1000): boolean {
  return Date.now() - registry.updatedAt < ttlMs;
}

export interface LoadAiModelRegistryOptions {
  force?: boolean;
  geminiApiKey?: string;
  nvidiaApiKey?: string;
  fetchImpl?: typeof fetch;
}

export async function loadAiModelRegistry(options: LoadAiModelRegistryOptions = {}): Promise<AIModelRegistry> {
  const cached = readRegistryCache();
  if (!options.force && cached && isRegistryCacheFresh(cached)) return cached;
  const models: AIModelInfo[] = [];
  const seen = new Set<string>();
  if (options.geminiApiKey) {
    try {
      const list = await fetchGeminiModelList(options.geminiApiKey, options.fetchImpl);
      for (const item of list) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        models.push(classifyAIModel("gemini", item.id, item.displayName, item.meta));
      }
    } catch {
      // keep cached models for gemini if the request fails
    }
  }
  if (options.nvidiaApiKey) {
    try {
      const list = await fetchNvidiaModelList(options.nvidiaApiKey, options.fetchImpl);
      for (const id of list) {
        if (seen.has(id)) continue;
        seen.add(id);
        models.push(classifyAIModel("nvidia", id));
      }
    } catch {
      // keep cached models for nvidia if the request fails
    }
  }
  const base = cached?.models ?? [];
  const merged = [...models];
  for (const existing of base) {
    if (!merged.some((m) => m.id === existing.id)) merged.push(existing);
  }
  const registry: AIModelRegistry = { models: merged, updatedAt: Date.now() };
  writeRegistryCache(registry);
  return registry;
}

export interface RunModelValidationOptions {
  provider: AIModelProvider;
  modelId: string;
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  prompt?: string;
  signal?: AbortSignal;
}

export async function runModelValidation(options: RunModelValidationOptions): Promise<ModelValidationResult> {
  const registry = readRegistryCache() ?? { models: [], updatedAt: Date.now() };
  let model = registry.models.find((m) => m.id === options.modelId && m.provider === options.provider);
  if (!model) {
    model = classifyAIModel(options.provider, options.modelId);
    registry.models.push(model);
  }
  let result: ModelValidationResult;
  if (!options.apiKey) {
    result = {
      ok: false,
      status: "unavailable",
      error: "Chave da API não configurada",
      model: model.id,
      provider: model.provider,
      testedAt: Date.now(),
    };
  } else {
    result = await validateModel(model, {
      apiKey: options.apiKey,
      baseUrl: options.baseUrl,
      fetchImpl: options.fetchImpl,
      prompt: options.prompt,
      signal: options.signal,
    });
  }
  model.status = result.ok ? "tested_ok" : result.status;
  model.validation = result;
  registry.updatedAt = Date.now();
  writeRegistryCache(registry);
  return result;
}

function firstOrNull(list: AIModelInfo[]): AIModelInfo | null {
  return list.length > 0 ? list[0] : null;
}

export function pickModelForTask(profile: AiTaskProfile, registry: AIModelRegistry | null): AIModelInfo | null {
  if (!registry) return null;
  const tested = getChatReadyModels(registry);
  const discovered = registry.models.filter((m) => m.status === "discovered");
  switch (profile) {
    case "fast": {
      const flashOf = (list: AIModelInfo[]) => list.filter((m) => m.provider === "gemini" && /-flash/.test(m.id));
      return firstOrNull(flashOf(tested)) ?? firstOrNull(flashOf(discovered)) ?? firstOrNull(tested) ?? firstOrNull(discovered) ?? null;
    }
    case "analysis": {
      const proOf = (list: AIModelInfo[]) => list.filter((m) => m.provider === "gemini" && /-pro/.test(m.id));
      const flashOf = (list: AIModelInfo[]) => list.filter((m) => m.provider === "gemini" && /-flash/.test(m.id));
      return firstOrNull(proOf(tested)) ?? firstOrNull(proOf(discovered)) ?? firstOrNull(flashOf(tested)) ?? firstOrNull(flashOf(discovered)) ?? firstOrNull(tested) ?? firstOrNull(discovered) ?? null;
    }
    case "vision": {
      const withMultimodal = registry.models.filter((m) => m.capabilities.includes("multimodal"));
      const testedMultimodal = withMultimodal.filter((m) => m.status === "tested_ok");
      return firstOrNull(testedMultimodal) ?? firstOrNull(withMultimodal) ?? null;
    }
    case "second-opinion": {
      const nvidiaChat = (list: AIModelInfo[]) => list.filter((m) => m.provider === "nvidia" && isChatCapable(m));
      const priority = ["nvidia/nemotron-3.5-lightning-30b-a3b", "moonshotai/kimi-k3.1-pro", "qwen/qwen4-35b-a3b"];
      const byPriority = (list: AIModelInfo[]) => [...list].sort((a, b) => {
        const ai = priority.indexOf(a.id);
        const bi = priority.indexOf(b.id);
        return (ai === -1 ? priority.length : ai) - (bi === -1 ? priority.length : bi);
      });
      return firstOrNull(byPriority(nvidiaChat(tested))) ?? firstOrNull(byPriority(nvidiaChat(discovered))) ?? null;
    }
  }
}
