/**
 * Criptografia ponta a ponta para sincronização segura de chaves de API via Dropbox.
 * Usa Web Crypto API: AES-256-GCM + PBKDF2.
 */

// Configurações de derivação de chave
const PBKDF2_ITERATIONS = 100000; // Número adequado de iterações (OWASP recomenda >= 100k em 2024)
const PBKDF2_HASH = "SHA-256";
const KEY_LENGTH = 256; // bits
const AES_ALGORITHM = "AES-GCM";
const IV_LENGTH = 12; // 96 bits para GCM (recomendado)
const SALT_LENGTH = 16; // 128 bits
const HASH_ALGORITHM = "SHA-256";

/** Cache em memória para a chave de criptografia derivada (nunca persistida) */
let cachedCryptoKey: CryptoKey | null = null;
let cachedKeyExpiry: number | null = null;

/** Limpa a chave em memória */
function clearCachedKey(): void {
  cachedCryptoKey = null;
  cachedKeyExpiry = null;
}

/** Verifica se há uma chave válida em cache */
function hasCachedKey(): boolean {
  if (!cachedCryptoKey || !cachedKeyExpiry) return false;
  if (Date.now() > cachedKeyExpiry) {
    clearCachedKey();
    return false;
  }
  return true;
}

/** Define a chave derivada em cache com expiração */
function setCachedKey(key: CryptoKey, expiresAt: number): void {
  cachedCryptoKey = key;
  cachedKeyExpiry = expiresAt;
}

/** Obtém a chave em cache se válida */
function getCachedKey(): CryptoKey | null {
  if (hasCachedKey()) return cachedCryptoKey;
  return null;
}

/** Gera salt aleatório criptograficamente seguro */
export function generateSalt(): Uint8Array {
  const salt = new Uint8Array(SALT_LENGTH);
  crypto.getRandomValues(salt);
  return salt;
}

/** Gera IV aleatório para cada operação de criptografia */
function generateIv(): Uint8Array {
  const iv = new Uint8Array(IV_LENGTH);
  crypto.getRandomValues(iv);
  return iv;
}

/** Converte ArrayBuffer para base64url */
export function toBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** Converte base64url para Uint8Array */
export function fromBase64Url(base64url: string): Uint8Array {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - base64.length % 4) % 4), "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Deriva chave de criptografia a partir da senha usando PBKDF2 */
async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits", "deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: PBKDF2_HASH,
    },
    keyMaterial,
    { name: AES_ALGORITHM, length: KEY_LENGTH },
    false, // não exportável
    ["encrypt", "decrypt"]
  );
}

/** Calcula hash da senha para verificação local (não usada para criptografia) */
export async function hashSyncPassword(password: string, salt: Uint8Array): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );

  const hashBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: PBKDF2_HASH,
    },
    keyMaterial,
    256
  );

  return toBase64Url(hashBits);
}

/** Verifica se a senha fornecida corresponde ao hash armazenado */
export async function verifySyncPassword(password: string, storedHash: string, storedSalt: string): Promise<boolean> {
  const salt = fromBase64Url(storedSalt);
  const computedHash = await hashSyncPassword(password, salt);
  return computedHash === storedHash;
}

/** Criptografa dados (chaves de API) com AES-256-GCM usando senha */
export async function encryptSyncData(
  data: Record<string, string>,
  password: string
): Promise<{
  ciphertext: string; // base64url
  iv: string; // base64url
  salt: string; // base64url
  passwordHash: string; // base64url (para verificação)
}> {
  const salt = generateSalt();
  const iv = generateIv();
  const key = await deriveKey(password, salt);

  const encoder = new TextEncoder();
  const plaintext = encoder.encode(JSON.stringify(data));

  const ciphertext = await crypto.subtle.encrypt(
    { name: AES_ALGORITHM, iv },
    key,
    plaintext
  );

  const passwordHash = await hashSyncPassword(password, salt);

  return {
    ciphertext: toBase64Url(ciphertext),
    iv: toBase64Url(iv),
    salt: toBase64Url(salt),
    passwordHash,
  };
}

/** Criptografa dados usando chave já derivada em cache (para upload automático) */
export async function encryptSyncDataWithCachedKey(
  data: Record<string, string>
): Promise<{
  ciphertext: string; // base64url
  iv: string; // base64url
  salt: string; // base64url (salt vazio, não usado pois chave já derivada)
  passwordHash: string; // base64url (hash vazio, não usado)
}> {
  const key = getCachedKey();
  if (!key) {
    throw new Error("Nenhuma chave de criptografia em cache. Sincronização bloqueada.");
  }

  const salt = new Uint8Array(SALT_LENGTH); // Salt vazio para compatibilidade
  const iv = generateIv();

  const encoder = new TextEncoder();
  const plaintext = encoder.encode(JSON.stringify(data));

  const ciphertext = await crypto.subtle.encrypt(
    { name: AES_ALGORITHM, iv },
    key,
    plaintext
  );

  return {
    ciphertext: toBase64Url(ciphertext),
    iv: toBase64Url(iv),
    salt: toBase64Url(salt),
    passwordHash: "", // Não usado com chave em cache
  };
}

/** Deriva e armazena a chave em cache a partir da senha */
export async function deriveAndCacheKey(password: string, salt: Uint8Array, expiresAt: number): Promise<CryptoKey> {
  const key = await deriveKey(password, salt);
  setCachedKey(key, expiresAt);
  return key;
}

/** Limpa a chave em cache (chamado ao bloquear, expirar ou recarregar) */
export function clearSyncKeyCache(): void {
  clearCachedKey();
}

/** Verifica se há chave válida em cache para upload automático */
export function hasSyncKeyCache(): boolean {
  return hasCachedKey();
}

/** Descriptografa dados (chaves de API) com AES-256-GCM */
export async function decryptSyncData(
  ciphertextB64: string,
  ivB64: string,
  saltB64: string,
  password: string
): Promise<Record<string, string>> {
  const salt = fromBase64Url(saltB64);
  const iv = fromBase64Url(ivB64);
  const ciphertext = fromBase64Url(ciphertextB64);
  const key = await deriveKey(password, salt);

  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: AES_ALGORITHM, iv },
      key,
      ciphertext
    );

    const decoder = new TextDecoder();
    const json = decoder.decode(plaintext);
    return JSON.parse(json);
  } catch (error) {
    // Falha de descriptografia (senha errada, dados corrompidos, etc.)
    throw new Error("Falha ao descriptografar: senha incorreta ou dados inválidos");
  }
}

/** Verifica se o desbloqueio local ainda é válido */
export function isSyncUnlocked(settings: { syncUnlockedUntil?: number }): boolean {
  if (!settings.syncUnlockedUntil) return false;
  return Date.now() < settings.syncUnlockedUntil;
}

/** Define o desbloqueio local por um período (ex: 30 dias) */
export function setSyncUnlocked(settings: { syncUnlockedUntil?: number }, days: number = 30): void {
  settings.syncUnlockedUntil = Date.now() + days * 24 * 60 * 60 * 1000;
}

/** Revoga o desbloqueio local */
export function revokeSyncUnlocked(settings: { syncUnlockedUntil?: number }): void {
  delete settings.syncUnlockedUntil;
}