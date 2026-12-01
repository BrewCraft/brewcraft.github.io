# iSpindel Bridge Firmware

ESP32 firmware for receiving iSpindel data via HTTP and UDP, bridging to MQTT/Home Assistant.

## Hardware Requirements

- ESP32 DevKit (ESP32-WROOM-32 or ESP32-WROVER)
- iSpindel device(s)

## Features

- HTTP `/data` endpoint for iSpindel POST requests
- UDP listener on port 9501 for iSpindel UDP packets
- Publishes angle, temperature, gravity, battery, RSSI, voltage to MQTT
- Home Assistant MQTT Discovery support
- WiFiManager captive portal for configuration
- OTA updates via ArduinoOTA
- NVS persistent configuration
- JSON REST API for configuration

## iSpindel Configuration

Configure your iSpindel to send data to the bridge:

### HTTP Mode
- **Server**: Bridge IP address
- **Port**: 80
- **Path**: `/data`
- **Interval**: As desired (e.g., 900s)

### UDP Mode
- **Server**: Bridge IP address
- **Port**: 9501
- **Interval**: As desired

## Building

```bash
# From firmware root
pio run -e ispindel-bridge

# Upload
pio run -e ispindel-bridge -t upload

# Monitor
pio run -e ispindel-bridge -t monitor
```

## Configuration

1. Power on the ESP32
2. Connect to WiFi network `brew-bridge-XXXXXX` (password: `brewbridge`)
3. Open http://192.168.4.1 in browser
4. Configure WiFi, MQTT, and Home Assistant settings
5. Save - device will reboot and connect

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/data` | Receive iSpindel JSON data |
| GET | `/info` | Device information |
| GET | `/config` | Get current configuration |
| POST | `/config` | Update configuration |
| POST | `/update` | OTA update (use ArduinoOTA instead) |

## MQTT Topics

Base topic: `brewbridge/{device_id}/`

| Topic | Description |
|-------|-------------|
| `status` | Device status (online/offline) |
| `angle/{device_id}` | Angle in degrees |
| `temperature/{device_id}` | Temperature in °C |
| `gravity/{device_id}` | Specific gravity in Plato |
| `battery/{device_id}` | Battery percentage |
| `rssi/{device_id}` | Signal strength in dBm |
| `voltage/{device_id}` | Battery voltage |
| `interval/{device_id}` | Reporting interval in seconds |
| `sensor/{device_id}/state` | Combined JSON state |

## Data Format

### HTTP POST /data
```json
{
  "name": "iSpindel001",
  "ID": "12345678",
  "angle": 45.2,
  "temperature": 20.5,
  "gravity": 12.5,
  "battery": 85.0,
  "RSSI": -55,
  "interval": 900,
  "sleep": 0,
  "token": "",
  "voltage": 4.1,
  "version": "7.0.0",
  "hw_version": "6.0"
}
```

### MQTT State
```json
{
  "name": "iSpindel001",
  "ID": "12345678",
  "angle": 45.2,
  "temperature": 20.5,
  "gravity": 12.5,
  "battery": 85.0,
  "RSSI": -55,
  "interval": 900,
  "sleep": 0,
  "token": "",
  "voltage": 4.1,
  "version": "7.0.0",
  "hw_version": "6.0",
  "timestamp": 1234567890,
  "bridge_id": "ABCD1234",
  "bridge_ip": "192.168.1.100"
}
```

## Home Assistant Discovery

Enable in config portal. Creates sensors for:
- Angle (°)
- Temperature (°C)
- Gravity (°P)
- Battery (%)
- RSSI (dBm)
- Voltage (V)

## Pinout

No special wiring needed - uses ESP32 WiFi only.

## Troubleshooting

- **iSpindel not connecting**: Check IP/port, firewall, WiFi signal
- **MQTT not connecting**: Check broker IP/port, credentials, firewall
- **WiFi fails**: Use config portal to re-enter credentials
- **OTA fails**: Ensure ESP32 and computer on same network

## License

MIT
