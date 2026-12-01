import { MqttClientWrapper, type MqttConfig, type HaDiscoveryConfig } from "@brewcraft/bridge-shared";
import { getConfig } from "./config.js";
import type { IncomingDeviceReading, BridgeHealth } from "@brewcraft/bridge-shared";
import type { RaptPillPayload } from "./parser.js";

interface RaptIncomingDeviceReading {
  type: "reading";
  payload: RaptPillPayload;
}

export class RaptMqttClient extends MqttClientWrapper {
  private discoveredDevices = new Set<string>();

  constructor() {
    const config = getConfig();
    const mqttConfig: MqttConfig = {
      brokerUrl: config.MQTT_BROKER_URL,
      username: config.MQTT_USERNAME,
      password: config.MQTT_PASSWORD,
      clientIdPrefix: config.MQTT_CLIENT_ID_PREFIX,
      haDiscoveryEnabled: config.HA_DISCOVERY_ENABLED,
      haDiscoveryPrefix: config.HA_DISCOVERY_PREFIX,
      tlsCa: config.MQTT_TLS_CA,
      tlsCert: config.MQTT_TLS_CERT,
      tlsKey: config.MQTT_TLS_KEY,
    };
    super(mqttConfig);
  }

  async connect(): Promise<void> {
    await super.connect();
    this.publishAvailability("rapt", true);
    this.publishStatus("rapt", "connected");
    this.publishBridgeDiscovery("rapt");
    console.log("📡 MQTT connected for RAPT Bridge");
  }

  async disconnect(): Promise<void> {
    this.publishAvailability("rapt", false);
    this.publishStatus("rapt", "disconnected");
    await super.disconnect();
  }

  publishRaptReading(reading: RaptIncomingDeviceReading): void {
    const incomingReading: IncomingDeviceReading = {
      deviceKind: "rapt",
      identifier: reading.payload.device_id,
      timestamp: new Date(reading.payload.timestamp).toISOString(),
      gravity: reading.payload.gravity,
      temperatureC: reading.payload.temperature,
      batteryV: reading.payload.battery,
      rssi: reading.payload.rssi,
      source: "automatic",
    };
    super.publishReading("rapt", incomingReading);

    if (!this.discoveredDevices.has(reading.payload.device_id)) {
      this.discoveredDevices.add(reading.payload.device_id);
      this.publishHaDiscoveryForDevice(reading);
    }
  }

  publishRaptHealth(health: BridgeHealth): void {
    super.publishHealth("rapt", health);
  }

  private publishHaDiscoveryForDevice(reading: RaptIncomingDeviceReading): void {
    const device: HaDiscoveryConfig = {
      deviceId: reading.payload.device_id,
      deviceKind: "rapt",
      name: `RAPT Pill ${reading.payload.device_id}`,
      identifier: reading.payload.device_id,
      uniqueId: `rapt_${reading.payload.device_id.toLowerCase().replace(/[^a-z0-9]/g, "_")}`,
    };
    this.publishHaDiscovery(device);
  }
}

export const raptMqttClient = new RaptMqttClient();
