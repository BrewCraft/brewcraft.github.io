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

interface NobleModule {
  on(event: string, listener: (...args: unknown[]) => void): this;
  removeListener(event: string, listener: (...args: unknown[]) => void): this;
  removeAllListeners(event?: string): this;
  startScanning(serviceUuids: string[], allowDuplicates: boolean): void;
  stopScanning(): void;
  state: string;
}

let Noble: NobleModule | null = null;

import("@abandonware/noble")
  .then((mod) => {
    Noble = mod.default ?? mod;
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

  constructor(scanIntervalMs = 5000) {
    this.scanIntervalMs = scanIntervalMs;
  }

  async start(): Promise<void> {
    if (this.scanning) return;

    if (!Noble) {
      throw new Error("@abandonware/noble not available");
    }

    return new Promise<void>((resolve, reject) => {
      const onStateChange = (state: string) => {
        if (state === "poweredOn") {
          Noble!.removeListener("stateChange", onStateChange);
          this.startScanning();
          resolve();
        } else if (state === "poweredOff" || state === "unauthorized" || state === "unsupported") {
          Noble!.removeListener("stateChange", onStateChange);
          reject(new Error(`Bluetooth adapter ${state}`));
        }
      };

      Noble!.on("stateChange", onStateChange);

      if (Noble!.state === "poweredOn") {
        onStateChange("poweredOn");
      }
    });
  }

  private startScanning(): void {
    if (!Noble || this.scanning) return;

    this.scanning = true;
    Noble.startScanning([], true);

    Noble.on("discover", this.onDiscover.bind(this));

    this.scanInterval = setInterval(() => {
      if (Noble && this.scanning) {
        Noble.stopScanning();
        setTimeout(() => {
          if (this.scanning) {
            Noble.startScanning([], true);
          }
        }, 100);
      }
    }, this.scanIntervalMs);
  }

  private onDiscover(peripheral: unknown): void {
    const advData = peripheral as { advertisement?: { manufacturerData?: Buffer }; rssi?: number };
    const manufacturerData = advData.advertisement?.manufacturerData;
    if (!manufacturerData) return;

    const adv = parseIBeaconData(manufacturerData, advData.rssi ?? 0);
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
