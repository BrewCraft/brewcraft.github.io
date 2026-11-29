/** Timestamp-based timer state for cross-device sync. */
export interface SyncedTimer {
  id: string;
  name: string; // user-editable display name
  durationMs: number;
  startedAt: string | null; // ISO when running
  pausedAt: string | null;
  expectedEndAt?: string | null;
  accumulatedMs: number; // ms already elapsed before current run
  status: "idle" | "running" | "paused" | "completed" | "cancelled";
  completedAt: string | null;
  updatedAt: string;
  batchId?: string;
  recipeId?: string;
  deviceId?: string;
  deletedAt?: string | null;
}

/** Create a new timer with user-provided name and duration. */
export function createTimer(params: {
  id?: string;
  name: string;
  durationMs: number;
  batchId?: string;
  recipeId?: string;
  deviceId?: string;
}): SyncedTimer {
  const now = new Date().toISOString();
  return {
    id: params.id ?? crypto.randomUUID(),
    name: params.name,
    durationMs: params.durationMs,
    startedAt: null,
    pausedAt: null,
    expectedEndAt: null,
    accumulatedMs: 0,
    status: "idle",
    completedAt: null,
    updatedAt: now,
    batchId: params.batchId,
    recipeId: params.recipeId,
    deviceId: params.deviceId,
    deletedAt: null,
  };
}

/** Update timer name (user-editable). */
export function renameTimer(timer: SyncedTimer, newName: string, now = new Date()): SyncedTimer {
  return { ...timer, name: newName, updatedAt: now.toISOString() };
}

export function remainingMs(timer: SyncedTimer, now = new Date()): number {
  if (timer.status === "completed" || timer.status === "cancelled") return 0;
  let elapsed = timer.accumulatedMs;
  if (timer.status === "running" && timer.startedAt) {
    elapsed += now.getTime() - new Date(timer.startedAt).getTime();
  }
  return Math.max(0, timer.durationMs - elapsed);
}

export function isExpired(timer: SyncedTimer, now = new Date()): boolean {
  return timer.status === "running" && remainingMs(timer, now) <= 0;
}

export function startTimer(timer: SyncedTimer, now = new Date()): SyncedTimer {
  if (timer.status === "running") return timer;
  const remaining = Math.max(0, timer.durationMs - timer.accumulatedMs);
  return {
    ...timer,
    status: "running",
    startedAt: now.toISOString(),
    pausedAt: null,
    expectedEndAt: new Date(now.getTime() + remaining).toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function pauseTimer(timer: SyncedTimer, now = new Date()): SyncedTimer {
  if (timer.status !== "running" || !timer.startedAt) return timer;
  const elapsed = now.getTime() - new Date(timer.startedAt).getTime();
  return {
    ...timer,
    status: "paused",
    pausedAt: now.toISOString(),
    startedAt: null,
    expectedEndAt: null,
    accumulatedMs: timer.accumulatedMs + elapsed,
    updatedAt: now.toISOString(),
  };
}

export function resumeTimer(timer: SyncedTimer, now = new Date()): SyncedTimer {
  if (timer.status !== "paused") return timer;
  const remaining = Math.max(0, timer.durationMs - timer.accumulatedMs);
  return {
    ...timer,
    status: "running",
    startedAt: now.toISOString(),
    pausedAt: null,
    expectedEndAt: new Date(now.getTime() + remaining).toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function cancelTimer(timer: SyncedTimer, now = new Date()): SyncedTimer {
  return { ...timer, status: "cancelled", startedAt: null, pausedAt: null, expectedEndAt: null, updatedAt: now.toISOString() };
}

export function completeTimer(timer: SyncedTimer, now = new Date()): SyncedTimer {
  return { ...timer, status: "completed", startedAt: null, pausedAt: null, expectedEndAt: null, completedAt: now.toISOString(), accumulatedMs: timer.durationMs, updatedAt: now.toISOString() };
}

export function mergeTimers(local: SyncedTimer, remote: SyncedTimer): SyncedTimer {
  // last-write-wins by updatedAt (UTC timestamps)
  // Small clock drift tolerance: if timestamps within 2s, prefer the one with more remaining time
  const localTime = new Date(local.updatedAt).getTime();
  const remoteTime = new Date(remote.updatedAt).getTime();
  const driftMs = 2000; // 2 second clock drift tolerance

  if (Math.abs(localTime - remoteTime) <= driftMs) {
    // Within drift tolerance - prefer timer with more remaining time (user intent preservation)
    const localRemaining = remainingMs(local);
    const remoteRemaining = remainingMs(remote);
    return remoteRemaining > localRemaining ? { ...remote } : { ...local };
  }

  return remoteTime >= localTime ? { ...remote } : { ...local };
}
