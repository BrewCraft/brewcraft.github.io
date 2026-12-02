import express, { Request, Response, NextFunction } from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer, Server as HttpServer } from "http";
import { IncomingDeviceReading, BrewBloxBlock, OTAConfigExtended, OTATarget, FirmwareManifest, OTAProvider } from "@brewcraft/bridge-shared";
import { createOTAManager, registerOTAEndpoints, BLEDFUProvider, HttpOTAProvider, OTAManager, OTASession } from "@brewcraft/bridge-shared";
import { tiltMqttClient } from "./mqtt-client.js";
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

export interface HttpServerConfig {
  port: number;
  corsOrigins: string[];
}

export interface DeviceInfo {
  id: string;
  label: string;
  kind: "tilt" | "brewpi" | "brewblox";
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

export interface BrewPiDeviceConfig {
  id: string;
  label: string;
  config: BrewPiConfig;
  deviceId: string;
}

export interface BrewBloxDeviceConfig {
  id: string;
  label: string;
  config: BrewBloxConfig;
  blockId: string;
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
  private brewpiClient: BrewPiClient | null = null;
  private brewbloxClient: BrewBloxClient | null = null;
  private brewpiDevices: Map<string, BrewPiDeviceConfig> = new Map();
  private brewbloxDevices: Map<string, BrewBloxDeviceConfig> = new Map();
  private brewpiPollInterval: ReturnType<typeof setInterval> | null = null;
  private brewbloxPollInterval: ReturnType<typeof setInterval> | null = null;
  private otaManager: OTAManager | null = null;

  constructor(private config: HttpServerConfig) {
    this.app = express();
    this.server = createServer(this.app);
    this.wss = new WebSocketServer({ server: this.server, path: "/stream" });
    // OTA Setup
    const otaConfig: OTAConfigExtended = {
      enabled: true,
      autoCheckIntervalMs: 24 * 60 * 60 * 1000,
      downloadTimeoutMs: 60000,
      applyTimeoutMs: 300000,
      allowedDeviceKinds: ["tilt", "ispindel", "rapt", "brewpi"],
      requireManualConfirm: true,
      rollbackOnFailure: true,
      timeoutMs: 600000,
      chunkSize: 2048,
      maxRetries: 3,
      validateSignature: false,
    };
    this.otaManager = createOTAManager(otaConfig);
    const httpOtaProvider = new HttpOTAProvider(otaConfig);
    const bleDfuProvider = new BLEDFUProvider(otaConfig);
    this.otaManager.registerProvider("http", httpOtaProvider);
    this.otaManager.registerProvider("ble-dfu", bleDfuProvider);

    // Register OTA endpoints
    registerOTAEndpoints(this.app, (req: Request, res: Response, next: NextFunction) => next(), this.otaManager);

    // Event listener for OTA session completion to trigger BLE DFU on Tilt devices
    this.otaManager.on("sessionCompleted", async (sessionId: string, success: boolean) => {
      const session = this.otaManager?.getSession(sessionId);
      if (success && session && session.provider === "http" && session.target.deviceKind === "tilt") {
        console.log(`[OTA] HTTP session complete for Tilt device ${session.target.deviceId}, triggering BLE DFU`);
        try {
          await this.otaManager!.startOTA({
            deviceId: session.target.deviceId,
            deviceKind: session.target.deviceKind,
            identifier: session.target.identifier,
          } as OTATarget, session.manifest, session.binary, "ble-dfu");
        } catch (err) {
          console.error(`[OTA] Failed to start BLE DFU for ${session.target.deviceId}:`, err);
        }
      }
    });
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

    // BrewPi/BrewBlox endpoints
    this.app.post("/brewpi/configure", (req: Request, res: Response) => {
      try {
        const { host, port, apiKey, deviceIdMapping, useTls } = req.body as BrewPiConfig;
        if (!host) {
          return res.status(400).json({ error: "host is required" });
        }
        if (this.brewpiClient) {
          this.brewpiClient.disconnect();
        }
        this.brewpiClient = new BrewPiClient({ host, port, apiKey, deviceIdMapping, useTls });
        if (this.brewpiPollInterval) {
          clearInterval(this.brewpiPollInterval);
        }
        this.brewpiPollInterval = setInterval(() => this.pollBrewPi(), 30000);
        this.pollBrewPi();
        res.json({ ok: true, message: "BrewPi configured" });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to configure BrewPi" });
      }
    });

    this.app.post("/brewpi/disconnect", (req: Request, res: Response) => {
      if (this.brewpiClient) {
        this.brewpiClient.disconnect();
        this.brewpiClient = null;
      }
      if (this.brewpiPollInterval) {
        clearInterval(this.brewpiPollInterval);
        this.brewpiPollInterval = null;
      }
      res.json({ ok: true, message: "BrewPi disconnected" });
    });

    this.app.get("/brewpi/devices", async (req: Request, res: Response) => {
      if (!this.brewpiClient) {
        return res.status(400).json({ error: "BrewPi not configured" });
      }
      try {
        const devices = await this.brewpiClient.getDevices();
        res.json(devices);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get devices" });
      }
    });

    this.app.post("/brewpi/devices/register", (req: Request, res: Response) => {
      const { id, label, config, deviceId } = req.body as BrewPiDeviceConfig;
      if (!id || !label || !config || !deviceId) {
        return res.status(400).json({ error: "id, label, config, and deviceId are required" });
      }
      this.brewpiDevices.set(id, { id, label, config, deviceId });
      res.json({ ok: true });
    });

    this.app.delete("/brewpi/devices/:id", (req: Request, res: Response) => {
      this.brewpiDevices.delete(req.params.id);
      res.json({ ok: true });
    });

    this.app.get("/brewpi/status/:deviceId", async (req: Request, res: Response) => {
      if (!this.brewpiClient) {
        return res.status(400).json({ error: "BrewPi not configured" });
      }
      try {
        const status = await this.brewpiClient.getStatus(req.params.deviceId);
        res.json(status);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get status" });
      }
    });

    this.app.post("/brewpi/control", async (req: Request, res: Response) => {
      if (!this.brewpiClient) {
        return res.status(400).json({ error: "BrewPi not configured" });
      }
      const { deviceId, targetTemp, mode } = req.body as BrewPiControlRequest;
      if (!deviceId) {
        return res.status(400).json({ error: "deviceId is required" });
      }
      try {
        if (targetTemp !== undefined) {
          await this.brewpiClient.setTargetTemp(deviceId, targetTemp);
        }
        if (mode !== undefined) {
          await this.brewpiClient.setMode(deviceId, mode);
        }
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Control failed" });
      }
    });

    this.app.post("/brewpi/data", async (req: Request, res: Response) => {
      if (!this.brewpiClient) {
        return res.status(400).json({ error: "BrewPi not configured" });
      }
      try {
        const reading = req.body as { deviceId: string; timestamp: string; beerTemp?: number; chamberTemp?: number; gravity?: number; batteryV?: number; rssi?: number };
        const incoming = mapBrewPiReadingToIncoming(reading, reading.deviceId);
        this.addReading(incoming);
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to process reading" });
      }
    });

    // BrewBlox endpoints
    this.app.post("/brewblox/configure", (req: Request, res: Response) => {
      try {
        const { sparkIp, apiPort, useTls, deviceIds } = req.body as BrewBloxConfig;
        if (!sparkIp) {
          return res.status(400).json({ error: "sparkIp is required" });
        }
        if (this.brewbloxClient) {
          this.brewbloxClient.disconnect();
        }
        this.brewbloxClient = new BrewBloxClient({ sparkIp, apiPort, useTls, deviceIds });
        if (this.brewbloxPollInterval) {
          clearInterval(this.brewbloxPollInterval);
        }
        this.brewbloxPollInterval = setInterval(() => this.pollBrewBlox(), 30000);
        this.pollBrewBlox();
        res.json({ ok: true, message: "BrewBlox configured" });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to configure BrewBlox" });
      }
    });

    this.app.post("/brewblox/disconnect", (req: Request, res: Response) => {
      if (this.brewbloxClient) {
        this.brewbloxClient.disconnect();
        this.brewbloxClient = null;
      }
      if (this.brewbloxPollInterval) {
        clearInterval(this.brewbloxPollInterval);
        this.brewbloxPollInterval = null;
      }
      res.json({ ok: true, message: "BrewBlox disconnected" });
    });

    this.app.get("/brewblox/blocks", async (req: Request, res: Response) => {
      if (!this.brewbloxClient) {
        return res.status(400).json({ error: "BrewBlox not configured" });
      }
      try {
        const blocks = await this.brewbloxClient.getBlocks();
        res.json(blocks);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get blocks" });
      }
    });

    this.app.get("/brewblox/status", async (req: Request, res: Response) => {
      if (!this.brewbloxClient) {
        return res.status(400).json({ error: "BrewBlox not configured" });
      }
      try {
        const status = await this.brewbloxClient.getSparkStatus();
        res.json(status);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get status" });
      }
    });

    this.app.post("/brewblox/devices/register", (req: Request, res: Response) => {
      const { id, label, config, blockId } = req.body as BrewBloxDeviceConfig;
      if (!id || !label || !config || !blockId) {
        return res.status(400).json({ error: "id, label, config, and blockId are required" });
      }
      this.brewbloxDevices.set(id, { id, label, config, blockId });
      res.json({ ok: true });
    });

    this.app.delete("/brewblox/devices/:id", (req: Request, res: Response) => {
      this.brewbloxDevices.delete(req.params.id);
      res.json({ ok: true });
    });

    this.app.get("/brewblox/block/:blockId", async (req: Request, res: Response) => {
      if (!this.brewbloxClient) {
        return res.status(400).json({ error: "BrewBlox not configured" });
      }
      try {
        const block = await this.brewbloxClient.getBlockState(req.params.blockId);
        res.json(block);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to get block state" });
      }
    });

    this.app.post("/brewblox/control", async (req: Request, res: Response) => {
      if (!this.brewbloxClient) {
        return res.status(400).json({ error: "BrewBlox not configured" });
      }
      const { blockId, target, mode, kp, ki, kd } = req.body as BrewBloxControlRequest;
      if (!blockId) {
        return res.status(400).json({ error: "blockId is required" });
      }
      try {
        if (target !== undefined) {
          await this.brewbloxClient.setBlockTarget(blockId, target);
        }
        if (mode !== undefined) {
          await this.brewbloxClient.setBlockMode(blockId, mode);
        }
        if (kp !== undefined && ki !== undefined && kd !== undefined) {
          await this.brewbloxClient.setBlockPid(blockId, kp, ki, kd);
        }
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Control failed" });
      }
    });

    this.app.post("/brewblox/data", async (req: Request, res: Response) => {
      if (!this.brewbloxClient) {
        return res.status(400).json({ error: "BrewBlox not configured" });
      }
      try {
        const block = req.body as BrewBloxBlock;
        const deviceConfig = Array.from(this.brewbloxDevices.values()).find(d => d.blockId === block.id);
        if (!deviceConfig) {
          return res.status(404).json({ error: "Block not registered" });
        }
        const incoming = mapBrewBloxBlockToIncoming(block, deviceConfig.id);
        this.addReading(incoming);
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to process reading" });
      }
    });

    // Combined endpoints
    this.app.get("/brewpi", (req: Request, res: Response) => {
      res.json({
        configured: !!this.brewpiClient,
        devices: Array.from(this.brewpiDevices.values()),
      });
    });

    this.app.get("/brewblox", (req: Request, res: Response) => {
      res.json({
        configured: !!this.brewbloxClient,
        devices: Array.from(this.brewbloxDevices.values()),
      });
    });
  }

  private async pollBrewPi(): Promise<void> {
    if (!this.brewpiClient) return;
    for (const [id, deviceConfig] of this.brewpiDevices) {
      try {
        const reading = await this.brewpiClient.getReading(deviceConfig.deviceId);
        const incoming = mapBrewPiReadingToIncoming(reading, id);
        this.addReading(incoming);
      } catch (err) {
        console.error(`[BrewPi] Failed to poll ${id}:`, err);
      }
    }
  }

  private async pollBrewBlox(): Promise<void> {
    if (!this.brewbloxClient) return;
    for (const [id, deviceConfig] of this.brewbloxDevices) {
      try {
        const block = await this.brewbloxClient.getBlockState(deviceConfig.blockId);
        const incoming = mapBrewBloxBlockToIncoming(block, id);
        this.addReading(incoming);
      } catch (err) {
        console.error(`[BrewBlox] Failed to poll ${id}:`, err);
      }
    }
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
      label: reading.deviceKind === "tilt" ? `Tilt ${reading.identifier}` : 
             reading.deviceKind === "brewpi" ? `BrewPi ${reading.identifier}` :
             `BrewBlox ${reading.identifier}`,
      kind: reading.deviceKind as "tilt" | "brewpi" | "brewblox",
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
    tiltMqttClient.publishTiltReading(reading);
  }

  getCalibrationOffsets(color: string): { gravityOffset?: number; tempOffsetC?: number } {
    return this.calibrationOffsets.get(color) || {};
  }

  registerFirmwareEndpoints(): void {
    // Placeholder for firmware endpoints registration
    // Actual firmware endpoints are handled by FirmwareHttpServer
  }

  async start(): Promise<void> {
    await tiltMqttClient.connect();
    return new Promise((resolve) => {
      this.server.listen(this.config.port, () => {
        console.log(`🌐 Tilt Bridge HTTP server listening on port ${this.config.port}`);
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    this.wss.close();
    if (this.brewpiClient) {
      this.brewpiClient.disconnect();
    }
    if (this.brewbloxClient) {
      this.brewbloxClient.disconnect();
    }
    if (this.brewpiPollInterval) {
      clearInterval(this.brewpiPollInterval);
    }
    if (this.brewbloxPollInterval) {
      clearInterval(this.brewbloxPollInterval);
    }
    await tiltMqttClient.disconnect();
    return new Promise((resolve) => {
      this.server.close(() => resolve());
    });
  }
}
