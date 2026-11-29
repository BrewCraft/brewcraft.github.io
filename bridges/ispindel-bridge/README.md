# iSpindel Bridge

Bridge service for receiving telemetry from iSpindel hydrometers via HTTP and UDP, and exposing data via WebSocket for the BrewCraft fermentation monitor.

## Installation

```bash
cd bridges/ispindel-bridge
npm install
npm run build
```

## Configuration

Environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `ISPINDEL_HTTP_PORT` | `3091` | HTTP server port for POST /data and WebSocket |
| `ISPINDEL_UDP_PORT` | *(optional)* | UDP port for receiving iSpindel packets |
| `ISPINDEL_AUTH_TOKEN` | *(optional)* | Bearer token required for HTTP POST /data |
| `ISPINDEL_DEDUP_WINDOW` | `60000` | Deduplication window in ms (same device within window ignored) |
| `ISPINDEL_MAX_AGE` | `3600000` | Max age in ms before device considered stale |
| `ISPINDEL_ALLOWED_NAMES` | *(optional)* | Comma-separated list of allowed device names |

## iSpindel Configuration

Configure your iSpindel device to send data to this bridge:

1. **HTTP Mode**: Set the iSpindel server URL to `http://<bridge-ip>:3091/data`
   - Method: POST
   - Content-Type: application/json
   - If `ISPINDEL_AUTH_TOKEN` is set, add header `X-Auth-Token: <token>`

2. **UDP Mode**: Set the iSpindel server IP to the bridge IP and port to `3092` (or `ISPINDEL_UDP_PORT`)

Example iSpindel JSON payload:
```json
{
  "name": "iSpindel-001",
  "ID": "12345678",
  "angle": 45.2,
  "temperature": 20.5,
  "temp_units": "C",
  "battery": 4.1,
  "gravity": 12.5,
  "interval": 900,
  "RSSI": -45
}
```

## Running

### Development
```bash
npm run dev
```

### Production
```bash
npm run build
npm start
```

### Systemd Service

Create `/etc/systemd/system/ispindel-bridge.service`:

```ini
[Unit]
Description=iSpindel Bridge
After=network.target

[Service]
Type=simple
WorkingDirectory=/path/to/bridges/ispindel-bridge
ExecStart=/usr/bin/node dist/index.js
Environment=ISPINDEL_HTTP_PORT=3091
Environment=ISPINDEL_UDP_PORT=3092
Environment=ISPINDEL_AUTH_TOKEN=your-secret-token
Restart=on-failure
RestartSec=5
User=brewcraft

[Install]
WantedBy=multi-user.target
```

Enable and start:
```bash
sudo systemctl daemon-reload
sudo systemctl enable ispindel-bridge
sudo systemctl start ispindel-bridge
```

## API Endpoints

- `POST /data` - Receive iSpindel JSON payload
- `GET /health` - Bridge health status
- `GET /devices` - List connected devices
- `GET /readings?since=<ms>&limit=<n>` - Recent readings
- `WS /stream` - Real-time WebSocket stream

### WebSocket Messages

**Incoming (server → client):**
```json
{ "type": "reading", "data": { ...IncomingDeviceReading } }
{ "type": "health", "data": { ...BridgeHealth } }
{ "type": "devices", "data": [ ...BridgeDevice ] }
```

## Formula

The bridge applies the official iSpindel formula:
- Angle → Plato: `Plato = -0.00031 * angle² + 0.058 * angle + 0.5` (approximation)
- Plato → SG: ASBC polynomial inversion via `platoToSg()`
- Temperature: Converted to °C if `temp_units` is "F"
