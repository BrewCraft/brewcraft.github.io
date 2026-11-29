import type { RaptTelemetry } from "./rapt-client.js";

export interface RaptPillPayload {
  device_id: string;
  gravity: number;
  temperature: number;
  battery: number;
  rssi: number;
  timestamp: number;
  status: "connected" | "idle" | "disconnected" | "error";
}

const statusMap: Record<string, RaptPillPayload["status"]> = {
  active: "connected",
  idle: "idle",
  offline: "disconnected",
  error: "error",
  disconnected: "disconnected",
};

export function parseTelemetry(telemetry: RaptTelemetry): RaptPillPayload {
  const deviceStatus = telemetry.timestamp ? "active" : "offline";
  
  return {
    device_id: telemetry.device_id,
    gravity: telemetry.gravity,
    temperature: telemetry.temperature,
    battery: telemetry.battery,
    rssi: telemetry.rssi,
    timestamp: new Date(telemetry.timestamp).getTime(),
    status: statusMap[deviceStatus] || "disconnected",
  };
}

export function parseTelemetryArray(telemetries: RaptTelemetry[]): RaptPillPayload[] {
  return telemetries.map(parseTelemetry);
}
