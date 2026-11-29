import { z } from "zod";

const ConfigSchema = z.object({
  TILT_BRIDGE_PORT: z.coerce.number().int().positive().default(3090),
  TILT_BLE_ADAPTER: z.enum(["webbluetooth", "noble"]).default("noble"),
  TILT_SCAN_INTERVAL: z.coerce.number().int().positive().default(5000),
  TILT_DEDUP_WINDOW: z.coerce.number().int().positive().default(30000),
  TILT_ALLOWED_COLORS: z.string().optional().transform((v) =>
    v ? v.split(",").map((c) => c.trim()) : undefined
  ),
});

export type TiltBridgeConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(): TiltBridgeConfig {
  const parsed = ConfigSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error("❌ Invalid configuration:", parsed.error.flatten().fieldErrors);
    process.exit(1);
  }
  return parsed.data;
}

export const config = loadConfig();
