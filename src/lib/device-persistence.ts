/** Persistence helpers for fermentation devices, device readings, alert configs, alert history and timers. */
import type { AlertConfig, AlertEvent, DeviceReading, FermentationDevice } from "./fermentation-monitor";
import { markLocalMutation } from "./sync-signal";
import type { SyncedTimer } from "./timer-sync";

export const DEVICES_KEY = "brewfather-devices";
export const DEVICE_READINGS_KEY = "brewfather-device-readings";
export const ALERT_CONFIGS_KEY = "brewfather-alert-configs";
export const ALERT_HISTORY_KEY = "brewfather-alert-history";
export const TIMERS_KEY = "brewfather-timers";

const SENSITIVE_DEVICE_KEYS = new Set([
  "token",
  "secret",
  "apiKey",
  "password",
  "oauthToken",
  "refreshToken",
  "accessToken",
  "clientSecret",
  "webhookSecret",
]);

function stripSecrets<T extends object>(obj: T): T {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (!SENSITIVE_DEVICE_KEYS.has(key)) {
      clean[key] = value;
    }
  }
  return clean as T;
}

function lsRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function lsWrite(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
  markLocalMutation();
  window.dispatchEvent(new CustomEvent("brewfather-store", { detail: key }));
}

export function normalizeDevice(raw: Partial<FermentationDevice>): FermentationDevice | null {
  if (!raw || typeof raw !== "object" || !raw.id || !raw.kind) return null;
  const clean = stripSecrets(raw);
  return {
    ...clean,
    id: String(clean.id),
    kind: clean.kind,
    label: String(clean.label ?? clean.identifier ?? "Dispositivo"),
    identifier: String(clean.identifier ?? clean.id),
    status: clean.status ?? "idle",
    enabled: clean.enabled ?? true,
  };
}

export function readDevices(): FermentationDevice[] {
  return lsRead<Partial<FermentationDevice>[]>(DEVICES_KEY, [])
    .map(normalizeDevice)
    .filter((d): d is FermentationDevice => d !== null);
}

export function saveDevices(devices: FermentationDevice[]) {
  lsWrite(DEVICES_KEY, devices.map(d => stripSecrets(d)));
}

export function upsertDevice(device: FermentationDevice) {
  const all = readDevices();
  const idx = all.findIndex(d => d.id === device.id);
  const nowIso = new Date().toISOString();
  const sanitized = stripSecrets(device);
  const next: FermentationDevice = {
    ...sanitized,
    createdAt: sanitized.createdAt ?? (idx >= 0 ? all[idx].createdAt : nowIso) ?? nowIso,
    updatedAt: nowIso,
  };
  if (idx >= 0) all[idx] = next;
  else all.push(next);
  saveDevices(all);
}

export function removeDevice(deviceId: string) {
  saveDevices(readDevices().filter(d => d.id !== deviceId));
}

export function readDeviceReadings(): DeviceReading[] {
  return lsRead<DeviceReading[]>(DEVICE_READINGS_KEY, []);
}

export function saveDeviceReadings(readings: DeviceReading[]) {
  // Keep up to 2000 most recent readings locally without overwriting prior valid history until cap
  lsWrite(DEVICE_READINGS_KEY, readings.slice(0, 2000));
}

export function appendDeviceReading(reading: DeviceReading) {
  const current = readDeviceReadings();
  saveDeviceReadings([reading, ...current]);
}

export function readAlertConfigs(): AlertConfig[] {
  return lsRead<AlertConfig[]>(ALERT_CONFIGS_KEY, []);
}

export function saveAlertConfigs(configs: AlertConfig[]) {
  lsWrite(ALERT_CONFIGS_KEY, configs);
}

export function getAlertConfigForBatch(batchId: string): AlertConfig {
  return (
    readAlertConfigs().find(c => c.batchId === batchId) ?? {
      batchId,
      minIntervalMinutes: 30,
      enabled: true,
    }
  );
}

export function upsertAlertConfig(cfg: AlertConfig) {
  const all = readAlertConfigs().filter(c => c.batchId !== cfg.batchId);
  saveAlertConfigs([...all, cfg]);
}

export function readAlertHistory(): AlertEvent[] {
  return lsRead<AlertEvent[]>(ALERT_HISTORY_KEY, []);
}

export function saveAlertHistory(events: AlertEvent[]) {
  lsWrite(ALERT_HISTORY_KEY, events.slice(0, 200));
}

export function dismissAlertEvent(alertId: string) {
  const nextAll = readAlertHistory().map(ev => (ev.id === alertId ? { ...ev, dismissed: true } : ev));
  saveAlertHistory(nextAll);
}

export function dismissAllAlerts(batchId?: string) {
  const nextAll = readAlertHistory().map(ev =>
    !batchId || ev.batchId === batchId ? { ...ev, dismissed: true } : ev,
  );
  saveAlertHistory(nextAll);
}

export function readTimers(): SyncedTimer[] {
  return lsRead<SyncedTimer[]>(TIMERS_KEY, []);
}

export function saveTimers(timers: SyncedTimer[]) {
  lsWrite(TIMERS_KEY, timers);
}

export function upsertTimer(timer: SyncedTimer) {
  const all = readTimers();
  const idx = all.findIndex(t => t.id === timer.id);
  if (idx >= 0) all[idx] = timer;
  else all.push(timer);
  saveTimers(all);
}

export function removeTimer(timerId: string) {
  saveTimers(readTimers().filter(t => t.id !== timerId));
}
