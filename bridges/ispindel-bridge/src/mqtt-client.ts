import { MqttClientWrapper, type MqttConfig, type HaDiscoveryConfig } from "@brewcraft/bridge-shared";
import { getConfig } from "./config.js";
import type { IncomingDeviceReading, BridgeHealth } from "@brewcraft/bridge-shared";

export class ISpindelMqttClient extends MqttClientWrapper {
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
    this.publishAvailability("ispindel", true);
    this.publishStatus("ispindel", "connected");
    this.publishBridgeDiscovery("ispindel");
    console.log("📡 MQTT connected for iSpindel Bridge");
  }

  async disconnect(): Promise<void> {
    this.publishAvailability("ispindel", false);
    this.publishStatus("ispindel", "disconnected");
    await super.disconnect();
  }

  publishISpindelReading(reading: IncomingDeviceReading): void {
    super.publishReading("ispindel", reading);

    if (!this.discoveredDevices.has(reading.identifier)) {
      this.discoveredDevices.add(reading.identifier);
      this.publishHaDiscoveryForDevice(reading);
    }
  }

  publishISpindelHealth(health: BridgeHealth): void {
    super.publishHealth("ispindel", health);
  }

  private publishHaDiscoveryForDevice(reading: IncomingDeviceReading): void {
    const device: HaDiscoveryConfig = {
      deviceId: reading.deviceId ?? reading.identifier,
      deviceKind: "ispindel",
      name: `iSpindel ${reading.identifier}`,
      identifier: reading.identifier,
      uniqueId: `ispindel_${reading.identifier.toLowerCase().replace(/[^a-z0-9]/g, "_")}`,
    };
    this.publishHaDiscovery(device);
  }
}

export const ispindelMqttClient = new ISpindelMqttClient();
