import express, { Request, Response, NextFunction } from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer, Server as HttpServer } from "http";
import { getConfig } from "./config.js";
import { raptClient } from "./rapt-client.js";
import { parseTelemetry } from "./parser.js";
import type { RaptDevice } from "./rapt-client.js";
import type { RaptPillPayload } from "./parser.js";
import { raptMqttClient } from "./mqtt-client.js";
import { 
  BrewPiClient, 
  BrewBloxClient, 
  BrewPiConfig, 
  BrewBloxConfig,
  BrewPiControlRequest,
  BrewBloxControlRequest,
  mapBrewPiReadingToIncoming,
  mapBrewBloxBlockToIncoming,
  BrewBloxBlock,
  type IncomingDeviceReading as SharedIncomingDeviceReading,
  type DeviceKind,
  type ReadingSource
} from "@brewcraft/bridge-shared";
import { createOTAManager, registerOTAEndpoints, HttpOTAProvider } from "@brewcraft/bridge-shared";

interface IncomingDeviceReading {
  type: "reading";
  payload: RaptPillPayload;
}

interface DeviceWithTelemetry extends RaptDevice {
  lastTelemetry?: RaptPillPayload;
  firmwareVersion?: string;
}

interface FirmwareInfo {
  deviceId: string;
  deviceName: string;
  currentVersion: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
  lastChecked: number;
}

const config = getConfig();
const app = express();
const httpServer: HttpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: "/stream" });


// OTA Setup
const otaConfig = {
  timeoutMs: 120000, // 2 min for cloud check
  chunkSize: 4096,
  maxRetries: 3,
  validateSignature: false,
};
const otaManager = createOTAManager(otaConfig);

// Auth middleware (must be defined before OTA endpoints use it)
const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
  // For RAPT bridge, we don't have built-in auth - allow all for now
  next();
};

// Register OTA endpoints
registerOTAEndpoints(app, authMiddleware, otaManager);


const clients = new Set<WebSocket>();
let lastPollTime = 0;
let nextPollIn = config.RAPT_POLL_INTERVAL;
let deviceCache: DeviceWithTelemetry[] = [];
const readingHistory: IncomingDeviceReading[] = [];
const firmwareCache = new Map<string, FirmwareInfo>();
const startTime = Date.now();

// BrewPi/BrewBlox clients
let brewpiClient: BrewPiClient | null = null;
let brewbloxClient: BrewBloxClient | null = null;
const brewpiDevices = new Map<string, { id: string; label: string; config: BrewPiConfig; deviceId: string }>();
const brewbloxDevices = new Map<string, { id: string; label: string; config: BrewBloxConfig; blockId: string }>();
let brewpiPollInterval: ReturnType<typeof setInterval> | null = null;
let brewbloxPollInterval: ReturnType<typeof setInterval> | null = null;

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

app.get("/firmware/list", (_req: Request, res: Response) => {
  const firmwareList = deviceCache.map(device => ({
    deviceId: device.id,
    deviceName: device.name,
    deviceType: device.type,
    currentVersion: device.firmwareVersion || device.firmware_version || null,
    lastUpdated: device.updated_at,
  }));
  res.json(firmwareList);
});

app.get("/firmware/check/:deviceId", async (req: Request, res: Response) => {
  const { deviceId } = req.params;
  
  const device = deviceCache.find(d => d.id === deviceId);
  if (!device) {
    return res.status(404).json({ error: "Device not found" });
  }

  const cached = firmwareCache.get(deviceId);
  const now = Date.now();
  
  if (cached && now - cached.lastChecked < 60 * 60 * 1000) {
    return res.json(cached);
  }

  const currentVersion = device.firmwareVersion || device.firmware_version || null;
  
  let latestVersion: string | null = null;
  let updateAvailable = false;
  
  try {
    const token = await raptClient.getToken();
    if (token) {
      const response = await fetch(`${config.RAPT_API_BASE}/api/devices/${deviceId}/firmware`, {
        headers: { "Authorization": `Bearer ${token}` },
      });
      
      if (response.ok) {
        const data = await response.json() as { latest_version?: string };
        latestVersion = data.latest_version || null;
        updateAvailable = latestVersion !== null && latestVersion !== currentVersion;
      }
    }
  } catch {
    // Ignore firmware check errors - device may not support firmware API
  }

  const firmwareInfo: FirmwareInfo = {
    deviceId,
    deviceName: device.name,
    currentVersion,
    latestVersion,
    updateAvailable,
    lastChecked: now,
  };
  
  firmwareCache.set(deviceId, firmwareInfo);
  res.json(firmwareInfo);
});

app.get("/firmware/manifest/:deviceId", async (req: Request, res: Response) => {
  const { deviceId } = req.params;
  
  const device = deviceCache.find(d => d.id === deviceId);
  if (!device) {
    return res.status(404).json({ error: "Device not found" });
  }

  res.json({
    deviceId,
    deviceName: device.name,
    note: "RAPT firmware is managed by the RAPT cloud. Use the RAPT mobile app or web portal to check for and apply firmware updates.",
    currentVersion: device.firmwareVersion || device.firmware_version || "unknown",
    raptAppUrl: "https://rapt.io",
  });
});

// BrewPi endpoints
app.post("/brewpi/configure", (req: Request, res: Response) => {
  try {
    const { host, port, apiKey, deviceIdMapping, useTls } = req.body as BrewPiConfig;
    if (!host) {
      return res.status(400).json({ error: "host is required" });
    }
    if (brewpiClient) {
      brewpiClient.disconnect();
    }
    brewpiClient = new BrewPiClient({ host, port, apiKey, deviceIdMapping, useTls });
    if (brewpiPollInterval) {
      clearInterval(brewpiPollInterval);
    }
    brewpiPollInterval = setInterval(() => pollBrewPi(), 30000);
    pollBrewPi();
    res.json({ ok: true, message: "BrewPi configured" });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to configure BrewPi" });
  }
});

app.post("/brewpi/disconnect", (req: Request, res: Response) => {
  if (brewpiClient) {
    brewpiClient.disconnect();
    brewpiClient = null;
  }
  if (brewpiPollInterval) {
    clearInterval(brewpiPollInterval);
    brewpiPollInterval = null;
  }
  res.json({ ok: true, message: "BrewPi disconnected" });
});

app.get("/brewpi/devices", async (req: Request, res: Response) => {
  if (!brewpiClient) {
    return res.status(400).json({ error: "BrewPi not configured" });
  }
  try {
    const devices = await brewpiClient.getDevices();
    res.json(devices);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get devices" });
  }
});

app.post("/brewpi/devices/register", (req: Request, res: Response) => {
  const { id, label, config: deviceConfig, deviceId } = req.body as { id: string; label: string; config: BrewPiConfig; deviceId: string };
  if (!id || !label || !deviceConfig || !deviceId) {
    return res.status(400).json({ error: "id, label, config, and deviceId are required" });
  }
  brewpiDevices.set(id, { id, label, config: deviceConfig, deviceId });
  res.json({ ok: true });
});

app.delete("/brewpi/devices/:id", (req: Request, res: Response) => {
  brewpiDevices.delete(req.params.id);
  res.json({ ok: true });
});

app.get("/brewpi/status/:deviceId", async (req: Request, res: Response) => {
  if (!brewpiClient) {
    return res.status(400).json({ error: "BrewPi not configured" });
  }
  try {
    const status = await brewpiClient.getStatus(req.params.deviceId);
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get status" });
  }
});

app.post("/brewpi/control", async (req: Request, res: Response) => {
  if (!brewpiClient) {
    return res.status(400).json({ error: "BrewPi not configured" });
  }
  const { deviceId, targetTemp, mode } = req.body as BrewPiControlRequest;
  if (!deviceId) {
    return res.status(400).json({ error: "deviceId is required" });
  }
  try {
    if (targetTemp !== undefined) {
      await brewpiClient.setTargetTemp(deviceId, targetTemp);
    }
    if (mode !== undefined) {
      await brewpiClient.setMode(deviceId, mode);
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Control failed" });
  }
});

app.post("/brewpi/data", async (req: Request, res: Response) => {
  if (!brewpiClient) {
    return res.status(400).json({ error: "BrewPi not configured" });
  }
  try {
    const reading = req.body as { deviceId: string; timestamp: string; beerTemp?: number; chamberTemp?: number; gravity?: number; batteryV?: number; rssi?: number };
    const incoming = mapBrewPiReadingToIncoming(reading, reading.deviceId);
    handleIncomingReading(incoming);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to process reading" });
  }
});

// BrewBlox endpoints
app.post("/brewblox/configure", (req: Request, res: Response) => {
  try {
    const { sparkIp, apiPort, useTls, deviceIds } = req.body as BrewBloxConfig;
    if (!sparkIp) {
      return res.status(400).json({ error: "sparkIp is required" });
    }
    if (brewbloxClient) {
      brewbloxClient.disconnect();
    }
    brewbloxClient = new BrewBloxClient({ sparkIp, apiPort, useTls, deviceIds });
    if (brewbloxPollInterval) {
      clearInterval(brewbloxPollInterval);
    }
    brewbloxPollInterval = setInterval(() => pollBrewBlox(), 30000);
    pollBrewBlox();
    res.json({ ok: true, message: "BrewBlox configured" });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to configure BrewBlox" });
  }
});

app.post("/brewblox/disconnect", (req: Request, res: Response) => {
  if (brewbloxClient) {
    brewbloxClient.disconnect();
    brewbloxClient = null;
  }
  if (brewbloxPollInterval) {
    clearInterval(brewbloxPollInterval);
    brewbloxPollInterval = null;
  }
  res.json({ ok: true, message: "BrewBlox disconnected" });
});

app.get("/brewblox/blocks", async (req: Request, res: Response) => {
  if (!brewbloxClient) {
    return res.status(400).json({ error: "BrewBlox not configured" });
  }
  try {
    const blocks = await brewbloxClient.getBlocks();
    res.json(blocks);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get blocks" });
  }
});

app.get("/brewblox/status", async (req: Request, res: Response) => {
  if (!brewbloxClient) {
    return res.status(400).json({ error: "BrewBlox not configured" });
  }
  try {
    const status = await brewbloxClient.getSparkStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get status" });
  }
});

app.post("/brewblox/devices/register", (req: Request, res: Response) => {
  const { id, label, config: deviceConfig, blockId } = req.body as { id: string; label: string; config: BrewBloxConfig; blockId: string };
  if (!id || !label || !deviceConfig || !blockId) {
    return res.status(400).json({ error: "id, label, config, and blockId are required" });
  }
  brewbloxDevices.set(id, { id, label, config: deviceConfig, blockId });
  res.json({ ok: true });
});

app.delete("/brewblox/devices/:id", (req: Request, res: Response) => {
  brewbloxDevices.delete(req.params.id);
  res.json({ ok: true });
});

app.get("/brewblox/block/:blockId", async (req: Request, res: Response) => {
  if (!brewbloxClient) {
    return res.status(400).json({ error: "BrewBlox not configured" });
  }
  try {
    const block = await brewbloxClient.getBlockState(req.params.blockId);
    res.json(block);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get block state" });
  }
});

app.post("/brewblox/control", async (req: Request, res: Response) => {
  if (!brewbloxClient) {
    return res.status(400).json({ error: "BrewBlox not configured" });
  }
  const { blockId, target, mode, kp, ki, kd } = req.body as BrewBloxControlRequest;
  if (!blockId) {
    return res.status(400).json({ error: "blockId is required" });
  }
  try {
    if (target !== undefined) {
      await brewbloxClient.setBlockTarget(blockId, target);
    }
    if (mode !== undefined) {
      await brewbloxClient.setBlockMode(blockId, mode);
    }
    if (kp !== undefined && ki !== undefined && kd !== undefined) {
      await brewbloxClient.setBlockPid(blockId, kp, ki, kd);
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Control failed" });
  }
});

app.post("/brewblox/data", async (req: Request, res: Response) => {
  if (!brewbloxClient) {
    return res.status(400).json({ error: "BrewBlox not configured" });
  }
  try {
    const block = req.body as BrewBloxBlock;
    const deviceConfig = Array.from(brewbloxDevices.values()).find(d => d.blockId === block.id);
    if (!deviceConfig) {
      return res.status(404).json({ error: "Block not registered" });
    }
    const incoming = mapBrewBloxBlockToIncoming(block, deviceConfig.id);
    handleIncomingReading(incoming);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to process reading" });
  }
});

// Combined endpoints
app.get("/brewpi", (req: Request, res: Response) => {
  res.json({
    configured: !!brewpiClient,
    devices: Array.from(brewpiDevices.values()),
  });
});

app.get("/brewblox", (req: Request, res: Response) => {
  res.json({
    configured: !!brewbloxClient,
    devices: Array.from(brewbloxDevices.values()),
  });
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
          raptMqttClient.publishRaptReading(reading);
        }
        
        updatedDevices.push({ 
          ...device, 
          lastTelemetry: parsed,
          firmwareVersion: device.firmware_version,
        });
      } catch (error) {
        console.error(`Failed to get telemetry for ${device.id}:`, error);
        updatedDevices.push({ 
          ...device, 
          lastTelemetry: undefined,
          firmwareVersion: device.firmware_version,
        });
      }
    }
    
    deviceCache = updatedDevices;
  } catch (error) {
    console.error("Polling error:", error);
  }
  
  nextPollIn = config.RAPT_POLL_INTERVAL;
}

async function pollBrewPi(): Promise<void> {
  if (!brewpiClient) return;
  for (const [id, deviceConfig] of brewpiDevices) {
    try {
      const reading = await brewpiClient.getReading(deviceConfig.deviceId);
      const incoming = mapBrewPiReadingToIncoming(reading, id);
      handleIncomingReading(incoming);
    } catch (err) {
      console.error(`[BrewPi] Failed to poll ${id}:`, err);
    }
  }
}

async function pollBrewBlox(): Promise<void> {
  if (!brewbloxClient) return;
  for (const [id, deviceConfig] of brewbloxDevices) {
    try {
      const block = await brewbloxClient.getBlockState(deviceConfig.blockId);
      const incoming = mapBrewBloxBlockToIncoming(block, id);
      handleIncomingReading(incoming);
    } catch (err) {
      console.error(`[BrewBlox] Failed to poll ${id}:`, err);
    }
  }
}

function toRaptPillPayload(reading: SharedIncomingDeviceReading): RaptPillPayload {
  return {
    device_id: reading.deviceId ?? reading.identifier,
    gravity: reading.gravity ?? 0,
    temperature: reading.temperatureC ?? 0,
    battery: reading.batteryV ?? 0,
    rssi: reading.rssi ?? 0,
    timestamp: new Date(reading.timestamp).getTime(),
    status: "connected",
  };
}

function handleIncomingReading(reading: SharedIncomingDeviceReading) {
  const now = Date.now();
  const raptPayload = toRaptPillPayload(reading);
  readingHistory.push({
    type: "reading",
    payload: raptPayload,
  });
  if (readingHistory.length > 1000) readingHistory.shift();
  broadcast({ type: "reading", payload: raptPayload });
  raptMqttClient.publishRaptReading({ type: "reading", payload: raptPayload });
}


// OTA Event listener for session completion
otaManager.on("sessionCompleted", async (sessionId: string, success: boolean) => {
  if (success) {
    const session = otaManager.getSession(sessionId);
    if (session?.target?.deviceId) {
      // Trigger RAPT cloud firmware check/update via RAPT API
      try {
        const token = await raptClient.getToken();
        if (token) {
          // Call RAPT API to notify of firmware completion
          await fetch(`${config.RAPT_API_BASE}/api/devices/${session.target.deviceId}/firmware/complete`, {
            method: "POST",
            headers: { 
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              version: session.manifest.version,
              provider: session.provider,
              completedAt: Date.now(),
            }),
          });
          console.log(`[OTA] Notified RAPT cloud of firmware completion for ${session.target.deviceId}`);
        }
      } catch (error) {
        console.error(`[OTA] Failed to notify RAPT cloud of firmware completion:`, error);
      }
    }
  }
});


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
  if (brewpiPollInterval) {
    clearInterval(brewpiPollInterval);
    brewpiPollInterval = null;
  }
  if (brewbloxPollInterval) {
    clearInterval(brewbloxPollInterval);
    brewbloxPollInterval = null;
  }
}

export function getHttpServer(): HttpServer {
  return httpServer;
}

export function getApp() {
  return app;
}
