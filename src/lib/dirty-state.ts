/**
 * Dirty State Manager
 * Tracks unsaved changes across the application to prevent
 * Service Worker reload from causing data loss.
 */

type DirtySource = "recipe" | "batch" | "settings" | "inventory" | "other";
type DirtyCallback = (hasDirty: boolean) => void;

interface DirtyEntry {
  source: DirtySource;
  id?: string;
  label: string;
}

let dirtyEntries = new Map<string, DirtyEntry>();
let subscribers = new Set<DirtyCallback>();
let pendingReload = false;
let reloadCallback: (() => void) | null = null;

function generateKey(source: DirtySource, id?: string): string {
  return id ? `${source}:${id}` : source;
}

function notifySubscribers(): void {
  const hasDirty = dirtyEntries.size > 0;
  subscribers.forEach(cb => cb(hasDirty));
}

export function setDirty(source: DirtySource, id: string | undefined, label: string): void {
  const key = generateKey(source, id);
  dirtyEntries.set(key, { source, id, label });
  notifySubscribers();
}

export function clearDirty(source: DirtySource, id?: string): void {
  const key = generateKey(source, id);
  dirtyEntries.delete(key);
  notifySubscribers();
}

export function isDirty(): boolean {
  return dirtyEntries.size > 0;
}

export function getDirtyCount(): number {
  return dirtyEntries.size;
}

export function getDirtyEntries(): DirtyEntry[] {
  return Array.from(dirtyEntries.values());
}

export function subscribe(cb: DirtyCallback): () => void {
  subscribers.add(cb);
  // Immediately notify with current state
  cb(dirtyEntries.size > 0);
  return () => subscribers.delete(cb);
}

/**
 * Request a reload. If there are unsaved changes, queues the reload
 * and returns false. If no changes, executes immediately and returns true.
 */
export function requestReload(executeReload: () => void): boolean {
  if (isDirty()) {
    pendingReload = true;
    reloadCallback = executeReload;
    return false;
  }
  executeReload();
  return true;
}

/**
 * Call when dirty state is resolved (saved or discarded).
 * If a reload was pending, executes it.
 */
export function onDirtyResolved(): void {
  if (pendingReload && reloadCallback && !isDirty()) {
    pendingReload = false;
    const cb = reloadCallback;
    reloadCallback = null;
    cb();
  }
}

/**
 * Check if a reload is pending due to dirty state.
 */
export function hasPendingReload(): boolean {
  return pendingReload;
}

/**
 * Get a summary of pending changes for display in UI.
 */
export function getDirtySummary(): string {
  const entries = getDirtyEntries();
  if (entries.length === 0) return "";
  
  const grouped = new Map<DirtySource, string[]>();
  entries.forEach(entry => {
    const labels = grouped.get(entry.source) || [];
    labels.push(entry.label);
    grouped.set(entry.source, labels);
  });

  return Array.from(grouped.entries())
    .map(([source, labels]) => `${source}: ${labels.join(", ")}`)
    .join("; ");
}