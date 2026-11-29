import express, { Request, Response, NextFunction } from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer, Server as HttpServer } from "http";
import { IncomingDeviceReading } from "./parser.js";

export interface HttpServerConfig {
  port: number;
  corsOrigins: string[];
}

export interface DeviceInfo {
  id: string;
  label: string;
  kind: "tilt";
  identifier: string;
  lastSeen: string;
  lastReading: IncomingDeviceReading | null;
  status: "active" | "inactive";
  offsets: { gravityOffset?: number; tempOffsetC?: number };
}

export interface CalibrationRequest {
  color: string;
  gravityOffset?: number;
  tempOffsetC?: number;
}

export class TiltHttpServer {
  private app: express.Express;
  private server: HttpServer;
  private wss: WebSocketServer;
  private devices: Map<string, DeviceInfo> = new Map();
  private readings: IncomingDeviceReading[] = [];
  private readonly maxReadings = 1000;
  private calibrationOffsets: Map<string, { gravityOffset?: number; tempOffsetC?: number }> = new Map();
  private startTime = Date.now();

  constructor(private config: HttpServerConfig) {
    this.app = express();
    this.server = createServer(this.app);
    this.wss = new WebSocketServer({ server: this.server, path: "/stream" });
    this.setupMiddleware();
    this.setupRoutes();
    this.setupWebSocket();
  }

  private setupMiddleware(): void {
    this.app.use(express.json());

    this.app.use((req: Request, res: Response, next: NextFunction) => {
      const origin = req.headers.origin;
      if (origin && this.config.corsOrigins.some((o) => origin.startsWith(o.replace("*", "http://localhost")))) {
        res.setHeader("Access-Control-Allow-Origin", origin);
      } else if (origin && (origin.startsWith("http://localhost") || origin === "file://" || origin.startsWith("file://"))) {
        res.setHeader("Access-Control-Allow-Origin", origin);
      }
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") return res.sendStatus(204);
      next();
    });
  }

  private setupRoutes(): void {
    this.app.get("/health", (req: Request, res: Response) => {
      res.json({
        status: "ok",
        bridge: "tilt",
        version: "1.0.0",
        uptime: Date.now() - this.startTime,
        connectedDevices: Array.from(this.devices.values()).filter((d) => d.status === "active").length,
      });
    });

    this.app.get("/devices", (req: Request, res: Response) => {
      const devices = Array.from(this.devices.values());
      res.json(devices);
    });

    this.app.get("/readings", (req: Request, res: Response) => {
      let filtered = this.readings;
      if (req.query.since) {
        const since = new Date(req.query.since as string).getTime();
        filtered = filtered.filter((r) => new Date(r.timestamp).getTime() >= since);
      }
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
      res.json(filtered.slice(-limit));
    });

    this.app.post("/calibrate", (req: Request, res: Response) => {
      const { color, gravityOffset, tempOffsetC } = req.body as CalibrationRequest;
      if (!color) {
        return res.status(400).json({ error: "color is required" });
      }
      const existing = this.calibrationOffsets.get(color) || {};
      this.calibrationOffsets.set(color, {
        gravityOffset: gravityOffset ?? existing.gravityOffset,
        tempOffsetC: tempOffsetC ?? existing.tempOffsetC,
      });
      const device = this.devices.get(color);
      if (device) {
        device.offsets = this.calibrationOffsets.get(color) || {};
      }
      res.json({ ok: true, color, offsets: this.calibrationOffsets.get(color) });
    });
  }

  private setupWebSocket(): void {
    this.wss.on("connection", (ws: WebSocket) => {
      ws.on("error", console.error);
    });
  }

  broadcastReading(reading: IncomingDeviceReading): void {
    const message = JSON.stringify(reading);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  addOrUpdateDevice(reading: IncomingDeviceReading): void {
    const existing = this.devices.get(reading.identifier);
    const offsets = this.calibrationOffsets.get(reading.identifier) || {};
    const device: DeviceInfo = {
      id: reading.identifier,
      label: `Tilt ${reading.identifier}`,
      kind: "tilt",
      identifier: reading.identifier,
      lastSeen: reading.timestamp,
      lastReading: reading,
      status: "active",
      offsets,
    };
    this.devices.set(reading.identifier, device);
  }

  addReading(reading: IncomingDeviceReading): void {
    this.readings.push(reading);
    if (this.readings.length > this.maxReadings) {
      this.readings = this.readings.slice(-this.maxReadings);
    }
    this.addOrUpdateDevice(reading);
    this.broadcastReading(reading);
  }

  getCalibrationOffsets(color: string): { gravityOffset?: number; tempOffsetC?: number } {
    return this.calibrationOffsets.get(color) || {};
  }

  async start(): Promise<void> {
    return new Promise((resolve) => {
      this.server.listen(this.config.port, () => {
        console.log(`🌐 Tilt Bridge HTTP server listening on port ${this.config.port}`);
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    this.wss.close();
    return new Promise((resolve) => {
      this.server.close(() => resolve());
    });
  }
}
