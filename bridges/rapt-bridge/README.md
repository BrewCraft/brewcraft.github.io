# RAPT Bridge

Bridge service for connecting RAPT Pill devices to BrewCraft via WebSocket and HTTP API.

## Installation

```bash
cd bridges/rapt-bridge
npm install
npm run build
npm start
```

For development:
```bash
npm run dev
```

## RAPT OAuth App Setup

1. Log in to [RAPT Portal](https://app.rapt.io/)
2. Go to **Settings** → **Developer** → **OAuth Applications**
3. Click **Create New Application**
4. Fill in:
   - **Name**: BrewCraft Bridge
   - **Redirect URI**: `http://localhost:3093/callback` (not used for client credentials)
   - **Scopes**: `read:devices`, `read:telemetry`
5. Save and copy **Client ID** and **Client Secret**

## Configuration

Create a `.env` file or set environment variables:

```env
# Required - from RAPT OAuth application
RAPT_CLIENT_ID=your_client_id
RAPT_CLIENT_SECRET=your_client_secret

# Optional - API endpoint (default: https://api.rapt.io)
RAPT_API_BASE=https://api.rapt.io

# Optional - Poll interval in ms (default: 60000)
RAPT_POLL_INTERVAL=60000

# Optional - Bridge HTTP/WS port (default: 3093)
RAPT_BRIDGE_PORT=3093

# Optional - Regex filter for device ID or name
RAPT_DEVICE_FILTER=^pill-

# Optional - Deduplication window in ms (default: 120000)
RAPT_DEDUP_WINDOW=120000
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check with token status |
| GET | `/devices` | List synced devices with last telemetry |
| GET | `/readings?since=&limit=` | Historical readings |
| POST | `/sync` | Trigger immediate device poll |
| WS | `/stream` | Real-time reading WebSocket |

### WebSocket Messages

```json
{
  "type": "reading",
  "payload": {
    "device_id": "pill-abc123",
    "gravity": 1.045,
    "temperature": 20.5,
    "battery": 85,
    "rssi": -65,
    "timestamp": 1699999999999,
    "status": "connected"
  }
}
```

## Systemd Service

Create `/etc/systemd/system/rapt-bridge.service`:

```ini
[Unit]
Description=RAPT Bridge for BrewCraft
After=network.target

[Service]
Type=simple
User=brewcraft
WorkingDirectory=/opt/brewcraft/bridges/rapt-bridge
EnvironmentFile=/opt/brewcraft/bridges/rapt-bridge/.env
ExecStart=/usr/bin/node dist/index.js
Restart=on-failure
RestartSec=10
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable rapt-bridge
sudo systemctl start rapt-bridge
sudo journalctl -u rapt-bridge -f
```

## Docker

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY dist ./dist
EXPOSE 3093
CMD ["node", "dist/index.js"]
```

Build and run:

```bash
docker build -t rapt-bridge .
docker run -d --name rapt-bridge \
  --env-file .env \
  -p 3093:3093 \
  rapt-bridge
```

## Troubleshooting

- **401 Unauthorized**: Check `RAPT_CLIENT_ID` and `RAPT_CLIENT_SECRET`
- **No devices**: Verify OAuth scopes include `read:devices` and `read:telemetry`
- **WebSocket not connecting**: Ensure CORS allows your origin (localhost:* and file://)
- **High CPU**: Increase `RAPT_POLL_INTERVAL` or add `RAPT_DEVICE_FILTER`
