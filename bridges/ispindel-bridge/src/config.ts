import { z } from "zod";

const configSchema = z.object({
  ISPINDEL_HTTP_PORT: z.coerce.number().int().positive().default(3091),
  ISPINDEL_UDP_PORT: z.coerce.number().int().positive().optional(),
  ISPINDEL_AUTH_TOKEN: z.string().optional(),
  ISPINDEL_DEDUP_WINDOW: z.coerce.number().int().positive().default(60000),
  ISPINDEL_MAX_AGE: z.coerce.number().int().positive().default(3600000),
  ISPINDEL_ALLOWED_NAMES: z.string().optional().transform(val => 
    val ? val.split(",").map(s => s.trim()).filter(Boolean) : undefined
  ),
  MQTT_BROKER_URL: z.string().url().default("mqtt://localhost:1883"),
  MQTT_USERNAME: z.string().optional(),
  MQTT_PASSWORD: z.string().optional(),
  MQTT_CLIENT_ID_PREFIX: z.string().default("brewcraft"),
  HA_DISCOVERY_ENABLED: z.coerce.boolean().default(true),
  HA_DISCOVERY_PREFIX: z.string().default("homeassistant"),
  MQTT_TLS_CA: z.string().optional(),
  MQTT_TLS_CERT: z.string().optional(),
  MQTT_TLS_KEY: z.string().optional(),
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
