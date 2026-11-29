/** End-to-end automatic fermentation reading ingestion, batch recording and alert evaluation engine. */
import {
  normalizeDevicePayload,
  type CalibrationOffsets,
  type DeviceIngestionBridge,
  type IncomingDeviceReading,
} from "./device-adapters";
import {
  getAlertConfigForBatch,
  readAlertConfigs,
  readAlertHistory,
  readDeviceReadings,
  readDevices,
  saveAlertHistory,
  saveDeviceReadings,
  upsertDevice,
} from "./device-persistence";
import {
  checkAlerts,
  dedupeAlerts,
  dedupeReadings,
  evaluateNoReadingAlert,
  processDeviceReading,
  type AlertEvent,
  type DeviceKind,
  type DeviceReading,
  type FermentationDevice,
} from "./fermentation-monitor";
import { sendLocalAlertNotification } from "./notifications";
import type { Batch, Measurement } from "./recipe-calc";
import { read, write } from "./store";

export type IngestPipelineStatus =
  | "recorded"
  | "recorded_no_batch"
  | "recorded_closed_batch"
  | "duplicate"
  | "invalid"
  | "unregistered"
  | "disabled"
  | "adapter_error";

export interface IngestPipelineResult {
  status: IngestPipelineStatus;
  device?: FermentationDevice;
  reading?: DeviceReading;
  batchId?: string;
  measurement?: Measurement;
  alertsTriggered: AlertEvent[];
  message: string;
}

function findMatchingDevice(
  devices: FermentationDevice[],
  input: Pick<IncomingDeviceReading, "deviceId" | "deviceKind" | "identifier">,
): FermentationDevice | undefined {
  if (input.deviceId) {
    const byId = devices.find(d => d.id === input.deviceId);
    if (byId) return byId;
  }
  const targetId = input.identifier.trim().toLowerCase();
  return devices.find(
    d => d.kind === input.deviceKind && d.identifier.trim().toLowerCase() === targetId,
  );
}

function batchMeasurementsAsDeviceReadings(batch: Batch): DeviceReading[] {
  return batch.measurements.map(m => ({
    id: m.id,
    deviceId: m.deviceId ?? "manual",
    deviceKind: m.deviceKind ?? "manual",
    batchId: batch.id,
    timestamp: m.date,
    gravity: m.sg,
    temperatureC: m.tempC,
    angle: m.angle,
    batteryV: m.batteryV,
    rssi: m.rssi,
    note: m.note,
    source: m.source ?? "manual",
    valid: m.valid ?? true,
    invalidReason: m.invalidReason,
  }));
}

/**
 * Processes an incoming normalized device reading:
 * 1. Resolves the registered device.
 * 2. Validates ranges and deduplicates against existing readings.
 * 3. Persists to device readings log without overwriting history.
 * 4. Updates device status/lastSeen/last measurements.
 * 5. Appends a new Measurement to the associated active batch (without overwriting prior entries).
 * 6. Evaluates configured batch alerts (ignoring invalid readings and respecting minIntervalMinutes).
 */
export function ingestDeviceReading(
  raw: IncomingDeviceReading,
  now = new Date(),
): IngestPipelineResult {
  const devices = readDevices();
  const device = findMatchingDevice(devices, raw);

  if (!device) {
    return {
      status: "unregistered",
      alertsTriggered: [],
      message: `Dispositivo não cadastrado (${raw.deviceKind}: ${raw.identifier}).`,
    };
  }

  if (!device.enabled) {
    return {
      status: "disabled",
      device,
      alertsTriggered: [],
      message: `Dispositivo "${device.label}" está pausado/desativado.`,
    };
  }

  const existingReadings = readDeviceReadings();
  const processed = processDeviceReading(
    {
      deviceId: device.id,
      deviceKind: device.kind,
      batchId: device.batchId,
      timestamp: raw.timestamp,
      gravity: raw.gravity,
      temperatureC: raw.temperatureC,
      angle: raw.angle,
      batteryV: raw.batteryV,
      rssi: raw.rssi,
      note: raw.note,
      source: raw.source ?? "automatic",
    },
    existingReadings,
  );

  if (!processed.valid) {
    // Store invalid reading for audit visibility, mark device error, NEVER trigger alerts or pollute batch averages
    saveDeviceReadings([processed.reading, ...existingReadings]);
    const updatedDevice: FermentationDevice = {
      ...device,
      status: "error",
      lastSeen: processed.reading.timestamp,
      lastError: processed.reason ?? "Leitura inválida recebida",
    };
    upsertDevice(updatedDevice);
    return {
      status: "invalid",
      device: updatedDevice,
      reading: processed.reading,
      alertsTriggered: [],
      message: processed.reason ?? "Leitura fora da faixa válida ignorada.",
    };
  }

  if (processed.duplicate) {
    const updatedDevice: FermentationDevice = {
      ...device,
      status: "connected",
      lastSeen: processed.reading.timestamp,
    };
    upsertDevice(updatedDevice);
    return {
      status: "duplicate",
      device: updatedDevice,
      reading: processed.reading,
      alertsTriggered: [],
      message: processed.reason ?? "Leitura duplicada ignorada.",
    };
  }

  // Persist reading without overwriting previous history
  saveDeviceReadings([processed.reading, ...existingReadings]);

  const updatedDevice: FermentationDevice = {
    ...device,
    status: "connected",
    lastSeen: processed.reading.timestamp,
    lastReadingAt: processed.reading.timestamp,
    lastGravity: processed.reading.gravity ?? device.lastGravity,
    lastTemperatureC: processed.reading.temperatureC ?? device.lastTemperatureC,
    lastBatteryV: processed.reading.batteryV ?? device.lastBatteryV,
    lastRssi: processed.reading.rssi ?? device.lastRssi,
    lastError: undefined,
  };
  upsertDevice(updatedDevice);

  if (!device.batchId) {
    return {
      status: "recorded_no_batch",
      device: updatedDevice,
      reading: processed.reading,
      alertsTriggered: [],
      message: "Leitura registrada no dispositivo (sem lote associado).",
    };
  }

  const batches = read("batches");
  const batchIdx = batches.findIndex(b => b.id === device.batchId);
  if (batchIdx < 0) {
    return {
      status: "recorded_no_batch",
      device: updatedDevice,
      reading: processed.reading,
      alertsTriggered: [],
      message: "Lote associado não encontrado; leitura mantida no histórico do dispositivo.",
    };
  }

  const targetBatch = batches[batchIdx];
  if (targetBatch.status === "concluido") {
    return {
      status: "recorded_closed_batch",
      device: updatedDevice,
      reading: processed.reading,
      batchId: targetBatch.id,
      alertsTriggered: [],
      message: `Lote "${targetBatch.name}" já está encerrado; leitura registrada apenas no histórico do dispositivo.`,
    };
  }

  // Dedupe against batch measurements as well so replayed packets never duplicate inside the batch
  const batchHistoryAsReadings = batchMeasurementsAsDeviceReadings(targetBatch);
  if (dedupeReadings(batchHistoryAsReadings, processed.reading)) {
    return {
      status: "duplicate",
      device: updatedDevice,
      reading: processed.reading,
      batchId: targetBatch.id,
      alertsTriggered: [],
      message: "Leitura já registrada neste lote.",
    };
  }

  // If reading only has temperature without gravity, preserve previous gravity fallback? No: require valid sg for Measurement or skip batch sg?
  // Note: Measurement requires numeric sg and tempC; if gravity is undefined we keep previous valid sg only? Better: only append Measurement when gravity is present (or temp is present with fallback? Wait: fabricating sg when absent would invent data! So if gravity is undefined, record in device-readings only and don't invent sg in batch.measurements!).
  if (processed.reading.gravity === undefined) {
    return {
      status: "recorded_no_batch",
      device: updatedDevice,
      reading: processed.reading,
      batchId: targetBatch.id,
      alertsTriggered: [],
      message: "Leitura sem gravidade registrada no dispositivo (nenhuma gravidade inventada no lote).",
    };
  }

  const newMeasurement: Measurement = {
    id: processed.reading.id,
    date: processed.reading.timestamp,
    sg: processed.reading.gravity,
    tempC: processed.reading.temperatureC,
    note: processed.reading.note,
    source: "automatic",
    deviceId: device.id,
    deviceKind: device.kind,
    angle: processed.reading.angle,
    batteryV: processed.reading.batteryV,
    rssi: processed.reading.rssi,
    valid: true,
  };

  const nextMeasurements = [...targetBatch.measurements, newMeasurement];
  const nextBatches = batches.map((b, idx) =>
    idx === batchIdx ? { ...b, measurements: nextMeasurements } : b,
  );
  write("batches", nextBatches);

  const alertCfg = getAlertConfigForBatch(targetBatch.id);
  const fullHistory = [...batchHistoryAsReadings, processed.reading];
  const candidateEvents = checkAlerts(alertCfg, processed.reading, fullHistory, now);
  const acceptedEvents = dedupeAlerts(readAlertHistory(), candidateEvents, alertCfg.minIntervalMinutes);

  if (acceptedEvents.length > 0) {
    saveAlertHistory([...acceptedEvents, ...readAlertHistory()]);
    acceptedEvents.forEach(ev => {
      sendLocalAlertNotification(ev, targetBatch.name);
    });
  }

  return {
    status: "recorded",
    device: updatedDevice,
    reading: processed.reading,
    batchId: targetBatch.id,
    measurement: newMeasurement,
    alertsTriggered: acceptedEvents,
    message: "Leitura automática registrada no lote.",
  };
}

/**
 * Adapter entry point for raw payloads from Tilt, iSpindel or RAPT Pill.
 * Applies registered device calibration offsets if a matching device exists.
 */
export function ingestDevicePayload(
  kind: Exclude<DeviceKind, "manual">,
  payload: unknown,
  now = new Date(),
): IngestPipelineResult {
  const initialNorm = normalizeDevicePayload(kind, payload);
  if (initialNorm.ok === false) {
    return {
      status: "adapter_error",
      alertsTriggered: [],
      message: "error" in initialNorm ? initialNorm.error : "Payload de dispositivo inválido.",
    };
  }

  const devices = readDevices();
  const matched = findMatchingDevice(devices, initialNorm.reading);
  let normalizedReading = initialNorm.reading;

  if (matched && (matched.gravityOffset || matched.tempOffsetC)) {
    const offsets: CalibrationOffsets = {
      gravityOffset: matched.gravityOffset,
      tempOffsetC: matched.tempOffsetC,
    };
    const recalibrated = normalizeDevicePayload(kind, payload, offsets);
    if (recalibrated.ok) {
      normalizedReading = recalibrated.reading;
    }
  }

  return ingestDeviceReading(normalizedReading, now);
}

/**
 * Evaluates prolonged-absence alerts across active batches (fermentacao / condicionamento)
 * without generating false positives when no readings exist yet.
 */
export function evaluateProlongedAbsenceAcrossBatches(now = new Date()): AlertEvent[] {
  const batches = read("batches");
  const configs = readAlertConfigs();
  const existingAlerts = readAlertHistory();
  const triggered: AlertEvent[] = [];

  for (const batch of batches) {
    if (batch.status !== "fermentacao" && batch.status !== "condicionamento") continue;
    const cfg = configs.find(c => c.batchId === batch.id);
    if (!cfg || !cfg.enabled) continue;
    const history = batchMeasurementsAsDeviceReadings(batch);
    const absenceEvent = evaluateNoReadingAlert(cfg, history, now);
    if (!absenceEvent) continue;
    const accepted = dedupeAlerts([...existingAlerts, ...triggered], [absenceEvent], cfg.minIntervalMinutes);
    if (accepted.length > 0) {
      triggered.push(...accepted);
      accepted.forEach(ev => sendLocalAlertNotification(ev, batch.name));
    }
  }

  if (triggered.length > 0) {
    saveAlertHistory([...triggered, ...existingAlerts]);
  }
  return triggered;
}

declare global {
  interface Window {
    __brewcraftDeviceBridge?: DeviceIngestionBridge;
  }
}

let bridgeRegistered = false;

/**
 * Registers the browser-side device telemetry entry point for Etapa 3 bridges/adapters
 * (Web Bluetooth listeners, local HTTP/UDP bridge scripts or browser extensions).
 */
export function registerBrewCraftDeviceBridge(): () => void {
  if (typeof window === "undefined") return () => {};

  const bridge: DeviceIngestionBridge = {
    version: "1.0",
    ingestReading: (reading: IncomingDeviceReading) => ingestDeviceReading(reading),
    ingestPayload: (kind: Exclude<DeviceKind, "manual">, payload: unknown) => ingestDevicePayload(kind, payload),
  };
  window.__brewcraftDeviceBridge = bridge;

  if (bridgeRegistered) return () => {};
  bridgeRegistered = true;

  const onReadingEvent = (event: Event) => {
    const custom = event as CustomEvent<{ kind?: Exclude<DeviceKind, "manual">; payload?: unknown; reading?: IncomingDeviceReading }>;
    if (!custom.detail) return;
    if (custom.detail.reading) {
      ingestDeviceReading(custom.detail.reading);
    } else if (custom.detail.kind && custom.detail.payload) {
      ingestDevicePayload(custom.detail.kind, custom.detail.payload);
    }
  };

  window.addEventListener("brewcraft-device-reading", onReadingEvent);
  return () => {
    bridgeRegistered = false;
    window.removeEventListener("brewcraft-device-reading", onReadingEvent);
  };
}
