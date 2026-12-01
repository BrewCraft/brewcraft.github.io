import { MqttClientWrapper, type MqttConfig, type HaDiscoveryConfig } from "@brewcraft/bridge-shared";
import { config } from "./config.js";
import type { IncomingDeviceReading, BridgeHealth } from "@brewcraft/bridge-shared";

export class TiltMqttClient extends MqttClientWrapper {
  private discoveredDevices = new Set<string>();

  constructor() {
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
    this.publishAvailability("tilt", true);
    this.publishStatus("tilt", "connected");
    this.publishBridgeDiscovery("tilt");
    console.log("📡 MQTT connected for Tilt Bridge");
  }

  async disconnect(): Promise<void> {
    this.publishAvailability("tilt", false);
    this.publishStatus("tilt", "disconnected");
    await super.disconnect();
  }

  publishTiltReading(reading: IncomingDeviceReading): void {
    super.publishReading("tilt", reading);

    if (!this.discoveredDevices.has(reading.identifier)) {
      this.discoveredDevices.add(reading.identifier);
      this.publishHaDiscoveryForDevice(reading);
    }
  }

  publishTiltHealth(health: BridgeHealth): void {
    super.publishHealth("tilt", health);
  }

  private publishHaDiscoveryForDevice(reading: IncomingDeviceReading): void {
    const device: HaDiscoveryConfig = {
      deviceId: reading.identifier,
      deviceKind: "tilt",
      name: `Tilt ${reading.identifier}`,
      identifier: reading.identifier,
      uniqueId: `tilt_${reading.identifier.toLowerCase()}`,
    };
    this.publishHaDiscovery(device);
  }
}

export const tiltMqttClient = new TiltMqttClient();
