import { filterGemini3TextModels, GEMINI_3_FALLBACK_MODELS, GEMINI_3_LIVE_MODELS } from "./gemini";
import { fetchModels, NVIDIA_KNOWN_MODELS } from "./nvidia";

export const MODEL_CACHE_KEY = "brewcraft-model-cache";
export const MODEL_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

export type CloudProviderId = "gemini" | "nvidia";

export interface ModelCatalog {
  gemini: string[];
  nvidia: string[];
  updatedAt: number;
}

export function defaultModelCatalog(): ModelCatalog {
  const gemini = Array.from(new Set([...GEMINI_3_FALLBACK_MODELS, ...GEMINI_3_LIVE_MODELS]));
  return {
    gemini,
    nvidia: [...NVIDIA_KNOWN_MODELS],
    updatedAt: 0,
  };
}

export function readModelCache(): ModelCatalog | null {
  try {
    const raw = localStorage.getItem(MODEL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ModelCatalog>;
    if (!Array.isArray(parsed.gemini) || !Array.isArray(parsed.nvidia)) return null;
    return {
      gemini: parsed.gemini.filter((m): m is string => typeof m === "string"),
      nvidia: parsed.nvidia.filter((m): m is string => typeof m === "string"),
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function writeModelCache(catalog: ModelCatalog): void {
  try {
    localStorage.setItem(MODEL_CACHE_KEY, JSON.stringify(catalog));
  } catch {
    // ignore storage errors
  }
}

export function isCacheFresh(catalog: ModelCatalog): boolean {
  return Date.now() - catalog.updatedAt < MODEL_CACHE_TTL_MS;
}

export async function fetchGeminiModelCatalog(apiKey: string): Promise<string[]> {
  if (!apiKey) return [];
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (!response.ok) return [];
    const data = await response.json() as { models?: Array<Record<string, unknown>> };
    return filterGemini3TextModels(data.models ?? []);
  } catch {
    return [];
  }
}

export async function fetchNvidiaModelCatalog(apiKey: string): Promise<string[]> {
  if (!apiKey) return [];
  try {
    return await fetchModels(apiKey);
  } catch {
    return [];
  }
}

export interface ModelCatalogOptions {
  force?: boolean;
  geminiApiKey?: string;
  nvidiaApiKey?: string;
}

export async function loadModelCatalog(options: ModelCatalogOptions = {}): Promise<ModelCatalog> {
  const cached = readModelCache();
  if (!options.force && cached && isCacheFresh(cached)) {
    return cached;
  }

  const geminiApiKey = options.geminiApiKey ?? "";
  const nvidiaApiKey = options.nvidiaApiKey ?? "";
  const gemini = geminiApiKey ? await fetchGeminiModelCatalog(geminiApiKey) : [];
  const nvidia = nvidiaApiKey ? await fetchNvidiaModelCatalog(nvidiaApiKey) : [];

  const hasData = gemini.length > 0 || nvidia.length > 0;
  if (!hasData) {
    if (cached) return cached;
    return defaultModelCatalog();
  }

  const catalog: ModelCatalog = {
    gemini: gemini.length > 0 ? gemini : (cached?.gemini ?? defaultModelCatalog().gemini),
    nvidia: nvidia.length > 0 ? nvidia : (cached?.nvidia ?? defaultModelCatalog().nvidia),
    updatedAt: Date.now(),
  };
  writeModelCache(catalog);
  return catalog;
}

export function normalizeCatalogModelId(id: string): string {
  return id.trim().replace(/^models\//, "");
}

export function selectModelFromCatalog(catalog: ModelCatalog, provider: CloudProviderId, currentModel?: string): string | null {
  const list = catalog[provider];
  const current = currentModel ? normalizeCatalogModelId(currentModel) : undefined;
  if (current) {
    const match = list.find((m) => normalizeCatalogModelId(m) === current);
    if (match) return match;
  }
  if (provider === "gemini") {
    const flash = list.filter((m) => m.includes("-flash"));
    if (flash.length > 0) return flash[0];
  }
  return list.length > 0 ? list[0] : null;
}
