export type DeviceKind = "tilt" | "ispindel" | "rapt" | "brewpi" | "brewblox" | "bridge";

export type ReadingSource = "automatic" | "manual";

export type BridgeStatus = "disconnected" | "connecting" | "connected" | "error";

export type FirmwareUpdateStatus = 
  | "idle" 
  | "checking" 
  | "available" 
  | "downloading" 
  | "applying" 
  | "success" 
  | "failed" 
  | "rollback";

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
  firmwareVersion?: string;
  hardwareVersion?: string;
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
  firmwareVersion?: string;
  hardwareVersion?: string;
  firmwareUpdateStatus?: FirmwareUpdateStatus;
  firmwareUpdateProgress?: number; // 0-100
  firmwareUpdateError?: string;
  firmwareLatestVersion?: string;
  firmwareLatestReleaseDate?: string;
  firmwareChangelog?: string;
  firmwareManifestUrl?: string;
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

export interface FirmwareManifest {
  version: string;
  deviceKind: DeviceKind;
  deviceIdentifier?: string; // specific device or color
  releaseDate: string;
  changelog: string;
  checksum: string; // SHA256
  checksumAlgorithm: "sha256";
  size: number; // bytes
  downloadUrl: string;
  minHardwareVersion?: string;
  compatibilityNotes?: string;
}

export interface OTAProgress {
  deviceId: string;
  deviceKind: DeviceKind;
  status: FirmwareUpdateStatus;
  progress: number; // 0-100
  bytesDownloaded?: number;
  totalBytes?: number;
  error?: string;
  startedAt: string;
  completedAt?: string;
}

export interface OTAConfig {
  enabled: boolean;
  autoCheckIntervalMs: number; // default 24h
  downloadTimeoutMs: number; // default 60s
  applyTimeoutMs: number; // default 120s (Tilt DFU), 300s (iSpindel HTTP)
  allowedDeviceKinds: DeviceKind[];
  requireManualConfirm: boolean; // default true
  rollbackOnFailure: boolean; // default true
}
