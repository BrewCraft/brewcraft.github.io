/** Brewing calculations replicated from src/lib/brewing.ts for bridge independence. */

function platoToSg(p: number): number {
  if (p <= 0) return 1;
  const denom = 258.6 - (p / 258.2) * 227.1;
  if (denom <= 0) return 1 + p / 258.6;
  return 1 + p / denom;
}

function convertUnit(value: number, family: string, from: string, to: string): number {
  if (from === to) return value;
  if (family === "temperature") {
    const c = from === "°F" ? (value - 32) / 1.8 : from === "K" ? value - 273.15 : value;
    return to === "°F" ? c * 1.8 + 32 : to === "K" ? c + 273.15 : c;
  }
  return value;
}

export interface RawISpindelPayload {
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
  IP?: string;
  ip?: string;
}

export interface ParsedISpindelPayload {
  deviceName: string;
  deviceId?: string;
  angle: number;
  temperatureC: number;
  batteryV: number;
  gravity?: number;
  interval?: number;
  rssi?: number;
  timestamp: string;
  ip?: string;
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

function parseGravity(rawGravity: number | undefined): number | undefined {
  if (rawGravity === undefined) return undefined;
  return rawGravity > 1.5
    ? Math.round(platoToSg(rawGravity) * 10000) / 10000
    : rawGravity;
}

function parseTemperature(rawTemp: number | undefined, unit: string): number | undefined {
  if (rawTemp === undefined) return undefined;
  const u = unit.toUpperCase();
  return u === "F"
    ? convertUnit(rawTemp, "temperature", "°F", "°C")
    : rawTemp;
}

export function parseISpindelPayload(raw: RawISpindelPayload, allowedNames?: string[]): ParsedISpindelPayload {
  const identifier = String(raw.name ?? raw.ID ?? "").trim();
  if (!identifier) {
    throw new Error("Payload iSpindel sem nome ou ID do dispositivo.");
  }

  if (allowedNames && allowedNames.length > 0 && !allowedNames.includes(identifier)) {
    throw new Error(`Dispositivo não permitido: ${identifier}`);
  }

  const rawAngle = toFiniteNumber(raw.angle);
  if (rawAngle === undefined) {
    throw new Error("Payload iSpindel sem ângulo (angle).");
  }

  const rawTemp = toFiniteNumber(raw.temperature);
  if (rawTemp === undefined) {
    throw new Error("Payload iSpindel sem temperatura.");
  }

  const rawBattery = toFiniteNumber(raw.battery);
  if (rawBattery === undefined) {
    throw new Error("Payload iSpindel sem bateria.");
  }

  const unit = String(raw.temp_units ?? "C").toUpperCase();
  const temperatureC = parseTemperature(rawTemp, unit);
  if (temperatureC === undefined) {
    throw new Error("Temperatura inválida após conversão de unidades.");
  }

  const gravity = parseGravity(toFiniteNumber(raw.gravity));

  return {
    deviceName: identifier,
    deviceId: raw.ID ? String(raw.ID) : undefined,
    angle: rawAngle,
    temperatureC,
    batteryV: rawBattery,
    gravity,
    interval: toFiniteNumber(raw.interval),
    rssi: toFiniteNumber(raw.RSSI ?? raw.rssi),
    timestamp: toIsoTimestamp(raw.timestamp),
    ip: raw.IP ?? raw.ip,
  };
}

export function toIncomingDeviceReading(parsed: ParsedISpindelPayload) {
  return {
    deviceId: parsed.deviceId,
    deviceKind: "ispindel" as const,
    identifier: parsed.deviceName,
    timestamp: parsed.timestamp,
    gravity: parsed.gravity,
    temperatureC: parsed.temperatureC,
    angle: parsed.angle,
    batteryV: parsed.batteryV,
    rssi: parsed.rssi,
    source: "automatic" as const,
  };
}
