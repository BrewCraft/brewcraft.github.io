import express, { Request, Response, NextFunction } from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";
import dgram from "dgram";
import { parseISpindelPayload, toIncomingDeviceReading, ParsedISpindelPayload } from "./parser.js";
import { getConfig } from "./config.js";
import { IncomingDeviceReading, BridgeDevice, BridgeReading, BridgeHealth } from "@brewcraft/bridge-shared";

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

  function getDevices(): BridgeDevice[] {
    const result: BridgeDevice[] = [];
    for (const [name, state] of devices.entries()) {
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
        },
      });
    }
    return result;
  }

  function handleReading(parsed: ParsedISpindelPayload) {
    const now = Date.now();
    const existing = devices.get(parsed.deviceName);
    
    if (existing && now - existing.lastSeen < config.ISPINDEL_DEDUP_WINDOW) {
      return;
    }

    const reading = toIncomingDeviceReading(parsed);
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
  }

  let udpServer: dgram.Socket | null = null;
  if (config.ISPINDEL_UDP_PORT) {
    udpServer = dgram.createSocket("udp4");
    udpServer.on("message", (msg) => {
      try {
        const raw = JSON.parse(msg.toString());
        const parsed = parseISpindelPayload(raw, config.ISPINDEL_ALLOWED_NAMES);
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
    start: (port: number = config.ISPINDEL_HTTP_PORT) => {
      return new Promise<void>((resolve) => {
        server.listen(port, () => {
          console.log(`HTTP server listening on port ${port}`);
          resolve();
        });
      });
    },
    stop: () => {
      clearInterval(cleanupInterval);
      if (udpServer) udpServer.close();
      wss.close();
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
