import { read } from "./store";
import { readSettings, saveSettings } from "./settings";
import { defaultSettings, normalizeSettings, type AppSettings } from "./settings-model";
import { markLocalMutation } from "./sync-signal";

export const storageKeys: Record<string, string> = {
  receitas: "brewfather-recipes", lotes: "brewfather-batches", inventário: "brewfather-inventory",
  "perfil-equipamento": "brewfather-profiles-equipamento", "perfil-mostura": "brewfather-profiles-mostura",
  "perfil-fermentacao": "brewfather-profiles-fermentacao", "perfil-agua": "brewfather-profiles-agua", "perfil-estilos": "brewfather-profiles-estilos",
  "dispositivos": "brewfather-devices", "leituras-dispositivos": "brewfather-device-readings",
  "alertas-config": "brewfather-alert-configs", "alertas-historico": "brewfather-alert-history", "temporizadores": "brewfather-timers",
};

const SENSITIVE_BACKUP_FIELDS = new Set([
  "token",
  "secret",
  "apiKey",
  "geminiApiKey",
  "nvidiaApiKey",
  "password",
  "oauthToken",
  "refreshToken",
  "accessToken",
  "apiJwtToken",
  "jwtToken",
  "clientSecret",
  "webhookSecret",
  "syncSalt",
  "syncPasswordHash",
  "passwordHash",
  "sessionId",
]);

type BackupStorage = Pick<Storage, "getItem" | "setItem">;

export interface BackupAdapter {
  storage: BackupStorage;
  readCollection: (collection: "recipes" | "batches" | "inventory") => unknown[];
  writeCollection: (collection: "recipes" | "batches" | "inventory", value: unknown[]) => void;
  readSettings: () => AppSettings;
  saveSettings: (settings: AppSettings) => void;
  markLocalMutation: () => void;
  dispatchStoreEvent: () => void;
  createId: () => string;
  now: () => string;
}

function liveBackupAdapter(): BackupAdapter {
  const collectionKeys = {
    recipes: storageKeys.receitas,
    batches: storageKeys.lotes,
    inventory: storageKeys["inventário"],
  } as const;
  return {
    storage: localStorage,
    readCollection: (collection) => read(collection),
    writeCollection: (collection, value) => localStorage.setItem(collectionKeys[collection], JSON.stringify(value)),
    readSettings,
    saveSettings,
    markLocalMutation,
    dispatchStoreEvent: () => window.dispatchEvent(new CustomEvent("brewfather-store")),
    createId: () => crypto.randomUUID(),
    now: () => new Date().toISOString(),
  };
}

function sanitizeBackupRecord(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sanitizeBackupRecord);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_BACKUP_FIELDS.has(k)) continue;
    out[k] = sanitizeBackupRecord(v);
  }
  return out;
}

export const CALCULATOR_FAVORITES_KEY = "brewfather-calculator-favorites";

function sanitizeFavorites(items: unknown[]): string[] {
  return Array.from(
    new Set(
      items
        .filter((item): item is string => typeof item === "string")
        .map(item => item.trim())
        .filter(Boolean)
    )
  );
}

export function readCalculatorFavorites(storage: Pick<Storage, "getItem"> = localStorage): string[] {
  try {
    const raw = storage.getItem(CALCULATOR_FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? sanitizeFavorites(parsed) : [];
  } catch {
    return [];
  }
}

export function saveCalculatorFavorites(favorites: string[], emit = true): string[] {
  const sanitized = sanitizeFavorites(favorites);
  localStorage.setItem(CALCULATOR_FAVORITES_KEY, JSON.stringify(sanitized));
  markLocalMutation();
  if (emit) {
    window.dispatchEvent(new CustomEvent("brewfather-store", { detail: "calculator-favorites" }));
  }
  return sanitized;
}

export type BackupData = Record<string, unknown[]>;
export function readBackupData(adapter: BackupAdapter = liveBackupAdapter()): BackupData {
  return Object.fromEntries(Object.entries(storageKeys).map(([name, key]) => {
    if (name === "receitas") return [name, sanitizeBackupRecord(adapter.readCollection("recipes")) as unknown[]];
    if (name === "lotes") return [name, sanitizeBackupRecord(adapter.readCollection("batches")) as unknown[]];
    if (name === "inventário") return [name, sanitizeBackupRecord(adapter.readCollection("inventory")) as unknown[]];
    try {
      const value = JSON.parse(adapter.storage.getItem(key) || "[]");
      return [name, Array.isArray(value) ? (sanitizeBackupRecord(value) as unknown[]) : []];
    } catch {
      return [name, []];
    }
  }));
}
export const makeBackup = (adapter: BackupAdapter = liveBackupAdapter()) => {
  const currentSettings = adapter.readSettings();
  const safeSettings = sanitizeBackupRecord(currentSettings) as Partial<AppSettings>;
  return {
    app: "brewcraft-web",
    version: 2,
    exportedAt: adapter.now(),
    data: readBackupData(adapter),
    settings: safeSettings,
    calculatorFavorites: readCalculatorFavorites(adapter.storage),
  };
};
export type BackupPayload = ReturnType<typeof makeBackup>;
const HISTORY = "brewfather-backup-history";
export function readHistory(adapter: BackupAdapter = liveBackupAdapter()): { id: string; label: string; payload: BackupPayload }[] {
  try { const value = JSON.parse(adapter.storage.getItem(HISTORY) || "[]"); return Array.isArray(value) ? value : []; } catch { return []; }
}
export function snapshot(label: string, adapter: BackupAdapter = liveBackupAdapter()) {
  const history = [{ id: adapter.createId(), label, payload: makeBackup(adapter) }, ...readHistory(adapter)].slice(0, 5);
  adapter.storage.setItem(HISTORY, JSON.stringify(history));
}
export function restoreBackup(value: unknown, adapter: BackupAdapter = liveBackupAdapter()): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Backup inválido");
  const input = value as Record<string, unknown>;
  const data = (input.data ?? input) as Record<string, unknown>;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Backup inválido");
  for (const [name] of Object.entries(storageKeys)) {
    if (name in data && !Array.isArray(data[name])) throw new Error("Backup inválido");
  }
  const entries = Object.entries(storageKeys).filter(([name]) => Array.isArray(data[name]));
  if (!entries.length) throw new Error("Backup inválido");
  for (const [name] of entries) {
    const list = data[name] as unknown[];
    if (list.some(item => !item || typeof item !== "object" || Array.isArray(item))) throw new Error("Backup inválido");
  }
  snapshot("Antes da restauração", adapter);
  const collectionNames = {
    receitas: "recipes",
    lotes: "batches",
    "inventário": "inventory",
  } as const;
  for (const [name, key] of entries) {
    const sanitized = sanitizeBackupRecord(data[name]) as unknown[];
    if (name in collectionNames) {
      adapter.writeCollection(collectionNames[name as keyof typeof collectionNames], sanitized);
    } else {
      adapter.storage.setItem(key, JSON.stringify(sanitized));
    }
  }

  // Restaura configurações preservando integralmente as chaves de API locais do navegador
  if (input.settings && typeof input.settings === "object" && !Array.isArray(input.settings)) {
    const localSettings = adapter.readSettings();
    const localGeminiKey = localSettings.geminiApiKey || "";
    const localNvidiaKey = localSettings.nvidiaApiKey || "";
    const localApiJwtToken = localSettings.apiJwtToken;
    const localSyncSalt = localSettings.syncSalt;
    const localSyncPasswordHash = localSettings.syncPasswordHash;
    const normalized = normalizeSettings(input.settings);
    // Preserva as chaves locais contra sobrescrita por chaves de terceiros ou remoção acidental
    normalized.geminiApiKey = localGeminiKey;
    normalized.nvidiaApiKey = localNvidiaKey;
    normalized.apiJwtToken = localApiJwtToken;
    normalized.syncSalt = localSyncSalt;
    normalized.syncPasswordHash = localSyncPasswordHash;
    adapter.saveSettings(normalized);
  }

  // Restaura favoritos das calculadoras se existirem no backup e forem válidos
  const rawFavs = input.calculatorFavorites ?? (data.calculatorFavorites as unknown);
  if (rawFavs !== undefined) {
    if (Array.isArray(rawFavs) && rawFavs.every(item => typeof item === "string")) {
      adapter.storage.setItem(CALCULATOR_FAVORITES_KEY, JSON.stringify(sanitizeFavorites(rawFavs)));
    }
    // Se a estrutura for inválida, não grava no localStorage para proteger a integridade
  }

  adapter.markLocalMutation();
  adapter.dispatchStoreEvent();
  return entries.length;
}
export function clearData(options?: { resetSettings?: boolean }) {
  snapshot("Antes de apagar os dados");
  for (const key of Object.values(storageKeys)) localStorage.setItem(key, "[]");
  localStorage.setItem(CALCULATOR_FAVORITES_KEY, "[]");
  if (options?.resetSettings) {
    saveSettings(defaultSettings);
  }
  markLocalMutation();
  window.dispatchEvent(new CustomEvent("brewfather-store"));
}