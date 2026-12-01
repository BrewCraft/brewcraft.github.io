export interface TiltAdvertisement {
  color: string;
  uuid: string;
  major: number;
  minor: number;
  rssi: number;
  txPower?: number;
  timestamp: string;
}

export interface BleScanner {
  start(): Promise<void>;
  stop(): void;
  onAdvertisement(callback: (adv: TiltAdvertisement) => void): void;
}

export const TILT_UUID_COLOR_MAP: Record<string, string> = {
  "a495bb10c5b14b44b5121370f02d74de": "Red",
  "a495bb20c5b14b44b5121370f02d74de": "Green",
  "a495bb30c5b14b44b5121370f02d74de": "Black",
  "a495bb40c5b14b44b5121370f02d74de": "Purple",
  "a495bb50c5b14b44b5121370f02d74de": "Orange",
  "a495bb60c5b14b44b5121370f02d74de": "Blue",
  "a495bb70c5b14b44b5121370f02d74de": "Yellow",
  "a495bb80c5b14b44b5121370f02d74de": "Pink",
  "a495bb90c5b14b44b5121370f02d74de": "Teal",
  "a495bba0c5b14b44b5121370f02d74de": "Lime",
  "a495bbb0c5b14b44b5121370f02d74de": "Grey",
  "a495bbc0c5b14b44b5121370f02d74de": "White",
  "a495bbd0c5b14b44b5121370f02d74de": "Maroon",
  "a495bbe0c5b14b44b5121370f02d74de": "Navy",
  "a495bbf0c5b14b44b5121370f02d74de": "Olive",
  "a495bb00c5b14b44b5121370f02d74de": "Coral",
};

function parseIBeaconData(data: Buffer, rssi: number): TiltAdvertisement | null {
  if (data.length < 22) return null;

  const companyId = data.readUInt16BE(0);
  if (companyId !== 0x004c) return null;

  const type = data[2];
  const length = data[3];
  if (type !== 0x02 || length !== 0x15) return null;

  const uuidBytes = data.subarray(4, 20);
  const uuidHex = Array.from(uuidBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toLowerCase();

  const color = TILT_UUID_COLOR_MAP[uuidHex];
  if (!color) return null;

  const major = data.readUInt16BE(20);
  const minor = data.readUInt16BE(22);
  const txPower = data.readInt8(24);

  return {
    color,
    uuid: uuidHex,
    major,
    minor,
    rssi,
    txPower,
    timestamp: new Date().toISOString(),
  };
}

function fahrenheitToCelsius(f: number): number {
  return Math.round(((f - 32) * 5) / 9 * 100) / 100;
}

export function advertisementToPayload(adv: TiltAdvertisement) {
  const isPro = adv.minor >= 5000;
  const sg = isPro ? adv.minor / 10000 : adv.minor / 1000;
  const tempF = isPro ? adv.major / 10 : adv.major;
  const tempC = tempF === 999 ? undefined : fahrenheitToCelsius(tempF);

  return {
    color: adv.color,
    gravity: Math.round(sg * 10000) / 10000,
    tempC,
    rssi: adv.rssi,
    timestamp: adv.timestamp,
  };
}

// Use a more permissive type for Noble that matches the runtime API
// The noble module has both EventEmitter methods and top-level functions
export interface NobleModule {
  startScanning(serviceUuids?: string[], allowDuplicates?: boolean, callback?: (error?: Error) => void): void;
  stopScanning(callback?: () => void): void;
  on(event: "stateChange", listener: (state: string) => void): this;
  on(event: "discover", listener: (peripheral: NoblePeripheral) => void): this;
  on(event: string, listener: (...args: unknown[]) => void): this;
  once(event: "stateChange", listener: (state: string) => void): this;
  once(event: "discover", listener: (peripheral: NoblePeripheral) => void): this;
  once(event: string, listener: (...args: unknown[]) => void): this;
  removeListener(event: "stateChange", listener: (state: string) => void): this;
  removeListener(event: "discover", listener: (peripheral: NoblePeripheral) => void): this;
  removeListener(event: string, listener: (...args: unknown[]) => void): this;
  removeAllListeners(event?: string): this;
  _state: "unknown" | "resetting" | "unsupported" | "unauthorized" | "poweredOff" | "poweredOn";
}

export interface NoblePeripheral {
  id: string;
  address: string;
  rssi: number;
  advertisement?: {
    manufacturerData?: Buffer;
    localName?: string;
    serviceUuids?: string[];
  };
  connect(callback: (error: Error | null) => void): void;
  disconnect(callback: () => void): void;
  discoverServices(serviceUuids: string[], callback: (error: Error | null, services: NobleService[]) => void): void;
  on(event: "servicesDiscover", listener: (services: NobleService[]) => void): this;
  on(event: "disconnect", listener: () => void): this;
  on(event: string, listener: (...args: unknown[]) => void): this;
}

export interface NobleService {
  uuid: string;
  characteristics: NobleCharacteristic[];
  discoverCharacteristics(uuids: string[], callback: (error: Error | null, characteristics: NobleCharacteristic[]) => void): void;
  on(event: "characteristicsDiscover", listener: (characteristics: NobleCharacteristic[]) => void): this;
}

export interface NobleCharacteristic {
  uuid: string;
  properties: string[];
  write(data: Buffer, withoutResponse: boolean, callback: (error: Error | null) => void): void;
  notify(enabled: boolean, callback: (error: Error | null) => void): void;
  on(event: "data", listener: (data: Buffer, isNotification: boolean) => void): this;
  on(event: "notify", listener: (state: boolean) => void): this;
  on(event: string, listener: (...args: unknown[]) => void): this;
  removeListener(event: "data", listener: (data: Buffer, isNotification: boolean) => void): this;
  removeListener(event: string, listener: (...args: unknown[]) => void): this;
  removeAllListeners(event?: string): this;
}

let Noble: NobleModule | null = null;

import("@abandonware/noble")
  .then((mod) => {
    // The noble module exports functions on both default and named exports
    // Use the module namespace which has all the functions
    Noble = mod as unknown as NobleModule;
  })
  .catch((err) => {
    console.warn("@abandonware/noble not available:", err);
    Noble = null;
  });

export class NobleScanner implements BleScanner {
  private callback?: (adv: TiltAdvertisement) => void;
  private scanning = false;
  private scanInterval?: NodeJS.Timeout;
  private readonly scanIntervalMs: number;
  private onDiscoverBound: ((peripheral: NoblePeripheral) => void) | null = null;
  private onStateChangeBound: ((state: string) => void) | null = null;

  constructor(scanIntervalMs = 5000) {
    this.scanIntervalMs = scanIntervalMs;
  }

  async start(): Promise<void> {
    if (this.scanning) return;

    if (!Noble) {
      throw new Error("@abandonware/noble not available");
    }

    return new Promise<void>((resolve, reject) => {
      this.onStateChangeBound = (state: string) => {
        if (state === "poweredOn") {
          Noble?.removeListener("stateChange", this.onStateChangeBound!);
          this.onStateChangeBound = null;
          this.startScanning();
          resolve();
        } else if (state === "poweredOff" || state === "unauthorized" || state === "unsupported") {
          Noble?.removeListener("stateChange", this.onStateChangeBound!);
          this.onStateChangeBound = null;
          reject(new Error(`Bluetooth adapter ${state}`));
        }
      };

      Noble!.on("stateChange", this.onStateChangeBound);
    });
  }

  private startScanning(): void {
    if (!Noble || this.scanning) return;

    this.scanning = true;
    Noble.startScanning([], true);

    this.onDiscoverBound = this.onDiscover.bind(this);
    Noble.on("discover", this.onDiscoverBound);

    this.scanInterval = setInterval(() => {
      if (Noble && this.scanning) {
        Noble.stopScanning();
        setTimeout(() => {
          if (this.scanning) {
            Noble?.startScanning([], true);
          }
        }, 100);
      }
    }, this.scanIntervalMs);
  }

  private onDiscover(peripheral: NoblePeripheral): void {
    const manufacturerData = peripheral.advertisement?.manufacturerData;
    if (!manufacturerData) return;

    const adv = parseIBeaconData(manufacturerData, peripheral.rssi ?? 0);
    if (adv && this.callback) {
      this.callback(adv);
    }
  }

  stop(): void {
    this.scanning = false;
    if (this.scanInterval) {
      clearInterval(this.scanInterval);
      this.scanInterval = undefined;
    }
    if (Noble) {
      Noble.stopScanning();
      if (this.onDiscoverBound) {
        Noble.removeListener("discover", this.onDiscoverBound);
        this.onDiscoverBound = null;
      }
      Noble.removeAllListeners("discover");
    }
  }

  onAdvertisement(callback: (adv: TiltAdvertisement) => void): void {
    this.callback = callback;
  }
}

export class WebBluetoothScanner implements BleScanner {
  private callback?: (adv: TiltAdvertisement) => void;
  private scanning = false;

  async start(): Promise<void> {
    if (typeof navigator === "undefined" || !navigator.bluetooth) {
      throw new Error("Web Bluetooth not supported");
    }
    this.scanning = true;
  }

  stop(): void {
    this.scanning = false;
  }

  onAdvertisement(callback: (adv: TiltAdvertisement) => void): void {
    this.callback = callback;
  }
}

export function createScanner(type: "noble" | "webbluetooth", scanIntervalMs?: number): BleScanner {
  if (type === "noble") {
    return new NobleScanner(scanIntervalMs);
  }
  return new WebBluetoothScanner();
}
