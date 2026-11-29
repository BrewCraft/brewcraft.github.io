import express, { Request, Response, NextFunction } from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer, Server as HttpServer } from "http";
import { getConfig } from "./config.js";
import { raptClient } from "./rapt-client.js";
import { parseTelemetry } from "./parser.js";
import type { RaptDevice } from "./rapt-client.js";
import type { RaptPillPayload } from "./parser.js";

interface IncomingDeviceReading {
  type: "reading";
  payload: RaptPillPayload;
}

interface DeviceWithTelemetry extends RaptDevice {
  lastTelemetry?: RaptPillPayload;
}

const config = getConfig();
const app = express();
const httpServer: HttpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: "/stream" });

const clients = new Set<WebSocket>();
let lastPollTime = 0;
let nextPollIn = config.RAPT_POLL_INTERVAL;
let deviceCache: DeviceWithTelemetry[] = [];
const readingHistory: IncomingDeviceReading[] = [];

app.use(express.json());

app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && (origin.startsWith("http://localhost:") || origin.startsWith("file://"))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.get("/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    bridge: "rapt",
    tokenValid: raptClient.isTokenValid(),
    nextPollIn,
  });
});

app.get("/devices", (_req: Request, res: Response) => {
  const filter = config.RAPT_DEVICE_FILTER ? new RegExp(config.RAPT_DEVICE_FILTER) : null;
  const devices = filter
    ? deviceCache.filter(d => filter.test(d.id) || filter.test(d.name))
    : deviceCache;
  res.json(devices);
});

app.get("/readings", (req: Request, res: Response) => {
  const since = req.query.since ? parseInt(req.query.since as string, 10) : 0;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
  
  let readings = readingHistory;
  if (since) {
    readings = readings.filter(r => r.payload.timestamp >= since);
  }
  readings = readings.slice(-limit);
  res.json(readings);
});

app.post("/sync", async (_req: Request, res: Response) => {
  try {
    await pollDevices();
    res.json({ status: "synced", timestamp: Date.now() });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Sync failed" });
  }
});

wss.on("connection", (ws: WebSocket) => {
  clients.add(ws);
  ws.on("close", () => clients.delete(ws));
  ws.on("error", () => clients.delete(ws));
});

function broadcast(reading: IncomingDeviceReading) {
  const data = JSON.stringify(reading);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

const dedupeCache = new Map<string, number>();

function shouldDedupe(deviceId: string, timestamp: number): boolean {
  const window = config.RAPT_DEDUP_WINDOW;
  const lastTime = dedupeCache.get(deviceId);
  if (lastTime && timestamp - lastTime < window) {
    return true;
  }
  dedupeCache.set(deviceId, timestamp);
  return false;
}

async function pollDevices(): Promise<void> {
  lastPollTime = Date.now();
  nextPollIn = config.RAPT_POLL_INTERVAL;
  
  try {
    const devices = await raptClient.getDevices();
    const filter = config.RAPT_DEVICE_FILTER ? new RegExp(config.RAPT_DEVICE_FILTER) : null;
    const filteredDevices = filter
      ? devices.filter(d => filter.test(d.id) || filter.test(d.name))
      : devices;

    const updatedDevices: DeviceWithTelemetry[] = [];
    
    for (const device of filteredDevices) {
      try {
        const telemetry = await raptClient.getTelemetry(device.id);
        const parsed = parseTelemetry(telemetry);
        
        if (!shouldDedupe(device.id, parsed.timestamp)) {
          const reading: IncomingDeviceReading = { type: "reading", payload: parsed };
          readingHistory.push(reading);
          if (readingHistory.length > 1000) readingHistory.shift();
          broadcast(reading);
        }
        
        updatedDevices.push({ ...device, lastTelemetry: parsed });
      } catch (error) {
        console.error(`Failed to get telemetry for ${device.id}:`, error);
        updatedDevices.push({ ...device, lastTelemetry: undefined });
      }
    }
    
    deviceCache = updatedDevices;
  } catch (error) {
    console.error("Polling error:", error);
  }
  
  nextPollIn = config.RAPT_POLL_INTERVAL;
}

let pollInterval: ReturnType<typeof setInterval> | null = null;

export function startPolling(): void {
  pollDevices();
  pollInterval = setInterval(pollDevices, config.RAPT_POLL_INTERVAL);
}

export function stopPolling(): void {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}

export function getHttpServer(): HttpServer {
  return httpServer;
}

export function getApp() {
  return app;
}
