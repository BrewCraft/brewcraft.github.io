/// <reference types="node" />
import { strict as assert } from "node:assert";
import { beforeEach, afterEach, describe, test } from "node:test";

// ============================================
// MOCKS GLOBAIS PARA APIS DE NAVEGADOR
// ============================================

const memoryStore = new Map<string, string>();
const dispatchedEvents: Array<{ type: string; detail?: unknown }> = [];
let mockIsOnline = true;
let mockLanguage = "pt-BR";

// Mock localStorage
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (memoryStore.has(k) ? memoryStore.get(k)! : null),
  setItem: (k: string, v: string) => { memoryStore.set(k, String(v)); },
  removeItem: (k: string) => { memoryStore.delete(k); },
  clear: () => memoryStore.clear(),
  key: (index: number) => Array.from(memoryStore.keys())[index] ?? null,
  get length() { return memoryStore.size; },
};

// Mock CustomEvent
class MockCustomEvent {
  type: string;
  detail: unknown;
  constructor(type: string, init?: { detail?: unknown }) {
    this.type = type;
    this.detail = init?.detail;
  }
}
(globalThis as unknown as { CustomEvent: unknown }).CustomEvent = MockCustomEvent;

// Mock navigator
Object.defineProperty(globalThis, "navigator", {
  value: {
    get onLine() { return mockIsOnline; },
    language: mockLanguage,
  },
  configurable: true,
});

// Mock window
const mockWindow = {
  dispatchEvent: (event: { type: string; detail?: unknown }) => {
    dispatchedEvents.push({ type: event.type, detail: event.detail });
    return true;
  },
  addEventListener: () => {},
  removeEventListener: () => {},
  setTimeout: (fn: () => void, _ms?: number) => setTimeout(fn, 0),
  clearTimeout: (id: unknown) => clearTimeout(id as NodeJS.Timeout),
  setInterval: () => 0,
  clearInterval: () => {},
  localStorage: (globalThis as unknown as { localStorage: Storage }).localStorage,
  matchMedia: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
};
(globalThis as unknown as { window: unknown }).window = mockWindow;

// Mock fetch
let mockFetchResponse: Response | null = null;
let mockFetchError: Error | null = null;
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string | URL, init?: RequestInit) => {
  if (mockFetchError) throw mockFetchError;
  if (mockFetchResponse) return mockFetchResponse.clone();
  return new Response(JSON.stringify({}), { status: 200 });
};

// ============================================
// MOCK DO MÓDULO SETTINGS
// ============================================

const SETTINGS_KEY = "brewfather-settings";
const SETTINGS_EVENT = "brewfather-settings-change";

const mockDefaultSettings = {
  language: "pt-BR",
  theme: "system",
  gravity: "sg",
  sgFormat: "decimal",
  color: "ebc",
  mashAdjustment: 1,
  additionalMeasurements: [],
  geminiApiKey: "",
  geminiModel: "gemini-3.6-flash",
  aiProvider: "gemini",
  nvidiaApiKey: "",
  nvidiaModel: "",
  apiJwtToken: undefined,
  syncPasswordHash: undefined,
  syncSalt: undefined,
  syncUnlockedUntil: undefined,
};

function normalizeSettings(input: unknown): typeof mockDefaultSettings {
  if (!input || typeof input !== "object") return { ...mockDefaultSettings };
  return { ...mockDefaultSettings, ...input };
}

function readSettings() {
  try { return normalizeSettings(JSON.parse(memoryStore.getItem(SETTINGS_KEY) || "null")); } catch { return { ...mockDefaultSettings }; }
}

function saveSettings(patch: Record<string, unknown>) {
  const current = readSettings();
  const next = { ...current, ...patch };
  memoryStore.setItem(SETTINGS_KEY, JSON.stringify(next));
  mockWindow.dispatchEvent(new MockCustomEvent(SETTINGS_EVENT, { detail: next }));
  return next;
}

// ============================================
// MOCK DO MÓDULO CLOUD-SYNC (PARTE NECESSÁRIA)
// ============================================

function makeCloudPayload() {
  const settings = readSettings();
  const aiKeys = {
    geminiApiKey: settings.geminiApiKey || "",
    nvidiaApiKey: settings.nvidiaApiKey || "",
    aiProvider: settings.aiProvider || "gemini",
    geminiModel: settings.geminiModel || "gemini-3.6-flash",
    nvidiaModel: settings.nvidiaModel || "",
  };

  const { geminiApiKey: _omitGemini, nvidiaApiKey: _omitNvidia, ...safeSettings } = settings;

  const content = JSON.stringify({ data: {}, settings: safeSettings, calculatorFavorites: [] });
  return {
    app: "brewcraft-web",
    version: 2,
    exportedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: "test-rev",
    data: {},
    settings: safeSettings,
    calculatorFavorites: [],
    encryptedAiKeys: null,
    hasSyncPassword: Boolean(settings.syncSalt),
  };
}

// ============================================
// SETUP GLOBAL PARA TESTES
// ============================================

beforeEach(() => {
  memoryStore.clear();
  dispatchedEvents.length = 0;
  mockIsOnline = true;
  mockLanguage = "pt-BR";

  // Reset mocks
  mockFetchResponse = null;
  mockFetchError = null;
});

afterEach(() => {
  memoryStore.clear();
  dispatchedEvents.length = 0;
});

// ============================================
// HELPERS
// ============================================

function mockFetchRemote(initialRemotePayload: Record<string, unknown> | null) {
  let remoteBody: string | null = initialRemotePayload ? JSON.stringify(initialRemotePayload) : null;
  let uploadCount = 0;
  let downloadCount = 0;

  mockFetchResponse = null;
  mockFetchError = null;

  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: RequestInit) => {
    if (mockFetchError) throw mockFetchError;

    if (url.includes("files/download") || url.includes("alt=media")) {
      downloadCount += 1;
      if (remoteBody === null) {
        return { ok: false, status: 409, json: async () => ({ error: { ".tag": "path", path: { ".tag": "not_found" } } }), text: async () => "" };
      }
      return { ok: true, status: 200, text: async () => remoteBody!, json: async () => JSON.parse(remoteBody!) };
    }
    if (url.includes("files/upload") || url.includes("uploadType=media")) {
      uploadCount += 1;
      remoteBody = String(init?.body ?? "{}");
      return { ok: true, status: 200, json: async () => ({ id: "file-1" }), text: async () => "{}" };
    }
    return { ok: true, status: 200, json: async () => ({ files: [{ id: "file-1", name: "brewcraft-sync.json" }] }), text: async () => "{}" };
  };

  return { getUploads: () => uploadCount, getDownloads: () => downloadCount, getRemoteBody: () => remoteBody };
}

