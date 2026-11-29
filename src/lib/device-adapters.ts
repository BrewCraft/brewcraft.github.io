/** Real telemetry payload adapters and interfaces for Tilt Hydrometer, iSpindel and RAPT Pill. */
import { convertUnit, platoToSg } from "./brewing";
import type { DeviceKind, ReadingSource } from "./fermentation-monitor";

export type TiltColor = "Red" | "Green" | "Black" | "Purple" | "Orange" | "Blue" | "Yellow" | "Pink";

export const TILT_BEACON_UUID_COLORS: Record<string, TiltColor> = {
  "a495bb10c5b14b44b5121370f02d74de": "Red",
  "a495bb20c5b14b44b5121370f02d74de": "Green",
  "a495bb30c5b14b44b5121370f02d74de": "Black",
  "a495bb40c5b14b44b5121370f02d74de": "Purple",
  "a495bb50c5b14b44b5121370f02d74de": "Orange",
  "a495bb60c5b14b44b5121370f02d74de": "Blue",
  "a495bb70c5b14b44b5121370f02d74de": "Yellow",
  "a495bb80c5b14b44b5121370f02d74de": "Pink",
};

export interface IncomingDeviceReading {
  deviceId?: string;
  deviceKind: Exclude<DeviceKind, "manual">;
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

export interface CalibrationOffsets {
  gravityOffset?: number;
  tempOffsetC?: number;
}

export type AdapterNormalizeResult =
  | { ok: true; reading: IncomingDeviceReading }
  | { ok: false; error: string };

export interface TiltPayload {
  Color?: string;
  color?: string;
  SG?: number | string;
  sg?: number | string;
  gravity?: number | string;
  Temp?: number | string;
  tempF?: number | string;
  tempC?: number | string;
  temperatureC?: number | string;
  RSSI?: number | string;
  rssi?: number | string;
  Timepoint?: string | number;
  timestamp?: string;
  Comment?: string;
}

export interface ISpindelPayload {
  name?: string;
  ID?: string | number;
  angle?: number | string;
  temperature?: number | string;
  temp_units?: "C" | "F" | "c" | "f";
  battery?: number | string;
  gravity?: number | string;
  interval?: number | string;
  RSSI?: number | string;
  rssi?: number | string;
  timestamp?: string;
}

export interface RaptPillPayload {
  deviceId?: string;
  macAddress?: string;
  name?: string;
  gravity?: number | string;
  gravityUnit?: "SG" | "Plato" | "Points";
  temperature?: number | string;
  temperatureUnit?: "C" | "F";
  battery?: number | string;
  rssi?: number | string;
  gravityVelocity?: number | string;
  createdOn?: string;
  timestamp?: string;
}

export interface DeviceTelemetryAdapter<TPayload = unknown> {
  readonly kind: Exclude<DeviceKind, "manual">;
  readonly transport: "ble_or_bridge" | "http_udp_bridge" | "api_proxy_bridge";
  normalize(payload: TPayload, offsets?: CalibrationOffsets): AdapterNormalizeResult;
}

export interface TiltBluetoothAdapter {
  isSupported(): boolean;
  scanOnce(onReading: (reading: IncomingDeviceReading) => void, onError: (message: string) => void): Promise<() => void>;
}

export interface DeviceIngestionBridge {
  readonly version: string;
  ingestReading: (reading: IncomingDeviceReading) => unknown;
  ingestPayload: (kind: Exclude<DeviceKind, "manual">, payload: unknown) => unknown;
}

function toFiniteNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function toIsoTimestamp(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    // Excel/Google Sheets serial day (Tilt Timepoint) or Unix ms/s
    if (value > 1e12) return new Date(value).toISOString();
    if (value > 1e9) return new Date(value * 1000).toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

function applyCalibration(
  gravity: number | undefined,
  temperatureC: number | undefined,
  offsets?: CalibrationOffsets,
): { gravity?: number; temperatureC?: number } {
  const gOff = offsets?.gravityOffset && Number.isFinite(offsets.gravityOffset) ? offsets.gravityOffset : 0;
  const tOff = offsets?.tempOffsetC && Number.isFinite(offsets.tempOffsetC) ? offsets.tempOffsetC : 0;
  return {
    gravity: gravity !== undefined ? Math.round((gravity + gOff) * 10000) / 10000 : undefined,
    temperatureC: temperatureC !== undefined ? Math.round((temperatureC + tOff) * 100) / 100 : undefined,
  };
}

function normalizeTiltColor(raw: unknown): TiltColor | string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.trim();
  if (!cleaned) return undefined;
  const match = (["Red", "Green", "Black", "Purple", "Orange", "Blue", "Yellow", "Pink"] as const)
    .find(c => c.toLowerCase() === cleaned.toLowerCase());
  return match ?? cleaned;
}

export function normalizeTiltPayload(payload: TiltPayload, offsets?: CalibrationOffsets): AdapterNormalizeResult {
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "Payload Tilt inválido." };
  }
  const color = normalizeTiltColor(payload.Color ?? payload.color);
  if (!color) {
    return { ok: false, error: "Payload Tilt sem cor/identificador." };
  }

  const rawSg = toFiniteNumber(payload.SG ?? payload.sg ?? payload.gravity);
  const explicitTempC = toFiniteNumber(payload.tempC ?? payload.temperatureC);
  const rawTempF = toFiniteNumber(payload.Temp ?? payload.tempF);
  const tempC = explicitTempC !== undefined
    ? explicitTempC
    : rawTempF !== undefined
      ? convertUnit(rawTempF, "temperature", "°F", "°C")
      : undefined;

  const calibrated = applyCalibration(rawSg, tempC, offsets);
  return {
    ok: true,
    reading: {
      deviceKind: "tilt",
      identifier: color,
      timestamp: toIsoTimestamp(payload.timestamp ?? payload.Timepoint),
      gravity: calibrated.gravity,
      temperatureC: calibrated.temperatureC,
      rssi: toFiniteNumber(payload.RSSI ?? payload.rssi),
      note: typeof payload.Comment === "string" && payload.Comment.trim() ? payload.Comment.trim() : undefined,
      source: "automatic",
    },
  };
}

/**
 * Parses Apple iBeacon manufacturer data (25 bytes after company ID 0x004C) emitted by Tilt BLE devices.
 * Major = temperature (°F, or °F * 10 on Tilt Pro), Minor = gravity (SG * 1000, or SG * 10000 on Tilt Pro).
 */
export function parseTiltIBeaconManufacturerData(bytes: Uint8Array, rssi?: number): AdapterNormalizeResult {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) {
    return { ok: false, error: "Quadro BLE iBeacon do Tilt incompleto." };
  }
  const offset = bytes[0] === 0x02 && bytes[1] === 0x15 ? 2 : 0;
  if (bytes.length < offset + 20) {
    return { ok: false, error: "Comprimento inválido para quadro iBeacon do Tilt." };
  }
  const uuidHex = Array.from(bytes.slice(offset, offset + 16))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("")
    .toLowerCase();
  const color = TILT_BEACON_UUID_COLORS[uuidHex];
  if (!color) {
    return { ok: false, error: "UUID BLE não corresponde a um Tilt Hydrometer conhecido." };
  }

  const major = (bytes[offset + 16] << 8) | bytes[offset + 17];
  const minor = (bytes[offset + 18] << 8) | bytes[offset + 19];
  const isPro = minor >= 5000;
  const sg = isPro ? minor / 10000 : minor / 1000;
  const tempF = isPro ? major / 10 : major;
  const tempC = tempF === 999 ? undefined : convertUnit(tempF, "temperature", "°F", "°C");

  return {
    ok: true,
    reading: {
      deviceKind: "tilt",
      identifier: color,
      timestamp: new Date().toISOString(),
      gravity: Math.round(sg * 10000) / 10000,
      temperatureC: tempC !== undefined ? Math.round(tempC * 100) / 100 : undefined,
      rssi,
      source: "automatic",
    },
  };
}

export function normalizeISpindelPayload(payload: ISpindelPayload, offsets?: CalibrationOffsets): AdapterNormalizeResult {
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "Payload iSpindel inválido." };
  }
  const identifier = String(payload.name ?? payload.ID ?? "").trim();
  if (!identifier) {
    return { ok: false, error: "Payload iSpindel sem nome ou ID do dispositivo." };
  }

  const rawGravity = toFiniteNumber(payload.gravity);
  const sg = rawGravity === undefined
    ? undefined
    : rawGravity > 1.5
      ? Math.round(platoToSg(rawGravity) * 10000) / 10000
      : rawGravity;

  const rawTemp = toFiniteNumber(payload.temperature);
  const unit = String(payload.temp_units ?? "C").toUpperCase();
  const tempC = rawTemp === undefined
    ? undefined
    : unit === "F"
      ? convertUnit(rawTemp, "temperature", "°F", "°C")
      : rawTemp;

  const calibrated = applyCalibration(sg, tempC, offsets);
  return {
    ok: true,
    reading: {
      deviceKind: "ispindel",
      identifier,
      timestamp: toIsoTimestamp(payload.timestamp),
      gravity: calibrated.gravity,
      temperatureC: calibrated.temperatureC,
      angle: toFiniteNumber(payload.angle),
      batteryV: toFiniteNumber(payload.battery),
      rssi: toFiniteNumber(payload.RSSI ?? payload.rssi),
      source: "automatic",
    },
  };
}

export function normalizeRaptPillPayload(payload: RaptPillPayload, offsets?: CalibrationOffsets): AdapterNormalizeResult {
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "Payload RAPT Pill inválido." };
  }
  const identifier = String(payload.deviceId ?? payload.macAddress ?? payload.name ?? "").trim();
  if (!identifier) {
    return { ok: false, error: "Payload RAPT Pill sem identificador (deviceId/macAddress/name)." };
  }

  const rawGravity = toFiniteNumber(payload.gravity);
  let sg: number | undefined;
  if (rawGravity !== undefined) {
    if (payload.gravityUnit === "Plato" || (payload.gravityUnit === undefined && rawGravity > 1.5 && rawGravity <= 60)) {
      sg = Math.round(platoToSg(rawGravity) * 10000) / 10000;
    } else if (payload.gravityUnit === "Points" || (payload.gravityUnit === undefined && rawGravity >= 900 && rawGravity <= 1250)) {
      sg = rawGravity / 1000;
    } else {
      sg = rawGravity;
    }
  }

  const rawTemp = toFiniteNumber(payload.temperature);
  const tempC = rawTemp === undefined
    ? undefined
    : payload.temperatureUnit === "F"
      ? convertUnit(rawTemp, "temperature", "°F", "°C")
      : rawTemp;

  const calibrated = applyCalibration(sg, tempC, offsets);
  return {
    ok: true,
    reading: {
      deviceKind: "rapt",
      identifier,
      timestamp: toIsoTimestamp(payload.timestamp ?? payload.createdOn),
      gravity: calibrated.gravity,
      temperatureC: calibrated.temperatureC,
      batteryV: toFiniteNumber(payload.battery),
      rssi: toFiniteNumber(payload.rssi),
      source: "automatic",
    },
  };
}

export const tiltAdapter: DeviceTelemetryAdapter<TiltPayload> = {
  kind: "tilt",
  transport: "ble_or_bridge",
  normalize: normalizeTiltPayload,
};

export const ispindelAdapter: DeviceTelemetryAdapter<ISpindelPayload> = {
  kind: "ispindel",
  transport: "http_udp_bridge",
  normalize: normalizeISpindelPayload,
};

export const raptPillAdapter: DeviceTelemetryAdapter<RaptPillPayload> = {
  kind: "rapt",
  transport: "api_proxy_bridge",
  normalize: normalizeRaptPillPayload,
};

export function normalizeDevicePayload(
  kind: Exclude<DeviceKind, "manual">,
  payload: unknown,
  offsets?: CalibrationOffsets,
): AdapterNormalizeResult {
  if (kind === "tilt") return tiltAdapter.normalize(payload as TiltPayload, offsets);
  if (kind === "ispindel") return ispindelAdapter.normalize(payload as ISpindelPayload, offsets);
  return raptPillAdapter.normalize(payload as RaptPillPayload, offsets);
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && "bluetooth" in navigator;
}

export function describeTiltBluetoothSupport(): { supported: boolean; detail: string } {
  if (typeof window !== "undefined" && window.location.protocol === "file:") {
    return {
      supported: false,
      detail: "Web Bluetooth exige HTTPS ou localhost; no modo standalone (file://) utilize a ponte BLE local na Etapa 3.",
    };
  }
  if (!isWebBluetoothSupported()) {
    return {
      supported: false,
      detail: "Este navegador não expõe navigator.bluetooth. Utilize Chrome/Edge em HTTPS/localhost ou a ponte BLE local.",
    };
  }
  return {
    supported: true,
    detail: "Web Bluetooth disponível no navegador (requer gesto do usuário para pareamento; varredura contínua em segundo plano usa ponte local na Etapa 3).",
  };
}
