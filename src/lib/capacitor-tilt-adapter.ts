import { BluetoothLe } from "@capacitor-community/bluetooth-le";
import { Capacitor } from "@capacitor/core";
import type { TiltBluetoothAdapter, IncomingDeviceReading, TiltColor, CalibrationOffsets, AdapterNormalizeResult } from "./device-adapters";
import { TILT_BEACON_UUID_COLORS, parseTiltIBeaconManufacturerData, applyCalibration } from "./device-adapters";

const TILT_UUIDS = Object.keys(TILT_BEACON_UUID_COLORS).map(u => u.toUpperCase());

interface ScanOptions {
  timeoutMs?: number;
  onReading?: (reading: IncomingDeviceReading) => void;
  onError?: (message: string) => void;
}

interface ScanState {
  scanning: boolean;
  listeners: Array<{ event: string; callback: (...args: unknown[]) => void }>;
  timeoutId: ReturnType<typeof setTimeout> | null;
}

const scanState: ScanState = {
  scanning: false,
  listeners: [],
  timeoutId: null,
};

function isAndroid(): boolean {
  return Capacitor.getPlatform() === "android";
}

function isIOS(): boolean {
  return Capacitor.getPlatform() === "ios";
}

async function requestPermissions(): Promise<{ granted: boolean; message?: string }> {
  if (isAndroid()) {
    const perm = await BluetoothLe.requestPermissions();
    const locationGranted = perm.location === "granted";
    const scanGranted = perm.bluetoothScan === "granted";
    if (!locationGranted || !scanGranted) {
      return { granted: false, message: "Permissão de localização e escaneamento Bluetooth necessária no Android." };
    }
  }
  if (isIOS()) {
    const perm = await BluetoothLe.requestPermissions();
    if (perm.bluetooth !== "granted") {
      return { granted: false, message: "Permissão de Bluetooth necessária no iOS." };
    }
  }
  return { granted: true };
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("").toLowerCase();
}

function parseManufacturerData(manufacturerData: Record<string, unknown> | undefined, rssi?: number): AdapterNormalizeResult {
  if (!manufacturerData) {
    return { ok: false, error: "Dados do fabricante ausentes." };
  }

  let bytes: Uint8Array | undefined;
  const data = manufacturerData as Record<string, unknown>;
  
  if (typeof data === "object" && data !== null) {
    const keys = Object.keys(data);
    for (const key of keys) {
      const value = data[key];
      if (value instanceof Uint8Array) {
        bytes = value;
        break;
      }
      if (typeof value === "string") {
        try {
          const cleaned = value.replace(/^0x/, "").replace(/\s+/g, "");
          if (cleaned.length % 2 === 0) {
            bytes = new Uint8Array(cleaned.match(/.{2}/g)!.map(byte => parseInt(byte, 16)));
            break;
          }
        } catch {
          continue;
        }
      }
    }
  }

  if (!bytes || bytes.length < 22) {
    return { ok: false, error: "Dados do fabricante inválidos ou muito curtos." };
  }

  return parseTiltIBeaconManufacturerData(bytes, rssi);
}

async function startScan(options: ScanOptions): Promise<() => void> {
  const { timeoutMs = 15000, onReading, onError } = options;

  const permResult = await requestPermissions();
  if (!permResult.granted) {
    onError?.(permResult.message ?? "Permissões Bluetooth não concedidas.");
    return () => {};
  }

  const isSupported = await BluetoothLe.isEnabled();
  if (!isSupported.value) {
    const enableResult = await BluetoothLe.enable();
    if (!enableResult.value) {
      onError?.("Bluetooth não está ativado. Ative o Bluetooth e tente novamente.");
      return () => {};
    }
  }

  scanState.scanning = true;

  const handleDeviceFound = (device: { device: { manufacturerData?: Record<string, unknown>; rssi?: number; localName?: string } }) => {
    if (!scanState.scanning) return;
    
    const result = parseManufacturerData(device.device.manufacturerData, device.device.rssi);
    if (result.ok && onReading) {
      onReading(result.reading);
    }
  };

  const handleScanResult = (result: { devices: Array<{ device: { manufacturerData?: Record<string, unknown>; rssi?: number; localName?: string } }> }) => {
    for (const device of result.devices) {
      handleDeviceFound(device);
    }
  };

  const deviceListener = await BluetoothLe.addListener("deviceDiscovered", handleScanResult);
  scanState.listeners.push({ event: "deviceDiscovered", callback: deviceListener.remove });

  try {
    await BluetoothLe.requestDevice({
      services: [],
      optionalServices: [],
      allowDuplicates: true,
    });

    await BluetoothLe.startScanning({
      services: [],
      allowDuplicates: true,
      scanInterval: 5000,
      scanWindow: 5000,
    });
  } catch (err) {
    scanState.scanning = false;
    const message = err instanceof Error ? err.message : "Falha ao iniciar escaneamento BLE.";
    onError?.(message);
    return () => {};
  }

  if (timeoutMs > 0) {
    scanState.timeoutId = setTimeout(async () => {
      await stopScan();
    }, timeoutMs);
  }

  return () => {
    stopScan();
  };
}

async function stopScan(): Promise<void> {
  if (!scanState.scanning) return;

  scanState.scanning = false;

  if (scanState.timeoutId) {
    clearTimeout(scanState.timeoutId);
    scanState.timeoutId = null;
  }

  try {
    await BluetoothLe.stopScanning();
  } catch {
    // Ignore errors during cleanup
  }

  for (const listener of scanState.listeners) {
    try {
      listener.callback();
    } catch {
      // Ignore cleanup errors
    }
  }
  scanState.listeners = [];
}

export const capacitorTiltAdapter: TiltBluetoothAdapter = {
  isSupported(): boolean {
    return Capacitor.isNativePlatform() && (isAndroid() || isIOS());
  },

  async scanOnce(onReading: (reading: IncomingDeviceReading) => void, onError: (message: string) => void): Promise<() => void> {
    if (!this.isSupported()) {
      onError("Plataforma não suportada. Use dispositivo Android ou iOS nativo.");
      return () => {};
    }

    return startScan({
      timeoutMs: 15000,
      onReading,
      onError,
    });
  },
};

export async function scanForTiltOnce(
  onReading: (reading: IncomingDeviceReading) => void,
  onError: (message: string) => void,
  timeoutMs = 15000
): Promise<() => void> {
  return capacitorTiltAdapter.scanOnce(onReading, onError);
}

export async function isBluetoothAvailable(): Promise<boolean> {
  try {
    const result = await BluetoothLe.isEnabled();
    return result.value;
  } catch {
    return false;
  }
}

export async function enableBluetooth(): Promise<boolean> {
  try {
    const result = await BluetoothLe.enable();
    return result.value;
  } catch {
    return false;
  }
}

export function getKnownTiltUUIDs(): string[] {
  return [...TILT_UUIDS];
}

export function getTiltColorFromUUID(uuid: string): TiltColor | undefined {
  return TILT_BEACON_UUID_COLORS[uuid.toLowerCase()];
}

export function parseTiltData(manufacturerData: Record<string, unknown> | undefined, rssi?: number): AdapterNormalizeResult {
  return parseManufacturerData(manufacturerData, rssi);
}

export function normalizeWithCalibration(
  reading: IncomingDeviceReading,
  offsets?: CalibrationOffsets
): IncomingDeviceReading {
  if (!offsets) return reading;

  const calibrated = applyCalibration(reading.gravity, reading.temperatureC, offsets);
  return {
    ...reading,
    gravity: calibrated.gravity,
    temperatureC: calibrated.temperatureC,
  };
}

export { capacitorTiltAdapter as default };
