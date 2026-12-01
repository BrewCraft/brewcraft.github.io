/** Widget data synchronization for timers and fermentation data. */
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { readTimers, readDevices, readDeviceReadings } from "./device-persistence";
import { read } from "./store";
import { computeFermentationSummary, type DeviceReading, type FermentationDevice } from "./fermentation-monitor";
import { remainingMs, type SyncedTimer } from "./timer-sync";
import { type Batch } from "./recipe-calc";

const WIDGET_KEYS = {
  timers: "brewfather-widget-timers",
  fermentation: "brewfather-widget-fermentation",
} as const;

type Platform = "web" | "capacitor-android" | "capacitor-ios";

let platform: Platform = "web";
let listenersInitialized = false;

function detectPlatform(): Platform {
  if (typeof window === "undefined") return "web";
  if (Capacitor.isNativePlatform()) {
    const platform = Capacitor.getPlatform();
    return platform === "android" ? "capacitor-android" : "capacitor-ios";
  }
  return "web";
}

async function writeToStorage(key: string, value: string): Promise<void> {
  platform = detectPlatform();
  
  switch (platform) {
    case "capacitor-android":
    case "capacitor-ios":
      try {
        await Preferences.set({ key, value });
        if (platform === "capacitor-ios") {
          await Preferences.set({ key: `${key}-app-group`, value });
        }
      } catch (error) {
        console.error("[widget-sync] Capacitor Preferences write failed:", error);
        localStorage.setItem(key, value);
      }
      break;
    case "web":
    default:
      localStorage.setItem(key, value);
      break;
  }
}

async function readFromStorage(key: string): Promise<string | null> {
  platform = detectPlatform();
  
  switch (platform) {
    case "capacitor-android":
    case "capacitor-ios":
      try {
        const result = await Preferences.get({ key });
        return result.value ?? null;
      } catch (error) {
        console.error("[widget-sync] Capacitor Preferences read failed:", error);
        return localStorage.getItem(key);
      }
    case "web":
    default:
      return localStorage.getItem(key);
  }
}

export interface WidgetTimerData {
  id: string;
  name: string;
  status: SyncedTimer["status"];
  remainingMs: number;
  totalMs: number;
  updatedAt: string;
  batchId?: string;
  recipeId?: string;
}

export interface WidgetFermentationData {
  batchId: string;
  batchName: string;
  batchNumber: number;
  latestSg?: number;
  latestTempC?: number;
  latestDate?: string;
  ogUsed?: number;
  apparentAttenuationPct?: number;
  estimatedAbv?: number;
  trend: "falling" | "stable" | "rising" | "unknown";
  stabilizationStatus: "insufficient" | "active" | "trending_stable" | "stabilized";
  minutesSinceLastReading?: number;
  deviceLabel?: string;
  deviceKind?: string;
  updatedAt: string;
}

export interface WidgetPayload {
  timers: WidgetTimerData[];
  fermentation: WidgetFermentationData[];
  syncedAt: string;
}

function getActiveTimers(): WidgetTimerData[] {
  const timers = readTimers();
  const now = new Date();
  
  return timers
    .filter((t) => t.status === "running" || t.status === "paused")
    .map((timer) => ({
      id: timer.id,
      name: timer.name,
      status: timer.status,
      remainingMs: remainingMs(timer, now),
      totalMs: timer.durationMs,
      updatedAt: timer.updatedAt,
      batchId: timer.batchId,
      recipeId: timer.recipeId,
    }))
    .sort((a, b) => a.remainingMs - b.remainingMs);
}

function getActiveFermentationData(): WidgetFermentationData[] {
  const batches = read("batches");
  const devices = readDevices();
  const readings = readDeviceReadings();
  
  const activeBatches = batches.filter((b) => 
    b.status === "fermentacao" || b.status === "condicionamento"
  );
  
  return activeBatches.map((batch) => {
    const batchDevices = devices.filter((d) => d.batchId === batch.id && d.enabled);
    const primaryDevice = batchDevices[0];
    const batchReadings = readings
      .filter((r) => r.batchId === batch.id && r.valid)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    
    const measurements = batchReadings.map((r) => ({
      date: r.timestamp,
      sg: r.gravity!,
      tempC: r.temperatureC,
      source: r.source,
      valid: r.valid,
    }));
    
    const og = batch.recipe?.fermentables.reduce((sum, f) => sum + f.kg * (f.potential - 1) * 1000, 0) 
      ? batch.recipe.fermentables.reduce((sum, f) => sum + f.kg * (f.potential - 1) * 1000, 0) / (batch.recipe.equipment.batchL || 20) + 1
      : 1.050;
    
    const summary = computeFermentationSummary(measurements, og, {
      now: new Date(),
    });
    
    return {
      batchId: batch.id,
      batchName: batch.name,
      batchNumber: batch.number,
      latestSg: summary.latestSg,
      latestTempC: summary.latestTempC,
      latestDate: summary.latestDate,
      ogUsed: summary.ogUsed,
      apparentAttenuationPct: summary.apparentAttenuationPct,
      estimatedAbv: summary.estimatedAbv,
      trend: summary.trend,
      stabilizationStatus: summary.stabilizationStatus,
      minutesSinceLastReading: summary.minutesSinceLastReading,
      deviceLabel: primaryDevice?.label,
      deviceKind: primaryDevice?.kind,
      updatedAt: new Date().toISOString(),
    };
  });
}

async function syncTimers(): Promise<void> {
  const data = getActiveTimers();
  await writeToStorage(WIDGET_KEYS.timers, JSON.stringify(data));
}

async function syncFermentation(): Promise<void> {
  const data = getActiveFermentationData();
  await writeToStorage(WIDGET_KEYS.fermentation, JSON.stringify(data));
}

async function syncAll(): Promise<void> {
  const [timers, fermentation] = await Promise.all([
    Promise.resolve(getActiveTimers()),
    Promise.resolve(getActiveFermentationData()),
  ]);
  
  const payload: WidgetPayload = {
    timers,
    fermentation,
    syncedAt: new Date().toISOString(),
  };
  
  await Promise.all([
    writeToStorage(WIDGET_KEYS.timers, JSON.stringify(timers)),
    writeToStorage(WIDGET_KEYS.fermentation, JSON.stringify(fermentation)),
  ]);
  
  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    try {
      const channel = new BroadcastChannel("brewcraft-widget-sync");
      channel.postMessage(payload);
      channel.close();
    } catch {
      // BroadcastChannel not supported
    }
  }
}

function handleStoreChange(event: CustomEvent | StorageEvent): void {
  const detail = event instanceof CustomEvent ? event.detail : (event as StorageEvent).key;
  
  const relevantKeys = [
    "brewfather-timers",
    "brewfather-devices",
    "brewfather-device-readings",
    "brewfather-batches",
  ];
  
  const isRelevant = relevantKeys.some((key) => 
    (typeof detail === "string" && detail === key) ||
    (event instanceof StorageEvent && event.key === key)
  );
  
  if (isRelevant) {
    syncAll().catch((err) => console.error("[widget-sync] Auto-sync failed:", err));
  }
}

export function initWidgetSync(): void {
  if (listenersInitialized || typeof window === "undefined") return;
  
  platform = detectPlatform();
  listenersInitialized = true;
  
  window.addEventListener("brewfather-store", handleStoreChange as EventListener);
  window.addEventListener("storage", handleStoreChange as EventListener);
  
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel("brewcraft-timers");
      channel.onmessage = () => {
        syncAll().catch((err) => console.error("[widget-sync] Broadcast sync failed:", err));
      };
    } catch {
      // BroadcastChannel not supported
    }
  }
  
  syncAll().catch((err) => console.error("[widget-sync] Initial sync failed:", err));
}

export function stopWidgetSync(): void {
  if (!listenersInitialized || typeof window === "undefined") return;
  
  window.removeEventListener("brewfather-store", handleStoreChange as EventListener);
  window.removeEventListener("storage", handleStoreChange as EventListener);
  listenersInitialized = false;
}

export async function forceSync(): Promise<void> {
  await syncAll();
}

export async function getWidgetTimers(): Promise<WidgetTimerData[]> {
  const stored = await readFromStorage(WIDGET_KEYS.timers);
  if (stored) {
    try {
      return JSON.parse(stored);
    } catch {
      return getActiveTimers();
    }
  }
  return getActiveTimers();
}

export async function getWidgetFermentation(): Promise<WidgetFermentationData[]> {
  const stored = await readFromStorage(WIDGET_KEYS.fermentation);
  if (stored) {
    try {
      return JSON.parse(stored);
    } catch {
      return getActiveFermentationData();
    }
  }
  return getActiveFermentationData();
}

export async function getWidgetPayload(): Promise<WidgetPayload> {
  const [timers, fermentation] = await Promise.all([
    getWidgetTimers(),
    getWidgetFermentation(),
  ]);
  
  return {
    timers,
    fermentation,
    syncedAt: new Date().toISOString(),
  };
}

export { detectPlatform, writeToStorage, readFromStorage };
