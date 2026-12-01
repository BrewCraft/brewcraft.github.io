import { config } from "./config.js";
import { createScanner, BleScanner, TiltAdvertisement } from "./ble-scanner.js";
import { parseAdvertisement, normalizeTiltPayload } from "./parser.js";
import { IncomingDeviceReading } from "@brewcraft/bridge-shared";
import { registerFirmwareEndpoints } from "./firmware.js";
import { TiltHttpServer } from "./http-server.js";

const allowedColors = config.TILT_ALLOWED_COLORS
  ? new Set(config.TILT_ALLOWED_COLORS.map((c) => c.toLowerCase()))
  : null;

const dedupeWindow = new Map<string, number>();

function isAllowedColor(color: string): boolean {
  if (!allowedColors) return true;
  return allowedColors.has(color.toLowerCase());
}

function shouldDedupe(color: string): boolean {
  const now = Date.now();
  const last = dedupeWindow.get(color);
  if (last && now - last < config.TILT_DEDUP_WINDOW) {
    return true;
  }
  dedupeWindow.set(color, now);
  return false;
}

async function main(): Promise<void> {
  console.log("🚀 Starting Tilt Bridge...");
  console.log(`   Port: ${config.TILT_BRIDGE_PORT}`);
  console.log(`   BLE Adapter: ${config.TILT_BLE_ADAPTER}`);
  console.log(`   Scan Interval: ${config.TILT_SCAN_INTERVAL}ms`);
  console.log(`   Dedup Window: ${config.TILT_DEDUP_WINDOW}ms`);
  if (config.TILT_ALLOWED_COLORS) {
    console.log(`   Allowed Colors: ${config.TILT_ALLOWED_COLORS.join(", ")}`);
  }

  const httpServer = new TiltHttpServer({
    port: config.TILT_BRIDGE_PORT,
    corsOrigins: ["http://localhost:*", "file://*"],
  });

  await httpServer.start();
  httpServer.registerFirmwareEndpoints?.();

  const scanner: BleScanner = createScanner(config.TILT_BLE_ADAPTER, config.TILT_SCAN_INTERVAL);

  scanner.onAdvertisement(async (adv: TiltAdvertisement) => {
    if (!isAllowedColor(adv.color)) return;
    if (shouldDedupe(adv.color)) return;

    try {
      const payload = parseAdvertisement(adv);
      const reading = normalizeTiltPayload(payload);
      if (reading.firmwareVersion) {
        // Track firmware version for this Tilt color
      }
      const offsets = httpServer.getCalibrationOffsets(reading.identifier);

      if (offsets.gravityOffset !== undefined && reading.gravity !== undefined) {
        reading.gravity = Math.round((reading.gravity + offsets.gravityOffset) * 10000) / 10000;
      }
      if (offsets.tempOffsetC !== undefined && reading.temperatureC !== undefined) {
        reading.temperatureC = Math.round((reading.temperatureC + offsets.tempOffsetC) * 100) / 100;
      }

      httpServer.addReading(reading);
      console.log(
        `📡 ${reading.identifier}: SG=${reading.gravity?.toFixed(4) ?? "?"} ` +
          `Temp=${reading.temperatureC?.toFixed(2) ?? "?"}°C RSSI=${reading.rssi ?? "?"}`
      );
    } catch (err) {
      console.error(`❌ Failed to process advertisement:`, err);
    }
  });

  try {
    await scanner.start();
    console.log("📶 BLE scanner started");
  } catch (err) {
    console.error("❌ Failed to start BLE scanner:", err);
    process.exit(1);
  }

  const shutdown = async (signal: string) => {
    console.log(`\n🛑 Received ${signal}, shutting down...`);
    scanner.stop();
    await httpServer.stop();
    process.exit(0);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("❌ Fatal error:", err);
  process.exit(1);
});
