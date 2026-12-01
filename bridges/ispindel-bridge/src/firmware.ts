import crypto from "crypto";
import { Request, Response, NextFunction, Application } from "express";
import { IncomingDeviceReading, FirmwareManifest, OTAProgress, FirmwareUpdateStatus } from "@brewcraft/bridge-shared";

declare global {
  var __firmwareBinaries: Map<string, Buffer> | undefined;
}

interface FirmwareUploadRequest extends Request {
  file?: Express.Multer.File;
}

export interface FirmwareStorage {
  firmwares: Map<string, FirmwareManifest>;
  deviceVersions: Map<string, string>;
  pendingUpdates: Map<string, OTAProgress>;
  get(key: string): FirmwareManifest | undefined;
}

const storage: FirmwareStorage = {
  firmwares: new Map(),
  deviceVersions: new Map(),
  pendingUpdates: new Map(),
  get: (key: string) => storage.firmwares.get(key),
};

const MAX_VERSIONS = 5;

function computeSHA256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function sortVersions(versions: string[]): string[] {
  return versions.sort((a, b) => {
    const aParts = a.split(".").map(Number);
    const bParts = b.split(".").map(Number);
    for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
      const aVal = aParts[i] ?? 0;
      const bVal = bParts[i] ?? 0;
      if (aVal !== bVal) return bVal - aVal;
    }
    return 0;
  });
}

function cleanupOldVersions(): void {
  const versions = sortVersions(Array.from(storage.firmwares.keys()));
  if (versions.length > MAX_VERSIONS) {
    const toDelete = versions.slice(MAX_VERSIONS);
    for (const version of toDelete) {
      storage.firmwares.delete(version);
    }
  }
}

function getLatestVersion(): string | null {
  const versions = sortVersions(Array.from(storage.firmwares.keys()));
  return versions[0] ?? null;
}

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

export function registerFirmwareEndpoints(
  app: Application,
  authMiddleware: (req: Request, res: Response, next: NextFunction) => void
): void {

  app.get("/firmware/check", authMiddleware, (req: Request, res: Response) => {
    const currentVersion = req.query.version as string;
    const deviceName = req.query.device as string;

    if (!currentVersion) {
      return res.status(400).json({ error: "Missing version parameter" });
    }

    if (deviceName) {
      storage.deviceVersions.set(deviceName, currentVersion);
    }

    const latestVersion = getLatestVersion();
    if (!latestVersion) {
      return res.json({ updateAvailable: false });
    }

    const comparison = compareVersions(currentVersion, latestVersion);
    if (comparison <= 0) {
      return res.json({ updateAvailable: false, currentVersion, latestVersion });
    }

    const manifest = storage.firmwares.get(latestVersion);
    if (!manifest) {
      return res.json({ updateAvailable: false });
    }

    res.json({
      updateAvailable: true,
      currentVersion,
      latestVersion,
      manifest,
    });
  });

  app.get("/firmware/manifest/:version", authMiddleware, (req: Request, res: Response) => {
    const version = req.params.version;
    const manifest = storage.firmwares.get(version);
    if (!manifest) {
      return res.status(404).json({ error: "Firmware version not found" });
    }
    res.json(manifest);
  });

  app.get("/firmware/download/:version", authMiddleware, (req: Request, res: Response) => {
    const version = req.params.version;
    const manifest = storage.firmwares.get(version);
    if (!manifest) {
      return res.status(404).json({ error: "Firmware version not found" });
    }

    const binBuffer = global.__firmwareBinaries?.get(version);
    if (!binBuffer) {
      return res.status(404).json({ error: "Firmware binary not found" });
    }

    const computedChecksum = computeSHA256(binBuffer);
    if (computedChecksum !== manifest.checksum) {
      return res.status(500).json({ error: "Checksum mismatch" });
    }

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", binBuffer.length);
    res.setHeader("Content-Disposition", `attachment; filename="firmware-${version}.bin"`);
    res.send(binBuffer);
  });

  app.post("/firmware/upload", authMiddleware, async (req: FirmwareUploadRequest, res: Response) => {
    try {
      const manifest: FirmwareManifest = req.body.manifest;
      const binFile = req.file;

      if (!manifest || !binFile) {
        return res.status(400).json({ error: "Missing manifest or firmware binary" });
      }

      const binBuffer = binFile.buffer;
      const computedChecksum = computeSHA256(binBuffer);

      if (computedChecksum !== manifest.checksum) {
        return res.status(400).json({ error: "SHA256 checksum mismatch" });
      }

      if (binBuffer.length !== manifest.size) {
        return res.status(400).json({ error: "Size mismatch" });
      }

      if (storage.firmwares.has(manifest.version)) {
        return res.status(409).json({ error: "Version already exists" });
      }

      global.__firmwareBinaries = global.__firmwareBinaries || new Map();
      global.__firmwareBinaries.set(manifest.version, binBuffer);

      storage.firmwares.set(manifest.version, manifest);
      cleanupOldVersions();

      res.json({ success: true, version: manifest.version });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Upload failed" });
    }
  });

  app.get("/firmware/list", authMiddleware, (req: Request, res: Response) => {
    const versions = sortVersions(Array.from(storage.firmwares.keys()));
    const result = versions.map(v => storage.firmwares.get(v)!);
    res.json(result);
  });

  app.post("/firmware/trigger/:deviceName", authMiddleware, (req: Request, res: Response) => {
    const deviceName = req.params.deviceName;
    const currentVersion = storage.deviceVersions.get(deviceName);
    const latestVersion = getLatestVersion();

    if (!currentVersion) {
      return res.status(404).json({ error: "Device not found or no version reported" });
    }

    if (!latestVersion) {
      return res.status(404).json({ error: "No firmware available" });
    }

    const comparison = compareVersions(currentVersion, latestVersion);
    if (comparison <= 0) {
      return res.status(400).json({ error: "Device already on latest version" });
    }

    const manifest = storage.firmwares.get(latestVersion)!;
    const progress: OTAProgress = {
      deviceId: deviceName,
      deviceKind: "ispindel",
      status: "checking",
      progress: 0,
      startedAt: new Date().toISOString(),
    };
    storage.pendingUpdates.set(deviceName, progress);

    res.json({
      success: true,
      deviceName,
      currentVersion,
      targetVersion: latestVersion,
      manifest,
      downloadUrl: `/firmware/download/${latestVersion}`,
    });
  });

  app.get("/firmware/progress/:deviceName", authMiddleware, (req: Request, res: Response) => {
    const deviceName = req.params.deviceName;
    const progress = storage.pendingUpdates.get(deviceName);
    if (!progress) {
      return res.status(404).json({ error: "No update in progress" });
    }
    res.json(progress);
  });
}

export function updateDeviceVersion(reading: IncomingDeviceReading): void {
  if (reading.firmwareVersion && reading.identifier) {
    storage.deviceVersions.set(reading.identifier, reading.firmwareVersion);
  }
}

export function getStorage(): FirmwareStorage {
  return storage;
}

export function getFirmwareManifest(version: string): FirmwareManifest | undefined {
  return storage.firmwares.get(version);
}

export function getLatestFirmwareVersion(): string | null {
  return getLatestVersion();
}

export function getDeviceVersion(deviceName: string): string | undefined {
  return storage.deviceVersions.get(deviceName);
}

export function getOTAProgress(deviceName: string): OTAProgress | undefined {
  return storage.pendingUpdates.get(deviceName);
}

export function setOTAProgress(deviceName: string, progress: Partial<OTAProgress>): void {
  const existing = storage.pendingUpdates.get(deviceName);
  if (existing) {
    storage.pendingUpdates.set(deviceName, { ...existing, ...progress });
  }
}
