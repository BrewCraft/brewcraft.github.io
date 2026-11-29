/** Pure fermentation monitoring, device reading validation and alert helpers. */
import { calculateAbv, defaultSettings, type AppSettings } from "./settings-model";

export type DeviceKind = "tilt" | "ispindel" | "rapt" | "manual";
export type ReadingSource = "automatic" | "manual";
export type DeviceConnectionStatus = "connected" | "idle" | "disconnected" | "error";

export interface DeviceReading {
  id: string;
  deviceId: string;
  deviceKind: DeviceKind;
  batchId?: string;
  timestamp: string; // ISO
  gravity?: number; // SG
  temperatureC?: number;
  angle?: number; // iSpindel
  batteryV?: number; // iSpindel/RAPT
  rssi?: number;
  note?: string;
  source: ReadingSource;
  valid: boolean;
  invalidReason?: string;
}

export interface FermentationDevice {
  id: string;
  kind: DeviceKind;
  label: string;
  identifier: string; // color for Tilt, device id/name for others
  batchId?: string;
  color?: string;
  status?: DeviceConnectionStatus;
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

export type AlertRuleKey =
  | "tempMin"
  | "tempMax"
  | "gravityMin"
  | "gravityMax"
  | "gravityDrop"
  | "noReading"
  | "stabilization";

export type AlertRuleToggles = Partial<Record<AlertRuleKey, boolean>>;

export type AlertConditionCode =
  | "temp_low"
  | "temp_high"
  | "gravity_low"
  | "gravity_high"
  | "gravity_drop"
  | "gravity_spike"
  | "no_reading"
  | "stabilized";

export const ALERT_CONDITION_LABELS: Record<string, string> = {
  temp_low: "Temperatura baixa",
  temp_high: "Temperatura alta",
  gravity_low: "Gravidade baixa",
  gravity_high: "Gravidade alta",
  gravity_drop: "Queda rápida de gravidade",
  gravity_spike: "Elevação anormal de gravidade",
  no_reading: "Ausência de leituras",
  stabilized: "Estabilização detectada",
};

export function formatAlertConditionLabel(condition: string): string {
  return ALERT_CONDITION_LABELS[condition] ?? condition;
}

export interface AlertConfig {
  batchId: string;
  tempMin?: number;
  tempMax?: number;
  gravityMin?: number;
  gravityMax?: number;
  maxGravityDropPerHour?: number; // SG/h
  noReadingMinutes?: number;
  stabilizationHours?: number;
  stabilizationToleranceSg?: number;
  minIntervalMinutes: number;
  enabled: boolean;
  rules?: AlertRuleToggles;
}

export interface AlertEvent {
  id: string;
  batchId: string;
  configId: string;
  triggeredAt: string;
  condition: string;
  message: string;
  readingId?: string;
  dismissed: boolean;
}

export function isRuleEnabled(config: AlertConfig, rule: AlertRuleKey): boolean {
  return config.rules?.[rule] !== false;
}

export function isValidGravity(sg: number | undefined): boolean {
  if (sg === undefined || !Number.isFinite(sg)) return false;
  return sg >= 0.990 && sg <= 1.200;
}

export function isValidTemperature(c: number | undefined): boolean {
  if (c === undefined || !Number.isFinite(c)) return false;
  return c >= -5 && c <= 50;
}

export function validateReading(r: { gravity?: number; temperatureC?: number }): { valid: boolean; reason?: string } {
  if (r.gravity !== undefined && !isValidGravity(r.gravity)) {
    return { valid: false, reason: "Gravidade fora da faixa válida (0.990–1.200 SG)" };
  }
  if (r.temperatureC !== undefined && !isValidTemperature(r.temperatureC)) {
    return { valid: false, reason: "Temperatura fora da faixa válida (-5 a 50 °C)" };
  }
  if (r.gravity === undefined && r.temperatureC === undefined) {
    return { valid: false, reason: "Leitura sem gravidade e sem temperatura" };
  }
  return { valid: true };
}

export function dedupeReadings(existing: DeviceReading[], incoming: DeviceReading): boolean {
  // Returns true if incoming is a duplicate (same device + timestamp within 30s, or same gravity+temp within 60s)
  const incomingMs = new Date(incoming.timestamp).getTime();
  if (!Number.isFinite(incomingMs)) return false;
  return existing.some(e => {
    if (e.deviceId !== incoming.deviceId) return false;
    const eMs = new Date(e.timestamp).getTime();
    if (!Number.isFinite(eMs)) return false;
    const dt = Math.abs(eMs - incomingMs);
    if (dt <= 30_000) return true;
    if (e.gravity === incoming.gravity && e.temperatureC === incoming.temperatureC && dt <= 60_000) return true;
    return false;
  });
}

export function apparentAttenuation(og: number, currentSg: number): number {
  if (!Number.isFinite(og) || !Number.isFinite(currentSg) || og <= 1 || currentSg < 0.99) return 0;
  return Math.max(0, Math.min(100, ((og - currentSg) / (og - 1)) * 100));
}

export function estimateAbv(og: number, currentSg: number, settings: AppSettings = defaultSettings): number {
  if (!Number.isFinite(og) || !Number.isFinite(currentSg) || og <= currentSg) return 0;
  return Math.max(0, calculateAbv(og, currentSg, settings.abvFormula));
}

export type Trend = "falling" | "stable" | "rising" | "unknown";

export function gravityTrend(readings: DeviceReading[], windowHours = 6, now?: Date): Trend {
  const valid = readings
    .filter(r => r.valid && r.gravity !== undefined && !Number.isNaN(new Date(r.timestamp).getTime()))
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  if (valid.length < 2) return "unknown";
  const refMs = (now ?? new Date(valid[valid.length - 1].timestamp)).getTime();
  const cutoff = refMs - windowHours * 3600_000;
  const recent = valid.filter(r => new Date(r.timestamp).getTime() >= cutoff);
  if (recent.length < 2) return "unknown";
  const first = recent[0].gravity!;
  const last = recent[recent.length - 1].gravity!;
  const delta = last - first;
  if (Math.abs(delta) < 0.001) return "stable";
  return delta < 0 ? "falling" : "rising";
}

export function isStabilized(
  readings: DeviceReading[],
  hours = 24,
  toleranceSg = 0.001,
  minSpanHours?: number,
): boolean {
  const valid = readings
    .filter(r => r.valid && r.gravity !== undefined && !Number.isNaN(new Date(r.timestamp).getTime()))
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  if (valid.length < 3) return false;
  const last = valid[valid.length - 1];
  const lastMs = new Date(last.timestamp).getTime();
  const cutoff = lastMs - hours * 3600_000;
  const window = valid.filter(r => new Date(r.timestamp).getTime() >= cutoff);
  if (window.length < 3) return false;
  const spanHours = (lastMs - new Date(window[0].timestamp).getTime()) / 3600_000;
  const requiredSpan = minSpanHours ?? Math.min(1, hours * 0.25);
  if (spanHours < requiredSpan) return false;
  const gs = window.map(r => r.gravity!);
  const min = Math.min(...gs);
  const max = Math.max(...gs);
  return Math.round((max - min) * 10000) / 10000 <= toleranceSg;
}

export type StabilizationStatus = "insufficient" | "active" | "trending_stable" | "stabilized";

export interface FermentationTrendAnalysis {
  trend: Trend;
  stabilizationStatus: StabilizationStatus;
  stabilizedHoursActual: number;
  message: string;
}

export function analyzeFermentationTrend(
  readings: DeviceReading[],
  options: { stabilizationHours?: number; toleranceSg?: number } = {},
): FermentationTrendAnalysis {
  const targetHours = Math.max(6, options.stabilizationHours ?? 48);
  const toleranceSg = Math.max(0.0005, options.toleranceSg ?? 0.001);
  const valid = readings
    .filter(r => r.valid && r.gravity !== undefined && !Number.isNaN(new Date(r.timestamp).getTime()))
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  if (valid.length === 0) {
    return {
      trend: "unknown",
      stabilizationStatus: "insufficient",
      stabilizedHoursActual: 0,
      message: "Sem leituras válidas registradas.",
    };
  }
  if (valid.length === 1) {
    return {
      trend: "unknown",
      stabilizationStatus: "insufficient",
      stabilizedHoursActual: 0,
      message: "Apenas 1 leitura registrada — nunca é suficiente para declarar fim ou estabilização da fermentação.",
    };
  }

  const last = valid[valid.length - 1];
  const lastMs = new Date(last.timestamp).getTime();
  const trend = gravityTrend(valid, Math.min(24, targetHours));

  // Measure consecutive tail streak within toleranceSg of latest gravity
  let streakStartMs = lastMs;
  let streakCount = 1;
  for (let i = valid.length - 2; i >= 0; i--) {
    const diff = Math.round(Math.abs(valid[i].gravity! - last.gravity!) * 10000) / 10000;
    if (diff <= toleranceSg) {
      streakStartMs = new Date(valid[i].timestamp).getTime();
      streakCount++;
    } else {
      break;
    }
  }
  const stabilizedHoursActual = Math.max(0, (lastMs - streakStartMs) / 3600_000);

  if (streakCount >= 3 && stabilizedHoursActual >= targetHours) {
    return {
      trend: "stable",
      stabilizationStatus: "stabilized",
      stabilizedHoursActual,
      message: `Tendência de estabilização atingida: ${streakCount} leituras ao longo de ${Math.round(stabilizedHoursActual)}h dentro de ±${toleranceSg.toFixed(3)} SG. Confirme a atenuação esperada antes de envasar.`,
    };
  }

  if (streakCount >= 3 && stabilizedHoursActual >= Math.min(12, targetHours * 0.25)) {
    return {
      trend,
      stabilizationStatus: "trending_stable",
      stabilizedHoursActual,
      message: `Gravidade estável há ${Math.round(stabilizedHoursActual)}h (meta configurada: ${targetHours}h). Continue monitorando antes de declarar fim da fermentação.`,
    };
  }

  return {
    trend,
    stabilizationStatus: "active",
    stabilizedHoursActual,
    message:
      trend === "falling"
        ? "Fermentação ativa com queda de gravidade em andamento."
        : trend === "rising"
          ? "Variação positiva recente na gravidade — verifique temperatura, bolhas de CO₂ ou calibração."
          : "Leituras recentes ainda sem janela suficiente para confirmar estabilização.",
  };
}

export function evaluateNoReadingAlert(
  config: AlertConfig,
  history: DeviceReading[],
  now = new Date(),
): AlertEvent | null {
  if (!config.enabled || !isRuleEnabled(config, "noReading")) return null;
  if (config.noReadingMinutes === undefined || !Number.isFinite(config.noReadingMinutes) || config.noReadingMinutes <= 0) {
    return null;
  }
  const validHistory = history
    .filter(r => r.valid && !Number.isNaN(new Date(r.timestamp).getTime()))
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  // Never emit false positives when there is no valid reading history yet
  if (validHistory.length === 0) return null;

  const last = validHistory[validHistory.length - 1];
  const mins = (now.getTime() - new Date(last.timestamp).getTime()) / 60_000;
  if (!Number.isFinite(mins) || mins <= config.noReadingMinutes) return null;

  return {
    id: crypto.randomUUID(),
    batchId: config.batchId,
    configId: config.batchId,
    triggeredAt: now.toISOString(),
    condition: "no_reading",
    message: `Sem novas leituras válidas há ${Math.round(mins)} min (limite: ${config.noReadingMinutes} min)`,
    readingId: last.id,
    dismissed: false,
  };
}

export function checkAlerts(
  config: AlertConfig,
  latest: DeviceReading | undefined,
  history: DeviceReading[],
  now = new Date(),
): AlertEvent[] {
  if (!config.enabled) return [];
  const events: AlertEvent[] = [];
  const mk = (condition: AlertConditionCode, message: string, readingId?: string): AlertEvent => ({
    id: crypto.randomUUID(),
    batchId: config.batchId,
    configId: config.batchId,
    triggeredAt: now.toISOString(),
    condition,
    message,
    readingId: readingId ?? latest?.id,
    dismissed: false,
  });

  // Always check prolonged absence safely (only fires if valid readings already exist)
  const absenceEvent = evaluateNoReadingAlert(config, history, now);
  if (absenceEvent) events.push(absenceEvent);

  // Threshold and rate alerts NEVER fire on missing or invalid readings
  if (!latest || !latest.valid) return events;

  if (isRuleEnabled(config, "tempMin") && config.tempMin !== undefined && latest.temperatureC !== undefined && latest.temperatureC < config.tempMin) {
    events.push(mk("temp_low", `Temperatura ${latest.temperatureC.toFixed(1)} °C abaixo do mínimo (${config.tempMin.toFixed(1)} °C)`));
  }
  if (isRuleEnabled(config, "tempMax") && config.tempMax !== undefined && latest.temperatureC !== undefined && latest.temperatureC > config.tempMax) {
    events.push(mk("temp_high", `Temperatura ${latest.temperatureC.toFixed(1)} °C acima do máximo (${config.tempMax.toFixed(1)} °C)`));
  }
  if (isRuleEnabled(config, "gravityMin") && config.gravityMin !== undefined && latest.gravity !== undefined && latest.gravity < config.gravityMin) {
    events.push(mk("gravity_low", `Gravidade ${latest.gravity.toFixed(3)} SG abaixo do mínimo (${config.gravityMin.toFixed(3)} SG)`));
  }
  if (isRuleEnabled(config, "gravityMax") && config.gravityMax !== undefined && latest.gravity !== undefined && latest.gravity > config.gravityMax) {
    events.push(mk("gravity_high", `Gravidade ${latest.gravity.toFixed(3)} SG acima do máximo (${config.gravityMax.toFixed(3)} SG)`));
  }

  // Abnormal gravity variation (drop or sudden spike)
  if (
    isRuleEnabled(config, "gravityDrop") &&
    config.maxGravityDropPerHour !== undefined &&
    config.maxGravityDropPerHour > 0 &&
    latest.gravity !== undefined
  ) {
    const validOrdered = history
      .filter(r => r.valid && r.gravity !== undefined && !Number.isNaN(new Date(r.timestamp).getTime()))
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    const latestMs = new Date(latest.timestamp).getTime();
    // Pick nearest prior valid reading at least 1 minute earlier to prevent jitter spikes on tiny intervals
    const priorCandidates = validOrdered.filter(r => r.id !== latest.id && new Date(r.timestamp).getTime() <= latestMs - 60_000);
    const prev = priorCandidates.at(-1);
    if (prev && prev.gravity !== undefined) {
      const dtH = (latestMs - new Date(prev.timestamp).getTime()) / 3600_000;
      const delta = prev.gravity - latest.gravity;
      if (dtH >= 1 / 60 && Math.abs(delta) >= 0.002) {
        const ratePerH = Math.abs(delta) / dtH;
        if (ratePerH > config.maxGravityDropPerHour) {
          if (delta > 0) {
            events.push(mk("gravity_drop", `Queda rápida de gravidade: ${ratePerH.toFixed(4)} SG/h (limite: ${config.maxGravityDropPerHour.toFixed(4)} SG/h)`));
          } else {
            events.push(mk("gravity_spike", `Elevação anormal de gravidade: +${ratePerH.toFixed(4)} SG/h (limite: ${config.maxGravityDropPerHour.toFixed(4)} SG/h)`));
          }
        }
      }
    }
  }

  // Stabilization alert (never from a single isolated reading)
  if (
    isRuleEnabled(config, "stabilization") &&
    config.stabilizationHours !== undefined &&
    config.stabilizationHours > 0
  ) {
    const validHistory = history.filter(r => r.valid && r.gravity !== undefined);
    const tolerance = config.stabilizationToleranceSg ?? 0.001;
    const minSpan = Math.min(config.stabilizationHours, Math.max(1, config.stabilizationHours * 0.5));
    if (isStabilized(validHistory, config.stabilizationHours, tolerance, minSpan)) {
      events.push(mk("stabilized", `Tendência de estabilização detectada nas últimas ${config.stabilizationHours}h (variação ≤ ${tolerance.toFixed(3)} SG)`));
    }
  }

  return events;
}

export interface IngestReadingResult {
  reading: DeviceReading;
  accepted: boolean;
  duplicate: boolean;
  valid: boolean;
  reason?: string;
}

/** Validates and deduplicates an incoming device reading without mutating existing history. */
export function processDeviceReading(
  raw: {
    id?: string;
    deviceId: string;
    deviceKind: DeviceKind;
    batchId?: string;
    timestamp?: string;
    gravity?: number;
    temperatureC?: number;
    angle?: number;
    batteryV?: number;
    rssi?: number;
    note?: string;
    source?: ReadingSource;
  },
  existingReadings: DeviceReading[],
): IngestReadingResult {
  const timestamp = raw.timestamp && !Number.isNaN(new Date(raw.timestamp).getTime())
    ? new Date(raw.timestamp).toISOString()
    : new Date().toISOString();
  const validation = validateReading({ gravity: raw.gravity, temperatureC: raw.temperatureC });

  const reading: DeviceReading = {
    id: raw.id ?? crypto.randomUUID(),
    deviceId: raw.deviceId,
    deviceKind: raw.deviceKind,
    batchId: raw.batchId,
    timestamp,
    gravity: raw.gravity,
    temperatureC: raw.temperatureC,
    angle: raw.angle,
    batteryV: raw.batteryV,
    rssi: raw.rssi,
    note: raw.note,
    source: raw.source ?? "automatic",
    valid: validation.valid,
    invalidReason: validation.reason,
  };

  if (!validation.valid) {
    return { reading, accepted: false, duplicate: false, valid: false, reason: validation.reason };
  }

  if (dedupeReadings(existingReadings, reading)) {
    return { reading, accepted: false, duplicate: true, valid: true, reason: "Leitura duplicada ignorada" };
  }

  return { reading, accepted: true, duplicate: false, valid: true };
}

export interface FermentationSummary {
  latestSg?: number;
  latestTempC?: number;
  latestDate?: string;
  ogUsed?: number;
  ogSource?: "measured" | "first_reading" | "recipe_estimated";
  gravityDelta?: number;
  gravityRatePerDay?: number;
  apparentAttenuationPct?: number;
  estimatedAbv?: number;
  trend: Trend;
  stabilized: boolean;
  stabilizationStatus: StabilizationStatus;
  stabilizationMessage: string;
  prolongedAbsence: boolean;
  minutesSinceLastReading?: number;
  durationHours?: number;
  automaticCount: number;
  manualCount: number;
  invalidCount: number;
}

/** Computes fermentation metrics and trends from batch measurements without confusing estimates with real measurements. */
export function computeFermentationSummary(
  measurements: Array<{
    date: string;
    sg: number;
    tempC?: number;
    source?: ReadingSource;
    valid?: boolean;
  }>,
  og: number,
  options: {
    settings?: AppSettings;
    ogSource?: "measured" | "recipe_estimated";
    stabilizationHours?: number;
    stabilizationToleranceSg?: number;
    absenceThresholdMinutes?: number;
    now?: Date;
  } = {},
): FermentationSummary {
  const settings = options.settings ?? defaultSettings;
  const now = options.now ?? new Date();
  const invalidCount = measurements.filter(m => m.valid === false || !isValidGravity(m.sg)).length;
  const validList = measurements
    .filter(m => m.valid !== false && isValidGravity(m.sg) && !Number.isNaN(new Date(m.date).getTime()))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const automaticCount = validList.filter(m => m.source === "automatic").length;
  const manualCount = validList.length - automaticCount;

  if (validList.length === 0) {
    return {
      trend: "unknown",
      stabilized: false,
      stabilizationStatus: "insufficient",
      stabilizationMessage: "Aguardando medições válidas para analisar a fermentação.",
      prolongedAbsence: false,
      automaticCount,
      manualCount,
      invalidCount,
    };
  }

  const first = validList[0];
  const latest = validList[validList.length - 1];
  const refOg = og > 1 ? og : first.sg;
  const ogSource = og > 1 ? (options.ogSource ?? "measured") : "first_reading";
  const gravityDelta = refOg - latest.sg;

  let gravityRatePerDay: number | undefined;
  const durationHours = Math.max(0, (new Date(latest.date).getTime() - new Date(first.date).getTime()) / 3600_000);
  if (validList.length >= 2) {
    const dtDays = durationHours / 24;
    if (dtDays > 0.01) {
      gravityRatePerDay = (first.sg - latest.sg) / dtDays;
    }
  }

  const asDeviceReadings: DeviceReading[] = validList.map((m, idx) => ({
    id: String(idx),
    deviceId: "batch",
    deviceKind: "manual",
    timestamp: m.date,
    gravity: m.sg,
    temperatureC: m.tempC,
    source: m.source ?? "manual",
    valid: true,
  }));

  const minutesSinceLastReading = Math.max(0, (now.getTime() - new Date(latest.date).getTime()) / 60_000);
  const absenceLimit = options.absenceThresholdMinutes ?? 180;
  const trendAnalysis = analyzeFermentationTrend(asDeviceReadings, {
    stabilizationHours: options.stabilizationHours ?? 48,
    toleranceSg: options.stabilizationToleranceSg ?? 0.001,
  });

  return {
    latestSg: latest.sg,
    latestTempC: latest.tempC,
    latestDate: latest.date,
    ogUsed: refOg,
    ogSource,
    gravityDelta,
    gravityRatePerDay,
    apparentAttenuationPct: apparentAttenuation(refOg, latest.sg),
    estimatedAbv: estimateAbv(refOg, latest.sg, settings),
    trend: trendAnalysis.trend,
    stabilized: trendAnalysis.stabilizationStatus === "stabilized",
    stabilizationStatus: trendAnalysis.stabilizationStatus,
    stabilizationMessage: trendAnalysis.message,
    prolongedAbsence: minutesSinceLastReading > absenceLimit,
    minutesSinceLastReading,
    durationHours,
    automaticCount,
    manualCount,
    invalidCount,
  };
}

export function isDeviceDisconnected(device: FermentationDevice, now = new Date()): boolean {
  if (!device.enabled) return false;
  if (device.status === "disconnected") return true;
  const ref = device.lastSeen || device.lastReadingAt;
  if (!ref) return true;
  const timeoutMin = device.disconnectTimeoutMinutes ?? 120;
  const ageMin = (now.getTime() - new Date(ref).getTime()) / 60_000;
  return Number.isFinite(ageMin) && ageMin > timeoutMin;
}

export function dedupeAlerts(existing: AlertEvent[], incoming: AlertEvent[], minIntervalMinutes: number): AlertEvent[] {
  const accepted: AlertEvent[] = [];
  const safeIntervalMs = Math.max(0, minIntervalMinutes) * 60_000;
  for (const ev of incoming) {
    const evTime = new Date(ev.triggeredAt).getTime();
    const recent = existing.find(
      e =>
        e.batchId === ev.batchId &&
        e.condition === ev.condition &&
        Math.abs(evTime - new Date(e.triggeredAt).getTime()) < safeIntervalMs,
    );
    if (recent) continue;
    const dup = accepted.find(a => a.batchId === ev.batchId && a.condition === ev.condition);
    if (dup) continue;
    accepted.push(ev);
  }
  return accepted;
}
