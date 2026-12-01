import { createHash } from "crypto";
import { EventEmitter } from "events";
import { Request, Response, NextFunction, Application } from "express";
import { WebSocketServer, WebSocket } from "ws";
import { createServer, Server as HttpServer } from "http";
import { join, extname } from "path";
import { tmpdir } from "os";
import { TiltAdvertisement, NobleScanner, TILT_UUID_COLOR_MAP, NoblePeripheral, NobleService, NobleCharacteristic } from "./ble-scanner.js";
import {
  FirmwareManifest,
  OTAProgress,
  FirmwareUpdateStatus,
  DeviceKind,
} from "@brewcraft/bridge-shared";

export const DFU_SERVICE_UUID = "fe59";
export const DFU_CONTROL_POINT_UUID = "fe59";
export const DFU_PACKET_UUID = "fe59";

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

export interface DFUPacket {
  opCode: number;
  data?: Buffer;
}

export interface InitPacket {
  firmwareVersion: number;
  hardwareVersion: number;
  initPacketData: Buffer;
}

export interface FirmwareFile {
  binary: Buffer;
  initPacket: InitPacket;
  manifest: FirmwareManifest;
}

export interface Peripheral {
  id: string;
  address: string;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  discoverServices(serviceUuids: string[]): Promise<void>;
  on(event: "servicesDiscover", listener: (services: Service[]) => void): this;
  on(event: "disconnect", listener: () => void): this;
}

export interface Service {
  uuid: string;
  characteristics: Characteristic[];
  discoverCharacteristics(uuids: string[]): Promise<void>;
  on(event: "characteristicsDiscover", listener: (characteristics: Characteristic[]) => void): this;
}

export interface Characteristic {
  uuid: string;
  properties: string[];
  write(data: Buffer, withoutResponse: boolean): Promise<void>;
  notify(enabled: boolean): Promise<void>;
  on(event: "data", listener: (data: Buffer, isNotification: boolean) => void): this;
  on(event: "notify", listener: (state: boolean) => void): this;
  removeListener?(event: "data", listener: (data: Buffer, isNotification: boolean) => void): this;
  removeListener?(event: string, listener: (...args: unknown[]) => void): this;
  removeAllListeners?(event?: string): this;
}

export interface DFUSession {
  peripheral: Peripheral;
  color: string;
  manifest: FirmwareManifest;
  binary: Buffer;
  progress: OTAProgress;
  controlPoint: Characteristic;
  packet: Characteristic;
  packetReceiptInterval: number;
  packetsSent: number;
  bytesSent: number;
  startTime: number;
}

export class FirmwareManager extends EventEmitter {
  private firmwares = new Map<string, FirmwareManifest>();
  private otaProgress = new Map<string, OTAProgress>();
  private activeSessions = new Map<string, DFUSession>();
  private uploadDir: string;
  private httpServer?: FirmwareHttpServer;

  constructor(uploadDir?: string) {
    super();
    this.uploadDir = uploadDir || join(tmpdir(), "tilt-firmware");
  }

  setHttpServer(server: FirmwareHttpServer): void {
    this.httpServer = server;
  }

  async initialize(): Promise<void> {
    await this.loadStoredFirmwares();
  }

  private async loadStoredFirmwares(): Promise<void> {
    try {
      const { readdir } = await import("fs/promises");
      const files = await readdir(this.uploadDir);
      for (const file of files) {
        if (file.endsWith(".manifest.json")) {
          const manifestPath = join(this.uploadDir, file);
          const manifestContent = await import("fs/promises").then((fs) => fs.readFile(manifestPath, "utf-8"));
          const manifest = JSON.parse(manifestContent) as FirmwareManifest;
          const key = `${manifest.deviceIdentifier || manifest.deviceKind}-${manifest.version}`;
          this.firmwares.set(key, manifest);
        }
      }
    } catch {
      // Directory might not exist
    }
  }

  getFirmwares(): FirmwareManifest[] {
    return Array.from(this.firmwares.values());
  }

  getFirmware(color: string, version: string): FirmwareManifest | undefined {
    const key = `tilt-${color}-${version}`;
    return this.firmwares.get(key);
  }

  getLatestFirmware(color: string): FirmwareManifest | undefined {
    const matches = Array.from(this.firmwares.values())
      .filter((f) => f.deviceKind === "tilt" && f.deviceIdentifier?.toLowerCase() === color.toLowerCase())
      .sort((a, b) => this.compareVersions(b.version, a.version));
    return matches[0];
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

  async uploadFirmware(
    file: Buffer,
    filename: string,
    manifest?: FirmwareManifest
  ): Promise<{ manifest: FirmwareManifest; binary: Buffer }> {
    const ext = extname(filename).toLowerCase();
    
    if (ext === ".zip") {
      return this.processZipUpload(file, manifest);
    }
    
    if (ext === ".bin" || ext === ".dat") {
      return this.processBinaryUpload(file, filename, manifest);
    }

    throw new Error("Unsupported file type. Use .zip, .bin, or .dat");
  }

  private async processZipUpload(
    zipBuffer: Buffer,
    providedManifest?: FirmwareManifest
  ): Promise<{ manifest: FirmwareManifest; binary: Buffer }> {
    const AdmZip = (await import("adm-zip")).default;
    const zip = new AdmZip(zipBuffer);
    const entries = zip.getEntries();


    let binary: Buffer | null = null;
    let initPacketData: Buffer | null = null;
    let manifest = providedManifest;

    for (const entry of entries) {
      const name = entry.entryName.toLowerCase();
      if (name.endsWith(".dat") && name.includes("init")) {
        initPacketData = entry.getData();
      } else if (name.endsWith(".bin") || name.endsWith(".dat")) {
        binary = entry.getData();
      } else if (name.endsWith(".json") || name.endsWith(".manifest")) {
        try {
          const content = entry.getData().toString("utf-8");
          manifest = JSON.parse(content) as FirmwareManifest;
        } catch {
          // Ignore parse errors
        }
      }
    }

    if (!binary) {
      throw new Error("No firmware binary found in zip");
    }

    if (!manifest) {
      throw new Error("No manifest found in zip or provided");
    }

    const checksum = this.computeSHA256(binary);
    if (manifest.checksum !== checksum) {
      throw new Error(`Checksum mismatch: expected ${manifest.checksum}, got ${checksum}`);
    }

    const key = `tilt-${manifest.deviceIdentifier || "unknown"}-${manifest.version}`;
    this.firmwares.set(key, manifest);
    await this.saveManifest(manifest);

    return { manifest, binary };
  }

  private async processBinaryUpload(
    binary: Buffer,
    filename: string,
    providedManifest?: FirmwareManifest
  ): Promise<{ manifest: FirmwareManifest; binary: Buffer }> {
    if (!providedManifest) {
      throw new Error("Manifest required for binary upload");
    }

    const checksum = this.computeSHA256(binary);
    if (providedManifest.checksum !== checksum) {
      throw new Error(`Checksum mismatch: expected ${providedManifest.checksum}, got ${checksum}`);
    }

    const manifest = {
      ...providedManifest,
      checksum,
      size: binary.length,
    };

    const key = `tilt-${manifest.deviceIdentifier || "unknown"}-${manifest.version}`;
    this.firmwares.set(key, manifest);
    await this.saveManifest(manifest);

    return { manifest, binary };
  }

  private async saveManifest(manifest: FirmwareManifest): Promise<void> {
    const { mkdir } = await import("fs/promises");
    await mkdir(this.uploadDir, { recursive: true });
    const key = `tilt-${manifest.deviceIdentifier || "unknown"}-${manifest.version}`;
    const manifestPath = join(this.uploadDir, `${key}.manifest.json`);
    await import("fs/promises").then((fs) => fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2)));
  }

  private computeSHA256(data: Buffer): string {
    return createHash("sha256").update(data).digest("hex");
  }

  async connectToTilt(color: string): Promise<Peripheral> {
    const scanner = new NobleScanner(1000);
    await scanner.start();

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        scanner.stop();
        reject(new Error(`Timeout connecting to Tilt ${color}`));
      }, 15000);

      scanner.onAdvertisement(async (adv: TiltAdvertisement) => {
        if (adv.color.toLowerCase() !== color.toLowerCase()) return;
        
        clearTimeout(timeout);
        scanner.stop();

        const peripheral = await this.createPeripheralFromAdvertisement(adv);
        resolve(peripheral);
      });
    });
  }

  private async createPeripheralFromAdvertisement(adv: TiltAdvertisement): Promise<Peripheral> {
    const noble = (await import("@abandonware/noble")).default;
    
    return new Promise((resolve, reject) => {
      noble.once("discover", async (peripheral: NoblePeripheral) => {
        if (peripheral.advertisement?.manufacturerData) {
          const manufacturerData = peripheral.advertisement.manufacturerData;
          const parsed = this.parseIBeaconData(manufacturerData, peripheral.rssi);
          if (parsed && parsed.color.toLowerCase() === adv.color.toLowerCase()) {
            const wrapped = this.wrapNoblePeripheral(peripheral);
            try {
              await wrapped.connect();
              resolve(wrapped);
            } catch (err) {
              reject(err);
            }
          }
        }
      });

      noble.startScanning([], true);
      setTimeout(() => {
        noble.stopScanning();
        reject(new Error("Peripheral not found"));
      }, 10000);
    });
  }

  private parseIBeaconData(data: Buffer, rssi: number): TiltAdvertisement | null {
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
    return { color, uuid: uuidHex, major, minor, rssi, txPower, timestamp: new Date().toISOString() };
  }

  private wrapNoblePeripheral(noblePeripheral: NoblePeripheral): Peripheral {
    return {
      id: noblePeripheral.id,
      address: noblePeripheral.address,
      connect: () => new Promise<void>((resolve, reject) => {
        noblePeripheral.connect((err: Error | null) => {
          if (err) reject(err);
          else resolve();
        });
      }),
      disconnect: () => new Promise<void>((resolve) => {
        noblePeripheral.disconnect(() => resolve());
      }),
      discoverServices: (uuids: string[]) => new Promise<void>((resolve, reject) => {
        noblePeripheral.discoverServices(uuids, (err: Error | null) => {
          if (err) reject(err);
          else resolve();
        });
      }),
      on: ((event: string, listener: (...args: unknown[]) => void) => { noblePeripheral.on(event, listener); return noblePeripheral; }) as unknown as Peripheral["on"],
    };
  }

  async enterDFUMode(peripheral: Peripheral): Promise<void> {
    await peripheral.discoverServices([DFU_SERVICE_UUID]);
    
    const service = await this.getService(peripheral, DFU_SERVICE_UUID);
    const controlPoint = await this.getCharacteristic(service, DFU_CONTROL_POINT_UUID);
    
    await controlPoint.notify(true);
    
    const startDfuPacket = Buffer.from([DFU_OP_CODES.START_DFU, DFU_OBJECT_TYPES.COMMAND]);
    await this.writeWithResponse(controlPoint, startDfuPacket);
    
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
  }

  async sendInitPacket(peripheral: Peripheral, manifest: FirmwareManifest): Promise<void> {
    const service = await this.getService(peripheral, DFU_SERVICE_UUID);
    const controlPoint = await this.getCharacteristic(service, DFU_CONTROL_POINT_UUID);
    const packetChar = await this.getCharacteristic(service, DFU_PACKET_UUID);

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

  async streamFirmware(peripheral: Peripheral, binary: Buffer): Promise<void> {
    const service = await this.getService(peripheral, DFU_SERVICE_UUID);
    const controlPoint = await this.getCharacteristic(service, DFU_CONTROL_POINT_UUID);
    const packetChar = await this.getCharacteristic(service, DFU_PACKET_UUID);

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
    }

    const validateCommand = Buffer.from([DFU_OP_CODES.VALIDATE_FIRMWARE]);
    await this.writeWithResponse(controlPoint, validateCommand);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);

    const activateCommand = Buffer.from([DFU_OP_CODES.ACTIVATE_AND_RESET]);
    await this.writeWithResponse(controlPoint, activateCommand);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
  }

  private async waitForPacketReceipt(controlPoint: Characteristic, expectedPackets: number): Promise<void> {
    const reqPacket = Buffer.from([
      DFU_OP_CODES.PKT_REPORT_REQ,
      expectedPackets & 0xff,
      (expectedPackets >> 8) & 0xff,
    ]);
    await this.writeWithResponse(controlPoint, reqPacket);
    await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
  }

  async validateFirmware(peripheral: Peripheral): Promise<boolean> {
    try {
      const service = await this.getService(peripheral, DFU_SERVICE_UUID);
      const controlPoint = await this.getCharacteristic(service, DFU_CONTROL_POINT_UUID);
      
      const validateCommand = Buffer.from([DFU_OP_CODES.VALIDATE_FIRMWARE]);
      await this.writeWithResponse(controlPoint, validateCommand);
      await this.waitForResponse(controlPoint, DFU_RESPONSE_VALUES.SUCCESS);
      return true;
    } catch {
      return false;
    }
  }

  async disconnect(peripheral: Peripheral): Promise<void> {
    await peripheral.disconnect();
  }

  private async getService(peripheral: Peripheral, uuid: string): Promise<Service> {
    return new Promise((resolve, reject) => {
      peripheral.on("servicesDiscover", (services: Service[]) => {
        const service = services.find((s) => s.uuid.toLowerCase() === uuid.toLowerCase());
        if (service) resolve(service);
        else reject(new Error(`Service ${uuid} not found`));
      });
    });
  }

  private async getCharacteristic(service: Service, uuid: string): Promise<Characteristic> {
    return new Promise((resolve, reject) => {
      service.on("characteristicsDiscover", ((characteristics: unknown) => {
        const charArray = characteristics as NobleCharacteristic[];
        const char = charArray.find((c) => c.uuid.toLowerCase() === uuid.toLowerCase());
        if (char) resolve(this.wrapNobleCharacteristic(char));
        else reject(new Error(`Characteristic ${uuid} not found`));
      }) as unknown as (characteristics: Characteristic[]) => void);
      service.discoverCharacteristics([uuid]);
    });
  }

  private wrapNobleCharacteristic(nobleChar: NobleCharacteristic): Characteristic {
    const wrapped = {
      uuid: nobleChar.uuid,
      properties: nobleChar.properties,
      write: (data: Buffer, withoutResponse: boolean) => new Promise<void>((resolve, reject) => {
        nobleChar.write(data, withoutResponse, (err: Error | null) => {
          if (err) reject(err);
          else resolve();
        });
      }),
      notify: (enabled: boolean) => new Promise<void>((resolve, reject) => {
        nobleChar.notify(enabled, (err: Error | null) => {
          if (err) reject(err);
          else resolve();
        });
      }),
      on: ((event: string, listener: (...args: unknown[]) => void) => {
        nobleChar.on(event, listener);
        return nobleChar;
      }) as unknown as Characteristic["on"],
      removeListener: nobleChar.removeListener?.bind(nobleChar),
      removeAllListeners: nobleChar.removeAllListeners?.bind(nobleChar),
    };
    return wrapped as unknown as Characteristic;
  }

  private async writeWithResponse(characteristic: Characteristic, data: Buffer): Promise<void> {
    await characteristic.write(data, false);
  }

  private async writeWithoutResponse(characteristic: Characteristic, data: Buffer): Promise<void> {
    await characteristic.write(data, true);
  }

  private async waitForResponse(characteristic: Characteristic, expectedCode: number, timeout = 10000): Promise<void> {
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

      characteristic.on("data", onData as unknown as Characteristic["on"] extends (event: string, listener: infer L) => void ? L : never);
    });
  }

  async performDFU(color: string, manifest: FirmwareManifest, binary: Buffer): Promise<void> {
    const sessionId = `${color}-${Date.now()}`;
    const progress: OTAProgress = {
      deviceId: color,
      deviceKind: "tilt",
      status: "applying",
      progress: 0,
      totalBytes: binary.length,
      bytesDownloaded: 0,
      startedAt: new Date().toISOString(),
    };

    this.otaProgress.set(color, progress);
    this.emit("progress", progress);
    this.httpServer?.broadcastFirmwareProgress(progress);

    try {
      const peripheral = await this.connectToTilt(color);
      
      progress.status = "applying";
      progress.progress = 10;
      this.emit("progress", progress);
      this.httpServer?.broadcastFirmwareProgress(progress);

      await this.enterDFUMode(peripheral);
      
      progress.progress = 20;
      this.emit("progress", progress);
      this.httpServer?.broadcastFirmwareProgress(progress);

      await this.sendInitPacket(peripheral, manifest);
      
      progress.progress = 30;
      this.emit("progress", progress);
      this.httpServer?.broadcastFirmwareProgress(progress);

      await this.streamFirmware(peripheral, binary);
      
      progress.progress = 90;
      this.emit("progress", progress);
      this.httpServer?.broadcastFirmwareProgress(progress);

      const valid = await this.validateFirmware(peripheral);
      if (!valid) {
        throw new Error("Firmware validation failed");
      }

      await this.disconnect(peripheral);

      progress.status = "success";
      progress.progress = 100;
      progress.completedAt = new Date().toISOString();
      this.emit("progress", progress);
      this.httpServer?.broadcastFirmwareProgress(progress);
    } catch (error) {
      progress.status = "failed";
      progress.error = error instanceof Error ? error.message : "Unknown error";
      progress.completedAt = new Date().toISOString();
      this.emit("progress", progress);
      this.httpServer?.broadcastFirmwareProgress(progress);
      throw error;
    } finally {
      this.otaProgress.set(color, progress);
    }
  }

  getProgress(color: string): OTAProgress | undefined {
    return this.otaProgress.get(color);
  }

  checkForUpdates(color: string): { hasUpdate: boolean; currentVersion?: string; latestVersion?: string; manifest?: FirmwareManifest } {
    const latest = this.getLatestFirmware(color);
    
    if (!latest) {
      return { hasUpdate: false };
    }

    return {
      hasUpdate: true,
      latestVersion: latest.version,
      manifest: latest,
    };
  }
}

export class FirmwareHttpServer {
  private manager: FirmwareManager;
  private app!: Application;
  private server!: HttpServer;
  private wss: WebSocketServer | null = null;
  private clients = new Set<WebSocket>();
  private port: number;

  constructor(manager: FirmwareManager, port: number) {
    this.manager = manager;
    this.manager.setHttpServer(this);
    this.port = port;
  }

  async initialize(): Promise<void> {
    await this.setupExpress();
    this.setupWebSocket();
    this.server = this.app.listen(this.port, () => {
      console.log(`🌐 Firmware HTTP server listening on port ${this.port}`);
    });
  }

  private async setupExpress(): Promise<void> {
    const express = (await import("express")).default;
    const multer = (await import("multer")).default;
    const upload = multer({ storage: multer.memoryStorage() });

    this.app = express();
    this.app.use(express.json());
    this.app.use((req: Request, res: Response, next: NextFunction) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") return res.sendStatus(204);
      next();
    });

    this.app.get("/firmware/list", (req: Request, res: Response) => {
      res.json(this.manager.getFirmwares());
    });

    this.app.post("/firmware/upload", upload.single("file"), async (req: Request, res: Response) => {
      try {
        const file = req.file;
        if (!file) {
          return res.status(400).json({ error: "No file uploaded" });
        }

        let manifest: FirmwareManifest | undefined;
        if (req.body.manifest) {
          manifest = JSON.parse(req.body.manifest);
        }

        const result = await this.manager.uploadFirmware(file.buffer, file.originalname, manifest);
        res.json({ success: true, manifest: result.manifest });
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "Upload failed" });
      }
    });

    this.app.get("/firmware/check/:color", (req: Request, res: Response) => {
      const { color } = req.params;
      const result = this.manager.checkForUpdates(color);
      res.json(result);
    });

    this.app.post("/firmware/trigger/:color", async (req: Request, res: Response) => {
      try {
        const { color } = req.params;
        const { version } = req.body;

        const manifest = version
          ? this.manager.getFirmware(color, version)
          : this.manager.getLatestFirmware(color);

        if (!manifest) {
          return res.status(404).json({ error: "Firmware not found" });
        }

        const binary = await this.loadBinary(manifest);
        
        this.manager.performDFU(color, manifest, binary).catch((err) => {
          console.error(`DFU failed for ${color}:`, err);
        });

        res.json({ success: true, message: "DFU started" });
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : "Trigger failed" });
      }
    });

    this.app.get("/firmware/progress/:color", (req: Request, res: Response) => {
      const { color } = req.params;
      const progress = this.manager.getProgress(color);
      if (!progress) {
        return res.status(404).json({ error: "No active DFU session" });
      }
      res.json(progress);
    });

    this.app.get("/firmware/manifest/:color/:version", (req: Request, res: Response) => {
      const { color, version } = req.params;
      const manifest = this.manager.getFirmware(color, version);
      if (!manifest) {
        return res.status(404).json({ error: "Manifest not found" });
      }
      res.json(manifest);
    });
  }

  private async loadBinary(manifest: FirmwareManifest): Promise<Buffer> {
    const { readFile } = await import("fs/promises");
    const key = `tilt-${manifest.deviceIdentifier || "unknown"}-${manifest.version}`;
    const binaryPath = join(tmpdir(), "tilt-firmware", `${key}.bin`);
    return readFile(binaryPath);
  }

  private setupWebSocket(): void {
    this.wss = new WebSocketServer({ server: this.server, path: "/firmware/ws" });
    
    this.wss.on("connection", (ws: WebSocket) => {
      this.clients.add(ws);
      
      ws.on("close", () => {
        this.clients.delete(ws);
      });
      
      ws.on("error", console.error);
    });
  }

  broadcastFirmwareProgress(progress: OTAProgress): void {
    const message = JSON.stringify({ type: "firmware-progress", data: progress });
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  registerFirmwareEndpoints(): void {
    // Endpoints are already registered in constructor
    // This method exists for API compatibility with TiltHttpServer
  }

  async stop(): Promise<void> {
    this.wss?.close();
    this.server.close();
  }
}

export function registerFirmwareEndpoints(): void {
  // This function is called from main.ts to register firmware endpoints
  // The actual endpoints are registered in FirmwareHttpServer constructor
  // This exists for API compatibility
}

export async function createFirmwareManager(config: {
  uploadDir?: string;
  httpPort?: number;
}): Promise<{ manager: FirmwareManager; httpServer: FirmwareHttpServer }> {
  const manager = new FirmwareManager(config.uploadDir);
  await manager.initialize();
  
  const httpServer = new FirmwareHttpServer(manager, config.httpPort || 3091);
  await httpServer.initialize();
  
  return { manager, httpServer };
}
