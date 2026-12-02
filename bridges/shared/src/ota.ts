import { createHash, createVerify, randomBytes } from "crypto";
import { EventEmitter } from "events";
import { Request, Response, NextFunction, Application, RequestHandler } from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer, Server as HttpServer } from "http";
import { join } from "path";
import { tmpdir } from "os";
import multer, { Multer } from "multer";
import express from "express";
import type { MqttClient } from "mqtt";
import type {
  DeviceKind,
  FirmwareManifest,
  OTAProgress,
  FirmwareUpdateStatus,
  OTAConfig,
  OTAProvider,
  OTATarget,
  OTASession,
  RollbackData,
  OTAConfigExtended,
  BinaryValidationResult,
  DFUServiceUuids,
  BLEPeripheral,
  BLEService,
  BLECharacteristic,
  MQTTOptions,
  OTAManagerEvents,
} from "./types.js";

export const DEFAULT_DFU_UUIDS: DFUServiceUuids = {
  service: "fe59",
  controlPoint: "fe59",
  packet: "fe59",
};

export const DFU_OP_CODES = {
  START_DFU: 0x01,
  INIT_PACKET: 0x02,
  RECEIVE_FIRMWARE_IMAGE: 0x03,
  VALIDATE_FIRMWARE: 0x04,
  ACTIVATE_AND_RESET: 0x05,
  RESET: 0x06,
  REPORT_RECEIVED_IMAGE_SIZE: 0x07,
  PACKET_RECEIPT_NOTIF_REQ: 0x08,
  RESPONSE_CODE: 0x60,
  PKT_REPORT_REQ: 0x60,
} as const;

export const DFU_RESPONSE_VALUES = {
  SUCCESS: 0x01,
  INVALID_STATE: 0x02,
  NOT_SUPPORTED: 0x03,
  DATA_SIZE_EXCEEDS_LIMIT: 0x04,
  CRC_ERROR: 0x05,
  OPERATION_FAILED: 0x06,
  EXT_ERROR: 0x07,
} as const;

export const DFU_OBJECT_TYPES = {
  COMMAND: 0x01,
  DATA: 0x02,
} as const;

export interface OTAUploadChunk {
  sessionId: string;
  offset: number;
  chunk: Buffer;
  isLast: boolean;
}

export interface OTASessionSummary {
  sessionId: string;
  deviceId: string;
  deviceKind: DeviceKind;
  provider: OTAProvider;
  status: FirmwareUpdateStatus;
  progress: number;
  version: string;
  startedAt: string;
  updatedAt: string;
}

export interface OTAStartRequest {
  target: OTATarget;
  manifest: FirmwareManifest;
  provider: OTAProvider;
  config?: Partial<OTAConfigExtended>;
}

export interface OTAUploadRequest {
  sessionId: string;
  offset: number;
  isLast: boolean;
}

export interface OTAApplyRequest {
  sessionId: string;
}

export interface OTACancelRequest {
  sessionId: string;
}

export interface OTARollbackRequest {
  sessionId: string;
}

export interface OTAProgressResponse {
  sessionId: string;
  progress: OTAProgress;
}

export interface OTASessionsResponse {
  sessions: OTASessionSummary[];
}

type OTAManagerEventNames = keyof OTAManagerEvents;

export class OTAManager extends EventEmitter {
  private sessions = new Map<string, OTASession>();
  private providers = new Map<OTAProvider, OTAProviderBase>();
  private config: OTAConfigExtended;
  private uploadDir: string;

  constructor(config: Partial<OTAConfigExtended> = {}) {
    super();
    this.config = {
      enabled: true,
      autoCheckIntervalMs: 24 * 60 * 60 * 1000,
      downloadTimeoutMs: 60000,
      applyTimeoutMs: 300000,
      allowedDeviceKinds: ["tilt", "ispindel", "rapt", "brewpi"],
      requireManualConfirm: true,
      rollbackOnFailure: true,
      timeoutMs: 300000,
      chunkSize: 4096,
      maxRetries: 3,
      validateSignature: false,
      ...config,
    };
    this.uploadDir = join(tmpdir(), "brewcraft-ota");
    this.initializeProviders();
  }

  private initializeProviders(): void {
    this.providers.set("http", new HttpOTAProvider(this.config));
    this.providers.set("ble-dfu", new BLEDFUProvider(this.config));
    this.providers.set("mqtt", new MQTTOtaProvider(this.config));
  }

  getProvider(provider: OTAProvider): OTAProviderBase {
    const p = this.providers.get(provider);
    if (!p) throw new Error(`Provider ${provider} not found`);
    return p;
  }

  registerProvider(provider: OTAProvider, instance: OTAProviderBase): void {
    this.providers.set(provider, instance);
  }

  async startOTA(target: OTATarget, manifest: FirmwareManifest, binary: Buffer, provider: OTAProvider = "http"): Promise<OTASession> {
    const sessionId = `${target.deviceId}-${Date.now()}-${randomBytes(4).toString("hex")}`;
    
    const validation = this.validateBinary(binary, manifest);
    if (!validation.valid) {
      throw new Error(`Binary validation failed: ${validation.errors.join(", ")}`);
    }

    if (!this.config.allowedDeviceKinds.includes(target.deviceKind)) {
      throw new Error(`Device kind ${target.deviceKind} not allowed for OTA`);
    }

    if (target.hardwareVersion && manifest.minHardwareVersion) {
      if (this.compareVersions(target.hardwareVersion, manifest.minHardwareVersion) < 0) {
        throw new Error(`Hardware version ${target.hardwareVersion} below minimum ${manifest.minHardwareVersion}`);
      }
    }

    const progress: OTAProgress = {
      deviceId: target.deviceId,
      deviceKind: target.deviceKind,
      status: "checking",
      progress: 0,
      totalBytes: binary.length,
      bytesDownloaded: 0,
      startedAt: new Date().toISOString(),
    };

    const session: OTASession = {
      sessionId,
      target,
      provider,
      manifest,
      binary,
      progress,
      config: this.config,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.sessions.set(sessionId, session);
    this.emit("sessionCreated", session);
    this.emit("progress", sessionId, progress);

    return session;
  }

  async startOTAFromManifest(target: OTATarget, manifest: FirmwareManifest, provider: OTAProvider = "http"): Promise<OTASession> {
    const providerImpl = this.getProvider(provider);
    const binary = await providerImpl.downloadBinary(manifest);
    return this.startOTA(target, manifest, binary, provider);
  }

  getProgress(sessionId: string): OTAProgress | undefined {
    const session = this.sessions.get(sessionId);
    return session?.progress;
  }

  getSession(sessionId: string): OTASession | undefined {
    return this.sessions.get(sessionId);
  }

  getAllSessions(): OTASessionSummary[] {
    return Array.from(this.sessions.values()).map((s) => ({
      sessionId: s.sessionId,
      deviceId: s.target.deviceId,
      deviceKind: s.target.deviceKind,
      provider: s.provider,
      status: s.progress.status,
      progress: s.progress.progress,
      version: s.manifest.version,
      startedAt: s.createdAt,
      updatedAt: s.updatedAt,
    }));
  }

  async cancelOTA(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);

    if (session.progress.status === "applying" || session.progress.status === "downloading") {
      const provider = this.getProvider(session.provider);
      await provider.cancel(session);
    }

    session.progress.status = "failed";
    session.progress.error = "Cancelled by user";
    session.progress.completedAt = new Date().toISOString();
    session.updatedAt = new Date().toISOString();
    
    this.emit("progress", sessionId, session.progress);
    this.emit("sessionCompleted", sessionId, false);
  }

  validateBinary(binary: Buffer, manifest: FirmwareManifest): BinaryValidationResult {
    const errors: string[] = [];
    const actualChecksum = createHash("sha256").update(binary).digest("hex");
    const actualSize = binary.length;

    if (manifest.checksum !== actualChecksum) {
      errors.push(`SHA256 mismatch: expected ${manifest.checksum}, got ${actualChecksum}`);
    }

    if (manifest.size !== actualSize) {
      errors.push(`Size mismatch: expected ${manifest.size}, got ${actualSize}`);
    }

    if (this.config.validateSignature && manifest.checksumAlgorithm === "sha256" && this.config.signaturePublicKey) {
      const signatureValid = this.verifySignature(binary, manifest.checksum, this.config.signaturePublicKey);
      if (!signatureValid) {
        errors.push("Signature verification failed");
      }
    }

    const result: BinaryValidationResult = {
      valid: errors.length === 0,
      expectedChecksum: manifest.checksum,
      actualChecksum,
      expectedSize: manifest.size,
      actualSize,
      errors,
    };

    return result;
  }

  private verifySignature(data: Buffer, signature: string, publicKey: string): boolean {
    try {
      const verifier = createVerify("SHA256");
      verifier.update(data);
      verifier.end();
      return verifier.verify(publicKey, Buffer.from(signature, "hex"));
    } catch {
      return false;
    }
  }

  async applyOTA(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);

    if (session.progress.status === "applying") {
      throw new Error("OTA already in progress");
    }

    const provider = this.getProvider(session.provider);
    session.progress.status = "applying";
    session.progress.progress = 10;
    session.updatedAt = new Date().toISOString();
    this.emit("progress", sessionId, session.progress);

    try {
      await this.backupCurrentFirmware(session);
      
      await provider.apply(session);
      
      session.progress.status = "success";
      session.progress.progress = 100;
      session.progress.completedAt = new Date().toISOString();
      session.updatedAt = new Date().toISOString();
      
      this.emit("progress", sessionId, session.progress);
      this.emit("sessionCompleted", sessionId, true);
    } catch (error) {
      session.progress.status = "failed";
      session.progress.error = error instanceof Error ? error.message : "Unknown error";
      session.progress.completedAt = new Date().toISOString();
      session.updatedAt = new Date().toISOString();
      
      this.emit("progress", sessionId, session.progress);
      this.emit("sessionError", sessionId, error instanceof Error ? error : new Error(String(error)));

      if (this.config.rollbackOnFailure && session.rollbackData) {
        await this.rollback(sessionId);
      }
      
      throw error;
    }
  }

  private async backupCurrentFirmware(session: OTASession): Promise<void> {
    const provider = this.getProvider(session.provider);
    const backup = await provider.backupFirmware(session.target);
    
    session.rollbackData = {
      previousVersion: backup.version,
      previousBinary: backup.binary,
      previousManifest: backup.manifest,
      backupTimestamp: new Date().toISOString(),
    };
  }

  async rollback(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);
    if (!session.rollbackData) throw new Error("No rollback data available");

    this.emit("rollbackStarted", sessionId);

    const provider = this.getProvider(session.provider);
    session.progress.status = "rollback";
    session.progress.progress = 0;
    session.updatedAt = new Date().toISOString();
    this.emit("progress", sessionId, session.progress);

    try {
      await provider.restoreFirmware(session.target, session.rollbackData);
      
      session.progress.status = "success";
      session.progress.progress = 100;
      session.progress.completedAt = new Date().toISOString();
      session.updatedAt = new Date().toISOString();
      
      this.emit("progress", sessionId, session.progress);
      this.emit("rollbackCompleted", sessionId, true);
    } catch (error) {
      session.progress.status = "failed";
      session.progress.error = error instanceof Error ? error.message : "Rollback failed";
      session.progress.completedAt = new Date().toISOString();
      session.updatedAt = new Date().toISOString();
      
      this.emit("progress", sessionId, session.progress);
      this.emit("rollbackCompleted", sessionId, false);
      throw error;
    }
  }

  deleteSession(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  clearCompletedSessions(): number {
    let count = 0;
    for (const [id, session] of this.sessions) {
      if (session.progress.status === "success" || session.progress.status === "failed") {
        this.sessions.delete(id);
        count++;
      }
    }
    return count;
  }

  private compareVersions(a: string, b: string): number {
    const aParts = a.split(".").map(Number);
    const bParts = b.split(".").map(Number);
    for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
      const aVal = aParts[i] || 0;
      const bVal = bParts[i] || 0;
      if (aVal !== bVal) return aVal - bVal;
    }
    return 0;
  }
}

export abstract class OTAProviderBase extends EventEmitter {
  protected config: OTAConfigExtended;

  constructor(config: OTAConfigExtended) {
    super();
    this.config = config;
  }

  abstract downloadBinary(manifest: FirmwareManifest): Promise<Buffer>;
  abstract apply(session: OTASession): Promise<void>;
  abstract cancel(session: OTASession): Promise<void>;
  abstract backupFirmware(target: OTATarget): Promise<{ version: string; binary: Buffer; manifest: FirmwareManifest }>;
  abstract restoreFirmware(target: OTATarget, rollbackData: RollbackData): Promise<void>;

  protected async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  protected updateProgress(session: OTASession, status: FirmwareUpdateStatus, progress: number, bytesDownloaded?: number): void {
    session.progress.status = status;
    session.progress.progress = progress;
    if (bytesDownloaded !== undefined) {
      session.progress.bytesDownloaded = bytesDownloaded;
    }
    session.updatedAt = new Date().toISOString();
    this.emit("progress", session.sessionId, session.progress);
  }
}

export class HttpOTAProvider extends OTAProviderBase {
  private baseUrl: string;
  private uploadPath: string;

  constructor(config: OTAConfigExtended) {
    super(config);
    this.baseUrl = config.httpEndpoint || "http://localhost";
    this.uploadPath = config.httpEndpoint ? `${config.httpEndpoint}/ota/update` : "/ota/update";
  }

  async downloadBinary(manifest: FirmwareManifest): Promise<Buffer> {
    const response = await fetch(manifest.downloadUrl, {
      method: "GET",
      headers: { "Accept": "application/octet-stream" },
    });

    if (!response.ok) {
      throw new Error(`Failed to download firmware: ${response.status} ${response.statusText}`);
    }

    const binary = Buffer.from(await response.arrayBuffer());
    return binary;
  }

  async apply(session: OTASession): Promise<void> {
    const { target, binary, manifest, config } = session;
    const url = `${this.baseUrl}${this.uploadPath}`;

    const chunkSize = config.chunkSize;
    const totalChunks = Math.ceil(binary.length / chunkSize);
    let offset = 0;

    for (let i = 0; i < totalChunks; i++) {
      const chunk = binary.subarray(offset, offset + chunkSize);
      const isLast = i === totalChunks - 1;

      await this.uploadChunk(url, target, chunk, offset, isLast, session);
      
      offset += chunk.length;
      const progress = Math.round((offset / binary.length) * 90) + 10;
      this.updateProgress(session, "applying", progress, offset);
    }

    await this.finalizeUpdate(url, target, manifest, session);
  }

  private async uploadChunk(
    url: string,
    target: OTATarget,
    chunk: Buffer,
    offset: number,
    isLast: boolean,
    session: OTASession
  ): Promise<void> {
    const formData = new FormData();
    formData.append("deviceId", target.deviceId);
    formData.append("deviceKind", target.deviceKind);
    formData.append("offset", offset.toString());
    formData.append("totalSize", session.binary.length.toString());
    formData.append("isLast", isLast.toString());
    formData.append("version", session.manifest.version);
    formData.append("checksum", session.manifest.checksum);
    formData.append("chunk", new Blob([new Uint8Array(chunk)]), "firmware.bin");

    const response = await fetch(url, {
      method: "POST",
      body: formData,
      headers: { "Accept": "application/json" },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Chunk upload failed: ${response.status} - ${error}`);
    }

    const result = await response.json();
    if (!result.success) {
      throw new Error(`Device rejected chunk: ${result.error}`);
    }
  }

  private async finalizeUpdate(
    url: string,
    target: OTATarget,
    manifest: FirmwareManifest,
    session: OTASession
  ): Promise<void> {
    const response = await fetch(`${url}/finalize`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        deviceId: target.deviceId,
        deviceKind: target.deviceKind,
        version: manifest.version,
        checksum: manifest.checksum,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Finalize failed: ${response.status} - ${error}`);
    }

    const result = await response.json();
    if (!result.success) {
      throw new Error(`Device finalize failed: ${result.error}`);
    }
  }

  async cancel(session: OTASession): Promise<void> {
    const url = `${this.baseUrl}${this.uploadPath}/cancel`;
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: session.target.deviceId }),
    });
  }

  async backupFirmware(target: OTATarget): Promise<{ version: string; binary: Buffer; manifest: FirmwareManifest }> {
    const url = `${this.baseUrl}/ota/backup`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ deviceId: target.deviceId, deviceKind: target.deviceKind }),
    });

    if (!response.ok) {
      throw new Error(`Backup failed: ${response.status}`);
    }

    const data = await response.json();
    return {
      version: data.version,
      binary: Buffer.from(data.binary, "base64"),
      manifest: data.manifest,
    };
  }

  async restoreFirmware(target: OTATarget, rollbackData: RollbackData): Promise<void> {
    const url = `${this.baseUrl}${this.uploadPath}`;
    const { previousBinary, previousManifest } = rollbackData;

    const chunkSize = this.config.chunkSize;
    const totalChunks = Math.ceil(previousBinary.length / chunkSize);
    let offset = 0;

    for (let i = 0; i < totalChunks; i++) {
      const chunk = previousBinary.subarray(offset, offset + chunkSize);
      const isLast = i === totalChunks - 1;

      const formData = new FormData();
      formData.append("deviceId", target.deviceId);
      formData.append("deviceKind", target.deviceKind);
      formData.append("offset", offset.toString());
      formData.append("totalSize", previousBinary.length.toString());
      formData.append("isLast", isLast.toString());
      formData.append("version", previousManifest.version);
      formData.append("checksum", previousManifest.checksum);
      formData.append("chunk", new Blob([new Uint8Array(chunk)]), "firmware.bin");
      formData.append("isRollback", "true");

      const response = await fetch(url, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        throw new Error(`Rollback chunk failed: ${response.status}`);
      }

      offset += chunk.length;
    }

    await fetch(`${url}/finalize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: target.deviceId,
        deviceKind: target.deviceKind,
        version: previousManifest.version,
        checksum: previousManifest.checksum,
        isRollback: true,
      }),
    });
  }

  createExpressRouter(authMiddleware?: RequestHandler): Application {
    const app = express();
    const upload = multer({ storage: multer.memoryStorage() });

    app.use(express.json({ limit: "50mb" }));
    app.use(express.urlencoded({ extended: true, limit: "50mb" }));

    app.post("/ota/start", authMiddleware, async (req: Request, res: Response) => {
      try {
        const { target, manifest, provider, config } = req.body as OTAStartRequest;
        res.status(501).json({ error: "Use OTAManager directly" });
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : "Start failed" });
      }
    });

    app.post("/ota/upload", authMiddleware, upload.single("chunk"), async (req: Request, res: Response) => {
      try {
        res.status(501).json({ error: "Use OTAManager directly" });
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : "Upload failed" });
      }
    });

    app.post("/ota/apply", authMiddleware, async (req: Request, res: Response) => {
      try {
        const { sessionId } = req.body as OTAApplyRequest;
        res.status(501).json({ error: "Use OTAManager directly" });
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : "Apply failed" });
      }
    });

    app.get("/ota/progress/:sessionId", authMiddleware, async (req: Request, res: Response) => {
      try {
        const { sessionId } = req.params;
        res.status(501).json({ error: "Use OTAManager directly" });
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : "Progress failed" });
      }
    });

    app.post("/ota/cancel/:sessionId", authMiddleware, async (req: Request, res: Response) => {
      try {
        const { sessionId } = req.params;
        res.status(501).json({ error: "Use OTAManager directly" });
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : "Cancel failed" });
      }
    });

    app.post("/ota/rollback/:sessionId", authMiddleware, async (req: Request, res: Response) => {
      try {
        const { sessionId } = req.params;
        res.status(501).json({ error: "Use OTAManager directly" });
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : "Rollback failed" });
      }
    });

    app.get("/ota/sessions", authMiddleware, async (req: Request, res: Response) => {
      try {
        res.status(501).json({ error: "Use OTAManager directly" });
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : "Sessions failed" });
      }
    });

    return app;
  }
}

export class BLEDFUProvider extends OTAProviderBase {
  private peripherals = new Map<string, BLEPeripheral>();

  constructor(config: OTAConfigExtended) {
    super(config);
  }

  async downloadBinary(manifest: FirmwareManifest): Promise<Buffer> {
    const response = await fetch(manifest.downloadUrl);
    if (!response.ok) throw new Error(`Download failed: ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }

  async apply(session: OTASession): Promise<void> {
    const { target, binary, manifest, config } = session;
    const peripheral = await this.connectToDevice(target);
    
    try {
      this.updateProgress(session, "applying", 10);
      await this.enterDFUMode(peripheral);
      
      this.updateProgress(session, "applying", 20);
      await this.sendInitPacket(peripheral, manifest);
      
      this.updateProgress(session, "applying", 30);
      await this.streamFirmware(peripheral, binary, session);
      
      this.updateProgress(session, "applying", 90);
      await this.validateAndActivate(peripheral);
      
      await peripheral.disconnect();
    } catch (error) {
      await peripheral.disconnect().catch(() => {});
      throw error;
    }
  }

  private async connectToDevice(target: OTATarget): Promise<BLEPeripheral> {
    const cached = this.peripherals.get(target.identifier);
    if (cached) return cached;

    throw new Error("BLE connection not implemented - requires noble/@abandonware/noble");
  }

  private async enterDFUMode(peripheral: BLEPeripheral): Promise<void> {
    await peripheral.discoverServices([this.config.bleServiceUuid || DEFAULT_DFU_UUIDS.service]);
    const service = await this.getService(peripheral, this.config.bleServiceUuid || DEFAULT_DFU_UUIDS.service);
    const controlPoint = await this.getCharacteristic(service, this.config.bleControlPointUuid || DEFAULT_DFU_UUIDS.controlPoint);
    
    await controlPoint.notify(true);
    const startDfuPacket = Buffer.from([DFU_OP_CODES.START_DFU, DFU_OBJECT_TYPES.COMMAND]);
    await this.writeWithResponse(controlPoint, startDfuPacket);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
  }

  private async sendInitPacket(peripheral: BLEPeripheral, manifest: FirmwareManifest): Promise<void> {
    const service = await this.getService(peripheral, this.config.bleServiceUuid || DEFAULT_DFU_UUIDS.service);
    const controlPoint = await this.getCharacteristic(service, this.config.bleControlPointUuid || DEFAULT_DFU_UUIDS.controlPoint);
    const packetChar = await this.getCharacteristic(service, this.config.blePacketUuid || DEFAULT_DFU_UUIDS.packet);

    const initPacket = this.createInitPacket(manifest);
    
    const initPacketCommand = Buffer.concat([
      Buffer.from([DFU_OP_CODES.INIT_PACKET]),
      Buffer.from([0x00, 0x00]),
      Buffer.from([initPacket.length & 0xff, (initPacket.length >> 8) & 0xff]),
      initPacket,
    ]);
    
    await this.writeWithResponse(controlPoint, initPacketCommand);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
  }

  private createInitPacket(manifest: FirmwareManifest): Buffer {
    const versionParts = manifest.version.split(".").map(Number);
    const firmwareVersion = (versionParts[0] || 0) << 24 | (versionParts[1] || 0) << 16 | (versionParts[2] || 0) << 8 | (versionParts[3] || 0);
    const hardwareVersion = 0x00;

    const buffer = Buffer.alloc(8 + 32);
    buffer.writeUInt32LE(firmwareVersion, 0);
    buffer.writeUInt16LE(hardwareVersion, 4);
    buffer.writeUInt16LE(0, 6);
    
    const hash = createHash("sha256").update(Buffer.from(manifest.checksum, "hex")).digest();
    hash.copy(buffer, 8);

    return buffer;
  }

  private async streamFirmware(peripheral: BLEPeripheral, binary: Buffer, session: OTASession): Promise<void> {
    const service = await this.getService(peripheral, this.config.bleServiceUuid || DEFAULT_DFU_UUIDS.service);
    const controlPoint = await this.getCharacteristic(service, this.config.bleControlPointUuid || DEFAULT_DFU_UUIDS.controlPoint);
    const packetChar = await this.getCharacteristic(service, this.config.blePacketUuid || DEFAULT_DFU_UUIDS.packet);

    const receiveFirmwareCommand = Buffer.from([
      DFU_OP_CODES.RECEIVE_FIRMWARE_IMAGE,
      DFU_OBJECT_TYPES.DATA,
    ]);
    await this.writeWithResponse(controlPoint, receiveFirmwareCommand);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);

    const packetSize = 20;
    const totalPackets = Math.ceil(binary.length / packetSize);
    let offset = 0;
    let packetsSent = 0;

    for (let i = 0; i < totalPackets; i++) {
      const chunk = binary.subarray(offset, offset + packetSize);
      await this.writeWithoutResponse(packetChar, chunk);
      offset += packetSize;
      packetsSent++;

      if (packetsSent % 10 === 0) {
        await this.waitForPacketReceipt(controlPoint, packetsSent);
      }

      const progress = 30 + Math.round((offset / binary.length) * 60);
      this.updateProgress(session, "applying", progress, offset);
    }

    const validateCommand = Buffer.from([DFU_OP_CODES.VALIDATE_FIRMWARE]);
    await this.writeWithResponse(controlPoint, validateCommand);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
  }

  private async validateAndActivate(peripheral: BLEPeripheral): Promise<void> {
    const service = await this.getService(peripheral, this.config.bleServiceUuid || DEFAULT_DFU_UUIDS.service);
    const controlPoint = await this.getCharacteristic(service, this.config.bleControlPointUuid || DEFAULT_DFU_UUIDS.controlPoint);

    const activateCommand = Buffer.from([DFU_OP_CODES.ACTIVATE_AND_RESET]);
    await this.writeWithResponse(controlPoint, activateCommand);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
  }

  private async waitForPacketReceipt(controlPoint: BLECharacteristic, expectedPackets: number): Promise<void> {
    const reqPacket = Buffer.from([
      DFU_OP_CODES.PKT_REPORT_REQ,
      expectedPackets & 0xff,
      (expectedPackets >> 8) & 0xff,
    ]);
    await this.writeWithResponse(controlPoint, reqPacket);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
  }

  async cancel(session: OTASession): Promise<void> {
    const peripheral = this.peripherals.get(session.target.identifier);
    if (peripheral) {
      const service = await this.getService(peripheral, this.config.bleServiceUuid || DEFAULT_DFU_UUIDS.service);
      const controlPoint = await this.getCharacteristic(service, this.config.bleControlPointUuid || DEFAULT_DFU_UUIDS.controlPoint);
      const resetCommand = Buffer.from([DFU_OP_CODES.RESET]);
      await this.writeWithResponse(controlPoint, resetCommand);
      await peripheral.disconnect();
    }
  }

  async backupFirmware(target: OTATarget): Promise<{ version: string; binary: Buffer; manifest: FirmwareManifest }> {
    throw new Error("BLE firmware backup not supported - firmware stored on device");
  }

  async restoreFirmware(target: OTATarget, rollbackData: RollbackData): Promise<void> {
    const session: OTASession = {
      sessionId: `rollback-${target.deviceId}-${Date.now()}`,
      target,
      provider: "ble-dfu",
      manifest: rollbackData.previousManifest,
      binary: rollbackData.previousBinary,
      progress: {
        deviceId: target.deviceId,
        deviceKind: target.deviceKind,
        status: "rollback",
        progress: 0,
        totalBytes: rollbackData.previousBinary.length,
        bytesDownloaded: 0,
        startedAt: new Date().toISOString(),
      },
      config: this.config,
      rollbackData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await this.apply(session);
  }

  private async getService(peripheral: BLEPeripheral, uuid: string): Promise<BLEService> {
    return new Promise((resolve, reject) => {
      peripheral.on("servicesDiscover", (services: BLEService[]) => {
        const service = services.find((s) => s.uuid.toLowerCase() === uuid.toLowerCase());
        if (service) resolve(service);
        else reject(new Error(`Service ${uuid} not found`));
      });
    });
  }

  private async getCharacteristic(service: BLEService, uuid: string): Promise<BLECharacteristic> {
    return new Promise((resolve, reject) => {
      service.on("characteristicsDiscover", (characteristics: BLECharacteristic[]) => {
        const char = characteristics.find((c) => c.uuid.toLowerCase() === uuid.toLowerCase());
        if (char) resolve(char);
        else reject(new Error(`Characteristic ${uuid} not found`));
      });
      service.discoverCharacteristics([uuid]);
    });
  }

  private async writeWithResponse(characteristic: BLECharacteristic, data: Buffer): Promise<void> {
    await characteristic.write(data, false);
  }

  private async writeWithoutResponse(characteristic: BLECharacteristic, data: Buffer): Promise<void> {
    await characteristic.write(data, true);
  }

  private async waitForResponse(characteristic: BLECharacteristic, expectedCode: number, timeout = 10000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        characteristic.removeAllListeners?.("data");
        reject(new Error("DFU response timeout"));
      }, timeout);

      const onData = (data: Buffer, isNotification: boolean) => {
        if (data[0] === DFU_OP_CODES.RESPONSE_CODE) {
          const requestOpCode = data[1];
          const responseCode = data[2];
          if (responseCode === expectedCode) {
            clearTimeout(timer);
            characteristic.removeListener?.("data", onData);
            resolve();
          } else {
            clearTimeout(timer);
            characteristic.removeListener?.("data", onData);
            reject(new Error(`DFU error: opCode=${requestOpCode}, code=${responseCode}`));
          }
        }
      };

      characteristic.on("data", onData as unknown as BLECharacteristic["on"] extends (event: string, listener: infer L) => void ? L : never);
    });
  }
}

export class MQTTOtaProvider extends OTAProviderBase {
  private mqttClient: MqttClient | null = null;
  private mqttConfig: MQTTOptions;
  private topicPrefix: string;

  constructor(config: OTAConfigExtended) {
    super(config);
    this.mqttConfig = {
      brokerUrl: config.mqttTopicPrefix ? `mqtt://${config.mqttTopicPrefix}` : "mqtt://localhost:1883",
      clientIdPrefix: "brewcraft-ota",
      ...config,
    } as MQTTOptions;
    this.topicPrefix = config.mqttTopicPrefix || "brewcraft/ota";
  }

  async connect(): Promise<void> {
    if (this.mqttClient?.connected) return;
    
    const mqtt = (await import("mqtt")).default;
    this.mqttClient = mqtt.connect(this.mqttConfig.brokerUrl, {
      clientId: `${this.mqttConfig.clientIdPrefix}-${randomBytes(4).toString("hex")}`,
      clean: true,
      reconnectPeriod: this.mqttConfig.reconnectPeriod || 5000,
      connectTimeout: this.mqttConfig.connectTimeout || 30000,
      username: this.mqttConfig.username,
      password: this.mqttConfig.password,
      protocol: this.mqttConfig.tlsCa ? "mqtts" : "mqtt",
      ca: this.mqttConfig.tlsCa,
      cert: this.mqttConfig.tlsCert,
      key: this.mqttConfig.tlsKey,
      rejectUnauthorized: false,
    });

    return new Promise((resolve, reject) => {
      this.mqttClient.on("connect", () => resolve());
      this.mqttClient.on("error", (err: Error) => reject(err));
    });
  }

  async disconnect(): Promise<void> {
    if (this.mqttClient) {
      await new Promise<void>((resolve) => {
        this.mqttClient.end(true, {}, resolve);
      });
      this.mqttClient = null;
    }
  }

  async downloadBinary(manifest: FirmwareManifest): Promise<Buffer> {
    const response = await fetch(manifest.downloadUrl);
    if (!response.ok) throw new Error(`Download failed: ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }

  async apply(session: OTASession): Promise<void> {
    await this.connect();
    const { target, binary, manifest } = session;

    this.updateProgress(session, "applying", 10);

    const totalChunks = Math.ceil(binary.length / this.config.chunkSize);
    
    await this.mqttClient.publish(
      `${this.topicPrefix}/${target.deviceId}/start`,
      JSON.stringify({
        version: manifest.version,
        checksum: manifest.checksum,
        size: binary.length,
        chunks: totalChunks,
        chunkSize: this.config.chunkSize,
      }),
      { qos: 1, retain: false }
    );

    for (let i = 0; i < totalChunks; i++) {
      const offset = i * this.config.chunkSize;
      const chunk = binary.subarray(offset, offset + this.config.chunkSize);
      const isLast = i === totalChunks - 1;

      await this.mqttClient.publish(
        `${this.topicPrefix}/${target.deviceId}/chunk`,
        JSON.stringify({
          index: i,
          offset,
          data: chunk.toString("base64"),
          isLast,
        }),
        { qos: 1, retain: false }
      );

      const progress = 10 + Math.round(((i + 1) / totalChunks) * 80);
      this.updateProgress(session, "applying", progress, offset + chunk.length);
      
      await this.sleep(10);
    }

    await this.mqttClient.publish(
      `${this.topicPrefix}/${target.deviceId}/apply`,
      JSON.stringify({ version: manifest.version, checksum: manifest.checksum }),
      { qos: 1, retain: false }
    );

    this.updateProgress(session, "applying", 95);
    
    await this.waitForCompletion(target.deviceId, session);
  }

  private async waitForCompletion(deviceId: string, session: OTASession): Promise<void> {
    return new Promise((resolve, reject) => {
      const topic = `${this.topicPrefix}/${deviceId}/progress`;
      const timeout = setTimeout(() => {
        this.mqttClient.unsubscribe(topic);
        reject(new Error("OTA completion timeout"));
      }, this.config.timeoutMs || 300000);

      const handler = (topic: string, message: Buffer) => {
        try {
          const data = JSON.parse(message.toString());
          if (data.status === "success") {
            clearTimeout(timeout);
            this.mqttClient.unsubscribe(topic);
            this.mqttClient.removeListener("message", handler);
            resolve();
          } else if (data.status === "failed") {
            clearTimeout(timeout);
            this.mqttClient.unsubscribe(topic);
            this.mqttClient.removeListener("message", handler);
            reject(new Error(data.error || "OTA failed on device"));
          } else if (typeof data.progress === "number") {
            this.updateProgress(session, "applying", data.progress);
          }
        } catch {
          // Ignore parse errors in progress messages
        }
      };

      this.mqttClient.subscribe(topic, { qos: 1 });
      this.mqttClient.on("message", handler);
    });
  }

  async cancel(session: OTASession): Promise<void> {
    if (!this.mqttClient?.connected) await this.connect();
    await this.mqttClient.publish(
      `${this.topicPrefix}/${session.target.deviceId}/cancel`,
      JSON.stringify({ reason: "Cancelled by user" }),
      { qos: 1, retain: false }
    );
  }

  async backupFirmware(target: OTATarget): Promise<{ version: string; binary: Buffer; manifest: FirmwareManifest }> {
    throw new Error("MQTT firmware backup not supported");
  }

  async restoreFirmware(target: OTATarget, rollbackData: RollbackData): Promise<void> {
    const session: OTASession = {
      sessionId: `rollback-${target.deviceId}-${Date.now()}`,
      target,
      provider: "mqtt",
      manifest: rollbackData.previousManifest,
      binary: rollbackData.previousBinary,
      progress: {
        deviceId: target.deviceId,
        deviceKind: target.deviceKind,
        status: "rollback",
        progress: 0,
        totalBytes: rollbackData.previousBinary.length,
        bytesDownloaded: 0,
        startedAt: new Date().toISOString(),
      },
      config: this.config,
      rollbackData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await this.apply(session);
  }
}

export function createOTAManager(config?: Partial<OTAConfigExtended>): OTAManager {
  return new OTAManager(config);
}

export function registerOTAEndpoints(
  app: Application,
  authMiddleware: RequestHandler,
  manager: OTAManager
): void {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

  app.post("/ota/start", authMiddleware, async (req: Request, res: Response) => {
    try {
      const { target, manifest, provider = "http" } = req.body as OTAStartRequest;
      
      if (!target || !manifest) {
        return res.status(400).json({ error: "Missing target or manifest" });
      }

      let binary: Buffer;
      if (req.file) {
        binary = req.file.buffer;
      } else if (manifest.downloadUrl) {
        const providerImpl = manager.getProvider(provider);
        binary = await providerImpl.downloadBinary(manifest);
      } else {
        return res.status(400).json({ error: "No binary provided and no download URL in manifest" });
      }

      const session = await manager.startOTA(target, manifest, binary, provider);
      res.json({ success: true, sessionId: session.sessionId, progress: session.progress });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Start failed" });
    }
  });

  app.post("/ota/upload", authMiddleware, upload.single("chunk"), async (req: Request, res: Response) => {
    try {
      const { sessionId, offset, isLast } = req.body as OTAUploadRequest;
      const file = req.file;
      
      if (!sessionId || !file) {
        return res.status(400).json({ error: "Missing sessionId or chunk" });
      }

      const session = manager.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: "Session not found" });
      }

      const expectedOffset = session.progress.bytesDownloaded ?? 0;
      if (offset !== expectedOffset) {
        return res.status(400).json({ error: `Offset mismatch: expected ${expectedOffset}, got ${offset}` });
      }

      const chunk = file.buffer;
      const newBinary = Buffer.concat([session.binary.subarray(0, offset), chunk]);
      
      if (isLast) {
        const validation = manager.validateBinary(newBinary, session.manifest);
        if (!validation.valid) {
          return res.status(400).json({ error: `Validation failed: ${validation.errors.join(", ")}` });
        }
      }

      session.binary = newBinary;
      session.progress.bytesDownloaded = offset + chunk.length;
      session.progress.progress = Math.round((session.progress.bytesDownloaded / session.binary.length) * 100);
      session.progress.status = "downloading";
      session.updatedAt = new Date().toISOString();

      manager.emit("progress", sessionId, session.progress);

      res.json({ success: true, progress: session.progress });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Upload failed" });
    }
  });

  app.post("/ota/apply", authMiddleware, async (req: Request, res: Response) => {
    try {
      const { sessionId } = req.body as OTAApplyRequest;
      
      if (!sessionId) {
        return res.status(400).json({ error: "Missing sessionId" });
      }

      const session = manager.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: "Session not found" });
      }

      if (session.progress.status === "applying") {
        return res.status(409).json({ error: "OTA already in progress" });
      }

      manager.applyOTA(sessionId).catch((err) => {
        console.error(`OTA apply failed for ${sessionId}:`, err);
      });

      res.json({ success: true, message: "OTA apply started", progress: session.progress });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Apply failed" });
    }
  });

  app.get("/ota/progress/:sessionId", authMiddleware, async (req: Request, res: Response) => {
    try {
      const { sessionId } = req.params;
      const progress = manager.getProgress(sessionId);
      
      if (!progress) {
        return res.status(404).json({ error: "Session not found" });
      }

      res.json({ sessionId, progress });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Progress failed" });
    }
  });

  app.post("/ota/cancel/:sessionId", authMiddleware, async (req: Request, res: Response) => {
    try {
      const { sessionId } = req.params;
      await manager.cancelOTA(sessionId);
      res.json({ success: true, message: "OTA cancelled" });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Cancel failed" });
    }
  });

  app.post("/ota/rollback/:sessionId", authMiddleware, async (req: Request, res: Response) => {
    try {
      const { sessionId } = req.params;
      await manager.rollback(sessionId);
      res.json({ success: true, message: "Rollback completed" });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Rollback failed" });
    }
  });

  app.get("/ota/sessions", authMiddleware, async (req: Request, res: Response) => {
    try {
      const sessions = manager.getAllSessions();
      res.json({ sessions });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : "Sessions failed" });
    }
  });
}

export function createHttpOTAProvider(config: Partial<OTAConfigExtended> = {}): HttpOTAProvider {
  return new HttpOTAProvider({ ...createDefaultConfig(), ...config });
}

export function createBLEDFUProvider(config: Partial<OTAConfigExtended> = {}): BLEDFUProvider {
  return new BLEDFUProvider({ ...createDefaultConfig(), ...config });
}

export function createMQTTOtaProvider(config: Partial<OTAConfigExtended> = {}): MQTTOtaProvider {
  return new MQTTOtaProvider({ ...createDefaultConfig(), ...config });
}

function createDefaultConfig(): OTAConfigExtended {
  return {
    enabled: true,
    autoCheckIntervalMs: 24 * 60 * 60 * 1000,
    downloadTimeoutMs: 60000,
    applyTimeoutMs: 300000,
    allowedDeviceKinds: ["tilt", "ispindel", "rapt", "brewpi"],
    requireManualConfirm: true,
    rollbackOnFailure: true,
    timeoutMs: 300000,
    chunkSize: 4096,
    maxRetries: 3,
    validateSignature: false,
  };
}
