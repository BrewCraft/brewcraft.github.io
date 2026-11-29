# Tilt Hydrometer Bridge

Local BLE-to-HTTP bridge for Tilt Hydrometers. Scans for Tilt iBeacon advertisements via Bluetooth LE and exposes readings through a REST API and WebSocket stream for the BrewCraft frontend.

## Features

- **BLE Scanning**: Uses `@abandonware/noble` (Node.js) for continuous background scanning
- **iBeacon Parsing**: Decodes Apple iBeacon manufacturer data (Company ID 0x004C)
- **16 Tilt Colors**: Supports all known Tilt Hydrometer UUIDs (Red, Green, Black, Purple, Orange, Blue, Yellow, Pink, Teal, Lime, Grey, White, Maroon, Navy, Olive, Coral)
- **Real-time Stream**: WebSocket `/stream` pushes `IncomingDeviceReading` in real-time
- **Deduplication**: 30-second configurable window per color
- **Calibration**: Per-color gravity/temperature offsets via `/calibrate`
- **CORS**: Configured for `localhost:*` and `file://` (standalone mode)

## Installation

```bash
cd bridges/tilt-bridge
npm install
npm run build
```

## Configuration

Environment variables (all optional with defaults):

| Variable | Default | Description |
|----------|---------|-------------|
| `TILT_BRIDGE_PORT` | `3090` | HTTP/WebSocket server port |
| `TILT_BLE_ADAPTER` | `noble` | BLE adapter: `noble` (Node.js) or `webbluetooth` (browser) |
| `TILT_SCAN_INTERVAL` | `5000` | Scan cycle interval in ms (noble) |
| `TILT_DEDUP_WINDOW` | `30000` | Deduplication window in ms per color |
| `TILT_ALLOWED_COLORS` | (all) | Comma-separated list of allowed colors (e.g., `Red,Green,Black`) |

## Usage

```bash
# Development with auto-reload
npm run dev

# Production
npm run build && npm start
```

### Docker (optional)

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY dist ./dist
EXPOSE 3090
CMD ["node", "dist/index.js"]
```

### Systemd Service

Create `/etc/systemd/system/tilt-bridge.service`:

```ini
[Unit]
Description=Tilt Hydrometer Bridge
After=bluetooth.target network.target
Requires=bluetooth.target

[Service]
Type=simple
User=brewcraft
WorkingDirectory=/opt/brewcraft/bridges/tilt-bridge
ExecStart=/usr/bin/node dist/index.js
Restart=on-failure
RestartSec=5
Environment=TILT_BRIDGE_PORT=3090
Environment=TILT_BLE_ADAPTER=noble
Environment=TILT_SCAN_INTERVAL=5000
Environment=TILT_DEDUP_WINDOW=30000
# Environment=TILT_ALLOWED_COLORS=Red,Green,Black

# Bluetooth permissions
CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_RAW
AmbientCapabilities=CAP_NET_ADMIN CAP_NET_RAW

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now tilt-bridge
sudo journalctl -u tilt-bridge -f
```

## API Endpoints

### GET `/health`
```json
{
  "status": "ok",
  "bridge": "tilt",
  "version": "1.0.0",
  "uptime": 123456,
  "connectedDevices": 2
}
```

### GET `/devices`
```json
[
  {
    "id": "Red",
    "label": "Tilt Red",
    "kind": "tilt",
    "identifier": "Red",
    "lastSeen": "2026-01-15T10:30:00.000Z",
    "lastReading": { ... },
    "status": "active",
    "offsets": { "gravityOffset": 0.001, "tempOffsetC": -0.5 }
  }
]
```

### GET `/readings?since=2026-01-15T10:00:00Z&limit=50`
Returns array of recent `IncomingDeviceReading`.

### WS `/stream`
WebSocket connection pushing `IncomingDeviceReading` JSON messages in real-time.

### POST `/calibrate`
```json
{
  "color": "Red",
  "gravityOffset": 0.001,
  "tempOffsetC": -0.5
}
```

## Tilt iBeacon Format

- **Company ID**: 0x004C (Apple)
- **UUID**: 16-byte color identifier (see `TILT_UUID_COLOR_MAP`)
- **Major**: Temperature in °F (×10 on Tilt Pro)
- **Minor**: Specific Gravity × 1000 (×10000 on Tilt Pro)
- **TX Power**: Calibrated RSSI at 1m

## Frontend Integration

The BrewCraft frontend auto-discovers the bridge via health check on `localhost:3090`. When available, it registers the bridge client implementing `DeviceIngestionBridge` for automatic fermentation monitoring.

## Troubleshooting

### Bluetooth Permissions (Linux)
```bash
sudo usermod -a -G bluetooth $USER
sudo setcap cap_net_raw,cap_net_admin+eip $(which node)
```

### Noble Issues
- Ensure `bluez` and `libbluetooth-dev` are installed
- Run with `sudo` if not using capabilities
- Check `hciconfig hci0 up` to enable adapter

### No Devices Found
- Verify Tilt is broadcasting (LED blinking)
- Check `bluetoothctl scan on` to see raw advertisements
- Ensure no other app is exclusively using the adapter

## License

MIT
