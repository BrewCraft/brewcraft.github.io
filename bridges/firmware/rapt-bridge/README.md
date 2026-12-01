# RAPT Bridge Firmware

ESP32 firmware for polling RAPT IoT devices and batches, bridging to MQTT/Home Assistant.

## Hardware Requirements

- ESP32 DevKit (ESP32-WROOM-32 or ESP32-WROVER)
- RAPT IoT devices (Pill, Temperature Controller, etc.)

## Features

- OAuth2 authentication with RAPT API
- Polls devices (temperature, gravity, battery, RSSI)
- Polls batches (OG, FG, ABV, status, yeast)
- Publishes to MQTT with Home Assistant Discovery
- WiFiManager captive portal for configuration
- OTA updates via ArduinoOTA
- NVS persistent configuration
- Automatic token refresh

## RAPT API Configuration

You need a RAPT account with IoT devices. Configure in the web portal:
- **Username**: Your RAPT account email
- **Password**: Your RAPT account password

## Building

```bash
# From firmware root
pio run -e rapt-bridge

# Upload
pio run -e rapt-bridge -t upload

# Monitor
pio run -e rapt-bridge -t monitor
```

## Configuration

1. Power on the ESP32
2. Connect to WiFi network `brew-bridge-XXXXXX` (password: `brewbridge`)
3. Open http://192.168.4.1 in browser
4. Configure WiFi, MQTT, and RAPT credentials
5. Save - device will reboot and connect

## MQTT Topics

Base topic: `brewbridge/{device_id}/`

### Device Topics
| Topic | Description |
|-------|-------------|
| `status` | Bridge status (online/offline) |
| `device/{id}/state` | Full device JSON state |
| `device/{id}/temperature` | Current temperature °C |
| `device/{id}/target_temperature` | Target temperature °C |
| `device/{id}/gravity` | Specific gravity °P |
| `device/{id}/battery` | Battery percentage |
| `device/{id}/rssi` | Signal strength dBm |
| `device/{id}/online` | ON/OFF |
| `device/{id}/name` | Device name |
| `device/{id}/type` | Device type |

### Batch Topics
| Topic | Description |
|-------|-------------|
| `batch/{id}/state` | Full batch JSON state |
| `batch/{id}/og` | Original gravity °P |
| `batch/{id}/fg` | Final gravity °P |
| `batch/{id}/abv` | Alcohol by volume % |
| `batch/{id}/name` | Batch name |
| `batch/{id}/status` | Batch status |
| `batch/{id}/yeast` | Yeast strain |
| `batch/{id}/device_id` | Associated device ID |

## Data Format

### Device State
```json
{
  "id": "device-123",
  "name": "Fermenter 1",
  "type": "temperature_controller",
  "temperature": 19.5,
  "target_temperature": 18.0,
  "gravity": 12.3,
  "battery": 85.0,
  "rssi": -55,
  "online": true,
  "last_seen": 1234567890,
  "timestamp": 1234567890,
  "bridge_id": "ABCD1234",
  "bridge_ip": "192.168.1.100"
}
```

### Batch State
```json
{
  "id": "batch-456",
  "name": "IPA Batch #1",
  "status": "fermenting",
  "og": 15.2,
  "fg": 3.5,
  "abv": 5.2,
  "yeast": "US-05",
  "start_date": 1234567890,
  "device_id": "device-123",
  "timestamp": 1234567890,
  "bridge_id": "ABCD1234",
  "bridge_ip": "192.168.1.100"
}
```

## Home Assistant Discovery

Enable in config portal. Creates sensors for:

### Devices
- Temperature (°C)
- Target Temperature (°C)
- Gravity (°P)
- Battery (%)
- RSSI (dBm)
- Online (binary sensor)

### Batches
- OG (°P)
- FG (°P)
- ABV (%)

## Polling Intervals

- Devices: Every 60 seconds
- Batches: Every 5 minutes
- Token Refresh: Automatic (5 min before expiry)
- HA Discovery: Every 5 minutes

## Pinout

No special wiring needed - uses ESP32 WiFi only.

## Troubleshooting

- **Authentication fails**: Check RAPT username/password in config portal
- **No devices found**: Ensure devices are claimed in RAPT app
- **MQTT not connecting**: Check broker IP/port, credentials, firewall
- **WiFi fails**: Use config portal to re-enter credentials
- **OTA fails**: Ensure ESP32 and computer on same network

## License

MIT
