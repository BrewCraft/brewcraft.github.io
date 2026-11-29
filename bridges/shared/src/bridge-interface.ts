import type {
  DeviceKind,
  IncomingDeviceReading,
  FermentationDevice,
  BridgeStatus,
} from "./types.js";

export interface DeviceIngestionBridge {
  kind: DeviceKind;
  ingestReading(reading: IncomingDeviceReading): Promise<void>;
  ingestPayload(kind: DeviceKind, payload: unknown): Promise<void>;
  getDevices(): Promise<FermentationDevice[]>;
  getReadings(since?: string): Promise<IncomingDeviceReading[]>;
  connect(): Promise<void>;
  disconnect(): void;
  onReading(callback: (r: IncomingDeviceReading) => void): () => void;
  onStatusChange(callback: (status: BridgeStatus) => void): () => void;
}

export type { BridgeStatus };
