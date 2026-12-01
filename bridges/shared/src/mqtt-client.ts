import mqtt, { MqttClient, IClientOptions, IClientSubscribeOptions, IPublishPacket } from "mqtt";
import type { IncomingDeviceReading, BridgeHealth, BridgeStatus, DeviceKind } from "./types.js";

export interface MqttConfig {
  brokerUrl: string;
  username?: string;
  password?: string;
  clientIdPrefix: string;
  haDiscoveryEnabled: boolean;
  haDiscoveryPrefix: string;
  tlsCa?: string;
  tlsCert?: string;
  tlsKey?: string;
  reconnectPeriod?: number;
  connectTimeout?: number;
}

export interface HaDiscoveryDeviceConfig {
  identifiers: string[];
  name: string;
  model: string;
  manufacturer: string;
  sw_version: string;
}

export interface HaDiscoveryConfig {
  deviceId: string;
  deviceKind: DeviceKind;
  name: string;
  identifier: string;
  uniqueId: string;
}

export interface HaSensorConfig {
  name: string;
  uniqueId: string;
  device: HaDiscoveryDeviceConfig;
  stateTopic: string;
  deviceClass: string;
  unitOfMeasurement: string;
  valueTemplate: string;
  jsonAttributesTopic?: string;
  availabilityTopic?: string;
  availabilityTemplate?: string;
  payloadAvailable?: string;
  payloadNotAvailable?: string;
}

const DEFAULT_CONFIG: Required<Omit<MqttConfig, "username" | "password" | "tlsCa" | "tlsCert" | "tlsKey">> = {
  brokerUrl: "mqtt://localhost:1883",
  clientIdPrefix: "brewcraft",
  haDiscoveryEnabled: true,
  haDiscoveryPrefix: "homeassistant",
  reconnectPeriod: 5000,
  connectTimeout: 30000,
};

export class MqttClientWrapper {
  private client: MqttClient | null = null;
  private config: Required<Omit<MqttConfig, "username" | "password" | "tlsCa" | "tlsCert" | "tlsKey">> & Partial<Pick<MqttConfig, "username" | "password" | "tlsCa" | "tlsCert" | "tlsKey">>;
  private status: BridgeStatus = "disconnected";
  private statusHandlers = new Set<(status: BridgeStatus) => void>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private clientId: string;
  private connected = false;
  private pendingPublishes: Array<{ topic: string; payload: string; options?: mqtt.IClientPublishOptions }> = [];

  constructor(config: MqttConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.clientId = `${this.config.clientIdPrefix}-${Math.random().toString(36).substring(2, 9)}`;
  }

  private getClientOptions(): IClientOptions {
    const options: IClientOptions = {
      clientId: this.clientId,
      clean: true,
      reconnectPeriod: this.config.reconnectPeriod,
      connectTimeout: this.config.connectTimeout,
      keepalive: 60,
      reschedulePings: true,
      protocolVersion: 4,
    };

    if (this.config.username) {
      options.username = this.config.username;
    }
    if (this.config.password) {
      options.password = this.config.password;
    }
    if (this.config.tlsCa || this.config.tlsCert || this.config.tlsKey) {
      options.protocol = "mqtts";
      if (this.config.tlsCa) options.ca = this.config.tlsCa;
      if (this.config.tlsCert) options.cert = this.config.tlsCert;
      if (this.config.tlsKey) options.key = this.config.tlsKey;
      options.rejectUnauthorized = false;
    }

    return options;
  }

  private setStatus(status: BridgeStatus): void {
    if (this.status !== status) {
      this.status = status;
      this.statusHandlers.forEach((h) => h(status));
    }
  }

  connect(): Promise<void> {
    if (this.client?.connected) {
      return Promise.resolve();
    }

    this.setStatus("connecting");

    return new Promise((resolve, reject) => {
      try {
        this.client = mqtt.connect(this.config.brokerUrl, this.getClientOptions());

        this.client.on("connect", () => {
          this.connected = true;
          this.setStatus("connected");
          this.flushPendingPublishes();
          resolve();
        });

        this.client.on("reconnect", () => {
          this.setStatus("connecting");
        });

        this.client.on("close", () => {
          this.connected = false;
          this.setStatus("disconnected");
        });

        this.client.on("error", (err) => {
          this.setStatus("error");
          if (!this.connected) {
            reject(err);
          }
        });

        this.client.on("offline", () => {
          this.connected = false;
          this.setStatus("disconnected");
        });
      } catch (err) {
        this.setStatus("error");
        reject(err);
      }
    });
  }

  disconnect(): Promise<void> {
    return new Promise((resolve) => {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      if (this.client) {
        this.client.end(true, {}, () => {
          this.client = null;
          this.connected = false;
          this.setStatus("disconnected");
          resolve();
        });
      } else {
        resolve();
      }
    });
  }

  private flushPendingPublishes(): void {
    while (this.pendingPublishes.length > 0) {
      const { topic, payload, options } = this.pendingPublishes.shift()!;
      this.publishInternal(topic, payload, options);
    }
  }

  private publishInternal(topic: string, payload: string, options?: mqtt.IClientPublishOptions): void {
    if (!this.client || !this.connected) {
      this.pendingPublishes.push({ topic, payload, options });
      return;
    }
    this.client.publish(topic, payload, { qos: 1, retain: false, ...options }, (err) => {
      if (err) {
        console.error(`MQTT publish error on ${topic}:`, err);
      }
    });
  }

  publish(topic: string, payload: unknown, options?: mqtt.IClientPublishOptions): void {
    const message = typeof payload === "string" ? payload : JSON.stringify(payload);
    this.publishInternal(topic, message, options);
  }

  async publishWithQoS(topic: string, payload: unknown, qos: 0 | 1 | 2 = 1, retain = false): Promise<void> {
    return new Promise((resolve, reject) => {
      const message = typeof payload === "string" ? payload : JSON.stringify(payload);
      if (!this.client || !this.connected) {
        this.pendingPublishes.push({ topic, payload: message, options: { qos, retain } });
        resolve();
        return;
      }
      this.client.publish(topic, message, { qos, retain }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  subscribe(topic: string, options?: IClientSubscribeOptions): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.client || !this.connected) {
        reject(new Error("MQTT client not connected"));
        return;
      }
      this.client.subscribe(topic, options, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  unsubscribe(topic: string): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.client || !this.connected) {
        reject(new Error("MQTT client not connected"));
        return;
      }
      this.client.unsubscribe(topic, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  onStatusChange(handler: (status: BridgeStatus) => void): () => void {
    this.statusHandlers.add(handler);
    handler(this.status);
    return () => this.statusHandlers.delete(handler);
  }

  getStatus(): BridgeStatus {
    return this.status;
  }

  isConnected(): boolean {
    return this.connected && this.client?.connected === true;
  }

  getClientId(): string {
    return this.clientId;
  }

  getBaseTopic(bridgeType: string): string {
    return `${this.config.clientIdPrefix}/${bridgeType}`;
  }

  getReadingTopic(bridgeType: string, identifier: string): string {
    return `${this.getBaseTopic(bridgeType)}/${identifier}/reading`;
  }

  getHealthTopic(bridgeType: string): string {
    return `${this.getBaseTopic(bridgeType)}/health`;
  }

  getStatusTopic(bridgeType: string): string {
    return `${this.getBaseTopic(bridgeType)}/status`;
  }

  getAvailabilityTopic(bridgeType: string): string {
    return `${this.getBaseTopic(bridgeType)}/availability`;
  }

  publishReading(bridgeType: string, reading: IncomingDeviceReading): void {
    const topic = this.getReadingTopic(bridgeType, reading.identifier);
    this.publish(topic, reading);
  }

  publishHealth(bridgeType: string, health: BridgeHealth): void {
    const topic = this.getHealthTopic(bridgeType);
    this.publish(topic, health);
  }

  /** Publish bridge-level HA Discovery (connectivity sensor for the bridge itself) */
  publishBridgeDiscovery(bridgeType: string): void {
    const device: HaDiscoveryConfig = {
      deviceId: `bridge_${bridgeType}`,
      deviceKind: "bridge",
      name: `BrewCraft ${bridgeType.charAt(0).toUpperCase() + bridgeType.slice(1)} Bridge`,
      identifier: `bridge_${bridgeType}`,
      uniqueId: `brewcraft_bridge_${bridgeType}`,
    };
    this.publishHaDiscovery(device);
  }

  publishAvailability(bridgeType: string, available: boolean): void {
    const topic = this.getAvailabilityTopic(bridgeType);
    this.publish(topic, available ? "online" : "offline", { retain: true });
  }

  publishStatus(bridgeType: string, status: BridgeStatus): void {
    const topic = this.getStatusTopic(bridgeType);
    this.publish(topic, { status, timestamp: new Date().toISOString() }, { retain: true });
  }

  private createHaDeviceConfig(device: HaDiscoveryConfig): HaDiscoveryDeviceConfig {
    return {
      identifiers: [device.uniqueId],
      name: device.name,
      model: device.deviceKind === "tilt" ? "Tilt Hydrometer" : device.deviceKind === "ispindel" ? "iSpindel" : "RAPT Pill",
      manufacturer: device.deviceKind === "tilt" ? "Tilt" : device.deviceKind === "ispindel" ? "iSpindel" : "RAPT",
      sw_version: device.identifier,
    };
  }

  generateHaDiscoveryConfig(device: HaDiscoveryConfig): HaSensorConfig[] {
    const baseTopic = `${this.getBaseTopic(device.deviceKind)}/${device.identifier}`;
    const sensors: HaSensorConfig[] = [];

    const deviceConfig = this.createHaDeviceConfig(device);

    const gravitySensor: HaSensorConfig = {
      name: `${device.name} Gravity`,
      uniqueId: `${device.uniqueId}_gravity`,
      device: deviceConfig,
      stateTopic: `${baseTopic}/reading`,
      deviceClass: "specific_gravity",
      unitOfMeasurement: "SG",
      valueTemplate: "{{ value_json.gravity }}",
      jsonAttributesTopic: `${baseTopic}/reading`,
      availabilityTopic: this.getAvailabilityTopic(device.deviceKind),
      availabilityTemplate: "{{ value }}",
      payloadAvailable: "online",
      payloadNotAvailable: "offline",
    };
    sensors.push(gravitySensor);

    const tempSensor: HaSensorConfig = {
      name: `${device.name} Temperature`,
      uniqueId: `${device.uniqueId}_temperature`,
      device: deviceConfig,
      stateTopic: `${baseTopic}/reading`,
      deviceClass: "temperature",
      unitOfMeasurement: "°C",
      valueTemplate: "{{ value_json.temperatureC }}",
      jsonAttributesTopic: `${baseTopic}/reading`,
      availabilityTopic: this.getAvailabilityTopic(device.deviceKind),
      availabilityTemplate: "{{ value }}",
      payloadAvailable: "online",
      payloadNotAvailable: "offline",
    };
    sensors.push(tempSensor);

    if (device.deviceKind === "tilt" || device.deviceKind === "ispindel") {
      const batterySensor: HaSensorConfig = {
        name: `${device.name} Battery`,
        uniqueId: `${device.uniqueId}_battery`,
        device: deviceConfig,
        stateTopic: `${baseTopic}/reading`,
        deviceClass: "voltage",
        unitOfMeasurement: "V",
        valueTemplate: "{{ value_json.batteryV }}",
        jsonAttributesTopic: `${baseTopic}/reading`,
        availabilityTopic: this.getAvailabilityTopic(device.deviceKind),
        availabilityTemplate: "{{ value }}",
        payloadAvailable: "online",
        payloadNotAvailable: "offline",
      };
      sensors.push(batterySensor);

      const rssiSensor: HaSensorConfig = {
        name: `${device.name} RSSI`,
        uniqueId: `${device.uniqueId}_rssi`,
        device: deviceConfig,
        stateTopic: `${baseTopic}/reading`,
        deviceClass: "signal_strength",
        unitOfMeasurement: "dBm",
        valueTemplate: "{{ value_json.rssi }}",
        jsonAttributesTopic: `${baseTopic}/reading`,
        availabilityTopic: this.getAvailabilityTopic(device.deviceKind),
        availabilityTemplate: "{{ value }}",
        payloadAvailable: "online",
        payloadNotAvailable: "offline",
      };
      sensors.push(rssiSensor);
    }

    if (device.deviceKind === "ispindel") {
      const angleSensor: HaSensorConfig = {
        name: `${device.name} Angle`,
        uniqueId: `${device.uniqueId}_angle`,
        device: deviceConfig,
        stateTopic: `${baseTopic}/reading`,
        deviceClass: "angle",
        unitOfMeasurement: "°",
        valueTemplate: "{{ value_json.angle }}",
        jsonAttributesTopic: `${baseTopic}/reading`,
        availabilityTopic: this.getAvailabilityTopic(device.deviceKind),
        availabilityTemplate: "{{ value }}",
        payloadAvailable: "online",
        payloadNotAvailable: "offline",
      };
      sensors.push(angleSensor);
    }

    return sensors;
  }

  publishHaDiscovery(device: HaDiscoveryConfig): void {
    if (!this.config.haDiscoveryEnabled) return;

    const sensors = this.generateHaDiscoveryConfig(device);

    for (const sensor of sensors) {
      const discoveryTopic = `${this.config.haDiscoveryPrefix}/sensor/${sensor.uniqueId}/config`;
      this.publish(discoveryTopic, sensor, { retain: true });
    }

    const deviceConfigTopic = `${this.config.haDiscoveryPrefix}/device/${device.uniqueId}/config`;
    const deviceConfig = this.createHaDeviceConfig(device);
    this.publish(deviceConfigTopic, deviceConfig, { retain: true });
  }
}

export function createMqttConfigFromEnv(prefix: string = ""): MqttConfig {
  const envPrefix = prefix ? `${prefix}_` : "";
  return {
    brokerUrl: process.env[`${envPrefix}MQTT_BROKER_URL`] ?? "mqtt://localhost:1883",
    username: process.env[`${envPrefix}MQTT_USERNAME`],
    password: process.env[`${envPrefix}MQTT_PASSWORD`],
    clientIdPrefix: process.env[`${envPrefix}MQTT_CLIENT_ID_PREFIX`] ?? "brewcraft",
    haDiscoveryEnabled: process.env[`${envPrefix}HA_DISCOVERY_ENABLED`] !== "false",
    haDiscoveryPrefix: process.env[`${envPrefix}HA_DISCOVERY_PREFIX`] ?? "homeassistant",
    tlsCa: process.env[`${envPrefix}MQTT_TLS_CA`],
    tlsCert: process.env[`${envPrefix}MQTT_TLS_CERT`],
    tlsKey: process.env[`${envPrefix}MQTT_TLS_KEY`],
    reconnectPeriod: Number(process.env[`${envPrefix}MQTT_RECONNECT_PERIOD`]) || 5000,
    connectTimeout: Number(process.env[`${envPrefix}MQTT_CONNECT_TIMEOUT`]) || 30000,
  };
}
