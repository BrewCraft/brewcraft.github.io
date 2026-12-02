import express, { Request, Response, NextFunction } from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";
import dgram from "dgram";
import { parseISpindelPayload, toIncomingDeviceReading, ParsedISpindelPayload } from "./parser.js";
import { getConfig } from "./config.js";
import { IncomingDeviceReading, BridgeDevice, BridgeReading, BridgeHealth, BrewBloxBlock, OTASession, OTAProgress } from "@brewcraft/bridge-shared";
import { registerFirmwareEndpoints, updateDeviceVersion, getStorage } from "./firmware.js";
import { getLatestFirmwareVersion, getDeviceVersion } from "./firmware.js";
import { ispindelMqttClient } from "./mqtt-client.js";
import { 
  BrewPiClient, 
  BrewBloxClient, 
  BrewPiConfig, 
  BrewBloxConfig,
  BrewPiControlRequest,
  BrewBloxControlRequest,
  mapBrewPiReadingToIncoming,
  mapBrewBloxBlockToIncoming
} from "@brewcraft/bridge-shared";
import { createOTAManager, registerOTAEndpoints, OTAManager } from "@brewcraft/bridge-shared";

interface DeviceState {
  lastReading: ParsedISpindelPayload;
  lastSeen: number;
  readingCount: number;
}

export function createHttpServer() {
  const config = getConfig();
  const app = express();
  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: "/stream" });

  const devices = new Map<string, DeviceState>();
  const readings: BridgeReading[] = [];
  const MAX_READINGS = 1000;
  let totalReadings = 0;
  const startTime = Date.now();

  // BrewPi/BrewBlox clients
  let brewpiClient: BrewPiClient | null = null;
  let brewbloxClient: BrewBloxClient | null = null;
  const brewpiDevices = new Map<string, { id: string; label: string; config: BrewPiConfig; deviceId: string }>();
  const brewbloxDevices = new Map<string, { id: string; label: string; config: BrewBloxConfig; blockId: string }>();
  let brewpiPollInterval: ReturnType<typeof setInterval> | null = null;
  let brewbloxPollInterval: ReturnType<typeof setInterval> | null = null;

  // OTA Setup
  const otaManager = createOTAManager({
    timeoutMs: 300000, // 5 min
    chunkSize: 4096,
    maxRetries: 3,
    validateSignature: false,
  });

  // Register OTA endpoints
  registerOTAEndpoints(app, authMiddleware, otaManager);

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [name, state] of devices.entries()) {
      if (now - state.lastSeen > config.ISPINDEL_MAX_AGE) {
        devices.delete(name);
      }
    }
    while (readings.length > MAX_READINGS) {
      readings.shift();
    }
  }, 60000);

  function broadcast(reading: IncomingDeviceReading) {
    const message = JSON.stringify({ type: "reading", data: reading });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  function broadcastHealth() {
    const health: BridgeHealth = {
      status: "connected",
      uptimeMs: Date.now() - startTime,
      connectedDevices: devices.size,
      totalReadings,
      lastReadingAt: readings[readings.length - 1]?.timestamp,
    };
    const message = JSON.stringify({ type: "health", data: health });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
    ispindelMqttClient.publishISpindelHealth(health);
  }

  setInterval(broadcastHealth, 30000);

  wss.on("connection", (ws) => {
    ws.send(JSON.stringify({ type: "health", data: {
      status: "connected",
      uptimeMs: Date.now() - startTime,
      connectedDevices: devices.size,
      totalReadings,
      lastReadingAt: readings[readings.length - 1]?.timestamp,
    }}));
    ws.send(JSON.stringify({ type: "devices", data: getDevices() }));
  });

  app.use(express.json());

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && (origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:") || origin === "file://" || origin.startsWith("file://"))) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Credentials", "true");
    }
    res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Auth-Token");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    next();
  });

  function authMiddleware(req: Request, res: Response, next: NextFunction) {
    const token = config.ISPINDEL_AUTH_TOKEN;
    if (token) {
      const authHeader = req.headers["x-auth-token"] || req.headers["authorization"]?.replace("Bearer ", "");
      if (authHeader !== token) {
        return res.status(401).json({ error: "Invalid auth token" });
      }
    }
    next();
  }

  app.post("/data", authMiddleware, (req: Request, res: Response) => {
    try {
      const parsed = parseISpindelPayload(req.body, config.ISPINDEL_ALLOWED_NAMES);
      // Capture client IP for OTA updates
      const clientIp = req.ip || req.socket.remoteAddress;
      if (clientIp) {
        parsed.ip = clientIp.replace(/^::ffff:/, "");
      }
      handleReading(parsed);
      res.json({ success: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid payload" });
    }
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "connected",
      uptimeMs: Date.now() - startTime,
      connectedDevices: devices.size,
      totalReadings,
      lastReadingAt: readings[readings.length - 1]?.timestamp,
    });
  });

  app.get("/devices", (_req: Request, res: Response) => {
    res.json(getDevices());
  });

  app.get("/readings", (req: Request, res: Response) => {
    const since = req.query.since ? parseInt(req.query.since as string, 10) : Date.now() - 3600000;
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
    const filtered = readings
      .filter(r => new Date(r.timestamp).getTime() >= since)
      .slice(-limit);
    res.json(filtered);
  });

  // BrewPi endpoints
  app.post("/brewpi/configure", authMiddleware, (req: Request, res: Response) => {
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

  app.post("/brewpi/disconnect", authMiddleware, (req: Request, res: Response) => {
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

  app.get("/brewpi/devices", authMiddleware, async (req: Request, res: Response) => {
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

  app.post("/brewpi/devices/register", authMiddleware, (req: Request, res: Response) => {
    const { id, label, config: deviceConfig, deviceId } = req.body as { id: string; label: string; config: BrewPiConfig; deviceId: string };
    if (!id || !label || !deviceConfig || !deviceId) {
      return res.status(400).json({ error: "id, label, config, and deviceId are required" });
    }
    brewpiDevices.set(id, { id, label, config: deviceConfig, deviceId });
    res.json({ ok: true });
  });

  app.delete("/brewpi/devices/:id", authMiddleware, (req: Request, res: Response) => {
    brewpiDevices.delete(req.params.id);
    res.json({ ok: true });
  });

  app.get("/brewpi/status/:deviceId", authMiddleware, async (req: Request, res: Response) => {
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

  app.post("/brewpi/control", authMiddleware, async (req: Request, res: Response) => {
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

  app.post("/brewpi/data", authMiddleware, async (req: Request, res: Response) => {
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
  app.post("/brewblox/configure", authMiddleware, (req: Request, res: Response) => {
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

  app.post("/brewblox/disconnect", authMiddleware, (req: Request, res: Response) => {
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

  app.get("/brewblox/blocks", authMiddleware, async (req: Request, res: Response) => {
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

  app.get("/brewblox/status", authMiddleware, async (req: Request, res: Response) => {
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

  app.post("/brewblox/devices/register", authMiddleware, (req: Request, res: Response) => {
    const { id, label, config: deviceConfig, blockId } = req.body as { id: string; label: string; config: BrewBloxConfig; blockId: string };
    if (!id || !label || !deviceConfig || !blockId) {
      return res.status(400).json({ error: "id, label, config, and blockId are required" });
    }
    brewbloxDevices.set(id, { id, label, config: deviceConfig, blockId });
    res.json({ ok: true });
  });

  app.delete("/brewblox/devices/:id", authMiddleware, (req: Request, res: Response) => {
    brewbloxDevices.delete(req.params.id);
    res.json({ ok: true });
  });

  app.get("/brewblox/block/:blockId", authMiddleware, async (req: Request, res: Response) => {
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

  app.post("/brewblox/control", authMiddleware, async (req: Request, res: Response) => {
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

  app.post("/brewblox/data", authMiddleware, async (req: Request, res: Response) => {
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
  app.get("/brewpi", authMiddleware, (req: Request, res: Response) => {
    res.json({
      configured: !!brewpiClient,
      devices: Array.from(brewpiDevices.values()),
    });
  });

  app.get("/brewblox", authMiddleware, (req: Request, res: Response) => {
    res.json({
      configured: !!brewbloxClient,
      devices: Array.from(brewbloxDevices.values()),
    });
  });

  registerFirmwareEndpoints(app, authMiddleware);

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

  function getDevices(): BridgeDevice[] {
    const storage = getStorage();
    const latestVersion = getLatestFirmwareVersion();
    
    function compareVersions(current: string, latest: string): number {
      const currentParts = current.split(".").map(Number);
      const latestParts = latest.split(".").map(Number);
      for (let i = 0; i < Math.max(currentParts.length, latestParts.length); i++) {
        const c = currentParts[i] ?? 0;
        const l = latestParts[i] ?? 0;
        if (c !== l) return l - c;
      }
      return 0;
    }

    const result: BridgeDevice[] = [];
    for (const [name, state] of devices.entries()) {
      const deviceFirmware = storage.get(name);
      const currentVersion = deviceFirmware?.version ?? getDeviceVersion(name) ?? "unknown";
      const updateAvailable = latestVersion && compareVersions(currentVersion, latestVersion) > 0;
      result.push({
        id: state.lastReading.deviceId ?? name,
        kind: "ispindel",
        identifier: name,
        label: name,
        connected: Date.now() - state.lastSeen < config.ISPINDEL_MAX_AGE,
        lastSeen: new Date(state.lastSeen).toISOString(),
        metadata: {
          angle: state.lastReading.angle,
          batteryV: state.lastReading.batteryV,
          rssi: state.lastReading.rssi,
          firmwareVersion: currentVersion,
          firmwareLatestVersion: latestVersion ?? undefined,
          firmwareUpdateAvailable: updateAvailable,
          firmwareUpdateUrl: updateAvailable ? `/firmware/download/${latestVersion}` : undefined,
        },
      });
    }
    // Add BrewPi devices
    for (const [id, deviceConfig] of brewpiDevices) {
      result.push({
        id: id,
        kind: "brewpi",
        identifier: id,
        label: deviceConfig.label,
        connected: true,
        metadata: {
          brewpiDeviceId: deviceConfig.deviceId,
          host: deviceConfig.config.host,
        },
      });
    }
    // Add BrewBlox devices
    for (const [id, deviceConfig] of brewbloxDevices) {
      result.push({
        id: id,
        kind: "brewblox",
        identifier: id,
        label: deviceConfig.label,
        connected: true,
        metadata: {
          blockId: deviceConfig.blockId,
          sparkIp: deviceConfig.config.sparkIp,
        },
      });
    }
    return result;
  }

  function handleIncomingReading(reading: IncomingDeviceReading) {
    const now = Date.now();
    readings.push({
      id: `${reading.identifier}-${now}`,
      deviceId: reading.deviceId ?? reading.identifier,
      deviceKind: reading.deviceKind,
      timestamp: reading.timestamp,
      gravity: reading.gravity,
      temperatureC: reading.temperatureC,
      angle: reading.angle,
      batteryV: reading.batteryV,
      rssi: reading.rssi,
      rawPayload: reading,
    });
    totalReadings++;
    broadcast(reading);
    ispindelMqttClient.publishISpindelReading(reading);
  }

  function handleReading(parsed: ParsedISpindelPayload) {
    const now = Date.now();
    const existing = devices.get(parsed.deviceName);
    
    if (existing && now - existing.lastSeen < config.ISPINDEL_DEDUP_WINDOW) {
      return;
    }

    const reading = toIncomingDeviceReading(parsed);
    updateDeviceVersion(reading);
    devices.set(parsed.deviceName, { lastReading: parsed, lastSeen: now, readingCount: (existing?.readingCount ?? 0) + 1 });
    readings.push({
      id: `${parsed.deviceName}-${now}`,
      deviceId: parsed.deviceId ?? parsed.deviceName,
      deviceKind: "ispindel",
      timestamp: parsed.timestamp,
      gravity: parsed.gravity,
      temperatureC: parsed.temperatureC,
      angle: parsed.angle,
      batteryV: parsed.batteryV,
      rssi: parsed.rssi,
      rawPayload: parsed,
    });
    totalReadings++;
    broadcast(reading);
    ispindelMqttClient.publishISpindelReading(reading);
  }

  // OTA Integration for iSpindel devices
  // Listen to OTAManager events to trigger actual firmware update on the device
  otaManager.on("sessionCompleted", async (sessionId: string, success: boolean) => {
    if (!success) {
      console.log(`[OTA] Session ${sessionId} failed, skipping device trigger`);
      return;
    }

    const session = otaManager.getSession(sessionId);
    if (!session) {
      console.error(`[OTA] Session ${sessionId} not found`);
      return;
    }

    const { target, manifest } = session;
    if (target.deviceKind !== "ispindel") {
      return; // Only handle iSpindel devices
    }

    await triggerISpindelOTA(target.identifier, manifest.downloadUrl, manifest.version);
  });

  otaManager.on("sessionError", (sessionId: string, error: Error) => {
    console.error(`[OTA] Session ${sessionId} error:`, error.message);
  });

  async function triggerISpindelOTA(deviceIdentifier: string, firmwareUrl: string, version: string): Promise<void> {
    try {
      const device = devices.get(deviceIdentifier);
      if (!device) {
        console.error(`[OTA] Device ${deviceIdentifier} not found`);
        return;
      }

      const deviceIp = device.lastReading.ip;
      if (!deviceIp) {
        console.error(`[OTA] Device ${deviceIdentifier} IP not available`);
        return;
      }

      console.log(`[OTA] Triggering firmware update v${version} on ${deviceIdentifier} (${deviceIp})`);

      // Trigger OTA update via HTTP POST to iSpindel's OTA endpoint
      const response = await fetch(`http://${deviceIp}/ota/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: firmwareUrl }),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        console.error(`[OTA] Failed to trigger update on ${deviceIdentifier}: ${response.status} ${response.statusText} - ${errorText}`);
      } else {
        const result = await response.json().catch(() => ({}));
        console.log(`[OTA] Update triggered on ${deviceIdentifier} (${deviceIp}):`, result);
      }
    } catch (err) {
      console.error(`[OTA] Error triggering update on ${deviceIdentifier}:`, err);
    }
  }

  let udpServer: dgram.Socket | null = null;
  if (config.ISPINDEL_UDP_PORT) {
    udpServer = dgram.createSocket("udp4");
    udpServer.on("message", (msg) => {
      try {
        const raw = JSON.parse(msg.toString());
        const parsed = parseISpindelPayload(raw, config.ISPINDEL_ALLOWED_NAMES);
        // Capture remote IP from UDP packet
        // Note: UDP doesn't have req.ip, but we could get it from the socket
        handleReading(parsed);
      } catch (err) {
        console.error("UDP parse error:", err);
      }
    });
    udpServer.on("error", (err) => {
      console.error("UDP server error:", err);
    });
    udpServer.bind(config.ISPINDEL_UDP_PORT, () => {
      console.log(`UDP server listening on port ${config.ISPINDEL_UDP_PORT}`);
    });
  }

  return {
    app,
    server,
    wss,
    start: async (port: number = config.ISPINDEL_HTTP_PORT) => {
      await ispindelMqttClient.connect();
      return new Promise<void>((resolve) => {
        server.listen(port, () => {
          console.log(`HTTP server listening on port ${port}`);
          resolve();
        });
      });
    },
    stop: async () => {
      clearInterval(cleanupInterval);
      if (udpServer) udpServer.close();
      if (brewpiClient) brewpiClient.disconnect();
      if (brewbloxClient) brewbloxClient.disconnect();
      if (brewpiPollInterval) clearInterval(brewpiPollInterval);
      if (brewbloxPollInterval) clearInterval(brewbloxPollInterval);
      wss.close();
      await ispindelMqttClient.disconnect();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
    getDevices,
    getReadings: () => readings,
    getHealth: () => ({
      status: "connected" as const,
      uptimeMs: Date.now() - startTime,
      connectedDevices: devices.size,
      totalReadings,
      lastReadingAt: readings[readings.length - 1]?.timestamp,
    }),
  };
}
