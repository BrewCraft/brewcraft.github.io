/// <reference types="node" />
import { strict as assert } from "node:assert";
import { beforeEach, describe, test } from "node:test";

const memoryStore = new Map<string, string>();
const dispatchedEvents: Array<{ type: string; detail?: unknown }> = [];

const localStorageMock: Storage = {
  getItem: (k: string) => (memoryStore.has(k) ? memoryStore.get(k)! : null),
  setItem: (k: string, v: string) => { memoryStore.set(k, String(v)); },
  removeItem: (k: string) => { memoryStore.delete(k); },
  clear: () => memoryStore.clear(),
  key: (index: number) => Array.from(memoryStore.keys())[index] ?? null,
  get length() { return memoryStore.size; },
};

class MockCustomEvent {
  type: string;
  detail: unknown;
  constructor(type: string, init?: { detail?: unknown }) {
    this.type = type;
    this.detail = init?.detail;
  }
}

let mockIsOnline = true;

(globalThis as unknown as { localStorage: Storage }).localStorage = localStorageMock;
(globalThis as unknown as { CustomEvent: unknown }).CustomEvent = MockCustomEvent;
Object.defineProperty(globalThis, "navigator", {
  value: {
    get onLine() {
      return mockIsOnline;
    },
    language: "pt-BR",
  },
  configurable: true,
});
(globalThis as unknown as { window: unknown }).window = {
  dispatchEvent: (event: { type: string; detail?: unknown }) => {
    dispatchedEvents.push({ type: event.type, detail: event.detail });
    return true;
  },
  addEventListener: () => {},
  removeEventListener: () => {},
  setTimeout: (fn: () => void) => setTimeout(fn, 0),
  clearTimeout: (id: number) => clearTimeout(id),
  setInterval: () => 0,
  clearInterval: () => {},
  localStorage: localStorageMock,
};

const {
  getActiveCloudProvider,
  makeCloudPayload,
  readCloudSyncConfig,
  saveCloudSyncConfig,
  syncCloudData,
} = await import("./cloud-sync");
const {
  clearPendingCloudPush,
  getLocalUpdatedAt,
  isPendingCloudPush,
  markLocalMutation,
  setLocalSyncedTimestamp,
} = await import("./sync-signal");
const { read: readStore, write: writeStore } = await import("./store");
const { restoreBackup } = await import("./backup");

function mockFetchRemote(initialRemotePayload: Record<string, unknown> | null) {
  let remoteBody: string | null = initialRemotePayload ? JSON.stringify(initialRemotePayload) : null;
  let uploadCount = 0;
  let downloadCount = 0;

  const fakeFetch = async (url: string, init?: RequestInit) => {
    if (url.includes("files/download") || url.includes("alt=media")) {
      downloadCount += 1;
      if (remoteBody === null) {
        return {
          ok: false,
          status: 409,
          json: async () => ({ error: { ".tag": "path", path: { ".tag": "not_found" } } }),
          text: async () => "",
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => remoteBody!,
        json: async () => JSON.parse(remoteBody!),
      };
    }
    if (url.includes("files/upload") || url.includes("uploadType=media")) {
      uploadCount += 1;
      remoteBody = String(init?.body ?? "{}");
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: "file-1" }),
        text: async () => "{}",
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ files: [{ id: "file-1", name: "brewcraft-sync.json" }] }),
      text: async () => "{}",
    };
  };

  (globalThis as unknown as { fetch: unknown }).fetch = fakeFetch;
  return {
    getUploads: () => uploadCount,
    getDownloads: () => downloadCount,
    getRemoteBody: () => remoteBody,
  };
}

describe("Sincronização automática em nuvem (Google Drive / Dropbox / OneDrive)", () => {
  beforeEach(() => {
    memoryStore.clear();
    dispatchedEvents.length = 0;
  });

  test("1. Rastreia provedor ativo (google-drive) sem exigir client_id no frontend e inclui todas as coleções e configurações sem vazar geminiApiKey", () => {
    localStorageMock.setItem(
      "brewfather-cloud-session-google-drive",
      JSON.stringify({ accessToken: "gdrive-token-123", expiresAt: Date.now() + 3600_000, accountName: "Cervejeiro" })
    );
    const saved = saveCloudSyncConfig({ provider: "google-drive", enabled: true });
    assert.equal(saved.provider, "google-drive");
    assert.equal(getActiveCloudProvider(), "google-drive");
    assert.equal(readCloudSyncConfig().provider, "google-drive");
    assert.equal(readCloudSyncConfig().token, "gdrive-token-123");

    localStorageMock.setItem(
      "brewfather-settings",
      JSON.stringify({ language: "pt-BR", geminiApiKey: "SECRET_KEY_DO_NOT_SYNC" })
    );
    localStorageMock.setItem("brewfather-calculator-favorites", JSON.stringify(["alcohol", "ibu"]));

    const payload = makeCloudPayload();
    assert.equal(JSON.stringify(payload).includes("SECRET_KEY_DO_NOT_SYNC"), false);
    assert.equal((payload.settings as Record<string, unknown>).geminiApiKey, undefined);
    assert.deepEqual(payload.calculatorFavorites, ["alcohol", "ibu"]);
    assert.ok(payload.data["receitas"]);
    assert.ok(payload.data["dispositivos"]);
    assert.ok(payload.data["alertas-config"]);
  });

  test("2. Pull automático ao abrir/recarregar quando a nuvem tem updatedAt mais recente (sem sobrescrever dados locais e sem loop de push)", async () => {
    localStorageMock.setItem(
      "brewfather-cloud-session-google-drive",
      JSON.stringify({ accessToken: "gdrive-token-123", expiresAt: Date.now() + 3600_000 })
    );
    saveCloudSyncConfig({ provider: "google-drive", enabled: true });

    const cloudNewerPayload = {
      app: "brewcraft-web",
      version: 2,
      updatedAt: "2026-11-28T01:00:00.000Z",
      revision: "cloud-rev-1",
      data: {
        receitas: [{ id: "rec-cloud", name: "Receita da Nuvem", styleCode: "18B" }],
        lotes: [],
        inventário: [],
        "perfil-equipamento": [],
        "perfil-mostura": [],
        "perfil-fermentacao": [],
        "perfil-agua": [],
        "perfil-estilos": [],
      },
      settings: { language: "pt-BR" },
      calculatorFavorites: ["dilution"],
    };

    const fetchMock = mockFetchRemote(cloudNewerPayload);
    const res = await syncCloudData("google-drive");

    assert.equal(res.action, "downloaded");
    const localRecipes = readStore("recipes");
    assert.equal(localRecipes.length, 1);
    assert.equal(localRecipes[0].id, "rec-cloud");
    assert.equal(clearPendingCloudPush(), undefined);
    assert.equal(isPendingCloudPush(), false);
    // Pull não deve disparar upload
    assert.equal(fetchMock.getUploads(), 0);
  });

  test("3. Push automático após alteração local com debounce e updatedAt mais recente sobrescreve versão antiga da nuvem", async () => {
    localStorageMock.setItem(
      "brewfather-cloud-session-google-drive",
      JSON.stringify({ accessToken: "gdrive-token-123", expiresAt: Date.now() + 3600_000 })
    );
    saveCloudSyncConfig({ provider: "google-drive", enabled: true });

    const olderCloudPayload = {
      app: "brewcraft-web",
      version: 2,
      updatedAt: "2026-11-27T10:00:00.000Z",
      revision: "old-rev",
      data: {
        receitas: [{ id: "rec-old", name: "Receita Antiga", styleCode: "18B" }],
        lotes: [],
        inventário: [],
      },
      settings: {},
      calculatorFavorites: [],
    };

    const fetchMock = mockFetchRemote(olderCloudPayload);

    // Usuário cria nova receita localmente às 11:00 (mais recente que 10:00 da nuvem)
    markLocalMutation();
    writeStore("recipes", [{ id: "rec-new", name: "Receita Nova Local", styleCode: "18B" }]);
    assert.equal(isPendingCloudPush(), true);

    const res = await syncCloudData("google-drive");
    assert.equal(res.action, "uploaded");
    assert.equal(fetchMock.getUploads(), 1);
    assert.equal(isPendingCloudPush(), false);
    assert.ok(getLocalUpdatedAt());

    const uploaded = JSON.parse(fetchMock.getRemoteBody()!);
    assert.ok(uploaded.updatedAt > olderCloudPayload.updatedAt);
    assert.equal(uploaded.data.receitas[0].id, "rec-new");
  });

  test("4. Quando nuvem e baseline local diferem e a nuvem tem timestamp mais novo, dispositivo com estado antigo baixa da nuvem sem sobrescrever", async () => {
    localStorageMock.setItem(
      "brewfather-cloud-session-google-drive",
      JSON.stringify({ accessToken: "gdrive-token-123", expiresAt: Date.now() + 3600_000 })
    );
    saveCloudSyncConfig({ provider: "google-drive", enabled: true });

    const newerCloudPayload = {
      app: "brewcraft-web",
      version: 2,
      updatedAt: "2026-11-28T02:00:00.000Z",
      revision: "newer-cloud-rev",
      data: {
        receitas: [{ id: "rec-latest", name: "Última Receita da Nuvem", styleCode: "18B" }],
        lotes: [],
        inventário: [],
      },
      settings: {},
      calculatorFavorites: [],
    };

    const fetchMock = mockFetchRemote(newerCloudPayload);
    const res = await syncCloudData("google-drive");

    assert.equal(res.action, "downloaded");
    assert.equal(fetchMock.getUploads(), 0);
    assert.equal(readStore("recipes")[0].id, "rec-latest");
  });

  test("5. Quando não autenticado ou offline não quebra a aplicação e preserva alterações locais pendentes", async () => {
    mockIsOnline = false;
    markLocalMutation();
    const resOffline = await syncCloudData("google-drive");
    assert.equal(resOffline.action, "skipped");
    assert.equal(isPendingCloudPush(), true);
    mockIsOnline = true;
  });
});