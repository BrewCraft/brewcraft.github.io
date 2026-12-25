import { useEffect, useState } from "react";
import { readSettings, saveSettings } from "./settings";
import { CALCULATOR_FAVORITES_KEY, readBackupData, restoreBackup, storageKeys } from "./backup";
import {
  clearPendingCloudPush,
  getLocalUpdatedAt,
  isApplyingRemoteSync,
  isPendingCloudPush,
  markLocalMutation,
  onLocalMutation,
  runWithoutCloudPush,
  setLocalSyncedTimestamp,
} from "./sync-signal";
import {
  decryptSyncData,
  encryptSyncData,
  encryptSyncDataWithCachedKey,
  hashSyncPassword,
  verifySyncPassword,
  isSyncUnlocked,
  setSyncUnlocked,
  revokeSyncUnlocked,
  deriveAndCacheKey,
  clearSyncKeyCache,
  hasSyncKeyCache,
  toBase64Url,
  fromBase64Url,
  generateSalt,
} from "./sync-crypto";

// Tipos para chaves de IA criptografadas
type EncryptedAiKeys = {
  ciphertext: string;
  iv: string;
  salt: string;
  passwordHash: string;
};

export type CloudProvider = "dropbox" | "google-drive" | "onedrive";
export type CloudSyncPhase = "idle" | "syncing" | "synced" | "offline" | "error";

export type CloudSyncUiState = {
  phase: CloudSyncPhase;
  message: string;
  lastSyncAt: string | null;
  provider: CloudProvider;
  pendingPush: boolean;
};

export type CloudSyncConfig = {
  provider: CloudProvider;
  enabled: boolean;
  token: string;
  folder: string;
  fileName: string;
  lastSyncAt: string | null;
  lastSyncStatus: string;
};

export type CloudSyncSessionState = {
  accessToken?: string;
  accountName?: string;
};

export type GoogleDriveFile = {
  id: string;
  name: string;
  mimeType?: string;
  modifiedTime?: string;
  webViewLink?: string;
};

export type ChatMessage = {
  role: "user" | "model" | "system";
  content: string;
  image?: string;
};

export type ChatSession = {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: string;
};

export const AI_CHAT_STORAGE_KEY = "brewcraft-ai-chats";
export const AI_SYNC_ENABLED_STORAGE_KEY = "brewcraft-ai-sync-enabled";

export const getSizeMB = (data: unknown) => (new Blob([JSON.stringify(data)]).size / (1024 * 1024)).toFixed(3);

export const readStoredAiChats = (): ChatSession[] => {
  try {
    const raw = localStorage.getItem(AI_CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeStoredAiChats = (sessions: ChatSession[]) => {
  localStorage.setItem(AI_CHAT_STORAGE_KEY, JSON.stringify(sessions));
};

type ProviderSession = {
  accessToken: string;
  refreshToken?: string;
  sessionId?: string;
  expiresAt: number;
  accountName?: string;
  accountEmail?: string;
  syncFileId?: string;
  syncFileName?: string;
};

const GOOGLE_DRIVE_WORKER_URL = "https://brewcraft-google-oauth.clanbalakent.workers.dev";
const GOOGLE_OAUTH_STATE_URL = `${GOOGLE_DRIVE_WORKER_URL}/oauth/state`;

const LEGACY_CLOUD_SYNC_KEY = "brewfather-cloud-sync";
const CLOUD_SYNC_KEY_PREFIX = "brewfather-cloud-sync-";
const ACTIVE_PROVIDER_KEY = "brewfather-active-cloud-provider";
const SESSION_PREFIX = "brewfather-cloud-session-";
const PKCE_PREFIX = "brewfather-cloud-pkce-";
export const CLOUD_SYNC_UI_EVENT = "brewcraft-cloud-sync-ui";

function updateCloudSyncUi(patch: Partial<CloudSyncUiState>) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(CLOUD_SYNC_UI_EVENT, { detail: patch }));
  } catch {
    // Ignore environments without CustomEvent
  }
}

export const defaultCloudSyncConfig: CloudSyncConfig = {
  provider: "dropbox",
  enabled: false,
  token: "",
  folder: "BrewCraft",
  fileName: "brewcraft-sync.json",
  lastSyncAt: null,
  lastSyncStatus: "Nunca sincronizado",
};

export const cloudProviderLabels: Record<CloudProvider, string> = {
  dropbox: "Dropbox",
  "google-drive": "Google Drive",
  onedrive: "OneDrive",
};

export const supportedCloudProviders: CloudProvider[] = ["dropbox", "google-drive", "onedrive"];

function normalizeCloudProvider(provider?: string | null, fallback: CloudProvider = "dropbox"): CloudProvider {
  if (provider === "dropbox" || provider === "google-drive" || provider === "onedrive") {
    return provider;
  }
  return fallback;
}

export function getActiveCloudProvider(): CloudProvider {
  try {
    const raw = localStorage.getItem(ACTIVE_PROVIDER_KEY);
    if (raw === "dropbox" || raw === "google-drive" || raw === "onedrive") {
      return raw;
    }
  } catch {
    // Ignore
  }
  return normalizeCloudProvider(readLegacyCloudSyncConfig()?.provider ?? defaultCloudSyncConfig.provider);
}

function safeJsonParse<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function getSessionKey(provider: CloudProvider) {
  return `${SESSION_PREFIX}${provider}`;
}

function getProviderConfigKey(provider: CloudProvider) {
  return `${CLOUD_SYNC_KEY_PREFIX}${provider}`;
}

function getPkceKey(provider: CloudProvider) {
  return `${PKCE_PREFIX}${provider}`;
}

function readProviderSession(provider: CloudProvider): ProviderSession | null {

  const raw = localStorage.getItem(getSessionKey(provider));
  const parsed = safeJsonParse(raw, null) as ProviderSession | null;
  if (!parsed || typeof parsed.accessToken !== "string") return null;
  return parsed;
}

function writeProviderSession(provider: CloudProvider, session: ProviderSession | null) {
  const key = getSessionKey(provider);
  if (!session) {

    localStorage.removeItem(key);
    return;
  }

  localStorage.setItem(key, JSON.stringify(session));
}

function readPkceState(provider: CloudProvider) {

  return safeJsonParse(localStorage.getItem(getPkceKey(provider)), null) as { verifier: string; state: string } | null;
}

function writePkceState(provider: CloudProvider, value: { verifier: string; state: string } | null) {
  const key = getPkceKey(provider);
  if (!value) {

    localStorage.removeItem(key);
    return;
  }

  localStorage.setItem(key, JSON.stringify(value));
}

function base64UrlEncode(value: ArrayBuffer | Uint8Array) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Base64Url(value: string) {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return base64UrlEncode(digest);
}

function randomUrlSafeToken(length = 32) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function getRedirectUri() {
  if (typeof window === "undefined") return "http://localhost:8080";

  const origin = window.location.origin;
  if (!origin || origin === "null") {
    return "http://localhost:8080";
  }

  // Remove barras no final para garantir que a URI seja idêntica à cadastrada no Dropbox
  const pathname = window.location.pathname.replace(/\/+$/, "");
  return `${origin}${pathname || "/"}`;
}

function getProviderEnvName(provider: CloudProvider) {
  return provider === "dropbox" ? "DROPBOX" : provider === "google-drive" ? "GOOGLE" : "ONEDRIVE";
}

function getProviderClientId(provider: CloudProvider) {
  if (provider === "dropbox") {
    return normalizeCloudClientId(import.meta.env.VITE_DROPBOX_CLIENT_ID);
  }
  if (provider === "google-drive") {
    return normalizeCloudClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  }
  return normalizeCloudClientId(import.meta.env.VITE_ONEDRIVE_CLIENT_ID);
}

export function normalizeCloudClientId(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function getProviderAccountName(provider: CloudProvider) {
  return readProviderSession(provider)?.accountName ?? null;
}

function getProviderLastSyncMessage(provider: CloudProvider) {
  const config = readCloudSyncConfig(provider);
  return config.lastSyncStatus || defaultCloudSyncConfig.lastSyncStatus;
}

function getProviderLastSyncAt(provider: CloudProvider) {
  return readCloudSyncConfig(provider).lastSyncAt;
}

export function googleDriveIsConnected() {
  return Boolean(readProviderSession("google-drive")?.accessToken);
}

export function getGoogleDriveProfileName() {
  return getProviderAccountName("google-drive");
}

function readLegacyCloudSyncConfig(): Partial<CloudSyncConfig> | null {
  try {
    const raw = safeJsonParse(localStorage.getItem(LEGACY_CLOUD_SYNC_KEY), null) as Partial<CloudSyncConfig> | null;
    if (!raw || typeof raw !== "object") return null;
    return raw;
  } catch {
    return null;
  }
}

export function readCloudSyncConfig(provider?: CloudProvider): CloudSyncConfig {
  const targetProvider = normalizeCloudProvider(provider ?? getActiveCloudProvider());

  try {
    const raw = safeJsonParse(localStorage.getItem(getProviderConfigKey(targetProvider)), null) as Partial<CloudSyncConfig> | null;
    const base = readLegacyCloudSyncConfig();
    const legacyProvider = normalizeCloudProvider(base?.provider ?? defaultCloudSyncConfig.provider);
    const migrated = !raw && legacyProvider === targetProvider ? base : raw;

    const sessionToken = readProviderSession(targetProvider)?.accessToken ?? "";
    const config = normalizeCloudSyncConfig(targetProvider, migrated, sessionToken);

    if (!raw && legacyProvider === targetProvider && typeof base !== "undefined" && base !== null) {
      localStorage.setItem(getProviderConfigKey(targetProvider), JSON.stringify(config));
    }

    return config;
  } catch {
    return { ...defaultCloudSyncConfig, provider: targetProvider };
  }
}

export function normalizeCloudSyncConfig(
  provider: CloudProvider,
  stored: Partial<CloudSyncConfig> | null | undefined,
  sessionToken = "",
): CloudSyncConfig {
  const fallbackToken = provider === "google-drive"
    ? ""
    : typeof stored?.token === "string"
      ? stored.token
      : "";
  return {
    ...defaultCloudSyncConfig,
    ...(stored ?? {}),
    provider,
    enabled: Boolean(stored?.enabled),
    token: sessionToken || fallbackToken,
    folder: typeof stored?.folder === "string" && stored.folder.trim()
      ? stored.folder
      : defaultCloudSyncConfig.folder,
    fileName: typeof stored?.fileName === "string" && stored.fileName.trim()
      ? stored.fileName
      : defaultCloudSyncConfig.fileName,
    lastSyncAt: typeof stored?.lastSyncAt === "string" ? stored.lastSyncAt : null,
    lastSyncStatus: typeof stored?.lastSyncStatus === "string"
      ? stored.lastSyncStatus
      : defaultCloudSyncConfig.lastSyncStatus,
  };
}

export function saveCloudSyncConfig(patch: Partial<CloudSyncConfig>) {
  const provider = normalizeCloudProvider(patch.provider ?? getActiveCloudProvider() ?? defaultCloudSyncConfig.provider);
  try {
    localStorage.setItem(ACTIVE_PROVIDER_KEY, provider);
  } catch {
    // Ignore
  }
  const current = readCloudSyncConfig(provider);
  const next = { ...current, ...patch, provider };

  const persisted: CloudSyncConfig = {
    provider,
    enabled: Boolean(next.enabled),
    folder: next.folder.trim() || defaultCloudSyncConfig.folder,
    fileName: next.fileName.trim() || defaultCloudSyncConfig.fileName,
    lastSyncAt: next.lastSyncAt,
    lastSyncStatus: next.lastSyncStatus || defaultCloudSyncConfig.lastSyncStatus,
    token: provider === "google-drive" ? "" : next.token || "",
  };

  const session = readProviderSession(provider);
  if (next.token && session) {
    writeProviderSession(provider, { ...session, accessToken: next.token });
  } else if (!next.token && provider !== "google-drive") {
    writeProviderSession(provider, null);
  }

  localStorage.setItem(getProviderConfigKey(provider), JSON.stringify(persisted));
  if (provider === "dropbox") {
    const legacy = readLegacyCloudSyncConfig();
    if (!legacy || legacy.provider !== provider) {
      localStorage.removeItem(LEGACY_CLOUD_SYNC_KEY);
    }
  }
  return readCloudSyncConfig(provider);
}

/** Configura a senha de sincronização e criptografa as chaves atuais */
export async function setupSyncPassword(password: string): Promise<{ ok: boolean; message: string }> {
  try {
    const settings = readSettings();

    // Verifica se já existe uma senha diferente
    if (settings.syncSalt && settings.syncPasswordHash) {
      const salt = fromBase64Url(settings.syncSalt);
      const matches = await verifySyncPassword(password, settings.syncPasswordHash, settings.syncSalt);
      if (!matches) {
        return { ok: false, message: "A senha não confere com a senha de sincronização atual." };
      }
      // Senha correta - apenas atualiza o desbloqueio local
      setSyncUnlocked(settings);
      saveSettings({ syncUnlockedUntil: settings.syncUnlockedUntil });

      // Deriva e armazena a chave em cache para uploads automáticos
      await deriveAndCacheKey(password, salt, settings.syncUnlockedUntil);

      return { ok: true, message: "Senha de sincronização confirmada. Desbloqueio local ativado. Uploads automáticos serão criptografados." };
    }

    // Nova senha de sincronização
    const salt = generateSalt();
    const passwordHash = await hashSyncPassword(password, salt);

    // Criptografa as chaves atuais
    const aiKeys = {
      geminiApiKey: settings.geminiApiKey || "",
      nvidiaApiKey: settings.nvidiaApiKey || "",
    };

    const encrypted = await encryptSyncData(aiKeys, password);

    const unlockUntil = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30 dias

    // Salva configurações de sync (sem as chaves em texto puro)
    saveSettings({
      syncSalt: toBase64Url(salt),
      syncPasswordHash: passwordHash,
      syncUnlockedUntil: unlockUntil,
    });

    // Deriva e armazena a chave em cache para uploads automáticos
    await deriveAndCacheKey(password, salt, unlockUntil);

    return { ok: true, message: "Senha de sincronização criada com sucesso. Chaves criptografadas para a nuvem. Uploads automáticos serão criptografados." };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Falha ao configurar senha de sincronização." };
  }
}

/** Verifica a senha de sincronização e desbloqueia localmente */
export async function verifyAndUnlockSync(password: string): Promise<{ ok: boolean; message: string }> {
  try {
    const settings = readSettings();

    if (!settings.syncSalt || !settings.syncPasswordHash) {
      return { ok: false, message: "Nenhuma senha de sincronização configurada." };
    }

    const matches = await verifySyncPassword(password, settings.syncPasswordHash, settings.syncSalt);
    if (!matches) {
      return { ok: false, message: "Senha de sincronização incorreta." };
    }

    setSyncUnlocked(settings);
    saveSettings({ syncUnlockedUntil: settings.syncUnlockedUntil });

    // Deriva e armazena a chave em cache para uploads automáticos criptografados
    const salt = fromBase64Url(settings.syncSalt);
    await deriveAndCacheKey(password, salt, settings.syncUnlockedUntil);

    return { ok: true, message: "Senha verificada. Desbloqueio local ativado por 30 dias. Uploads automáticos serão criptografados." };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Falha ao verificar senha." };
  }
}

/** Revoga o desbloqueio local (requer senha na próxima vez) */
export function lockSync(): void {
  const settings = readSettings();
  revokeSyncUnlocked(settings);
  saveSettings({ syncUnlockedUntil: undefined });
  clearSyncKeyCache(); // Limpa a chave em cache
}

/** Verifica se há senha de sincronização configurada */
export function hasSyncPassword(): boolean {
  const settings = readSettings();
  return Boolean(settings.syncSalt && settings.syncPasswordHash);
}

/** Verifica se o sync está desbloqueado localmente */
export function isSyncCurrentlyUnlocked(): boolean {
  const settings = readSettings();
  return isSyncUnlocked(settings);
}

export function makeCloudPayload() {
  const now = new Date().toISOString();
  const localUpdatedAt = getLocalUpdatedAt() ?? now;
  const data = readBackupData() as unknown as Record<string, unknown[]>;
  const settings = readSettings();

  // Separar chaves de IA para criptografia
  const aiKeys = {
    geminiApiKey: settings.geminiApiKey || "",
    nvidiaApiKey: settings.nvidiaApiKey || "",
  };

  // Settings seguras (sem chaves de API em texto puro)
  const { geminiApiKey: _omitGemini, nvidiaApiKey: _omitNvidia, apiJwtToken: _omitJwt, syncSalt: _omitSyncSalt, syncPasswordHash: _omitSyncPasswordHash, ...safeSettings } = settings;

  let calculatorFavorites: string[] = [];
  try {
    const rawFavs = localStorage.getItem(CALCULATOR_FAVORITES_KEY);
    if (rawFavs) {
      const parsed = JSON.parse(rawFavs);
      if (Array.isArray(parsed)) {
        calculatorFavorites = parsed.filter((item): item is string => typeof item === "string");
      }
    }
  } catch {
    calculatorFavorites = [];
  }

  const content = stableStringify({ data, settings: safeSettings, calculatorFavorites });
  return {
    app: "brewcraft-web",
    version: 2,
    exportedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    revision: fnv1aHash(content),
    data,
    settings: safeSettings,
    calculatorFavorites,
    // Chaves de IA criptografadas (preenchidas na hora do push se houver senha de sync)
    encryptedAiKeys: null as null | {
      ciphertext: string;
      iv: string;
      salt: string;
      passwordHash: string;
    },
    // Metadados de sync (para verificar se há senha configurada)
    hasSyncPassword: Boolean(settings.syncSalt),
  };
}

/** Prepara o payload para upload: criptografa chaves de IA se houver senha de sync e desbloqueio ativo */
export async function preparePayloadForUpload(payload: ReturnType<typeof makeCloudPayload>): Promise<ReturnType<typeof makeCloudPayload>> {
  const settings = readSettings();

  // Se não há senha de sync, não criptografa
  if (!settings.syncSalt || !settings.syncPasswordHash) {
    return { ...payload, encryptedAiKeys: null, hasSyncPassword: false };
  }

  // Se não está desbloqueado localmente, envia sem chaves de IA
  if (!isSyncUnlocked(settings)) {
    return { ...payload, encryptedAiKeys: null, hasSyncPassword: true };
  }

  // Desbloqueado ativo: tenta usar chave em cache para criptografia automática
  if (hasSyncKeyCache()) {
    try {
      const aiKeys = {
        geminiApiKey: settings.geminiApiKey || "",
        nvidiaApiKey: settings.nvidiaApiKey || "",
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

/** Prepara payload para upload manual (com senha fornecida pelo usuário) */
export async function preparePayloadForManualUpload(
  payload: ReturnType<typeof makeCloudPayload>,
  password: string
): Promise<ReturnType<typeof makeCloudPayload>> {
  const settings = readSettings();

  const aiKeys = {
    geminiApiKey: settings.geminiApiKey || "",
    nvidiaApiKey: settings.nvidiaApiKey || "",
  };

  const encrypted = await encryptSyncData(aiKeys, password);

  return {
    ...payload,
    encryptedAiKeys: encrypted,
    hasSyncPassword: true,
  };
}

/** Processa payload remoto: descriptografa chaves de IA se existirem */
async function processRemotePayload(remotePayload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const settings = readSettings();

  // Se não há chaves criptografadas no payload remoto, retorna como está
  if (!remotePayload.encryptedAiKeys || typeof remotePayload.encryptedAiKeys !== "object") {
    return remotePayload;
  }

  const encrypted = remotePayload.encryptedAiKeys as EncryptedAiKeys;

  // Se não temos senha de sync configurada localmente, não podemos descriptografar
  if (!settings.syncSalt || !settings.syncPasswordHash) {
    console.warn("Chaves de IA criptografadas encontradas na nuvem, mas nenhuma senha de sync configurada localmente.");
    return remotePayload;
  }

  // Se não está desbloqueado localmente, não descriptografa automaticamente
  if (!isSyncUnlocked(settings)) {
    console.warn("Chaves de IA criptografadas encontradas na nuvem, mas sync está bloqueado localmente.");
    return remotePayload;
  }

  try {
    // NOTA: Para descriptografar, precisamos da senha real.
    // Como não a armazenamos, a descriptografia automática em background não é possível.
    // A descriptografia ocorrerá via interação do usuário na UI (verifyAndUnlockSync).
    console.info("Chaves de IA criptografadas detectadas na nuvem. Use 'Verificar senha de sync' na UI para descriptografar.");
    return remotePayload;
  } catch (error) {
    console.error("Falha ao processar chaves de IA criptografadas:", error);
    return remotePayload;
  }
}

/** Descriptografa chaves de IA manualmente (chamado pela UI após verifyAndUnlockSync) */
export async function decryptRemoteAiKeys(
  remotePayload: Record<string, unknown>,
  password: string
): Promise<Record<string, unknown> | null> {
  if (!remotePayload.encryptedAiKeys || typeof remotePayload.encryptedAiKeys !== "object") {
    return null;
  }

  const encrypted = remotePayload.encryptedAiKeys as EncryptedAiKeys;

  try {
    const decrypted = await decryptSyncData(
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.salt,
      password
    );

    return {
      ...remotePayload,
      // Mescla as chaves descriptografadas nas settings
      settings: {
        ...(remotePayload.settings as Record<string, unknown>),
        geminiApiKey: decrypted.geminiApiKey,
        nvidiaApiKey: decrypted.nvidiaApiKey,
      },
      encryptedAiKeys: null, // Remove após descriptografar
    };
  } catch (error) {
    throw new Error("Falha ao descriptografar chaves de IA: senha incorreta ou dados corrompidos");
  }
}

export async function getCloudOAuthUrl(provider: CloudProvider, redirectUri: string = getRedirectUri()) {
  const clientId = getProviderClientId(provider);
  if (!clientId) return null;

  const verifier = randomUrlSafeToken(64);
  const challenge = await sha256Base64Url(verifier);
  const state = randomUrlSafeToken(32);
  writePkceState(provider, { verifier, state });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: provider === "dropbox"
      ? "files.content.write files.content.read account_info.read"
      : provider === "google-drive"
        ? "openid email profile https://www.googleapis.com/auth/drive.file"
        : "Files.ReadWrite offline_access User.Read",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });

  if (provider === "dropbox") {
    params.set("token_access_type", "offline");
    return `https://www.dropbox.com/oauth2/authorize?${params.toString()}`;
  }

  if (provider === "google-drive") {
    params.set("access_type", "offline");
    params.set("include_granted_scopes", "true");
    params.set("prompt", "consent");
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  params.set("response_mode", "query");
  return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`;
}

export async function openCloudAuth(provider: CloudProvider) {
  const url = await getCloudOAuthUrl(provider);
  if (!url) {
    return false;
  }

  const popup = window.open(url, "brewcraft-cloud-auth", "width=520,height=700");
  return Boolean(popup);
}

export function captureCloudTokenFromUrl(provider: CloudProvider, raw?: string) {
  let rawQuery = raw ?? ((window.location.hash || window.location.search || "").replace(/^#?/, ""));
  if (!rawQuery) return null;
  if (rawQuery.startsWith("#")) rawQuery = rawQuery.slice(1);
  const params = new URLSearchParams(rawQuery.includes("=") ? rawQuery : `?${rawQuery}`);
  const accessToken = params.get("access_token") || params.get("token");
  if (!accessToken) return null;
  const config = readCloudSyncConfig(provider);
  const saved = saveCloudSyncConfig({
    ...config,
    provider,
    enabled: true,
    token: accessToken,
    lastSyncStatus: `Conectado ao ${cloudProviderLabels[provider]}`,
  });
  clearUrlAfterTokenCapture();
  return saved;
}

function clearUrlAfterTokenCapture() {
  try {
    window.history.replaceState(null, "", window.location.pathname);
  } catch {
    // history.replaceState pode falhar em contextos restritos; a captura já foi salva.
  }
}

function stableStringify(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
  }
  return JSON.stringify(String(value));
}

function fnv1aHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function pickUpdatedAt(value: Record<string, unknown> | null | undefined) {
  if (!value || typeof value !== "object") return null;
  const candidate = value.updatedAt ?? value.exportedAt ?? value.modifiedAt;
  if (typeof candidate !== "string") return null;
  const parsed = new Date(candidate).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function pickRevision(value: Record<string, unknown> | null | undefined) {
  if (!value || typeof value !== "object") return null;
  const revision = value.revision ?? value.version ?? null;
  return typeof revision === "string" || typeof revision === "number" ? String(revision) : null;
}

const providerRequestMeta = {
  dropbox: {
    tokenUrl: "https://api.dropboxapi.com/oauth2/token",
    userInfoUrl: "https://api.dropboxapi.com/2/users/get_current_account",
  },
  "google-drive": {
    tokenUrl: "https://oauth2.googleapis.com/token",
    userInfoUrl: "https://www.googleapis.com/oauth2/v3/userinfo",
  },
  onedrive: {
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    userInfoUrl: "https://graph.microsoft.com/v1.0/me",
  },
} as const;

async function exchangeCodeForToken(
  provider: CloudProvider,
  code: string,
  verifier: string,
  redirectUri: string,
  state?: string,
): Promise<ProviderSession> {
  if (provider === "google-drive") {
    const workerResponse = await fetch(`${GOOGLE_DRIVE_WORKER_URL}/oauth/exchange`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        code,
        redirectUri,
        state,
        origin: window.location.origin,
      }),
    });

    const data = (await workerResponse.json().catch(() => ({}))) as {
      ok?: boolean;
      accessToken?: string;
      sessionId?: string;
      expiresIn?: number | string;
      error?: string;
      message?: string;
    };

    if (!workerResponse.ok || !data.ok || !data.accessToken || !data.sessionId) {
      throw new Error(data.message || data.error || "Não foi possível trocar o código do Google pelo token da sessão.");
    }

    const nextExpiresAt = Date.now() + (Number(data.expiresIn ?? 3600) * 1000);
    const session = readProviderSession(provider);
    const connectedSession: ProviderSession = {
      accessToken: data.accessToken,
      sessionId: data.sessionId,
      expiresAt: nextExpiresAt,
      accountName: session?.accountName,
    };

    const profileName = await fetchProviderAccountName(provider, connectedSession.accessToken);
    if (profileName) {
      connectedSession.accountName = profileName;
    }

    writeProviderSession(provider, connectedSession);
    saveCloudSyncConfig({
      provider,
      enabled: true,
      token: connectedSession.accessToken,
      lastSyncStatus: `Conectado ao ${cloudProviderLabels[provider]}`,
    });

    return connectedSession;
  }

  const clientId = getProviderClientId(provider);
  if (!clientId) {
    throw new Error(`Falta VITE_${getProviderEnvName(provider)}_CLIENT_ID no ambiente do frontend.`);
  }

  const params = new URLSearchParams({
    client_id: clientId,
    code,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
    code_verifier: verifier,
  });

  const response = await fetch(providerRequestMeta[provider].tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number | string;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !data.access_token) {
    const errorMsg = data.error_description || data.error || "Não foi possível trocar o código de autorização por um token válido.";
    console.error(`Erro no token exchange do ${provider}:`, {
      status: response.status,
      statusText: response.statusText,
      error: data.error,
      errorDescription: typeof data.error_description === "string" ? data.error_description.slice(0, 200) : undefined,
    });
    throw new Error(`${errorMsg} (Erro ${response.status})`);
  }

  const nextExpiresAt = Date.now() + (Number(data.expires_in ?? 3600) * 1000);
  const session = readProviderSession(provider);
  const connectedSession: ProviderSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? session?.refreshToken,
    expiresAt: nextExpiresAt,
    accountName: session?.accountName,
  };

  const profileName = await fetchProviderAccountName(provider, connectedSession.accessToken);
  if (profileName) {
    connectedSession.accountName = profileName;
  }

  writeProviderSession(provider, connectedSession);
  saveCloudSyncConfig({
    provider,
    enabled: true,
    token: connectedSession.accessToken,
    lastSyncStatus: `Conectado ao ${cloudProviderLabels[provider]}`,
  });

  return connectedSession;
}

async function fetchProviderAccountName(provider: CloudProvider, accessToken: string) {
  if (provider === "dropbox") {
    const response = await fetch(providerRequestMeta.dropbox.userInfoUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    const result = await response.json().catch(() => ({})) as { name?: { familiar_name?: string; display_name?: string }; email?: string; };
    if (!response.ok) return null;
    return result.name?.display_name || result.name?.familiar_name || result.email || "Conta Dropbox";
  }

  if (provider === "google-drive") {
    const response = await fetch(providerRequestMeta["google-drive"].userInfoUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return null;
    const result = await response.json().catch(() => ({})) as { name?: string; email?: string };
    return result.name || result.email || "Conta Google";
  }

  const response = await fetch(providerRequestMeta.onedrive.userInfoUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const result = await response.json().catch(() => ({})) as { displayName?: string; userPrincipalName?: string };
  return result.displayName || result.userPrincipalName || "Conta OneDrive";
}

async function refreshProviderToken(provider: CloudProvider, refreshToken: string): Promise<ProviderSession> {
  if (provider === "google-drive") {
    const session = readProviderSession(provider);
    const sessionId = session?.sessionId ?? refreshToken;
    const workerResponse = await fetch(`${GOOGLE_DRIVE_WORKER_URL}/oauth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${sessionId}`,
      },
      body: JSON.stringify({
        origin: window.location.origin,
      }),
    });

    const data = (await workerResponse.json().catch(() => ({}))) as {
      ok?: boolean;
      accessToken?: string;
      sessionId?: string;
      expiresIn?: number | string;
      error?: string;
      message?: string;
    };

    if (!workerResponse.ok || !data.ok || !data.accessToken || !data.sessionId) {
      throw new Error(data.message || data.error || `Não foi possível renovar o token do ${cloudProviderLabels[provider]}.`);
    }

    const refreshed: ProviderSession = {
      ...(session ?? { accessToken: "", expiresAt: 0 }),
      accessToken: data.accessToken,
      sessionId: data.sessionId,
      expiresAt: Date.now() + (Number(data.expiresIn ?? 3600) * 1000),
    };

    if (!refreshed.accountName) {
      const profileName = await fetchProviderAccountName(provider, refreshed.accessToken);
      if (profileName) {
        refreshed.accountName = profileName;
      }
    }

    writeProviderSession(provider, refreshed);
    saveCloudSyncConfig({ provider, enabled: true, token: refreshed.accessToken, lastSyncStatus: `Token renovado do ${cloudProviderLabels[provider]}` });
    return refreshed;
  }

  const clientId = getProviderClientId(provider);
  if (!clientId) {
    throw new Error(`Falta VITE_${getProviderEnvName(provider)}_CLIENT_ID no ambiente do frontend.`);
  }

  const response = await fetch(providerRequestMeta[provider].tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });

  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number | string;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `Não foi possível renovar o token do ${cloudProviderLabels[provider]}.`);
  }

  const session = readProviderSession(provider) ?? { accessToken: "", expiresAt: 0 };
  const refreshed = {
    ...session,
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + (Number(data.expires_in ?? 3600) * 1000),
  };

  if (!refreshed.accountName) {
    const profileName = await fetchProviderAccountName(provider, refreshed.accessToken);
    if (profileName) {
      refreshed.accountName = profileName;
    }
  }

  writeProviderSession(provider, refreshed);
  saveCloudSyncConfig({ provider, enabled: true, token: refreshed.accessToken, lastSyncStatus: `Token renovado do ${cloudProviderLabels[provider]}` });
  return refreshed;
}

async function ensureAccessToken(provider: CloudProvider) {

  let session = readProviderSession(provider);

  if (!session?.accessToken) {
    const config = readCloudSyncConfig(provider);
    if (config.token && provider !== "google-drive") {
      session = {
        accessToken: config.token,
        expiresAt: 0, // Força tentativa de refresh se possível ou usa o token atual
      };
    }
  }

  if (!session?.accessToken) {
    throw new Error(`Você precisa conectar sua conta do ${cloudProviderLabels[provider]} antes de sincronizar.`);
  }


  // Se o token expirou (ou vai expirar em 1 min)
  if (session.expiresAt > 0 && Date.now() >= session.expiresAt - 60_000) {
    const refreshKey = provider === "google-drive" ? (session.sessionId ?? session.refreshToken ?? "") : session.refreshToken;
    if (!refreshKey) {

      // Se não tem refresh token mas temos um access token que achamos que expirou,
      // tentamos usar ele mesmo assim uma última vez (pode ser que o expiresAt esteja errado)
      return session.accessToken;
    }


    try {
      const refreshedSession = await refreshProviderToken(provider, refreshKey);
      return refreshedSession.accessToken;
    } catch (error) {
      console.error("Erro ao renovar token:", error);
      return session.accessToken;
    }
  }

  return session.accessToken;
}

function buildAuthUrlForProvider(provider: CloudProvider, challenge: string, state: string, redirectUri: string) {
  const clientId = getProviderClientId(provider);
  if (!clientId) {
    throw new Error(`Falta VITE_${getProviderEnvName(provider)}_CLIENT_ID no ambiente do frontend.`);
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });

  if (provider === "dropbox") {
    params.set("scope", "files.content.write files.content.read account_info.read");
    params.set("token_access_type", "offline");
    return `https://www.dropbox.com/oauth2/authorize?${params.toString()}`;
  }

  if (provider === "google-drive") {
    params.set("scope", "openid email profile https://www.googleapis.com/auth/drive.file");
    params.set("access_type", "offline");
    params.set("include_granted_scopes", "true");
    params.set("prompt", "consent");
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  params.set("scope", "Files.ReadWrite offline_access User.Read");
  params.set("response_mode", "query");
  return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`;
}

async function startProviderAuth(provider: CloudProvider) {
  const redirectUri = getRedirectUri();

  if (provider === "google-drive") {
    const popup = window.open("about:blank", "brewcraft-cloud-auth", "width=520,height=700");
    if (!popup) {
      throw new Error("O navegador bloqueou a janela de autenticação. Permita pop-ups para continuar.");
    }

    const timeoutMs = 180000;
    const startedAt = Date.now();
    let settled = false;
    let intervalId: number | undefined;
    let timerId: number | undefined;

    const cleanup = () => {
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
      try {
        popup.close();
      } catch {
        // popup may already be closed or cross-origin.
      }
    };

    const rejectOnce = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      throw new Error(message);
    };

    const resolveOnce = async (session: ProviderSession) => {
      if (settled) return;
      settled = true;
      cleanup();
      return session;
    };

    const promise = new Promise<ProviderSession>((resolve, reject) => {
      const rejectOncePromise = (message: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(message));
      };

      const resolveOncePromise = async (session: ProviderSession) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(session);
      };

      timerId = window.setTimeout(() => {
        rejectOncePromise("Tempo limite da autenticação excedido.");
      }, timeoutMs - (Date.now() - startedAt));

      intervalId = window.setInterval(async () => {
        try {
          try {
            if (popup.closed === true) {
              rejectOncePromise("A janela de autenticação foi fechada antes da conclusão.");
              return;
            }
          } catch {
            // Accessing popup.closed can be blocked while the popup is still cross-origin.
          }

          let popupUrl: string | null = null;
          try {
            popupUrl = popup.location?.href ?? null;
          } catch {
            return;
          }

          if (!popupUrl) return;
          const targetUrl = new URL(popupUrl);
          if (targetUrl.origin !== window.location.origin) {
            return;
          }

          const popupTokenParam = targetUrl.searchParams.get("access_token") || targetUrl.searchParams.get("token");
          if (popupTokenParam) {
            captureCloudTokenFromUrl(provider, targetUrl.search + targetUrl.hash);
            try {
              popup.location.href = "about:blank";
            } catch {
              // Ignora falha ao limpar a URL do popup.
            }
            return;
          }

          const code = targetUrl.searchParams.get("code");
          const returnedState = targetUrl.searchParams.get("state");
          const error = targetUrl.searchParams.get("error");
          const errorDescription = targetUrl.searchParams.get("error_description");

          if (error) {
            rejectOncePromise(errorDescription || error || "A autenticação foi cancelada pelo provedor.");
            return;
          }

          if (!code || !returnedState) {
            return;
          }

          try {
            const session = await exchangeCodeForToken(provider, code, "", redirectUri, returnedState);
            await resolveOncePromise(session);
          } catch (error) {
            rejectOncePromise(error instanceof Error ? error.message : "Não foi possível completar a autenticação.");
          }
        } catch {
          // cross-origin / callback not ready yet; keep waiting.
        }
      }, 350);
    });

    try {
      const workerResponse = await fetch(`${GOOGLE_DRIVE_WORKER_URL}/oauth/start`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          redirectUri,
          origin: window.location.origin,
        }),
      });

      const data = (await workerResponse.json().catch(() => ({}))) as {
        ok?: boolean;
        authUrl?: string;
        state?: string;
        error?: string;
        message?: string;
      };

      if (!workerResponse.ok || !data.ok || !data.authUrl) {
        cleanup();
        throw new Error(data.message || data.error || "Não foi possível iniciar a autenticação do Google Drive.");
      }

      popup.location.href = data.authUrl;
      return await promise;
    } catch (error) {
      cleanup();
      throw error instanceof Error ? error : new Error("Não foi possível iniciar a autenticação do Google Drive.");
    }
  }

  const verifier = randomUrlSafeToken(64);
  const challenge = await sha256Base64Url(verifier);
  const state = randomUrlSafeToken(32);
  const authUrl = buildAuthUrlForProvider(provider, challenge, state, redirectUri);

  writePkceState(provider, { verifier, state });

  const popup = window.open(authUrl, "brewcraft-cloud-auth", "width=520,height=700");
  if (!popup) {
    throw new Error("O navegador bloqueou a janela de autenticação. Permita pop-ups para continuar.");
  }

  const timeoutMs = 180000;
  const startedAt = Date.now();
  let settled = false;
  let isProcessing = false;

  return await new Promise<ProviderSession>((resolve, reject) => {
    const cleanup = () => {
      if (intervalId) {
        window.clearInterval(intervalId);
      }
      if (timerId) {
        window.clearTimeout(timerId);
      }
      try {
        popup.close();
      } catch {
        // popup may already be closed or cross-origin.
      }
      writePkceState(provider, null);
    };

    const rejectOnce = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const resolveOnce = async (session: ProviderSession) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(session);
    };

    const timerId = window.setTimeout(() => {
      rejectOnce("Tempo limite da autenticação excedido.");
    }, timeoutMs - (Date.now() - startedAt));

    const intervalId = window.setInterval(async () => {
      if (isProcessing || settled) return;
      try {
        try {
          if (popup.closed === true) {
            rejectOnce("A janela de autenticação foi fechada antes da conclusão.");
            return;
          }
        } catch {
          // Accessing popup.closed can be blocked while the popup is still cross-origin.
        }

        let popupUrl: string | null = null;
        try {
          popupUrl = popup.location?.href ?? null;
        } catch {
          // popup is still cross-origin. Wait until it returns to this origin.
          return;
        }

        if (!popupUrl) return;

        const targetUrl = new URL(popupUrl);
        if (targetUrl.origin !== window.location.origin) {
          return;
        }

        const popupTokenParam = targetUrl.searchParams.get("access_token") || targetUrl.searchParams.get("token");
        if (popupTokenParam) {
          captureCloudTokenFromUrl(provider, targetUrl.search + targetUrl.hash);
          try {
            popup.location.href = "about:blank";
          } catch {
            // Ignora falha ao limpar a URL do popup.
          }
          return;
        }

        const code = targetUrl.searchParams.get("code");
        const returnedState = targetUrl.searchParams.get("state");
        const error = targetUrl.searchParams.get("error");
        const errorDescription = targetUrl.searchParams.get("error_description");

        if (error) {
          rejectOnce(errorDescription || error || "A autenticação foi cancelada pelo provedor.");
          return;
        }

        // Importante: Não ler o PKCE aqui dentro do loop repetidamente se for usar uma flag de isProcessing
        if (!code || !returnedState || returnedState !== state) {
          return;
        }

        isProcessing = true;

        // Tenta fechar o popup ou mudar sua URL imediatamente para evitar re-processamento
        try {
          popup.location.href = "about:blank";
          popup.close();
        } catch (e) {
          // Ignora se falhar (cross-origin)
        }

        try {
          const session = await exchangeCodeForToken(provider, code, verifier, redirectUri);
          await resolveOnce(session);
        } catch (error) {
          isProcessing = false;
          rejectOnce(error instanceof Error ? error.message : "Não foi possível completar a autenticação.");
        }
      } catch {
        // cross-origin / callback not ready yet; keep waiting until the provider redirects back.
      }
    }, 500);
  });
}

export async function connectProvider(provider: CloudProvider) {
  const existing = readProviderSession(provider);
  if (existing && existing.accessToken && Date.now() < existing.expiresAt - 60_000) {
    return existing;
  }

  const session = await startProviderAuth(provider);
  saveCloudSyncConfig({
    provider,
    enabled: true,
    token: session.accessToken,
    lastSyncStatus: `Conectado ao ${cloudProviderLabels[provider]}`,
  });
  return session;
}

export async function disconnectProvider(provider: CloudProvider) {
  const session = readProviderSession(provider);

  if (provider === "google-drive") {
    try {
 
     const sessionId = session?.sessionId;

      if (sessionId) {
        await fetch(`${GOOGLE_DRIVE_WORKER_URL}/oauth/disconnect`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${sessionId}`,
          },
          body: JSON.stringify({
            origin: window.location.origin,
          }),
        });
      }
    } catch {
      // ignore revocation errors; a local disconnect is still allowed.
    }
  }

  writeProviderSession(provider, null);

  saveCloudSyncConfig({
    provider,
    enabled: false,
    token: "",
    lastSyncStatus: `Desconectado do ${cloudProviderLabels[provider]}`,
  });
}

export async function connectGoogleDrive() {
  return connectProvider("google-drive");
}

export async function disconnectGoogleDrive() {
  return disconnectProvider("google-drive");
}

async function findGoogleDriveFile(config: CloudSyncConfig) {
  const token = await ensureAccessToken("google-drive");
  const folderName = config.folder.trim();
  const fileName = config.fileName.trim() || defaultCloudSyncConfig.fileName;
  const folderQuery = folderName
    ? `name = '${folderName.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    : "";

  let parentId: string | null = null;
  if (folderName) {
    const folderResponse = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(folderQuery)}&fields=files(id,name)&pageSize=10`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (folderResponse.ok) {
      const folderData = await folderResponse.json().catch(() => ({})) as { files?: Array<{ id: string }> };
      parentId = folderData.files?.[0]?.id ?? null;
    }
  }

  const query = parentId
    ? `'${parentId}' in parents and name = '${fileName.replace(/'/g, "\\'")}' and trashed = false`
    : `name = '${fileName.replace(/'/g, "\\'")}' and trashed = false`;

  const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,mimeType,modifiedTime,webViewLink)&pageSize=10`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Não foi possível localizar o arquivo do Google Drive: ${response.status} ${text.slice(0, 200)}`);
  }
  const data = await response.json().catch(() => ({})) as { files?: GoogleDriveFile[] };
  return data.files?.[0] ?? null;
}

async function ensureGoogleDriveFolder(folderName: string, token: string) {
  if (!folderName.trim()) return null;
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(`name = '${folderName.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`)}&fields=files(id,name)&pageSize=10`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new Error(`Não foi possível localizar a pasta do Google Drive: ${response.status}`);
  }

  const data = await response.json().catch(() => ({})) as { files?: Array<{ id: string }> };
  if (data.files?.[0]?.id) return data.files[0].id;

  const createResponse = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: folderName, mimeType: "application/vnd.google-apps.folder" }),
  });

  const createData = await createResponse.json().catch(() => ({})) as { id?: string };
  if (!createResponse.ok || !createData.id) {
    throw new Error("Não foi possível criar a pasta do Google Drive para a sincronização.");
  }
  return createData.id;
}

function normalizeRemotePathSegment(value: string) {
  return value.trim().replace(/^\/+|\/+$/g, "");
}

export function getRemotePath(config: CloudSyncConfig) {
  const folder = normalizeRemotePathSegment(config.folder);
  const fileName = normalizeRemotePathSegment(config.fileName || defaultCloudSyncConfig.fileName);
  const segments = [folder, fileName].filter(Boolean);
  return `/${segments.join("/")}`;
}

async function ensureDropboxFolder(folderPath: string, token: string) {
  const normalized = normalizeRemotePathSegment(folderPath);
  if (!normalized) return;

  const response = await fetch("https://api.dropboxapi.com/2/files/create_folder_v2", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ path: `/${normalized}` }),
  });

  if (response.status === 409) return;
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Não foi possível criar a pasta do Dropbox: ${response.status} ${text.slice(0, 200)}`);
  }
}

async function ensureOneDriveFolder(folderName: string, token: string) {
  if (!folderName.trim()) return;

  const response = await fetch("https://graph.microsoft.com/v1.0/me/drive/root/children", {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Não foi possível acessar a pasta raiz do OneDrive: ${text.slice(0, 200)}`);
  }

  const data = await response.json().catch(() => ({})) as { value?: Array<{ name?: string; id?: string; folder?: Record<string, unknown> }> };
  const folder = data.value?.find((entry) => entry.name === folderName && Boolean(entry.folder));
  if (folder?.id) return folder.id;

  const createResponse = await fetch("https://graph.microsoft.com/v1.0/me/drive/root/children", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: folderName, folder: {} }),
  });

  if (!createResponse.ok) {
    const text = await createResponse.text();
    throw new Error(`Não foi possível criar a pasta do OneDrive: ${text.slice(0, 200)}`);
  }
}


async function readRemoteFile(config: CloudSyncConfig, forceFreshToken = false): Promise<string | null> {
  if (!config.enabled) {
    throw new Error("Ative a sincronização antes de consultar a nuvem.");
  }

  let token = await ensureAccessToken(config.provider);
  if (forceFreshToken) {
    const session = readProviderSession(config.provider);
    const refreshKey = config.provider === "google-drive" ? (session?.sessionId ?? session?.refreshToken ?? "") : session?.refreshToken;
    if (refreshKey) {
      try {
        const refreshed = await refreshProviderToken(config.provider, refreshKey);
        token = refreshed.accessToken;
      } catch {
        // Keep existing token if refresh failed
      }
    }
  }

  if (config.provider === "dropbox") {
    const response = await fetch("https://content.dropboxapi.com/2/files/download", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Dropbox-API-Arg": JSON.stringify({ path: getRemotePath(config) }),
      },
    });

    if (response.status === 401 && !forceFreshToken) {
      return readRemoteFile(config, true);
    }

    if (response.status === 409) {
      const error = await response.json().catch(() => ({}));
      if (error?.error?.[".tag"] === "path" &&
          error?.error?.path?.[".tag"] === "not_found") {
        return null;
      }
    }

    if (!response.ok) {
      throw new Error(`Erro ao ler arquivo no Dropbox: ${response.status} ${await response.text()}`);
    }

    return await response.text();
  }

  if (config.provider === "google-drive") {
    const existing = await findGoogleDriveFile(config);
    if (!existing) return null;

    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${existing.id}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (response.status === 401 && !forceFreshToken) {
      return readRemoteFile(config, true);
    }

    if (!response.ok) {
      throw new Error(`Erro ao ler arquivo no Google Drive: ${response.status} ${await response.text()}`);
    }

    return await response.text();
  }

  const encodedPath = getRemotePath(config).split("/").map((segment) => encodeURIComponent(segment)).join("/");
  const response = await fetch(`https://graph.microsoft.com/v1.0/me/drive/root:/${encodedPath}:/content`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (response.status === 401 && !forceFreshToken) {
    return readRemoteFile(config, true);
  }

  if (response.status === 404) return null;

  if (!response.ok) {
    throw new Error(`Erro ao ler arquivo no OneDrive: ${response.status} ${await response.text()}`);
  }

  return await response.text();
}

async function writeRemoteFile(config: CloudSyncConfig, content: string, forceFreshToken = false) {
  if (!config.enabled) {
    throw new Error("Ative a sincronização para continuar.");
  }

  let token = await ensureAccessToken(config.provider);
  if (forceFreshToken) {
    const session = readProviderSession(config.provider);
    const refreshKey = config.provider === "google-drive" ? (session?.sessionId ?? session?.refreshToken ?? "") : session?.refreshToken;
    if (refreshKey) {
      try {
        const refreshed = await refreshProviderToken(config.provider, refreshKey);
        token = refreshed.accessToken;
      } catch {
        // Keep existing token if refresh failed
      }
    }
  }

  if (config.provider === "dropbox") {
    if (!content || !content.trim()) {
      throw new Error("Não há conteúdo válido para enviar ao Dropbox.");
    }
    await ensureDropboxFolder(config.folder, token);
    const response = await fetch("https://content.dropboxapi.com/2/files/upload", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/octet-stream",
        "Dropbox-API-Arg": JSON.stringify({
          path: getRemotePath(config),
          mode: { ".tag": "overwrite" },
          autorename: false,
          mute: true,
        }),
      },
      body: content,
    });
    if (response.status === 401 && !forceFreshToken) {
      return writeRemoteFile(config, content, true);
    }
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Erro ao gravar no Dropbox: ${response.status} ${text.slice(0, 200)}`);
    }
    return;
  }

  if (config.provider === "google-drive") {
    const folderId = await ensureGoogleDriveFolder(config.folder, token);
    const existing = await findGoogleDriveFile(config);

    if (existing) {
      const response = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: content,
      });
      if (response.status === 401 && !forceFreshToken) {
        return writeRemoteFile(config, content, true);
      }
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Erro ao gravar no Google Drive: ${response.status} ${text.slice(0, 200)}`);
      }
      return;
    }

    const metadata = {
      name: config.fileName.trim() || defaultCloudSyncConfig.fileName,
      mimeType: "application/json",
      description: "BrewCraft backup",
      ...(folderId ? { parents: [folderId] } : {}),
    };

    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("file", new Blob([content], { type: "application/json" }));

    const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    });
    if (response.status === 401 && !forceFreshToken) {
      return writeRemoteFile(config, content, true);
    }
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Erro ao gravar no Google Drive: ${response.status} ${text.slice(0, 200)}`);
    }
    return;
  }

  await ensureOneDriveFolder(config.folder, token);
  const encodedPath = getRemotePath(config).split("/").map((segment) => encodeURIComponent(segment)).join("/");
  const response = await fetch(`https://graph.microsoft.com/v1.0/me/drive/root:/${encodedPath}:/content`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: content,
  });
  if (response.status === 401 && !forceFreshToken) {
    return writeRemoteFile(config, content, true);
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Erro ao gravar no OneDrive: ${response.status} ${text.slice(0, 200)}`);
  }
}

let syncInFlight: Promise<{ action: "uploaded" | "downloaded" | "skipped"; message: string }> | null = null;
let queuedSyncAfterCurrent = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let autoSyncInitialized = false;

function isOfflineNavigator(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function scheduleDebouncedCloudSync(delayMs = 1800) {
  if (typeof window === "undefined") return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void syncCloudData().catch(() => {});
  }, delayMs);
}

export function flushPendingCloudSyncNow(): Promise<{ action: "uploaded" | "downloaded" | "skipped"; message: string } | null> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (syncInFlight) {
    queuedSyncAfterCurrent = true;
    return syncInFlight;
  }
  return syncCloudData();
}

export function initAutoCloudSync(): () => void {
  if (typeof window === "undefined") return () => {};

  if (!autoSyncInitialized) {
    autoSyncInitialized = true;
    onLocalMutation(() => {
      scheduleDebouncedCloudSync(1800);
    });
  }

  let lastBackgroundCheck = 0;

  const handleVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      if (isPendingCloudPush()) {
        void syncCloudData().catch(() => {});
      } else {
        void syncCloudData().catch(() => {});
      }
    } else if (isPendingCloudPush()) {
      void flushPendingCloudSyncNow().catch(() => {});
    }
  };

  const handleFocus = () => {
    void syncCloudData().catch(() => {});
  };

  const handleOnline = () => {
    void syncCloudData().catch(() => {});
  };

  const handleBeforeUnload = () => {
    if (isPendingCloudPush()) {
      void flushPendingCloudSyncNow().catch(() => {});
    }
  };

  const intervalId = window.setInterval(() => {
    if (document.visibilityState === "visible" && Date.now() - lastBackgroundCheck >= 60_000) {
      lastBackgroundCheck = Date.now();
      void syncCloudData().catch(() => {});
    }
  }, 30_000);

  // Initial check on app load / F5
  void syncCloudData().catch(() => {});

  window.addEventListener("online", handleOnline);
  window.addEventListener("focus", handleFocus);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("beforeunload", handleBeforeUnload);

  return () => {
    window.clearInterval(intervalId);
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("focus", handleFocus);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("beforeunload", handleBeforeUnload);
  };
}

export function useCloudSyncStatus(): CloudSyncUiState & { refreshNow: () => void } {
  const readCurrent = (): CloudSyncUiState => {
    const cfg = readCloudSyncConfig();
    let phase: CloudSyncPhase = "idle";
    if (isOfflineNavigator()) phase = "offline";
    else if (cfg.lastSyncStatus.includes("Erro") || cfg.lastSyncStatus.includes("falha")) phase = "error";
    else if (cfg.lastSyncAt) phase = "synced";

    return {
      phase,
      message: cfg.lastSyncStatus || "Pronto para sincronizar",
      lastSyncAt: cfg.lastSyncAt,
      provider: cfg.provider,
      pendingPush: isPendingCloudPush(),
    };
  };

  const [state, setState] = useState<CloudSyncUiState>(readCurrent);

  useEffect(() => {
    const handleUi = (event: Event) => {
      const detail = (event as CustomEvent<Partial<CloudSyncUiState>>).detail;
      if (!detail) {
        setState(readCurrent());
        return;
      }
      setState(prev => ({ ...prev, ...detail }));
    };
    const handleLocal = () => setState(readCurrent());

    window.addEventListener(CLOUD_SYNC_UI_EVENT, handleUi);
    window.addEventListener("brewfather-store", handleLocal);
    window.addEventListener("brewfather-settings-change", handleLocal);
    window.addEventListener("storage", handleLocal);
    window.addEventListener("online", handleLocal);
    window.addEventListener("offline", handleLocal);

    return () => {
      window.removeEventListener(CLOUD_SYNC_UI_EVENT, handleUi);
      window.removeEventListener("brewfather-store", handleLocal);
      window.removeEventListener("brewfather-settings-change", handleLocal);
      window.removeEventListener("storage", handleLocal);
      window.removeEventListener("online", handleLocal);
      window.removeEventListener("offline", handleLocal);
    };
  }, []);

  return {
    ...state,
    refreshNow: () => {
      void syncCloudData().catch(() => {});
    },
  };
}

export async function syncCloudData(
  provider: CloudProvider = getActiveCloudProvider()
): Promise<{ action: "uploaded" | "downloaded" | "skipped"; message: string }> {
  if (syncInFlight) {
    queuedSyncAfterCurrent = true;
    return syncInFlight;
  }

  if (isOfflineNavigator()) {
    updateCloudSyncUi({ phase: "offline", message: "Sem conexão com a internet — alterações enfileiradas localmente." });
    return { action: "skipped", message: "Offline: alterações aguardando conexão." };
  }

  const config = readCloudSyncConfig(provider);
  if (!config.enabled || !config.token) {
    return {
      action: "skipped",
      message: config.enabled ? "Aguardando autenticação na nuvem." : "Sincronização automática desativada.",
    };
  }

  const runPromise = (async (): Promise<{ action: "uploaded" | "downloaded" | "skipped"; message: string }> => {
    updateCloudSyncUi({ phase: "syncing", message: "Sincronizando com a nuvem...", provider });
    try {
      const result = await executeSyncOnce(provider);
      updateCloudSyncUi({
        phase: "synced",
        message: result.message,
        lastSyncAt: new Date().toISOString(),
        provider,
        pendingPush: isPendingCloudPush(),
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha ao sincronizar com a nuvem.";
      updateCloudSyncUi({ phase: "error", message: msg, provider });
      throw err;
    }
  })();

  syncInFlight = runPromise;
  try {
    return await runPromise;
  } finally {
    syncInFlight = null;
    if (queuedSyncAfterCurrent) {
      queuedSyncAfterCurrent = false;
      setTimeout(() => {
        void syncCloudData().catch(() => {});
      }, 250);
    }
  }
}

async function executeSyncOnce(
  provider: CloudProvider
): Promise<{ action: "uploaded" | "downloaded" | "skipped"; message: string }> {
  const config = readCloudSyncConfig(provider);
  const localPayload = makeCloudPayload();
  const localSignature = fnv1aHash(
    stableStringify({
      data: localPayload.data,
      settings: localPayload.settings,
      calculatorFavorites: localPayload.calculatorFavorites,
    })
  );

  const localUpdatedMs = new Date(localPayload.updatedAt).getTime();
  const hasLocalMutation = isPendingCloudPush();

  // Criptografa chaves de IA antes do push se houver senha de sync
  const localPayloadForUpload = await preparePayloadForUpload(localPayload);
  const localPayloadJson = JSON.stringify(localPayloadForUpload, null, 2);
  const baselineKey = `brewcraft-cloud-baseline-${provider}`;
  const lastSyncedRevision = localStorage.getItem(baselineKey);

  const remoteText = await readRemoteFile(config);

  // Caso 1: Nenhum arquivo existe na nuvem ainda.
  if (!remoteText) {
    await writeRemoteFile(config, localPayloadJson);
    localStorage.setItem(baselineKey, localSignature);
    setLocalSyncedTimestamp(localPayload.updatedAt, true);

    saveCloudSyncConfig({
      provider,
      lastSyncAt: new Date().toISOString(),
      lastSyncStatus: "Dados enviados para a nuvem",
    });

    return {
      action: "uploaded",
      message: "Dados locais enviados para a nuvem.",
    };
  }

  let remotePayload: Record<string, unknown>;
  try {
    remotePayload = JSON.parse(remoteText);
  } catch {
    throw new Error("O arquivo da nuvem está inválido. Nenhum dado foi sobrescrito.");
  }

  if (
    !remotePayload ||
    typeof remotePayload !== "object" ||
    !remotePayload.data ||
    typeof remotePayload.data !== "object" ||
    Array.isArray(remotePayload.data)
  ) {
    throw new Error("O backup da nuvem possui estrutura inválida. Nenhum dado foi sobrescrito.");
  }

  // Descriptografa chaves de IA do payload remoto se existirem
  remotePayload = await processRemotePayload(remotePayload);

  const remoteData = remotePayload.data as Record<string, unknown>;
  for (const collection of Object.keys(storageKeys)) {
    if (!Array.isArray(remoteData[collection])) {
      remoteData[collection] = [];
    }
  }

  const remoteSignature = fnv1aHash(
    stableStringify({
      data: remotePayload.data,
      settings: remotePayload.settings ?? {},
      calculatorFavorites: remotePayload.calculatorFavorites ?? [],
    })
  );

  // Caso 2: Conteúdo idêntico (mesma assinatura/hash). Limpa fila de push para evitar loop.
  if (localSignature === remoteSignature) {
    localStorage.setItem(baselineKey, remoteSignature);
    setLocalSyncedTimestamp(
      typeof remotePayload.updatedAt === "string" ? remotePayload.updatedAt : localPayload.updatedAt,
      true
    );

    saveCloudSyncConfig({
      provider,
      lastSyncAt: new Date().toISOString(),
      lastSyncStatus: "Sincronizado",
    });

    return {
      action: "skipped",
      message: "Dados já sincronizados.",
    };
  }

  const remoteUpdatedMs = pickUpdatedAt(remotePayload) ?? 0;

  // Caso 3: Dispositivo recém-aberto ou primeira sincronização (sem baseline anterior).
  // Regra: se não houve edição local (ou nuvem é mais recente), baixar da nuvem automaticamente sem sobrescrever!
  if (!lastSyncedRevision) {
    if (!hasLocalMutation || remoteUpdatedMs >= localUpdatedMs) {
      runWithoutCloudPush(() => {
        restoreBackup(remotePayload);
      });
      localStorage.setItem(baselineKey, remoteSignature);
      setLocalSyncedTimestamp(
        typeof remotePayload.updatedAt === "string" ? remotePayload.updatedAt : new Date().toISOString(),
        true
      );

      saveCloudSyncConfig({
        provider,
        lastSyncAt: new Date().toISOString(),
        lastSyncStatus: "Dados baixados da nuvem",
      });

      return {
        action: "downloaded",
        message: "Dados mais recentes da nuvem restaurados automaticamente.",
      };
    }

    // Usuário editou offline antes do primeiro pull e timestamp local é mais novo que nuvem
    const localPayloadForUploadNow = await preparePayloadForUpload(localPayload);
    await writeRemoteFile(config, JSON.stringify(localPayloadForUploadNow, null, 2));
    localStorage.setItem(baselineKey, localSignature);
    setLocalSyncedTimestamp(localPayload.updatedAt, true);

    saveCloudSyncConfig({
      provider,
      lastSyncAt: new Date().toISOString(),
      lastSyncStatus: "Dados enviados para a nuvem",
    });

    return {
      action: "uploaded",
      message: "Dados locais mais recentes enviados para a nuvem.",
    };
  }

  const localChanged = localSignature !== lastSyncedRevision;
  const remoteChanged = remoteSignature !== lastSyncedRevision;

  // Caso 4: Ambos os lados mudaram desde a última sincronização (edição offline simultânea em 2 dispositivos).
  // O timestamp UTC/ISO mais recente prevalece para impedir que um dispositivo antigo sobrescreva dados novos.
  if (localChanged && remoteChanged) {
    if (remoteUpdatedMs > localUpdatedMs && !hasLocalMutation) {
      runWithoutCloudPush(() => {
        restoreBackup(remotePayload);
      });
      localStorage.setItem(baselineKey, remoteSignature);
      setLocalSyncedTimestamp(
        typeof remotePayload.updatedAt === "string" ? remotePayload.updatedAt : new Date().toISOString(),
        true
      );

      saveCloudSyncConfig({
        provider,
        lastSyncAt: new Date().toISOString(),
        lastSyncStatus: "Dados baixados da nuvem",
      });

      return {
        action: "downloaded",
        message: "Versão mais recente da nuvem restaurada automaticamente.",
      };
    }

    if (remoteUpdatedMs > localUpdatedMs) {
      runWithoutCloudPush(() => {
        restoreBackup(remotePayload);
      });
      localStorage.setItem(baselineKey, remoteSignature);
      setLocalSyncedTimestamp(
        typeof remotePayload.updatedAt === "string" ? remotePayload.updatedAt : new Date().toISOString(),
        true
      );

      saveCloudSyncConfig({
        provider,
        lastSyncAt: new Date().toISOString(),
        lastSyncStatus: "Dados baixados da nuvem",
      });

      return {
        action: "downloaded",
        message: "Versão mais recente da nuvem aplicada automaticamente (timestamp mais novo prevaleceu).",
      };
    }

    // Caso contrário, a alteração local é a mais recente (ou empatou com push pendente)
    const localPayloadForUploadNow = await preparePayloadForUpload(localPayload);
    await writeRemoteFile(config, JSON.stringify(localPayloadForUploadNow, null, 2));
    localStorage.setItem(baselineKey, localSignature);
    setLocalSyncedTimestamp(localPayload.updatedAt, true);

    saveCloudSyncConfig({
      provider,
      lastSyncAt: new Date().toISOString(),
      lastSyncStatus: "Dados enviados para a nuvem",
    });

    return {
      action: "uploaded",
      message: "Alteração local mais recente enviada para a nuvem.",
    };
  }

  // Caso 5: Apenas um dos lados mudou em relação ao baseline.
  if (remoteChanged) {
    runWithoutCloudPush(() => {
      restoreBackup(remotePayload);
    });

    localStorage.setItem(baselineKey, remoteSignature);
    setLocalSyncedTimestamp(
      typeof remotePayload.updatedAt === "string" ? remotePayload.updatedAt : new Date().toISOString(),
      true
    );

    saveCloudSyncConfig({
      provider,
      lastSyncAt: new Date().toISOString(),
      lastSyncStatus: "Dados baixados da nuvem",
    });

    return {
      action: "downloaded",
      message: "Dados recebidos da nuvem e restaurados localmente.",
    };
  }

  if (localChanged || hasLocalMutation) {
    const localPayloadForUploadNow = await preparePayloadForUpload(localPayload);
    await writeRemoteFile(config, JSON.stringify(localPayloadForUploadNow, null, 2));

    localStorage.setItem(baselineKey, localSignature);
    setLocalSyncedTimestamp(localPayload.updatedAt, true);

    saveCloudSyncConfig({
      provider,
      lastSyncAt: new Date().toISOString(),
      lastSyncStatus: "Dados enviados para a nuvem",
    });

    return {
      action: "uploaded",
      message: "Dados locais enviados para a nuvem.",
    };
  }

  return {
    action: "skipped",
    message: "Nenhuma alteração detectada.",
  };
}

export function getSyncFilePath(config: CloudSyncConfig) {
  return getRemotePath(config);
}

export async function listGoogleDriveFiles(): Promise<GoogleDriveFile[]> {
  const token = await ensureAccessToken("google-drive");
  const response = await fetch("https://www.googleapis.com/drive/v3/files?q=mimeType%20%3D%20%27application%2Fjson%27%20and%20trashed%20%3D%20false&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,modifiedTime,webViewLink)&pageSize=50", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Não foi possível listar arquivos do Google Drive: ${response.status} ${text.slice(0, 200)}`);
  }
  const data = await response.json().catch(() => ({})) as { files?: GoogleDriveFile[] };
  return data.files ?? [];
}

export async function loadGoogleDriveFile(fileId: string): Promise<string> {
  const token = await ensureAccessToken("google-drive");
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Arquivo não encontrado ou sem acesso: ${response.status} ${text.slice(0, 200)}`);
  }
  const text = await response.text();
  try {
    JSON.parse(text);
    return text;
  } catch {
    throw new Error("O arquivo selecionado não é um JSON válido do BrewCraft.");
  }
}

export async function createGoogleDriveFile(fileName: string, content: string): Promise<GoogleDriveFile> {
  const token = await ensureAccessToken("google-drive");
  const folderId = await ensureGoogleDriveFolder(readCloudSyncConfig("google-drive").folder, token);
  const metadata = {
    name: fileName || defaultCloudSyncConfig.fileName,
    mimeType: "application/json",
    description: "Arquivo de backup do BrewCraft",
    ...(folderId ? { parents: [folderId] } : {}),
  };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("file", new Blob([content], { type: "application/json" }));

  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Não foi possível criar o arquivo no Google Drive: ${response.status} ${text.slice(0, 200)}`);
  }
  const file = await response.json().catch(() => ({})) as GoogleDriveFile;
  return file;
}

export async function saveGoogleDriveFile(fileId: string, content: string): Promise<GoogleDriveFile> {
  const token = await ensureAccessToken("google-drive");
  const response = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: content,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Não foi possível salvar o arquivo no Google Drive: ${response.status} ${text.slice(0, 200)}`);
  }
  return await response.json().catch(() => ({})) as GoogleDriveFile;
}

export function getGooglePickerApiKey() {
  return (import.meta.env.VITE_GOOGLE_PICKER_API_KEY ?? "").trim();
}

export function getGooglePickerAppId() {
  return (import.meta.env.VITE_GOOGLE_APP_ID ?? "").trim();
}

export async function openGoogleDrivePicker(): Promise<GoogleDriveFile | null> {
  const files = await listGoogleDriveFiles();
  return files[0] ?? null;
}

export function getProviderConnectionStatus(provider: CloudProvider) {
  const session = readProviderSession(provider);
  const config = readCloudSyncConfig(provider);
  return deriveCloudProviderConnectionStatus(session, config);
}

export function deriveCloudProviderConnectionStatus(
  session: CloudSyncSessionState | null,
  config: CloudSyncConfig,
) {
  const hasToken = Boolean(session?.accessToken || config.token);
  const connected = hasToken && (config.enabled || Boolean(session?.accessToken));
  const accountName = session?.accountName ?? (config.enabled && hasToken ? "Conta conectada" : null);

  return {
    connected,
    accountName,
    lastSync: config.lastSyncAt,
    lastSyncStatus: config.lastSyncStatus || defaultCloudSyncConfig.lastSyncStatus,
  };
}

export function getConnectedProviderAccountName(provider: CloudProvider) {
  return getProviderAccountName(provider) ?? (readCloudSyncConfig(provider).enabled ? "Conta conectada" : null);
}

export async function resolveCloudConflict(provider: CloudProvider, resolution: "local-wins" | "remote-wins") {
  try {
    localStorage.removeItem("brewfather-cloud-conflict");
  } catch {
    // Ignore
  }
  if (resolution === "local-wins") {
    markLocalMutation();
  }
  return syncCloudData(provider);
}

function getAiChatFileName(chatId: string) {
  return `ai-chat-${chatId}.json`;
}

function getAiChatUpdatedAt(chat: Partial<ChatSession> | null | undefined) {
  if (!chat || typeof chat !== "object") return 0;
  const updatedAt = chat.updatedAt;
  if (typeof updatedAt !== "string") return 0;
  const ms = new Date(updatedAt).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

async function readAiChatRemoteFile(config: CloudSyncConfig, chatId: string): Promise<ChatSession | null> {
  const remoteConfig = { ...config, fileName: getAiChatFileName(chatId) };
  const remoteText = await readRemoteFile(remoteConfig);
  if (!remoteText) return null;

  try {
    const parsed = JSON.parse(remoteText) as Partial<ChatSession>;
    if (!parsed || typeof parsed !== "object" || typeof parsed.id !== "string" || !Array.isArray(parsed.messages)) {
      return null;
    }

    return {
      id: parsed.id,
      title: typeof parsed.title === "string" ? parsed.title : "Nova conversa",
      messages: parsed.messages as ChatMessage[],
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function writeAiChatRemoteFile(config: CloudSyncConfig, chat: ChatSession) {
  const remoteConfig = { ...config, fileName: getAiChatFileName(chat.id) };
  await writeRemoteFile(remoteConfig, JSON.stringify(chat, null, 2));
}

async function listAiChatFiles(config: CloudSyncConfig): Promise<Array<{ id: string; name: string; modifiedTime?: string }>> {
  const token = await ensureAccessToken(config.provider);

  if (config.provider === "dropbox") {
    const folder = normalizeRemotePathSegment(config.folder);
    const response = await fetch("https://api.dropboxapi.com/2/files/list_folder", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ path: folder ? `/${folder}` : "/", recursive: true }),
    });

    if (!response.ok) return [];

    const data = await response.json().catch(() => ({})) as { entries?: Array<{ path_lower?: string; name?: string; server_modified?: string }> };
    return (data.entries ?? [])
      .filter((entry) => typeof entry.path_lower === "string" && /\/ai-chat-.*\.json$/i.test(entry.path_lower))
      .map((entry) => ({
        id: (entry.path_lower ?? "").replace(/^.*\/ai-chat-/, "").replace(/\.json$/i, ""),
        name: entry.name ?? "ai-chat.json",
        modifiedTime: entry.server_modified,
      }));
  }

  if (config.provider === "google-drive") {
    const folderId = await ensureGoogleDriveFolder(config.folder, token);
    const query = folderId
      ? `'${folderId}' in parents and name contains 'ai-chat-' and mimeType = 'application/json' and trashed = false`
      : "name contains 'ai-chat-' and mimeType = 'application/json' and trashed = false";
    const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,modifiedTime)&pageSize=100`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) return [];
    const data = await response.json().catch(() => ({})) as { files?: Array<{ name?: string; modifiedTime?: string }> };
    return (data.files ?? [])
      .filter((file) => /^ai-chat-.*\.json$/i.test(file.name ?? ""))
      .map((file) => ({
        id: (file.name ?? "").replace(/^ai-chat-/, "").replace(/\.json$/i, ""),
        name: file.name ?? "ai-chat.json",
        modifiedTime: file.modifiedTime,
      }));
  }

  const response = await fetch("https://graph.microsoft.com/v1.0/me/drive/root/children", {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) return [];
  const data = await response.json().catch(() => ({})) as { value?: Array<{ name?: string; lastModifiedDateTime?: string }> };
  return (data.value ?? [])
    .filter((file) => /^ai-chat-.*\.json$/i.test(file.name ?? ""))
    .map((file) => ({
      id: (file.name ?? "").replace(/^ai-chat-/, "").replace(/\.json$/i, ""),
      name: file.name ?? "ai-chat.json",
      modifiedTime: file.lastModifiedDateTime,
    }));
}

export async function syncAiChats(provider: CloudProvider = readCloudSyncConfig().provider) {
  const syncEnabled = localStorage.getItem(AI_SYNC_ENABLED_STORAGE_KEY) === "true";
  if (!syncEnabled) {
    return { uploaded: 0, downloaded: 0, total: 0 };
  }

  const config = readCloudSyncConfig(provider);
  if (!config.enabled) {
    return { uploaded: 0, downloaded: 0, total: 0 };
  }

  const localChats = readStoredAiChats();
  const localMap = new Map(localChats.map((chat) => [chat.id, chat]));
  const remoteFiles = await listAiChatFiles(config);
  const remoteMap = new Map<string, ChatSession>();

  for (const file of remoteFiles) {
    const chat = await readAiChatRemoteFile(config, file.id);
    if (chat) remoteMap.set(chat.id, chat);
  }

  let uploaded = 0;
  for (const chat of localChats) {
    const remote = remoteMap.get(chat.id);
    if (!remote || getAiChatUpdatedAt(remote) < getAiChatUpdatedAt(chat)) {
      await writeAiChatRemoteFile(config, chat);
      uploaded += 1;
    }
  }

  let downloaded = 0;
  const merged = new Map<string, ChatSession>();
  for (const chat of localChats) merged.set(chat.id, chat);
  for (const [id, remote] of remoteMap.entries()) {
    const local = merged.get(id);
    if (!local || getAiChatUpdatedAt(remote) > getAiChatUpdatedAt(local)) {
      merged.set(id, remote);
      downloaded += 1;
    }
  }

  const nextSessions = [...merged.values()].sort((a, b) => getAiChatUpdatedAt(b) - getAiChatUpdatedAt(a));
  writeStoredAiChats(nextSessions);

  return {
    uploaded,
    downloaded,
    total: nextSessions.length,
  };
}

export { readBackupData as readAllLocalData };
