import { TiltAdvertisement, advertisementToPayload } from "./ble-scanner.js";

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

export interface IncomingDeviceReading {
  deviceId?: string;
  deviceKind: "tilt" | "ispindel" | "rapt";
  identifier: string;
  timestamp: string;
  gravity?: number;
  temperatureC?: number;
  angle?: number;
  batteryV?: number;
  rssi?: number;
  note?: string;
  source: "automatic" | "manual";
}

function toFiniteNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function toIsoTimestamp(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value > 1e12) return new Date(value).toISOString();
    if (value > 1e9) return new Date(value * 1000).toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

function normalizeTiltColor(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.trim();
  if (!cleaned) return undefined;
  const match = ["Red", "Green", "Black", "Purple", "Orange", "Blue", "Yellow", "Pink", "Teal", "Lime", "Grey", "White", "Maroon", "Navy", "Olive", "Coral"]
    .find((c) => c.toLowerCase() === cleaned.toLowerCase());
  return match ?? cleaned;
}

export function parseAdvertisement(adv: TiltAdvertisement): TiltPayload {
  const payload = advertisementToPayload(adv);
  return {
    color: payload.color,
    sg: payload.gravity,
    tempC: payload.tempC,
    rssi: payload.rssi,
    timestamp: payload.timestamp,
  };
}

export function normalizeTiltPayload(payload: TiltPayload): IncomingDeviceReading {
  const color = normalizeTiltColor(payload.Color ?? payload.color);
  if (!color) {
    throw new Error("Payload Tilt sem cor/identificador.");
  }

  const rawSg = toFiniteNumber(payload.SG ?? payload.sg ?? payload.gravity);
  const explicitTempC = toFiniteNumber(payload.tempC ?? payload.temperatureC);
  const rawTempF = toFiniteNumber(payload.Temp ?? payload.tempF);
  const tempC = explicitTempC !== undefined
    ? explicitTempC
    : rawTempF !== undefined
      ? Math.round(((rawTempF - 32) * 5) / 9 * 100) / 100
      : undefined;

  return {
    deviceKind: "tilt",
    identifier: color,
    timestamp: toIsoTimestamp(payload.timestamp ?? payload.Timepoint),
    gravity: rawSg !== undefined ? Math.round(rawSg * 10000) / 10000 : undefined,
    temperatureC: tempC !== undefined ? Math.round(tempC * 100) / 100 : undefined,
    rssi: toFiniteNumber(payload.RSSI ?? payload.rssi),
    note: typeof payload.Comment === "string" && payload.Comment.trim() ? payload.Comment.trim() : undefined,
    source: "automatic",
  };
}
