export type DeviceKind = "tilt" | "ispindel" | "rapt";

export type ReadingSource = "automatic" | "manual";

export type BridgeStatus = "disconnected" | "connecting" | "connected" | "error";

export interface IncomingDeviceReading {
  deviceId?: string;
  deviceKind: DeviceKind;
  identifier: string;
  timestamp: string;
  gravity?: number;
  temperatureC?: number;
  angle?: number;
  batteryV?: number;
  rssi?: number;
  note?: string;
  source: ReadingSource;
}

export interface FermentationDevice {
  id: string;
  kind: DeviceKind;
  label: string;
  identifier: string;
  batchId?: string;
  color?: string;
  status?: BridgeStatus;
  lastSeen?: string;
  lastReadingAt?: string;
  lastGravity?: number;
  lastTemperatureC?: number;
  lastBatteryV?: number;
  lastRssi?: number;
  lastError?: string;
  disconnectTimeoutMinutes?: number;
  expectedIntervalMinutes?: number;
  gravityOffset?: number;
  tempOffsetC?: number;
  enabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BridgeHealth {
  status: BridgeStatus;
  uptimeMs: number;
  connectedDevices: number;
  totalReadings: number;
  lastError?: string;
  lastReadingAt?: string;
}

export interface BridgeDevice {
  id: string;
  kind: DeviceKind;
  identifier: string;
  label?: string;
  connected: boolean;
  lastSeen?: string;
  metadata?: Record<string, unknown>;
}

export interface BridgeReading {
  id: string;
  deviceId: string;
  deviceKind: DeviceKind;
  timestamp: string;
  gravity?: number;
  temperatureC?: number;
  angle?: number;
  batteryV?: number;
  rssi?: number;
  rawPayload?: unknown;
}

export interface BridgeConfig {
  baseUrl: string;
  reconnectIntervalMs?: number;
  heartbeatIntervalMs?: number;
  requestTimeoutMs?: number;
  maxRetries?: number;
}
