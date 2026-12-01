# Tilt Bridge Firmware

ESP32 firmware for bridging Tilt hydrometers to MQTT/Home Assistant.

## Hardware Requirements

- ESP32 DevKit (ESP32-WROOM-32 or ESP32-WROVER)
- Tilt Hydrometer(s) - any color

## Features

- Scans for all 16 Tilt colors simultaneously using NimBLE
- Publishes gravity, temperature, RSSI to MQTT
- Home Assistant MQTT Discovery support
- WiFiManager captive portal for configuration
- OTA updates via ArduinoOTA
- NVS persistent configuration
- HTTP bridge endpoint for Brewfather integration

## Tilt UUIDs Supported

| Color | UUID |
|-------|------|
| Red | a495bb10c5b14b44b5121370f02d74de |
| Green | a495bb20c5b14b44b5121370f02d74de |
| Black | a495bb30c5b14b44b5121370f02d74de |
| Purple | a495bb40c5b14b44b5121370f02d74de |
| Orange | a495bb50c5b14b44b5121370f02d74de |
| Blue | a495bb60c5b14b44b5121370f02d74de |
| Yellow | a495bb70c5b14b44b5121370f02d74de |
| Pink | a495bb80c5b14b44b5121370f02d74de |
| Teal | a495bb90c5b14b44b5121370f02d74de |
| Grey | a495bba0c5b14b44b5121370f02d74de |
| White | a495bbb0c5b14b44b5121370f02d74de |
| Light Blue | a495bbc0c5b14b44b5121370f02d74de |
| Light Green | a495bbd0c5b14b44b5121370f02d74de |
| Light Pink | a495bbe0c5b14b44b5121370f02d74de |
| Light Yellow | a495bbf0c5b14b44b5121370f02d74de |
| Pro (Black) | a495bb00c5b14b44b5121370f02d74de |

## Building

```bash
# From firmware root
pio run -e tilt-bridge

# Upload
pio run -e tilt-bridge -t upload

# Monitor
pio run -e tilt-bridge -t monitor
```

## Configuration

1. Power on the ESP32
2. Connect to WiFi network `brew-bridge-XXXXXX` (password: `brewbridge`)
3. Open http://192.168.4.1 in browser
4. Configure WiFi, MQTT, and Home Assistant settings
5. Save - device will reboot and connect

## MQTT Topics

Base topic: `brewbridge/{device_id}/`

| Topic | Description |
|-------|-------------|
| `status` | Device status (online/offline) |
| `gravity/{color}` | Specific gravity in Plato |
| `temperature/{color}` | Temperature in °C |
| `rssi/{color}` | Signal strength in dBm |
| `battery/{color}` | Estimated battery % |
| `sensor/{color}/state` | Combined JSON state |

## Home Assistant Discovery

Enable in config portal. Creates sensors for:
- Gravity (°P)
- Temperature (°C)
- Battery (%)
- RSSI (dBm)

## Data Format

```json
{
  "device_id": "ABCD1234",
  "tilt_color": "Red",
  "uuid": "a495bb10c5b14b44b5121370f02d74de",
  "gravity": 1.050,
  "temperature": 20.0,
  "temperature_f": 68.0,
  "rssi": -45,
  "tx_power": -20,
  "major": 1050,
  "minor": 68,
  "timestamp": 1234567890,
  "uptime": 3600000,
  "wifi_rssi": -50,
  "free_heap": 200000
}
```

## Pinout

No special wiring needed - uses ESP32 internal Bluetooth.

## Troubleshooting

- **No Tilt found**: Ensure Tilt is active (floating in liquid), reduce distance
- **MQTT not connecting**: Check broker IP/port, credentials, firewall
- **WiFi fails**: Use config portal to re-enter credentials
- **OTA fails**: Ensure ESP32 and computer on same network

## License

MIT
