/** Client-side bridge discovery, health monitoring, and connection management for BrewCraft device bridges. */
import type { DeviceKind, FermentationDevice, DeviceConnectionStatus } from "./fermentation-monitor";
import { registerBrewCraftDeviceBridge } from "./fermentation-ingestion";

export type BridgeKind = Exclude<DeviceKind, "manual">;

export interface BridgeEndpoint {
  kind: BridgeKind;
  port: number;
  baseUrl: string;
}

export type BridgeStatus = "disconnected" | "connecting" | "connected" | "error";

export interface BridgeState {
  kind: BridgeKind;
  status: BridgeStatus;
  baseUrl: string;
  deviceCount: number;
  lastHealthCheck?: string;
  lastError?: string;
  retryCount: number;
  nextRetryAt?: number;
}

const BRIDGE_ENDPOINTS: BridgeEndpoint[] = [
  { kind: "tilt", port: 3090, baseUrl: "http://localhost:3090" },
  { kind: "ispindel", port: 3091, baseUrl: "http://localhost:3091" },
  { kind: "rapt", port: 3093, baseUrl: "http://localhost:3093" },
];

const HEALTH_CHECK_TIMEOUT_MS = 3000;
const INITIAL_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 30000;
const RETRY_MULTIPLIER = 2;

let bridgesInitialized = false;
let cleanupFn: (() => void) | null = null;
const bridgeStates = new Map<BridgeKind, BridgeState>();
const abortControllers = new Map<BridgeKind, AbortController>();
const retryTimers = new Map<BridgeKind, ReturnType<typeof setTimeout>>();

function getInitialState(kind: BridgeKind, baseUrl: string): BridgeState {
  return {
    kind,
    status: "disconnected",
    baseUrl,
    deviceCount: 0,
    retryCount: 0,
  };
}

function emitStatusEvent(state: BridgeState): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("brewcraft-bridge-status", {
      detail: {
        kind: state.kind,
        status: state.status,
        deviceCount: state.deviceCount,
      },
    })
  );
}

function updateBridgeState(kind: BridgeKind, partial: Partial<BridgeState>): void {
  const current = bridgeStates.get(kind) ?? getInitialState(kind, BRIDGE_ENDPOINTS.find(e => e.kind === kind)!.baseUrl);
  const next = { ...current, ...partial };
  bridgeStates.set(kind, next);
  emitStatusEvent(next);
}

async function healthCheck(baseUrl: string): Promise<{ ok: boolean; deviceCount: number; error?: string }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl}/health`, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    clearTimeout(timeoutId);
    if (!response.ok) {
      return { ok: false, deviceCount: 0, error: `HTTP ${response.status}` };
    }
    const data = (await response.json()) as { connectedDevices?: number; devices?: unknown[] };
    const deviceCount = data.connectedDevices ?? data.devices?.length ?? 0;
    return { ok: true, deviceCount };
  } catch (err) {
    clearTimeout(timeoutId);
    return { ok: false, deviceCount: 0, error: err instanceof Error ? err.message : "Health check failed" };
  }
}

function scheduleReconnect(kind: BridgeKind): void {
  const existingTimer = retryTimers.get(kind);
  if (existingTimer) clearTimeout(existingTimer);

  const state = bridgeStates.get(kind);
  if (!state) return;

  const delay = Math.min(
    INITIAL_RETRY_DELAY_MS * Math.pow(RETRY_MULTIPLIER, state.retryCount),
    MAX_RETRY_DELAY_MS
  );

  const nextRetryAt = Date.now() + delay;
  updateBridgeState(kind, { status: "connecting", nextRetryAt, retryCount: state.retryCount + 1 });

  const timer = setTimeout(() => {
    retryTimers.delete(kind);
    connectBridge(kind);
  }, delay);

  retryTimers.set(kind, timer);
}

async function connectBridge(kind: BridgeKind): Promise<void> {
  const endpoint = BRIDGE_ENDPOINTS.find(e => e.kind === kind);
  if (!endpoint) return;

  const controller = new AbortController();
  abortControllers.set(kind, controller);

  updateBridgeState(kind, { status: "connecting" });

  const result = await healthCheck(endpoint.baseUrl);

  if (controller.signal.aborted) return;

  if (result.ok) {
    updateBridgeState(kind, {
      status: "connected",
      deviceCount: result.deviceCount,
      lastHealthCheck: new Date().toISOString(),
      lastError: undefined,
      retryCount: 0,
      nextRetryAt: undefined,
    });
    startHealthCheckLoop(kind);
  } else {
    updateBridgeState(kind, {
      status: "error",
      lastError: result.error,
      lastHealthCheck: new Date().toISOString(),
    });
    scheduleReconnect(kind);
  }
}

function startHealthCheckLoop(kind: BridgeKind): void {
  const controller = abortControllers.get(kind);
  if (!controller || controller.signal.aborted) return;

  const intervalId = setInterval(async () => {
    if (controller.signal.aborted) {
      clearInterval(intervalId);
      return;
    }
    const endpoint = BRIDGE_ENDPOINTS.find(e => e.kind === kind);
    if (!endpoint) {
      clearInterval(intervalId);
      return;
    }
    const result = await healthCheck(endpoint.baseUrl);
    if (controller.signal.aborted) {
      clearInterval(intervalId);
      return;
    }
    const currentState = bridgeStates.get(kind);
    if (!currentState || currentState.status !== "connected") {
      clearInterval(intervalId);
      return;
    }
    if (result.ok) {
      updateBridgeState(kind, {
        deviceCount: result.deviceCount,
        lastHealthCheck: new Date().toISOString(),
        lastError: undefined,
      });
    } else {
      updateBridgeState(kind, {
        status: "error",
        lastError: result.error,
        lastHealthCheck: new Date().toISOString(),
      });
      clearInterval(intervalId);
      scheduleReconnect(kind);
    }
  }, 30000);

  controller.signal.addEventListener("abort", () => clearInterval(intervalId));
}

function stopBridge(kind: BridgeKind): void {
  const controller = abortControllers.get(kind);
  if (controller) {
    controller.abort();
    abortControllers.delete(kind);
  }

  const timer = retryTimers.get(kind);
  if (timer) {
    clearTimeout(timer);
    retryTimers.delete(kind);
  }

  updateBridgeState(kind, { status: "disconnected", deviceCount: 0, nextRetryAt: undefined });
}

function isBrowserEnvironment(): boolean {
  return typeof window !== "undefined" && window.location.protocol !== "file:";
}

function isLocalHostEnvironment(): boolean {
  if (typeof window === "undefined") return false;
  const hostname = window.location.hostname;
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function isStandaloneMode(): boolean {
  return typeof window !== "undefined" && window.location.protocol === "file:";
}

export function isDiagnosticsRoute(): boolean {
  if (typeof window === "undefined") return false;
  const pathname = window.location.pathname;
  const hash = window.location.hash;
  return pathname === "/diagnostics" || hash === "#/diagnostics" || hash.startsWith("#/diagnostics/");
}

export function initDeviceBridges(): () => void {
  if (bridgesInitialized) return () => {};
  if (!isBrowserEnvironment()) return () => {};

  bridgesInitialized = true;

  for (const endpoint of BRIDGE_ENDPOINTS) {
    bridgeStates.set(endpoint.kind, getInitialState(endpoint.kind, endpoint.baseUrl));
  }

  cleanupFn = registerBrewCraftDeviceBridge();

  if (isLocalHostEnvironment()) {
    for (const endpoint of BRIDGE_ENDPOINTS) {
      connectBridge(endpoint.kind);
    }
  }

  return stopDeviceBridges;
}

export function stopDeviceBridges(): void {
  if (!bridgesInitialized) return;
  bridgesInitialized = false;

  if (cleanupFn) {
    cleanupFn();
    cleanupFn = null;
  }

  for (const kind of ["tilt", "ispindel", "rapt"] as BridgeKind[]) {
    stopBridge(kind);
  }

  bridgeStates.clear();
  abortControllers.clear();
  retryTimers.clear();
}

export function getBridgeStatus(kind: BridgeKind): BridgeState | undefined {
  return bridgeStates.get(kind);
}

export function getAllBridgeStatuses(): BridgeState[] {
  return Array.from(bridgeStates.values());
}

export async function forceReconnect(kind: BridgeKind): Promise<void> {
  const state = bridgeStates.get(kind);
  if (!state) return;

  updateBridgeState(kind, { retryCount: 0 });
  await connectBridge(kind);
}

export function mapBridgeStatusToDeviceStatus(status: BridgeStatus): DeviceConnectionStatus {
  switch (status) {
    case "connected":
      return "connected";
    case "connecting":
      return "idle";
    case "error":
      return "error";
    case "disconnected":
    default:
      return "disconnected";
  }
}

export function isBridgeHealthy(kind: BridgeKind): boolean {
  const state = bridgeStates.get(kind);
  return state?.status === "connected";
}

export function getConnectedBridgeKinds(): BridgeKind[] {
  return Array.from(bridgeStates.entries())
    .filter(([, state]) => state.status === "connected")
    .map(([kind]) => kind);
}

if (typeof window !== "undefined" && !isStandaloneMode() && !isDiagnosticsRoute()) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initDeviceBridges(), { once: true });
  } else {
    initDeviceBridges();
  }
}

declare global {
  interface Window {
    __brewcraftBridgeClient?: {
      init: typeof initDeviceBridges;
      stop: typeof stopDeviceBridges;
      getStatus: typeof getBridgeStatus;
      getAllStatuses: typeof getAllBridgeStatuses;
      forceReconnect: typeof forceReconnect;
      isHealthy: typeof isBridgeHealthy;
      getConnectedKinds: typeof getConnectedBridgeKinds;
    };
  }
}

if (typeof window !== "undefined") {
  window.__brewcraftBridgeClient = {
    init: initDeviceBridges,
    stop: stopDeviceBridges,
    getStatus: getBridgeStatus,
    getAllStatuses: getAllBridgeStatuses,
    forceReconnect,
    isHealthy: isBridgeHealthy,
    getConnectedKinds: getConnectedBridgeKinds,
  };
}
