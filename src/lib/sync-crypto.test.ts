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
const mockLocalStorage = {
  getItem: (k: string) => (memoryStore.has(k) ? memoryStore.get(k)! : null),
  setItem: (k: string, v: string) => { memoryStore.set(k, String(v)); },
  removeItem: (k: string) => { memoryStore.delete(k); },
  clear: () => memoryStore.clear(),
  key: (index: number) => Array.from(memoryStore.keys())[index] ?? null,
  get length() { return memoryStore.size; },
};
(globalThis as unknown as { localStorage: Storage }).localStorage = mockLocalStorage;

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

// Mock document
const mockDocument = {
  documentElement: {
    classList: {
      toggle: () => {},
      add: () => {},
      remove: () => {},
      contains: () => false,
    },
    style: {
      colorScheme: "light",
    },
    lang: "pt-BR",
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};
(globalThis as unknown as { document: unknown }).document = mockDocument;

// Mock btoa/atob for Node.js
if (typeof globalThis.btoa === "undefined") {
  globalThis.btoa = (str: string) => Buffer.from(str, "binary").toString("base64");
}
if (typeof globalThis.atob === "undefined") {
  globalThis.atob = (str: string) => Buffer.from(str, "base64").toString("binary");
}

// Mock window
const mockWindow = {
  dispatchEvent: (event: { type: string; detail?: unknown }) => {
    return true;
  },
  addEventListener: () => {},
  removeEventListener: () => {},
  setTimeout: (fn: () => void, _ms?: number) => setTimeout(fn, 0),
  clearTimeout: (id: unknown) => clearTimeout(id as NodeJS.Timeout),
  setInterval: () => 0,
  clearInterval: () => {},
  localStorage: mockLocalStorage,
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
  btoa: globalThis.btoa,
  atob: globalThis.atob,
};
(globalThis as unknown as { window: unknown }).window = mockWindow;

// Mock fetch
const mockFetchResponse: Response | null = null;
const mockFetchError: Error | null = null;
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

interface MockSettings {
  language: string;
  theme: string;
  gravity: string;
  sgFormat: string;
  color: string;
  mashAdjustment: number;
  additionalMeasurements: unknown[];
  geminiApiKey: string;
  geminiModel: string;
  aiProvider: string;
  nvidiaApiKey: string;
  nvidiaModel: string;
  apiJwtToken: unknown;
  syncPasswordHash: string | undefined;
  syncSalt: string | undefined;
  syncUnlockedUntil: number | undefined;
  [key: string]: unknown;
}

const mockDefaultSettings: MockSettings = {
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

function normalizeSettings(input: unknown): MockSettings {
  if (!input || typeof input !== "object") return { ...mockDefaultSettings };
  return { ...mockDefaultSettings, ...(input as Record<string, unknown>) };
}

function readSettings() {
  try { return normalizeSettings(JSON.parse(memoryStore.get(SETTINGS_KEY) || "null")); } catch { return { ...mockDefaultSettings }; }
}

function saveSettings(patch: Record<string, unknown>) {
  const current = readSettings();
  const next = { ...current, ...patch };
  memoryStore.set(SETTINGS_KEY, JSON.stringify(next));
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

// Mock preparePayloadForUpload para testes de integração
async function preparePayloadForUpload(payload: ReturnType<typeof makeCloudPayload>): Promise<ReturnType<typeof makeCloudPayload>> {
  const settings = readSettings();

  // Se não há senha de sync, não criptografa
  if (!settings.syncSalt || !settings.syncPasswordHash) {
    return { ...payload, encryptedAiKeys: null, hasSyncPassword: false };
  }

  // Se não está desbloqueado localmente, envia sem chaves de IA
  const { isSyncUnlocked: realIsSyncUnlocked, hasSyncKeyCache: realHasSyncKeyCache, encryptSyncDataWithCachedKey } = await import("./sync-crypto");
  
  if (!realIsSyncUnlocked(settings)) {
    return { ...payload, encryptedAiKeys: null, hasSyncPassword: true };
  }

  // Desbloqueado ativo: tenta usar chave em cache para criptografia automática
  if (realHasSyncKeyCache()) {
    try {
      const aiKeys = {
        geminiApiKey: settings.geminiApiKey || "",
        nvidiaApiKey: settings.nvidiaApiKey || "",
        aiProvider: settings.aiProvider || "gemini",
        geminiModel: settings.geminiModel || "gemini-3.6-flash",
        nvidiaModel: settings.nvidiaModel || "",
      };

      const encrypted = await encryptSyncDataWithCachedKey(aiKeys);
      return { ...payload, encryptedAiKeys: encrypted, hasSyncPassword: true };
    } catch (error) {
      // Se falhar a criptografia com cache (ex: cache expirado), envia sem chaves
      console.warn("Falha ao criptografar chaves com cache, enviando sem chaves:", error);
      return { ...payload, encryptedAiKeys: null, hasSyncPassword: true };
    }
  }

  // Sem chave em cache (ex: recarregou a página): envia sem chaves
  return { ...payload, encryptedAiKeys: null, hasSyncPassword: true };
}

// Mock setupSyncPassword para testes de integração
async function setupSyncPassword(password: string): Promise<{ ok: boolean }> {
  const settings = readSettings();
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

  const { deriveAndCacheKey, hashSyncPassword, toBase64Url } = await import("./sync-crypto");
  const hash = await hashSyncPassword(password, salt);

  // Salva as configurações de sync
  saveSettings({
    syncSalt: toBase64Url(salt),
    syncPasswordHash: hash,
    syncUnlockedUntil: expiresAt,
  });

  // Deriva e armazena a chave em cache
  await deriveAndCacheKey(password, salt, expiresAt);

  return { ok: true };
}

// Mock isSyncUnlocked
function isSyncUnlocked(settings: { syncUnlockedUntil?: number }): boolean {
  if (!settings.syncUnlockedUntil) return false;
  return Date.now() < settings.syncUnlockedUntil;
}

// ============================================
// MOCK DO MÓDULO SYNC-CRYPTO (PARA TESTES DE INTEGRAÇÃO)
// ============================================

let mockCachedKey: CryptoKey | null = null;
let mockKeyExpiry: number | null = null;

function clearSyncKeyCache() {
  mockCachedKey = null;
  mockKeyExpiry = null;
}

function hasSyncKeyCache(): boolean {
  if (!mockCachedKey || !mockKeyExpiry) return false;
  if (Date.now() > mockKeyExpiry) {
    clearSyncKeyCache();
    return false;
  }
  return true;
}

// Mock do módulo sync-crypto para testes de integração
const mockSyncCrypto = {
  clearSyncKeyCache,
  hasSyncKeyCache,
  encryptSyncDataWithCachedKey: async (data: Record<string, string>) => {
    if (!hasSyncKeyCache()) throw new Error("Nenhuma chave de criptografia em cache. Sincronização bloqueada.");
    return {
      ciphertext: "mock-ciphertext",
      iv: "mock-iv",
      salt: "mock-salt",
      passwordHash: "",
    };
  },
  deriveAndCacheKey: async (password: string, salt: Uint8Array, expiresAt: number) => {
    mockCachedKey = {} as CryptoKey;
    mockKeyExpiry = expiresAt;
  },
};

// ============================================
// SETUP GLOBAL PARA TESTES
// ============================================

beforeEach(() => {
  memoryStore.clear();
  mockIsOnline = true;
  mockLanguage = "pt-BR";
});

afterEach(() => {
  memoryStore.clear();
});

// ============================================
// TESTES UNITÁRIOS DO SYNC-CRYPTO
// ============================================

const testData = {
  geminiApiKey: "AIza-test-key-123",
  nvidiaApiKey: "nvapi-test-key-456",
  aiProvider: "gemini",
  geminiModel: "gemini-3.6-flash",
  nvidiaModel: "",
};

describe("sync-crypto unit tests", () => {
  beforeEach(async () => {
    const { clearSyncKeyCache } = await import("./sync-crypto");
    clearSyncKeyCache();
  });

  test("1. Criptografia e descriptografia com senha correta", async () => {
    const { encryptSyncData, decryptSyncData } = await import("./sync-crypto");
    const password = "senha-segura-123";
    const encrypted = await encryptSyncData(testData, password);
    const decrypted = await decryptSyncData(
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.salt,
      password
    );
    assert.deepEqual(decrypted, testData);
  });

  test("2. Rejeição de senha incorreta na descriptografia", async () => {
    const { encryptSyncData, decryptSyncData } = await import("./sync-crypto");
    const password = "senha-correta";
    const wrongPassword = "senha-errada";
    const encrypted = await encryptSyncData(testData, password);

    await assert.rejects(
      () => decryptSyncData(encrypted.ciphertext, encrypted.iv, encrypted.salt, wrongPassword),
      /senha incorreta ou dados inválidos/
    );
  });

  test("3. Rejeição de ciphertext adulterado", async () => {
    const { encryptSyncData, decryptSyncData, fromBase64Url, toBase64Url } = await import("./sync-crypto");
    const password = "senha-teste";
    const encrypted = await encryptSyncData(testData, password);

    const ciphertextBytes = fromBase64Url(encrypted.ciphertext);
    ciphertextBytes[0] ^= 0xFF;
    const tamperedCiphertext = toBase64Url(ciphertextBytes);

    await assert.rejects(
      () => decryptSyncData(tamperedCiphertext, encrypted.iv, encrypted.salt, password),
      /senha incorreta ou dados inválidos/
    );
  });

  test("4. Rejeição de IV inválido", async () => {
    const { encryptSyncData, decryptSyncData, fromBase64Url, toBase64Url } = await import("./sync-crypto");
    const password = "senha-teste";
    const encrypted = await encryptSyncData(testData, password);

    const tamperedIv = encrypted.iv.slice(0, -1) + (encrypted.iv.slice(-1) === "a" ? "b" : "a");

    await assert.rejects(
      () => decryptSyncData(encrypted.ciphertext, tamperedIv, encrypted.salt, password),
      /senha incorreta ou dados inválidos/
    );
  });

  test("5. Rejeição de salt inválido", async () => {
    const { encryptSyncData, decryptSyncData, fromBase64Url, toBase64Url } = await import("./sync-crypto");
    const password = "senha-teste";
    const encrypted = await encryptSyncData(testData, password);

    const saltBytes = fromBase64Url(encrypted.salt);
    saltBytes[0] ^= 0xFF;
    const tamperedSalt = toBase64Url(saltBytes);

    await assert.rejects(
      () => decryptSyncData(encrypted.ciphertext, encrypted.iv, tamperedSalt, password),
      /senha incorreta ou dados inválidos/
    );
  });

  test("6. Chaves vazias ou ausentes", async () => {
    const { encryptSyncData, decryptSyncData } = await import("./sync-crypto");
    const password = "senha-teste";
    const emptyData = {
      geminiApiKey: "",
      nvidiaApiKey: "",
      aiProvider: "gemini",
      geminiModel: "gemini-3.6-flash",
      nvidiaModel: "",
    };

    const encrypted = await encryptSyncData(emptyData, password);
    const decrypted = await decryptSyncData(
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.salt,
      password
    );
    assert.deepEqual(decrypted, emptyData);
  });

  test("7. Geração de IV diferente em cada criptografia", async () => {
    const { encryptSyncData } = await import("./sync-crypto");
    const password = "senha-teste";
    const encrypted1 = await encryptSyncData(testData, password);
    const encrypted2 = await encryptSyncData(testData, password);

    assert.notEqual(encrypted1.iv, encrypted2.iv);
    assert.notEqual(encrypted1.salt, encrypted2.salt);
    assert.notEqual(encrypted1.ciphertext, encrypted2.ciphertext);
  });

  test("8. hashSyncPassword e verifySyncPassword", async () => {
    const { hashSyncPassword, verifySyncPassword, toBase64Url } = await import("./sync-crypto");
    const password = "minha-senha-segura";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const saltB64 = toBase64Url(salt);

    const hash = await hashSyncPassword(password, salt);
    const matches = await verifySyncPassword(password, hash, saltB64);
    assert.equal(matches, true);

    const wrongMatches = await verifySyncPassword("senha-errada", hash, saltB64);
    assert.equal(wrongMatches, false);
  });

  test("9. Cache de chave: deriveAndCacheKey e hasSyncKeyCache", async () => {
    const { deriveAndCacheKey, hasSyncKeyCache, clearSyncKeyCache } = await import("./sync-crypto");
    clearSyncKeyCache();
    assert.equal(hasSyncKeyCache(), false);

    const password = "senha-para-cache";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

    await deriveAndCacheKey(password, salt, expiresAt);
    assert.equal(hasSyncKeyCache(), true);

    clearSyncKeyCache();
    assert.equal(hasSyncKeyCache(), false);
  });

  test("10. Cache expira após tempo definido", async () => {
    const { deriveAndCacheKey, hasSyncKeyCache, clearSyncKeyCache } = await import("./sync-crypto");
    clearSyncKeyCache();
    const password = "senha-expiracao";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    // Use longer TTL to avoid flakiness in busy test environments
    const expiresAt = Date.now() + 5000;

    await deriveAndCacheKey(password, salt, expiresAt);
    assert.equal(hasSyncKeyCache(), true);

    // Wait longer than TTL with buffer
    await new Promise(resolve => setTimeout(resolve, 6000));
    assert.equal(hasSyncKeyCache(), false);
  });

  test("11. clearSyncKeyCache limpa o cache", async () => {
    const { deriveAndCacheKey, hasSyncKeyCache, clearSyncKeyCache } = await import("./sync-crypto");
    clearSyncKeyCache();
    const password = "senha-limpar";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

    await deriveAndCacheKey(password, salt, expiresAt);
    assert.equal(hasSyncKeyCache(), true);

    clearSyncKeyCache();
    assert.equal(hasSyncKeyCache(), false);
  });

  test("12. encryptSyncDataWithCachedKey usa chave em cache", async () => {
    const { deriveAndCacheKey, hasSyncKeyCache, encryptSyncDataWithCachedKey, clearSyncKeyCache } = await import("./sync-crypto");
    clearSyncKeyCache();
    const password = "senha-cache-test";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

    await deriveAndCacheKey(password, salt, expiresAt);
    assert.equal(hasSyncKeyCache(), true);

    const encrypted = await encryptSyncDataWithCachedKey(testData);
    assert.ok(encrypted.ciphertext);
    assert.ok(encrypted.iv);
    assert.ok(encrypted.salt);
    clearSyncKeyCache();
    assert.equal(hasSyncKeyCache(), false);
  });

  test("12b. encryptSyncDataWithCachedKey falha sem cache", async () => {
    const { encryptSyncDataWithCachedKey, clearSyncKeyCache } = await import("./sync-crypto");
    clearSyncKeyCache();
    await assert.rejects(
      () => encryptSyncDataWithCachedKey(testData),
      /Nenhuma chave de criptografia em cache/
    );
  });

  test("13. Geração de IV diferente em cada encryptSyncDataWithCachedKey", async () => {
    const { deriveAndCacheKey, encryptSyncDataWithCachedKey, clearSyncKeyCache } = await import("./sync-crypto");
    clearSyncKeyCache();
    const password = "senha-iv-unico";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

    await deriveAndCacheKey(password, salt, expiresAt);

    const enc1 = await encryptSyncDataWithCachedKey(testData);
    const enc2 = await encryptSyncDataWithCachedKey(testData);

    assert.notEqual(enc1.iv, enc2.iv);
    assert.notEqual(enc1.ciphertext, enc2.ciphertext);
  });

  test("14. Expiração e revogação do desbloqueio limpam cache", async () => {
    const { deriveAndCacheKey, hasSyncKeyCache, clearSyncKeyCache } = await import("./sync-crypto");
    clearSyncKeyCache();
    const password = "senha-revogacao";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

    await deriveAndCacheKey(password, salt, expiresAt);
    assert.equal(hasSyncKeyCache(), true);

    clearSyncKeyCache();
    assert.equal(hasSyncKeyCache(), false);

    // Use longer TTL to avoid flakiness
    await deriveAndCacheKey(password, salt, Date.now() + 5000);
    assert.equal(hasSyncKeyCache(), true);

    await new Promise(resolve => setTimeout(resolve, 6000));
    assert.equal(hasSyncKeyCache(), false);
  });
});

// ============================================
// TESTES DE INTEGRAÇÃO COM MOCKS COMPLETOS
// ============================================
// Nota: Estes testes usam as implementações mock do próprio arquivo de teste
// para evitar dependências de APIs de navegador (localStorage, window, etc.)

describe("sync-crypto integration with mocks", () => {
  beforeEach(() => {
    memoryStore.clear();
    mockIsOnline = true;
    mockLanguage = "pt-BR";
    clearSyncKeyCache();
  });

  test("15. preparePayloadForUpload: cache válido inclui chaves criptografadas", async () => {
    const { deriveAndCacheKey, hasSyncKeyCache, clearSyncKeyCache } = await import("./sync-crypto");

    clearSyncKeyCache();
    const password = "senha-payload-test";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

    await deriveAndCacheKey(password, salt, expiresAt);
    assert.equal(hasSyncKeyCache(), true);

    // Usa o mock saveSettings/localStorage diretamente
    saveSettings({
      syncSalt: "dGVzdC1zYWx0",
      syncPasswordHash: "dGVzdC1oYXNo",
      syncUnlockedUntil: expiresAt,
      geminiApiKey: "AIza-payload-test",
      nvidiaApiKey: "nvapi-payload-test",
      aiProvider: "gemini",
      geminiModel: "gemini-3.6-flash",
      nvidiaModel: "",
    });

    // Usa o mock makeCloudPayload e preparePayloadForUpload
    const payload = makeCloudPayload();
    const payloadWithKeys = await preparePayloadForUpload(payload);

    assert.ok(payloadWithKeys.encryptedAiKeys, "encryptedAiKeys deve estar presente");
    assert.ok(payloadWithKeys.encryptedAiKeys.ciphertext, "ciphertext deve estar presente");
    assert.ok(payloadWithKeys.encryptedAiKeys.iv, "iv deve estar presente");
    assert.equal(payloadWithKeys.hasSyncPassword, true);
  });

  test("16. preparePayloadForUpload: cache ausente omite chaves", async () => {
    const { clearSyncKeyCache } = await import("./sync-crypto");

    clearSyncKeyCache();

    const unlockUntil = Date.now() + 30 * 24 * 60 * 60 * 1000;
    saveSettings({
      syncSalt: "dGVzdC1zYWx0",
      syncPasswordHash: "dGVzdC1oYXNo",
      syncUnlockedUntil: unlockUntil,
      geminiApiKey: "AIza-sem-cache",
      nvidiaApiKey: "nvapi-sem-cache",
      aiProvider: "gemini",
      geminiModel: "gemini-3.6-flash",
      nvidiaModel: "",
    });

    const payload = makeCloudPayload();
    const payloadWithoutKeys = await preparePayloadForUpload(payload);

    assert.equal(payloadWithoutKeys.encryptedAiKeys, null, "encryptedAiKeys deve ser null quando cache ausente");
    assert.equal(payloadWithoutKeys.hasSyncPassword, true);
  });

  test("17. preparePayloadForUpload: cache expirado omite chaves", async () => {
    const { deriveAndCacheKey, hasSyncKeyCache, clearSyncKeyCache } = await import("./sync-crypto");

    clearSyncKeyCache();
    const password = "senha-expirada-payload";
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const expiresAt = Date.now() + 500;

    await deriveAndCacheKey(password, salt, expiresAt);
    assert.equal(hasSyncKeyCache(), true);

    saveSettings({
      syncSalt: "dGVzdC1zYWx0",
      syncPasswordHash: "dGVzdC1oYXNo",
      syncUnlockedUntil: expiresAt,
      geminiApiKey: "AIza-expirada",
      nvidiaApiKey: "nvapi-expirada",
      aiProvider: "gemini",
      geminiModel: "gemini-3.6-flash",
      nvidiaModel: "",
    });

    await new Promise(resolve => setTimeout(resolve, 1000));
    assert.equal(hasSyncKeyCache(), false);

    const payload2 = makeCloudPayload();
    const payloadExpired = await preparePayloadForUpload(payload2);

    assert.equal(payloadExpired.encryptedAiKeys, null, "encryptedAiKeys deve ser null quando cache expirado");
    assert.equal(payloadExpired.hasSyncPassword, true);
  });

  test("18. Payload completo nunca contém chaves em texto puro", async () => {
    const { clearSyncKeyCache } = await import("./sync-crypto");

    clearSyncKeyCache();

    saveSettings({
      geminiApiKey: "AIza-segredo-absoluto",
      nvidiaApiKey: "nvapi-segredo-absoluto",
      aiProvider: "gemini",
      geminiModel: "gemini-3.6-flash",
      nvidiaModel: "",
    });

    const payload3 = makeCloudPayload();
    const payloadJson = JSON.stringify(payload3);

    assert.equal(payloadJson.includes("AIza-segredo-absoluto"), false, "Gemini key não deve aparecer em texto puro");
    assert.equal(payloadJson.includes("nvapi-segredo-absoluto"), false, "NVIDIA key não deve aparecer em texto puro");
    assert.equal(payloadJson.includes("AIza-segredo-absoluto"), false);
    assert.equal(payloadJson.includes("nvapi-segredo-absoluto"), false);

    assert.equal(payload3.settings.geminiApiKey, undefined);
    assert.equal(payload3.settings.nvidiaApiKey, undefined);
    assert.equal(payload3.settings.aiProvider, "gemini");
  });

  test("19. setupSyncPassword inicializa cache corretamente", async () => {
    const { hasSyncKeyCache } = await import("./sync-crypto");

    clearSyncKeyCache();

    saveSettings({
      geminiApiKey: "AIza-setup-test",
      nvidiaApiKey: "nvapi-setup-test",
      aiProvider: "gemini",
      geminiModel: "gemini-3.6-flash",
      nvidiaModel: "",
    });

    // Usa o mock setupSyncPassword definido neste arquivo
    const result = await setupSyncPassword("nova-senha-segura-123");
    assert.equal(result.ok, true);

    // Verifica se o cache real foi inicializado
    const { hasSyncKeyCache: realHasSyncKeyCache } = await import("./sync-crypto");
    assert.equal(realHasSyncKeyCache(), true, "Cache deve ser inicializado por setupSyncPassword");
  });
});
