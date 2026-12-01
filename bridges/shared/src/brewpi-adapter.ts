import type { IncomingDeviceReading, DeviceKind, ReadingSource } from "./types.js";

export type BrewPiMode = "heat" | "cool" | "off" | "profile";

export interface BrewPiConfig {
  host: string;
  port?: number;
  apiKey?: string;
  deviceIdMapping?: Record<string, string>;
  useTls?: boolean;
}

export interface BrewBloxConfig {
  sparkIp: string;
  apiPort?: number;
  useTls?: boolean;
  deviceIds?: {
    fermenter?: string;
    chamber?: string;
    pid?: string;
    gravity?: string;
  };
}

export interface BrewPiDevice {
  id: string;
  name: string;
  type: "fermenter" | "chamber" | "sensor";
  currentTemp?: number;
  targetTemp?: number;
  mode?: BrewPiMode;
  state?: "idle" | "heating" | "cooling" | "waiting";
  sensorIds?: string[];
}

export interface BrewPiReading {
  deviceId: string;
  timestamp: string;
  beerTemp?: number;
  chamberTemp?: number;
  gravity?: number;
  gravityTemp?: number;
  gravityRaw?: number;
  batteryV?: number;
  rssi?: number;
}

export interface BrewBloxBlock {
  id: string;
  name: string;
  type: string;
  state: {
    value?: number;
    target?: number;
    mode?: string;
    output?: number;
    kp?: number;
    ki?: number;
    kd?: number;
    setpoint?: number;
    input?: number;
    [key: string]: unknown;
  };
  properties?: Record<string, unknown>;
}

export interface BrewBloxSparkStatus {
  id: string;
  name: string;
  state: "ready" | "disconnected" | "error";
  version: string;
  uptime: number;
  wifi: {
    ssid: string;
    rssi: number;
  };
  mqtt: {
    connected: boolean;
  };
  blocks: string[];
}

export interface BrewPiControlRequest {
  deviceId: string;
  targetTemp?: number;
  mode?: BrewPiMode;
}

export interface BrewBloxControlRequest {
  blockId: string;
  target?: number;
  mode?: string;
  kp?: number;
  ki?: number;
  kd?: number;
}

function buildUrl(config: BrewPiConfig, path: string): string {
  const protocol = config.useTls ? "https" : "http";
  const port = config.port ? `:${config.port}` : "";
  return `${protocol}://${config.host}${port}${path}`;
}

function buildBrewBloxUrl(config: BrewBloxConfig, path: string): string {
  const protocol = config.useTls ? "https" : "http";
  const port = config.apiPort ? `:${config.apiPort}` : "";
  return `${protocol}://${config.sparkIp}${port}${path}`;
}

async function fetchWithAuth(
  url: string,
  options: RequestInit & { apiKey?: string } = {}
): Promise<Response> {
  const { apiKey, ...fetchOptions } = options;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(fetchOptions.headers as Record<string, string>),
  };
  if (apiKey) {
    headers["X-Api-Key"] = apiKey;
  }
  return fetch(url, { ...fetchOptions, headers });
}

export class BrewPiClient {
  private config: Required<BrewPiConfig>;
  private ws: WebSocket | null = null;
  private wsHandlers = new Set<(reading: BrewPiReading) => void>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connecting = false;

  constructor(config: BrewPiConfig) {
    this.config = {
      host: config.host,
      port: config.port ?? 80,
      apiKey: config.apiKey ?? "",
      deviceIdMapping: config.deviceIdMapping ?? {},
      useTls: config.useTls ?? false,
    };
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.apiKey) {
      headers["X-Api-Key"] = this.config.apiKey;
    }
    return headers;
  }

  async getDevices(): Promise<BrewPiDevice[]> {
    const url = buildUrl(this.config, "/api/devices");
    const response = await fetchWithAuth(url, {
      method: "GET",
      headers: this.getHeaders(),
      apiKey: this.config.apiKey,
    });
    if (!response.ok) {
      throw new Error(`Failed to get devices: ${response.statusText}`);
    }
    return response.json() as Promise<BrewPiDevice[]>;
  }

  async getStatus(deviceId: string): Promise<BrewPiDevice> {
    const mappedId = this.config.deviceIdMapping[deviceId] ?? deviceId;
    const url = buildUrl(this.config, `/api/devices/${mappedId}/status`);
    const response = await fetchWithAuth(url, {
      method: "GET",
      headers: this.getHeaders(),
      apiKey: this.config.apiKey,
    });
    if (!response.ok) {
      throw new Error(`Failed to get device status: ${response.statusText}`);
    }
    return response.json() as Promise<BrewPiDevice>;
  }

  async setTargetTemp(deviceId: string, temp: number): Promise<void> {
    const mappedId = this.config.deviceIdMapping[deviceId] ?? deviceId;
    const url = buildUrl(this.config, `/api/devices/${mappedId}/target`);
    const response = await fetchWithAuth(url, {
      method: "POST",
      headers: this.getHeaders(),
      body: JSON.stringify({ target: temp }),
      apiKey: this.config.apiKey,
    });
    if (!response.ok) {
      throw new Error(`Failed to set target temp: ${response.statusText}`);
    }
  }

  async setMode(deviceId: string, mode: BrewPiMode): Promise<void> {
    const mappedId = this.config.deviceIdMapping[deviceId] ?? deviceId;
    const url = buildUrl(this.config, `/api/devices/${mappedId}/mode`);
    const response = await fetchWithAuth(url, {
      method: "POST",
      headers: this.getHeaders(),
      body: JSON.stringify({ mode }),
      apiKey: this.config.apiKey,
    });
    if (!response.ok) {
      throw new Error(`Failed to set mode: ${response.statusText}`);
    }
  }

  async getReading(deviceId: string): Promise<BrewPiReading> {
    const mappedId = this.config.deviceIdMapping[deviceId] ?? deviceId;
    const url = buildUrl(this.config, `/api/devices/${mappedId}/reading`);
    const response = await fetchWithAuth(url, {
      method: "GET",
      headers: this.getHeaders(),
      apiKey: this.config.apiKey,
    });
    if (!response.ok) {
      throw new Error(`Failed to get reading: ${response.statusText}`);
    }
    return response.json() as Promise<BrewPiReading>;
  }

  connectWebSocket(onMessage: (reading: BrewPiReading) => void): () => void {
    this.wsHandlers.add(onMessage);
    this.connectWs();
    return () => {
      this.wsHandlers.delete(onMessage);
      if (this.wsHandlers.size === 0) {
        this.disconnectWs();
      }
    };
  }

  private connectWs(): void {
    if (this.connecting || this.ws?.readyState === WebSocket.OPEN) return;
    this.connecting = true;

    const protocol = this.config.useTls ? "wss" : "ws";
    const port = this.config.port ? `:${this.config.port}` : "";
    const wsUrl = `${protocol}://${this.config.host}${port}/ws`;

    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onopen = () => {
        this.connecting = false;
        console.log("[BrewPi] WebSocket connected");
      };
      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string);
          if (data.type === "reading") {
            this.wsHandlers.forEach((h) => h(data.payload));
          }
        } catch {
          // Ignore parse errors
        }
      };
      this.ws.onclose = () => {
        this.connecting = false;
        console.log("[BrewPi] WebSocket disconnected, reconnecting...");
        this.scheduleReconnect();
      };
      this.ws.onerror = () => {
        this.connecting = false;
      };
    } catch (err) {
      this.connecting = false;
      console.error("[BrewPi] WebSocket connection failed:", err);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectWs();
    }, 5000);
  }

  private disconnectWs(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  disconnect(): void {
    this.disconnectWs();
    this.wsHandlers.clear();
  }
}

export class BrewBloxClient {
  private config: Required<BrewBloxConfig>;
  private ws: WebSocket | null = null;
  private wsHandlers = new Set<(block: BrewBloxBlock) => void>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connecting = false;

  constructor(config: BrewBloxConfig) {
    this.config = {
      sparkIp: config.sparkIp,
      apiPort: config.apiPort ?? 80,
      useTls: config.useTls ?? false,
      deviceIds: config.deviceIds ?? {},
    };
  }

  async getSparkStatus(): Promise<BrewBloxSparkStatus> {
    const url = buildBrewBloxUrl(this.config, "/api/status");
    const response = await fetch(url, { method: "GET" });
    if (!response.ok) {
      throw new Error(`Failed to get Spark status: ${response.statusText}`);
    }
    return response.json() as Promise<BrewBloxSparkStatus>;
  }

  async getBlocks(): Promise<BrewBloxBlock[]> {
    const url = buildBrewBloxUrl(this.config, "/api/blocks");
    const response = await fetch(url, { method: "GET" });
    if (!response.ok) {
      throw new Error(`Failed to get blocks: ${response.statusText}`);
    }
    return response.json() as Promise<BrewBloxBlock[]>;
  }

  async getBlockState(blockId: string): Promise<BrewBloxBlock> {
    const url = buildBrewBloxUrl(this.config, `/api/blocks/${blockId}`);
    const response = await fetch(url, { method: "GET" });
    if (!response.ok) {
      throw new Error(`Failed to get block state: ${response.statusText}`);
    }
    return response.json() as Promise<BrewBloxBlock>;
  }

  async setBlockTarget(blockId: string, target: number): Promise<void> {
    const url = buildBrewBloxUrl(this.config, `/api/blocks/${blockId}/target`);
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target }),
    });
    if (!response.ok) {
      throw new Error(`Failed to set block target: ${response.statusText}`);
    }
  }

  async setBlockMode(blockId: string, mode: string): Promise<void> {
    const url = buildBrewBloxUrl(this.config, `/api/blocks/${blockId}/mode`);
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    if (!response.ok) {
      throw new Error(`Failed to set block mode: ${response.statusText}`);
    }
  }

  async setBlockPid(blockId: string, kp: number, ki: number, kd: number): Promise<void> {
    const url = buildBrewBloxUrl(this.config, `/api/blocks/${blockId}/pid`);
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kp, ki, kd }),
    });
    if (!response.ok) {
      throw new Error(`Failed to set PID: ${response.statusText}`);
    }
  }

  connectWebSocket(onMessage: (block: BrewBloxBlock) => void): () => void {
    this.wsHandlers.add(onMessage);
    this.connectWs();
    return () => {
      this.wsHandlers.delete(onMessage);
      if (this.wsHandlers.size === 0) {
        this.disconnectWs();
      }
    };
  }

  private connectWs(): void {
    if (this.connecting || this.ws?.readyState === WebSocket.OPEN) return;
    this.connecting = true;

    const protocol = this.config.useTls ? "wss" : "ws";
    const port = this.config.apiPort ? `:${this.config.apiPort}` : "";
    const wsUrl = `${protocol}://${this.config.sparkIp}${port}/ws`;

    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onopen = () => {
        this.connecting = false;
        console.log("[BrewBlox] WebSocket connected");
      };
      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string);
          if (data.type === "block" || data.type === "state") {
            this.wsHandlers.forEach((h) => h(data.payload));
          }
        } catch {
          // Ignore parse errors
        }
      };
      this.ws.onclose = () => {
        this.connecting = false;
        console.log("[BrewBlox] WebSocket disconnected, reconnecting...");
        this.scheduleReconnect();
      };
      this.ws.onerror = () => {
        this.connecting = false;
      };
    } catch (err) {
      this.connecting = false;
      console.error("[BrewBlox] WebSocket connection failed:", err);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectWs();
    }, 5000);
  }

  private disconnectWs(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  disconnect(): void {
    this.disconnectWs();
    this.wsHandlers.clear();
  }
}

export function mapBrewPiReadingToIncoming(
  reading: BrewPiReading,
  deviceId: string,
  source: ReadingSource = "automatic"
): IncomingDeviceReading {
  return {
    deviceId,
    deviceKind: "brewpi" as DeviceKind,
    identifier: deviceId,
    timestamp: reading.timestamp,
    gravity: reading.gravity,
    temperatureC: reading.beerTemp,
    batteryV: reading.batteryV,
    rssi: reading.rssi,
    source,
    note: reading.chamberTemp !== undefined
      ? `Chamber: ${reading.chamberTemp.toFixed(2)}°C`
      : undefined,
  };
}

export function mapBrewBloxBlockToIncoming(
  block: BrewBloxBlock,
  deviceId: string,
  source: ReadingSource = "automatic"
): IncomingDeviceReading {
  const state = block.state;
  return {
    deviceId,
    deviceKind: "brewblox" as DeviceKind,
    identifier: deviceId,
    timestamp: new Date().toISOString(),
    gravity: state.value !== undefined && block.type === "gravity" ? state.value : undefined,
    temperatureC:
      state.value !== undefined && block.type !== "gravity" ? state.value : undefined,
    note:
      state.target !== undefined
        ? `Target: ${state.target.toFixed(2)}°C`
        : undefined,
    source,
  };
}

export function createBrewPiAdapter(config: BrewPiConfig) {
  return new BrewPiClient(config);
}

export function createBrewBloxAdapter(config: BrewBloxConfig) {
  return new BrewBloxClient(config);
}
