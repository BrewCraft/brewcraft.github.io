/** Dependency-free local mutation & remote-pull guard signal to prevent sync loops and circular imports. */

export const LOCAL_UPDATED_AT_KEY = "brewcraft-local-updated-at";
export const PENDING_PUSH_KEY = "brewcraft-cloud-pending-push";
export const PENDING_PUSH_AT_KEY = "brewcraft-cloud-pending-push-at";

const STALE_PENDING_PUSH_MS = 24 * 60 * 60 * 1000;

let applyingRemoteSyncDepth = 0;
const mutationListeners = new Set<(updatedAt: string) => void>();

export function isApplyingRemoteSync(): boolean {
  return applyingRemoteSyncDepth > 0;
}

export function runWithoutCloudPush<T>(fn: () => T): T {
  applyingRemoteSyncDepth += 1;
  try {
    return fn();
  } finally {
    applyingRemoteSyncDepth -= 1;
  }
}

export function getLocalUpdatedAt(): string | null {
  try {
    const raw = localStorage.getItem(LOCAL_UPDATED_AT_KEY);
    if (!raw) return null;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? raw : null;
  } catch {
    return null;
  }
}

export function setLocalSyncedTimestamp(isoTimestamp: string, clearPending = true): void {
  try {
    localStorage.setItem(LOCAL_UPDATED_AT_KEY, isoTimestamp);
    if (clearPending) {
      localStorage.removeItem(PENDING_PUSH_KEY);
      localStorage.removeItem(PENDING_PUSH_AT_KEY);
    }
  } catch {
    // Ignore storage quota / SSR errors
  }
}

export function isPendingCloudPush(): boolean {
  try {
    if (localStorage.getItem(PENDING_PUSH_KEY) !== "true") return false;
    const atRaw = localStorage.getItem(PENDING_PUSH_AT_KEY);
    if (!atRaw || !Number.isFinite(Number(atRaw))) return false;
    if (Date.now() - Number(atRaw) > STALE_PENDING_PUSH_MS) return false;
    return true;
  } catch {
    return false;
  }
}

export function clearPendingCloudPush(): void {
  try {
    localStorage.removeItem(PENDING_PUSH_KEY);
  } catch {
    // Ignore
  }
}

export function markLocalMutation(): void {
  if (applyingRemoteSyncDepth > 0) return;
  const nowIso = new Date().toISOString();
  try {
    localStorage.setItem(LOCAL_UPDATED_AT_KEY, nowIso);
    localStorage.setItem(PENDING_PUSH_KEY, "true");
    localStorage.setItem(PENDING_PUSH_AT_KEY, String(Date.now()));
  } catch {
    // Ignore
  }
  for (const listener of mutationListeners) {
    try {
      listener(nowIso);
    } catch {
      // Never break local write on listener error
    }
  }
}

export function onLocalMutation(listener: (updatedAt: string) => void): () => void {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
}
