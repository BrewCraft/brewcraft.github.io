import type { BridgeConfig, BridgeStatus, IncomingDeviceReading, FermentationDevice } from "./types.js";

const DEFAULT_CONFIG: Required<BridgeConfig> = {
  baseUrl: "",
  reconnectIntervalMs: 5000,
  heartbeatIntervalMs: 30000,
  requestTimeoutMs: 10000,
  maxRetries: 3,
};

function isFileProtocol(): boolean {
  return typeof window !== "undefined" && window.location.protocol === "file:";
}

function isLocalhost(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  } catch {
    return false;
  }
}

function getCorsHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  if (isFileProtocol()) {
    return { "Access-Control-Allow-Origin": "*" };
  }
  return {};
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit & { timeout?: number } = {},
): Promise<Response> {
  const { timeout = DEFAULT_CONFIG.requestTimeoutMs, ...fetchOptions } = options;
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...fetchOptions, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

async function fetchWithRetry(
  url: string,
  options: RequestInit & { timeout?: number; retries?: number } = {},
): Promise<Response> {
  const { retries = DEFAULT_CONFIG.maxRetries, ...fetchOptions } = options;
  let lastError: Error | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetchWithTimeout(url, fetchOptions);
      if (response.ok || response.status < 500) return response;
      lastError = new Error(`HTTP ${response.status}: ${response.statusText}`);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** attempt, 10000)));
    }
  }
  throw lastError ?? new Error("Request failed after retries");
}

export class BridgeHttpClient {
  private config: Required<BridgeConfig>;

  constructor(config: BridgeConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  private buildUrl(path: string): string {
    const base = this.config.baseUrl.replace(/\/$/, "");
    const p = path.startsWith("/") ? path : `/${path}`;
    return `${base}${p}`;
  }

  async get<T>(path: string): Promise<T> {
    const response = await fetchWithRetry(this.buildUrl(path), {
      method: "GET",
      headers: { "Content-Type": "application/json", ...getCorsHeaders() },
      timeout: this.config.requestTimeoutMs,
      retries: this.config.maxRetries,
    });
    return response.json() as Promise<T>;
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    const response = await fetchWithRetry(this.buildUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getCorsHeaders() },
      body: JSON.stringify(body),
      timeout: this.config.requestTimeoutMs,
      retries: this.config.maxRetries,
    });
    return response.json() as Promise<T>;
  }

  async put<T>(path: string, body: unknown): Promise<T> {
    const response = await fetchWithRetry(this.buildUrl(path), {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...getCorsHeaders() },
      body: JSON.stringify(body),
      timeout: this.config.requestTimeoutMs,
      retries: this.config.maxRetries,
    });
    return response.json() as Promise<T>;
  }

  async delete(path: string): Promise<void> {
    await fetchWithRetry(this.buildUrl(path), {
      method: "DELETE",
      headers: { ...getCorsHeaders() },
      timeout: this.config.requestTimeoutMs,
      retries: this.config.maxRetries,
    });
  }

  async getDevices(): Promise<FermentationDevice[]> {
    return this.get<FermentationDevice[]>("/api/devices");
  }

  async getReadings(since?: string): Promise<IncomingDeviceReading[]> {
    const params = since ? `?since=${encodeURIComponent(since)}` : "";
    return this.get<IncomingDeviceReading[]>(`/api/readings${params}`);
  }

  async ingestReading(reading: IncomingDeviceReading): Promise<void> {
    await this.post<void>("/api/readings", reading);
  }

  async ingestPayload(kind: string, payload: unknown): Promise<void> {
    await this.post<void>("/api/ingest", { kind, payload });
  }
}

type WebSocketMessageHandler = (data: unknown) => void;

export class BridgeWebSocketClient {
  private ws: WebSocket | null = null;
  private config: Required<BridgeConfig>;
  private handlers = new Set<WebSocketMessageHandler>();
  private statusHandlers = new Set<(status: BridgeStatus) => void>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  private currentStatus: BridgeStatus = "disconnected";
  private url: string;
  private connecting = false;

  constructor(config: BridgeConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.url = this.config.baseUrl.replace(/^http/, "ws").replace(/\/$/, "") + "/ws";
  }

  private setStatus(status: BridgeStatus): void {
    if (this.currentStatus !== status) {
      this.currentStatus = status;
      this.statusHandlers.forEach((h) => h(status));
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, this.config.reconnectIntervalMs);
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: "ping" }));
      }
    }, this.config.heartbeatIntervalMs);
  }

  private handleMessage(event: MessageEvent): void {
    try {
      const data = JSON.parse(event.data as string);
      this.handlers.forEach((h) => h(data));
    } catch {
      // Ignore parse errors
    }
  }

  private handleOpen(): void {
    this.setStatus("connected");
    this.startHeartbeat();
  }

  private handleClose(): void {
    this.clearTimers();
    this.setStatus("disconnected");
    if (!this.connecting) {
      this.scheduleReconnect();
    }
  }

  private handleError(): void {
    this.setStatus("error");
  }

  connect(): Promise<void> {
    if (this.connecting || this.ws?.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    this.connecting = true;
    this.setStatus("connecting");

    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(this.url);
        this.ws.onopen = () => {
          this.connecting = false;
          this.handleOpen();
          resolve();
        };
        this.ws.onclose = () => {
          this.connecting = false;
          this.handleClose();
        };
        this.ws.onerror = () => {
          this.connecting = false;
          this.handleError();
          reject(new Error("WebSocket connection failed"));
        };
        this.ws.onmessage = (event) => this.handleMessage(event);
      } catch (err) {
        this.connecting = false;
        this.setStatus("error");
        reject(err);
      }
    });
  }

  disconnect(): void {
    this.clearTimers();
    this.connecting = false;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.setStatus("disconnected");
  }

  send(data: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  onMessage(handler: WebSocketMessageHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onStatusChange(handler: (status: BridgeStatus) => void): () => void {
    this.statusHandlers.add(handler);
    handler(this.currentStatus);
    return () => this.statusHandlers.delete(handler);
  }

  getStatus(): BridgeStatus {
    return this.currentStatus;
  }

  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }
}
