import { z } from "zod";

const configSchema = z.object({
  RAPT_CLIENT_ID: z.string().min(1, "RAPT_CLIENT_ID is required"),
  RAPT_CLIENT_SECRET: z.string().min(1, "RAPT_CLIENT_SECRET is required"),
  RAPT_API_BASE: z.string().url().default("https://api.rapt.io"),
  RAPT_POLL_INTERVAL: z.coerce.number().int().positive().default(60000),
  RAPT_BRIDGE_PORT: z.coerce.number().int().positive().default(3093),
  RAPT_DEVICE_FILTER: z.string().optional(),
  RAPT_DEDUP_WINDOW: z.coerce.number().int().positive().default(120000),
});

export type Config = z.infer<typeof configSchema>;

let cachedConfig: Config | null = null;

export function loadConfig(): Config {
  if (cachedConfig) return cachedConfig;
  
  const parsed = configSchema.safeParse(process.env);
  if (!parsed.success) {
    const errors = parsed.error.errors.map(e => `${e.path.join(".")}: ${e.message}`).join("\n");
    throw new Error(`Configuration validation failed:\n${errors}`);
  }
  
  cachedConfig = parsed.data;
  return cachedConfig;
}

export function getConfig(): Config {
  if (!cachedConfig) {
    return loadConfig();
  }
  return cachedConfig;
}
