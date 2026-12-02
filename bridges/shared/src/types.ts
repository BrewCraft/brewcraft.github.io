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

export type OTAProvider = "http" | "ble-dfu" | "mqtt";

export interface OTATarget {
  deviceId: string;
  deviceKind: DeviceKind;
  identifier: string;
  hardwareVersion?: string;
  currentFirmwareVersion?: string;
}

export interface OTASession {
  sessionId: string;
  target: OTATarget;
  provider: OTAProvider;
  manifest: FirmwareManifest;
  binary: Buffer;
  progress: OTAProgress;
  rollbackData?: RollbackData;
  config: OTAConfigExtended;
  createdAt: string;
  updatedAt: string;
}

export interface RollbackData {
  previousVersion: string;
  previousBinary: Buffer;
  previousManifest: FirmwareManifest;
  backupTimestamp: string;
}

export interface OTAConfigExtended extends OTAConfig {
  timeoutMs: number;
  chunkSize: number;
  maxRetries: number;
  validateSignature: boolean;
  signaturePublicKey?: string;
  httpEndpoint?: string;
  mqttTopicPrefix?: string;
  bleServiceUuid?: string;
  bleControlPointUuid?: string;
  blePacketUuid?: string;
}

export interface BinaryValidationResult {
  valid: boolean;
  expectedChecksum: string;
  actualChecksum: string;
  expectedSize: number;
  actualSize: number;
  errors: string[];
}

export interface DFUServiceUuids {
  service: string;
  controlPoint: string;
  packet: string;
}

export interface BLEPeripheral {
  id: string;
  address: string;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  discoverServices(serviceUuids: string[]): Promise<void>;
  on(event: "servicesDiscover", listener: (services: BLEService[]) => void): this;
  on(event: "disconnect", listener: () => void): this;
}

export interface BLEService {
  uuid: string;
  characteristics: BLECharacteristic[];
  discoverCharacteristics(uuids: string[]): Promise<void>;
  on(event: "characteristicsDiscover", listener: (characteristics: BLECharacteristic[]) => void): this;
}

export interface BLECharacteristic {
  uuid: string;
  properties: string[];
  write(data: Buffer, withoutResponse: boolean): Promise<void>;
  notify(enabled: boolean): Promise<void>;
  on(event: "data", listener: (data: Buffer, isNotification: boolean) => void): this;
  on(event: "notify", listener: (state: boolean) => void): this;
  removeListener?(event: "data", listener: (data: Buffer, isNotification: boolean) => void): this;
  removeListener?(event: string, listener: (...args: unknown[]) => void): this;
  removeAllListeners?(event?: string): this;
}

export interface MQTTOptions {
  brokerUrl: string;
  username?: string;
  password?: string;
  clientIdPrefix: string;
  tlsCa?: string;
  tlsCert?: string;
  tlsKey?: string;
  reconnectPeriod?: number;
  connectTimeout?: number;
}

export interface OTAManagerEvents {
  progress: (sessionId: string, progress: OTAProgress) => void;
  sessionCreated: (session: OTASession) => void;
  sessionCompleted: (sessionId: string, success: boolean) => void;
  sessionError: (sessionId: string, error: Error) => void;
  binaryValidated: (sessionId: string, result: BinaryValidationResult) => void;
  rollbackStarted: (sessionId: string) => void;
  rollbackCompleted: (sessionId: string, success: boolean) => void;
}
