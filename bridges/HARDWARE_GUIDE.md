# BrewCraft Bridges — Hardware Installation & Configuration Guide

---

## 1. Overview

### Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           BREWCRAFT ECOSYSTEM                               │
└─────────────────────────────────────────────────────────────────────────────┘

     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
     │  Tilt        │     │  iSpindel    │     │  RAPT Pill   │
     │  Hydrometer  │     │  Hydrometer  │     │              │
     │  (BLE iBeacon)│    │  (HTTP/UDP)  │     │  (REST/OAuth2)│
     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
            │                    │                    │
            ▼                    ▼                    ▼
     ┌─────────────────────────────────────────────────────────────────┐
     │                      BRIDGES (Node.js / ESP32)                  │
     │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
     │  │ Tilt Bridge  │  │ iSpindel     │  │ RAPT Bridge  │          │
     │  │ • BLE Scan   │  │ Bridge       │  │ • OAuth2     │          │
     │  │ • Noble BLE  │  │ • HTTP POST  │  │ • Polling    │          │
     │  │ • Web BT     │  │ • UDP Listen │  │ • Token Mgmt │          │
     │  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘          │
     └─────────┼─────────────────┼─────────────────┼──────────────────┘
               │                 │                 │
               │     MQTT (1883 / 9001 WS)         │
               └─────────────────┼─────────────────┘
                                 ▼
                    ┌────────────────────────┐
                    │   MQTT BROKER          │
                    │   (Mosquitto / Cloud)  │
                    │                        │
                    │ Topics:                │
                    │ brewcraft/tilt/+/reading
                    │ brewcraft/ispindel/+/reading
                    │ brewcraft/rapt/+/reading
                    │ brewcraft/bridge/+/health
                    └───────────┬────────────┘
                                │
                                ▼
                    ┌────────────────────────┐
                    │   HOME ASSISTANT       │
                    │   (MQTT Integration)   │
                    │                        │
                    │ Auto-discovery via     │
                    │ homeassistant/ sensor  │
                    │ topics                 │
                    └───────────┬────────────┘
                                │
                                ▼
                    ┌────────────────────────┐
                    │   BREWCRAFT FRONTEND   │
                    │   (React + Vite)       │
                    │                        │
                    │ • file:// (standalone) │
                    │ • https:// (hosted)    │
                    │ • Bridges via HTTP/WS  │
                    │   localhost:3090-3093  │
                    └────────────────────────┘

     ┌─────────────────────────────────────────────────────────────────┐
     │                    BREWPI / BREWBLOX (Optional)                 │
     │  ┌──────────────┐                      ┌──────────────┐        │
     │  │ BrewPi       │  ◄────── HTTP ─────► │ Bridge       │        │
     │  │ (Arduino)    │   POST /brewpi/data  │ Config       │        │
     │  └──────────────┘                      └──────────────┘        │
     └─────────────────────────────────────────────────────────────────┘
```

---

## 2. Hardware Requirements

### 2.1 Tilt Bridge

| Component | Specification | Notes |
|-----------|---------------|-------|
| **MCU** | ESP32 (any variant with BLE) | ESP32-WROOM-32, ESP32-DevKitC, ESP32-C3, ESP32-S3 |
| **BLE** | Built-in | Required for Tilt iBeacon scanning |
| **External Antenna** | Optional (U.FL/IPEX) | Improves range significantly; recommended for fermenters in metal vessels or fridges |
| **Power** | 5V USB or 3.3V regulated | 500mA minimum |
| **Enclosure** | IP65+ recommended | For brewery environment |

**Recommended Hardware:**
- ESP32-DevKitC V4 (easiest to prototype)
- ESP32-C3 SuperMini (compact, low cost)
- ESP32-S3-DevKitC-1 (more RAM, better BLE)

### 2.2 iSpindel Bridge

| Component | Specification | Notes |
|-----------|---------------|-------|
| **Option A: ESP32/ESP8266** | Runs on iSpindel hardware itself | Replaces stock firmware; no extra hardware needed |
| **Option B: Raspberry Pi** | Node.js bridge on Pi | Use existing Pi running other bridges |
| **Option C: Dedicated ESP32** | Separate bridge device | For multiple iSpindels or better WiFi positioning |

**Requirements for ESP32/ESP8266:**
- ESP32 preferred (more RAM for JSON parsing)
- ESP8266 works but limited to single iSpindel
- 4MB flash minimum (16MB recommended for OTA)

### 2.3 RAPT Bridge

| Component | Specification | Notes |
|-----------|---------------|-------|
| **Hardware** | Raspberry Pi (any model with Ethernet/WiFi) | Node.js required for OAuth2 token management |
| **OS** | Raspberry Pi OS Lite (64-bit) | Headless operation |
| **RAM** | 1GB minimum (Pi 3B+/4/5) | For Node.js + OAuth token caching |
| **Network** | Ethernet preferred | Stable connection for polling RAPT API |
| **Storage** | 8GB+ microSD | OS + logs + Node modules |

**Note:** Cannot run on ESP32 due to OAuth2 complexity and TLS requirements.

### 2.4 MQTT Broker

| Option | Specification | Use Case |
|--------|---------------|----------|
| **Mosquitto on Pi** | `eclipse-mosquitto:2` Docker or native | Local LAN, single Pi deployment |
| **HiveMQ Cloud** | Free tier: 100 connections | Cloud deployment, remote access |
| **EMQX Cloud** | Free tier: 100 connections | Enterprise features |
| **Self-hosted EMQX** | Docker on Pi/Server | High throughput, clustering |

**Minimum Specs (Mosquitto on Pi):**
- 512MB RAM
- 1GB storage
- Port 1883 (MQTT) + 9001 (WebSocket)

### 2.5 Home Assistant

| Deployment | Specification |
|------------|---------------|
| **Separate Instance** | HA OS on dedicated Pi/VM (recommended) |
| **Same Pi** | Docker container or native install alongside bridges |
| **HA Cloud / Nabu Casa** | For remote access without port forwarding |

---

## 3. ESP32 Firmware Installation

### 3.1 Prerequisites

```bash
# Install PlatformIO (cross-platform)
pip install platformio

# Or via Homebrew (macOS)
brew install platformio

# Or download standalone: https://platformio.org/install
```

### 3.2 Clone Repository & Navigate

```bash
cd /path/to/brewfather-web-kitchen-main/bridges/firmware
```

### 3.3 Build Commands

```bash
# Build Tilt Bridge firmware
pio run -e tilt-bridge

# Build iSpindel Bridge firmware
pio run -e ispindel-bridge

# Build RAPT Bridge firmware (runs on Pi, not ESP32)
# Note: rapt-bridge env exists but RAPT bridge runs on Node.js
pio run -e rapt-bridge
```

### 3.4 Flash to ESP32

```bash
# Flash Tilt Bridge (auto-detects USB port)
pio run -e tilt-bridge -t upload

# Flash iSpindel Bridge
pio run -e ispindel-bridge -t upload

# Specify port manually if needed
pio run -e tilt-bridge -t upload --upload-port /dev/ttyUSB0
```

### 3.5 Monitor Serial Output

```bash
# Open serial monitor (115200 baud)
pio device monitor

# With specific port
pio device monitor --port /dev/ttyUSB0 --baud 115200
```

### 3.6 First Boot — WiFi Configuration

1. **Power on the ESP32**
2. **Connect to WiFi AP:** `BrewCraft-Setup` (no password)
3. **Open browser:** http://192.168.4.1
4. **Configure:**
   - WiFi SSID & Password
   - MQTT Broker IP/Hostname (e.g., `192.168.1.50` or `mqtt.local`)
   - MQTT Port (default 1883)
   - MQTT Username/Password (if enabled)
   - Bridge Name/ID (e.g., `tilt-bridge-1`)
5. **Save** — device reboots and connects

### 3.7 OTA Updates (After Initial Flash)

```bash
# Build and upload via OTA (requires IP address)
pio run -e tilt-bridge -t upload --upload-port <ESP32_IP_ADDRESS>

# Or use PlatformIO's OTA discovery
pio run -e tilt-bridge -t upload --upload-port OTA
```

---

## 4. Node.js Bridges on Raspberry Pi

### 4.1 Install Node.js 20+

```bash
# Using NodeSource (recommended)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# Verify
node --version  # v20.x.x
npm --version   # 10.x.x
```

### 4.2 Clone & Build Each Bridge

```bash
cd /home/pi/brewcraft-bridges  # or your preferred directory

# Tilt Bridge
cd tilt-bridge
npm install
npm run build

# iSpindel Bridge
cd ../ispindel-bridge
npm install
npm run build

# RAPT Bridge
cd ../rapt-bridge
npm install
npm run build
```

### 4.3 Environment Configuration

```bash
# Copy example env files
cp ../.env.example .env
# Edit each bridge's .env with your settings
nano .env
```

**Required Variables per Bridge:**

| Bridge | Required | Optional |
|--------|----------|----------|
| **Tilt** | `TILT_BRIDGE_PORT=3090` | `TILT_BLE_ADAPTER=noble`, `TILT_SCAN_INTERVAL=5000` |
| **iSpindel** | `ISPINDEL_HTTP_PORT=3091` | `ISPINDEL_UDP_PORT=9501`, `ISPINDEL_AUTH_TOKEN=secret` |
| **RAPT** | `RAPT_CLIENT_ID`, `RAPT_CLIENT_SECRET` | `RAPT_POLL_INTERVAL=60000`, `RAPT_BRIDGE_PORT=3093` |

**Common (all bridges):**
```env
MQTT_BROKER_URL=mqtt://localhost:1883
MQTT_USERNAME=
MQTT_PASSWORD=
HA_DISCOVERY_ENABLED=true
HA_DISCOVERY_PREFIX=homeassistant
```

### 4.4 Run Bridges

**Development (foreground):**
```bash
# Terminal 1: Tilt Bridge
cd tilt-bridge && npm start

# Terminal 2: iSpindel Bridge
cd ispindel-bridge && npm start

# Terminal 3: RAPT Bridge
cd rapt-bridge && npm start
```

**Production (systemd services):**

Create `/etc/systemd/system/brewcraft-tilt-bridge.service`:
```ini
[Unit]
Description=BrewCraft Tilt Bridge
After=network.target mqtt.service
Requires=mqtt.service

[Service]
Type=simple
User=pi
WorkingDirectory=/home/pi/brewcraft-bridges/tilt-bridge
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production
EnvironmentFile=/home/pi/brewcraft-bridges/tilt-bridge/.env

[Install]
WantedBy=multi-user.target
```

Repeat for `brewcraft-ispindel-bridge.service` and `brewcraft-rapt-bridge.service`.

Enable and start:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now brewcraft-tilt-bridge
sudo systemctl enable --now brewcraft-ispindel-bridge
sudo systemctl enable --now brewcraft-rapt-bridge

# Check status
sudo systemctl status brewcraft-tilt-bridge
sudo journalctl -u brewcraft-tilt-bridge -f
```

---

## 5. MQTT Broker (Mosquitto)

### 5.1 Install (Native on Raspberry Pi)

```bash
sudo apt update
sudo apt install -y mosquitto mosquitto-clients
```

### 5.2 Configuration

Create `/etc/mosquitto/conf.d/brewcraft.conf`:

```conf
# BrewCraft MQTT Configuration
# Listener for standard MQTT
listener 1883
allow_anonymous false
password_file /etc/mosquitto/passwd

# Listener for WebSocket (Home Assistant / Web clients)
listener 9001
protocol websockets
allow_anonymous false
password_file /etc/mosquitto/passwd

# Persistence
persistence true
persistence_location /var/lib/mosquitto/
persistence_interval 30

# Logging
log_dest file /var/log/mosquitto/mosquitto.log
log_type all
log_timestamp true
log_timestamp_format %Y-%m-%d %H:%M:%S

# Message limits
max_inflight_messages 100
max_queued_messages 1000
message_size_limit 1048576

# Bridge settings (if connecting to cloud)
# connection cloud-bridge
# address mqtt.cloud.example.com:8883
# remote_username user
# remote_password pass
# try_private false
# topic # both 0 brewcraft/
```

### 5.3 Create Users

```bash
# Create password file
sudo mosquitto_passwd -c /etc/mosquitto/passwd brewcraft

# Add additional users
sudo mosquitto_passwd /etc/mosquitto/passwd ha_user
sudo mosquitto_passwd /etc/mosquitto/passwd bridge_user

# Set permissions
sudo chown mosquitto:mosquitto /etc/mosquitto/passwd
sudo chmod 640 /etc/mosquitto/passwd
```

### 5.4 Enable & Start

```bash
sudo systemctl enable --now mosquitto
sudo systemctl status mosquitto
```

### 5.5 Test Connection

```bash
# Subscribe to test topic
mosquitto_sub -h localhost -u brewcraft -P <password> -t 'brewcraft/#' -v

# Publish test message
mosquitto_pub -h localhost -u brewcraft -P <password> -t 'brewcraft/test' -m '{"status":"ok"}'
```

### 5.6 Docker Alternative (from docker-compose.yml)

```bash
cd /home/claudemir/Downloads/brewfather-web-kitchen-main/bridges
docker-compose up -d mqtt
```

---

## 6. Home Assistant Integration

### 6.1 Add MQTT Integration

1. **Settings** → **Devices & Services** → **Add Integration**
2. Search **MQTT** → Select
3. **Broker:** `192.168.x.x` (Pi IP) or `localhost` (same host)
4. **Port:** `1883`
5. **Username/Password:** As configured in Mosquitto
6. **Discovery:** Enable ✓
7. **Discovery Prefix:** `homeassistant` (default)
8. **Submit**

### 6.2 Auto-Discovery (Same Network)

Bridges automatically publish Home Assistant discovery messages on startup:

```
homeassistant/sensor/brewcraft_tilt_red/config
homeassistant/sensor/brewcraft_ispindel_fermenter1/config
homeassistant/sensor/brewcraft_rapt_pill_001/config
homeassistant/binary_sensor/brewcraft_bridge_tilt/config
```

Entities appear automatically under **Settings → Devices & Services → MQTT → Entities**.

### 6.3 Manual Configuration (Different Networks)

If bridges and HA are on different networks/VLANs:

**configuration.yaml:**
```yaml
mqtt:
  broker: 192.168.10.50  # Bridge network IP
  port: 1883
  username: ha_user
  password: !secret mqtt_password
  discovery: true
  discovery_prefix: homeassistant
  birth_message:
    topic: 'homeassistant/status'
    payload: 'online'
  will_message:
    topic: 'homeassistant/status'
    payload: 'offline'
```

### 6.4 Expected Entities

| Device Type | Entity ID Pattern | State Class |
|-------------|-------------------|-------------|
| Tilt Gravity | `sensor.brewcraft_tilt_<color>_gravity` | measurement |
| Tilt Temperature | `sensor.brewcraft_tilt_<color>_temperature` | measurement |
| Tilt RSSI | `sensor.brewcraft_tilt_<color>_rssi` | measurement |
| iSpindel Gravity | `sensor.brewcraft_ispindel_<name>_gravity` | measurement |
| iSpindel Temperature | `sensor.brewcraft_ispindel_<name>_temperature` | measurement |
| iSpindel Angle | `sensor.brewcraft_ispindel_<name>_angle` | measurement |
| iSpindel Battery | `sensor.brewcraft_ispindel_<name>_battery` | measurement |
| RAPT Gravity | `sensor.brewcraft_rapt_<device_id>_gravity` | measurement |
| RAPT Temperature | `sensor.brewcraft_rapt_<device_id>_temperature` | measurement |
| RAPT Battery | `sensor.brewcraft_rapt_<device_id>_battery` | measurement |
| Bridge Health (Tilt) | `binary_sensor.brewcraft_bridge_tilt` | — |
| Bridge Health (iSpindel) | `binary_sensor.brewcraft_bridge_ispindel` | — |
| Bridge Health (RAPT) | `binary_sensor.brewcraft_bridge_rapt` | — |

### 6.5 Bridge Connectivity Monitoring

Each bridge publishes health status:
- **Topic:** `brewcraft/bridge/<bridge>/health`
- **Payload:** `{"status":"online","uptime":3600,"devices":2,"last_seen":"2026-01-15T10:30:00Z"}`
- **HA Binary Sensor:** `binary_sensor.brewcraft_bridge_<bridge>`

---

## 7. BrewPi / BrewBlox Integration

### 7.1 Configure in Bridge (HTTP POST)

```bash
curl -X POST http://localhost:3090/brewpi/configure \
  -H "Content-Type: application/json" \
  -d '{
    "host": "192.168.1.100",
    "port": 80,
    "device_id": "fermenter1",
    "api_key": ""  # Optional, for authenticated BrewPi
  }'
```

### 7.2 Configure in BrewPi (Push to Bridge)

In BrewPi web interface or config:
- **Push URL:** `http://<bridge-ip>:3090/brewpi/data`
- **Push Interval:** 60 seconds
- **Format:** JSON

### 7.3 Expected Data Format (BrewPi → Bridge)

```json
{
  "device_id": "fermenter1",
  "beer_temp": 19.5,
  "fridge_temp": 3.2,
  "room_temp": 21.0,
  "beer_setpoint": 19.0,
  "fridge_setpoint": 2.5,
  "heater_on": false,
  "cooler_on": true,
  "mode": "f",
  "gravity": 1.042,
  "timestamp": "2026-01-15T10:30:00Z"
}
```

### 7.4 Home Assistant Entities

| Entity ID | Description |
|-----------|-------------|
| `sensor.brewcraft_brewpi_fermenter1_beer_temp` | Beer temperature |
| `sensor.brewcraft_brewpi_fermenter1_fridge_temp` | Fridge temperature |
| `sensor.brewcraft_brewpi_fermenter1_gravity` | Specific gravity |
| `sensor.brewcraft_brewpi_fermenter1_heater` | Heater state |
| `sensor.brewcraft_brewpi_fermenter1_cooler` | Cooler state |

---

## 8. Docker Deployment

### 8.1 Using docker-compose.yml

```bash
cd /home/claudemir/Downloads/brewfather-web-kitchen-main/bridges

# Copy env example
cp .env.example .env
# Edit .env with your values
nano .env

# Start all services
docker-compose up -d

# View logs
docker-compose logs -f

# Stop
docker-compose down
```

### 8.2 Docker Compose Services

| Service | Ports | Notes |
|---------|-------|-------|
| `mqtt` | 1883, 9001 | Mosquitto with WebSocket |
| `tilt-bridge` | 3090 | **Requires** `network_mode: host` for BLE |
| `ispindel-bridge` | 3091, 9501/udp | HTTP + UDP |
| `rapt-bridge` | 3093 | OAuth2 polling |

### 8.3 BLE on Docker (Critical)

**Tilt Bridge requires host networking for BLE access:**

```yaml
tilt-bridge:
  network_mode: host  # Required for BLE on Linux
  privileged: true    # Required for Bluetooth HCI access
  # OR use specific capabilities:
  # cap_add:
  #   - NET_ADMIN
  #   - NET_RAW
  # devices:
  #   - /dev/bus/usb:/dev/bus/usb
```

**Alternative: Run Tilt Bridge natively on Pi, others in Docker**

### 8.4 Persistent Volumes

```yaml
volumes:
  mqtt_data:
  mqtt_logs:
  tilt_bridge_data:
  ispindel_bridge_data:
  rapt_bridge_data:
```

---

## 9. Troubleshooting

### 9.1 BLE Not Scanning (Tilt Bridge)

| Symptom | Cause | Solution |
|---------|-------|----------|
| No devices discovered | BLE adapter not found | Check `lsusb`, `hciconfig -a`; ensure ESP32 BLE enabled |
| ESP32: "BLE init failed" | Hardware issue | Try different ESP32 board; check 3.3V regulator |
| Weak signal / intermittent | Distance / obstruction | Add external antenna; move bridge closer; avoid metal vessels |
| Docker: no BLE devices | Container isolation | Use `network_mode: host` + `privileged: true` |
| Raspberry Pi: permission denied | User not in bluetooth group | `sudo usermod -a -G bluetooth pi` + reboot |

**Debug Commands:**
```bash
# Scan for BLE devices (Pi)
sudo bluetoothctl scan on
sudo btmon  # Monitor HCI traffic

# ESP32 serial monitor
pio device monitor --baud 115200

# Check noble (Node.js) scanner
DEBUG=noble* npm start
```

### 9.2 iSpindel Not Posting Data

| Symptom | Cause | Solution |
|---------|-------|----------|
| No HTTP POST received | Wrong IP/port in iSpindel config | Check iSpindel web UI: Server IP = bridge IP, Port = 3091 |
| 401 Unauthorized | Auth token mismatch | Set `ISPINDEL_AUTH_TOKEN` in bridge .env; match in iSpindel header |
| 400 Bad Request | Invalid JSON format | Check iSpindel firmware version; update bridge parser |
| UDP packets lost | Firewall blocking port 9501 | `sudo ufw allow 9501/udp` |
| Device not in allowed list | Name filter too strict | Check `ISPINDEL_ALLOWED_NAMES` in .env |

**Debug:**
```bash
# Test HTTP POST manually
curl -X POST http://localhost:3091/data \
  -H "Content-Type: application/json" \
  -H "X-ISPINDEL-TOKEN: your-token" \
  -d '{"name":"test","angle":25.4,"temperature":20.5,"battery":4.1,"gravity":1.048,"interval":900,"RSSI":-45}'

# Check bridge logs
docker-compose logs -f ispindel-bridge
# or
journalctl -u brewcraft-ispindel-bridge -f
```

### 9.3 MQTT Not Connecting

| Symptom | Cause | Solution |
|---------|-------|----------|
| Connection refused | Broker not running | `systemctl status mosquitto` or `docker-compose ps` |
| Auth failed | Wrong username/password | Check `.env` and `/etc/mosquitto/passwd` |
| TLS error | Cert mismatch | Verify CA/cert/key paths; try without TLS first |
| WebSocket failed | Wrong port/protocol | Ensure port 9001 with `protocol websockets` in mosquitto.conf |
| Bridge disconnects | Keepalive timeout | Set `MQTT_RECONNECT_PERIOD=5000` in bridge .env |

**Debug:**
```bash
# Test with mosquitto_clients
mosquitto_pub -h localhost -u brewcraft -P pass -t test -m hello
mosquitto_sub -h localhost -u brewcraft -P pass -t '#' -v

# Check broker logs
sudo tail -f /var/log/mosquitto/mosquitto.log
docker-compose logs mqtt
```

### 9.4 Home Assistant Not Discovering Entities

| Symptom | Cause | Solution |
|---------|-------|----------|
| No entities appear | Discovery disabled | Check `HA_DISCOVERY_ENABLED=true` in bridge .env |
| Entities appear then disappear | Retained messages missing | Bridges publish with `retain: true`; verify broker config |
| Wrong discovery prefix | Mismatch with HA | Ensure `HA_DISCOVERY_PREFIX=homeassistant` matches HA config |
| Network isolation | VLAN/firewall blocking | Allow MQTT traffic between bridge and HA networks |
| Duplicate entity IDs | Multiple bridges same ID | Set unique `MQTT_CLIENT_ID_PREFIX` per bridge |

**Debug:**
```bash
# Watch discovery topics
mosquitto_sub -h localhost -u user -P pass -t 'homeassistant/+/brewcraft_+/config' -v

# Check HA logs
# Settings → System → Logs → Search "mqtt"
```

### 9.5 OTA Firmware Update Failing

| Symptom | Cause | Solution |
|---------|-------|----------|
| "Partition too small" | Firmware > partition size | Use `default_16MB.csv` partition table (already in platformio.ini) |
| "OTA timeout" | Weak WiFi signal | Move ESP32 closer; use external antenna |
| "MD5 mismatch" | Corrupted upload | Retry; check power supply stability |
| "No space for OTA" | No OTA partition | Ensure `board_build.partitions = default_16MB.csv` |

---

## 10. Security Best Practices

### 10.1 MQTT Authentication

**Always enable authentication:**
```conf
# /etc/mosquitto/conf.d/brewcraft.conf
allow_anonymous false
password_file /etc/mosquitto/passwd
```

**Use strong passwords:**
```bash
# Generate secure password
openssl rand -base64 32
# Use in mosquitto_passwd and bridge .env files
```

### 10.2 TLS for MQTT (Port 8883)

**Generate certificates:**
```bash
# Self-signed for local use
mkdir -p /etc/mosquitto/certs
cd /etc/mosquitto/certs

# CA
openssl req -new -x509 -days 3650 -extensions v3_ca -keyout ca.key -out ca.crt -subj "/CN=BrewCraft CA"

# Server cert
openssl req -new -keyout server.key -out server.csr -subj "/CN=mqtt.local"
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 365

# Client certs (per device)
openssl req -new -keyout client.key -out client.csr -subj "/CN=brewcraft-bridge"
openssl x509 -req -in client.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out client.crt -days 365

# Set permissions
chown mosquitto:mosquitto *.key *.crt
chmod 600 *.key
chmod 644 *.crt
```

**Mosquitto TLS config:**
```conf
listener 8883
protocol mqtt
allow_anonymous false
password_file /etc/mosquitto/passwd

certfile /etc/mosquitto/certs/server.crt
keyfile /etc/mosquitto/certs/server.key
cafile /etc/mosquitto/certs/ca.crt
require_certificate true
use_identity_as_username false
```

**Bridge .env for TLS:**
```env
MQTT_BROKER_URL=mqtts://mqtt.local:8883
MQTT_TLS_CA=/path/to/ca.crt
MQTT_TLS_CERT=/path/to/client.crt
MQTT_TLS_KEY=/path/to/client.key
```

### 10.3 Network Isolation (VLAN)

```
┌─────────────────────────────────────────────────────────────┐
│                    NETWORK SEGMENTATION                     │
├──────────────────┬──────────────────┬───────────────────────┤
│   VLAN 10        │   VLAN 20        │   VLAN 30             │
│   MANAGEMENT     │   IOT / BREWING  │   GUEST / UNTRUSTED   │
│                  │                  │                       │
│ • Home Assistant │ • Tilt Bridge    │ • Internet access     │
│ • MQTT Broker    │ • iSpindel       │   only                │
│ • Admin devices  │ • RAPT Bridge    │                       │
│ • Monitoring     │ • BrewPi         │                       │
│                  │ • ESP32 devices  │                       │
└──────────────────┴──────────────────┴───────────────────────┘
         │                  │
         │   Firewall Rules │
         │  ◄──────────────► │
         ▼                  ▼
   Allow: MQTT 1883/8883  Deny: All other
   Allow: HTTP 3090-3093  traffic
   Allow: DNS, NTP
```

**Firewall example (UFW):**
```bash
# On bridge Pi (VLAN 20)
sudo ufw allow from 192.168.10.0/24 to any port 1883 proto tcp  # MQTT to broker
sudo ufw allow from 192.168.10.0/24 to any port 8883 proto tcp  # MQTT TLS
sudo ufw allow from 192.168.10.0/24 to any port 3090:3093 proto tcp  # Bridge APIs
sudo ufw deny from any to any  # Default deny
```

### 10.4 Firmware Updates

```bash
# Schedule regular checks (cron)
0 3 * * 0 /home/pi/update-bridges.sh >> /var/log/bridge-updates.log 2>&1
```

**update-bridges.sh:**
```bash
#!/bin/bash
cd /home/pi/brewcraft-bridges/firmware
pio update  # Update PlatformIO platforms/libraries
pio run -e tilt-bridge -t upload  # Flash via OTA
pio run -e ispindel-bridge -t upload
# Node.js bridges: npm update in each directory
```

### 10.5 Change Default Passwords

| Component | Default | Action |
|-----------|---------|--------|
| Mosquitto | None (anonymous) | **Create users immediately** |
| ESP32 WiFi Manager | Open AP "BrewCraft-Setup" | Changes after first config |
| RAPT OAuth | N/A | Use dedicated client_id/secret |
| iSpindel Auth Token | None | **Set `ISPINDEL_AUTH_TOKEN`** |
| BrewPi API | Varies | Set API key if exposed |

### 10.6 Additional Hardening

- **Disable unused bridge endpoints** (set `*_ENABLED=false` in .env)
- **Rate limit bridge APIs** (nginx reverse proxy with `limit_req`)
- **Monitor bridge health** (alert on `binary_sensor.brewcraft_bridge_*` offline)
- **Log all MQTT traffic** (Mosquitto `log_type all` for audit)
- **Backup configurations** (`.env`, `mosquitto.conf`, `platformio.ini`)

---

## Appendix: Quick Reference

### Port Summary

| Service | Port | Protocol | Purpose |
|---------|------|----------|---------|
| MQTT | 1883 | TCP | Standard MQTT |
| MQTT WS | 9001 | TCP | WebSocket for HA/web |
| MQTT TLS | 8883 | TCP | Secure MQTT |
| Tilt Bridge | 3090 | TCP | HTTP API + WS |
| iSpindel Bridge | 3091 | TCP | HTTP API + WS |
| iSpindel UDP | 9501 | UDP | iSpindel UDP packets |
| RAPT Bridge | 3093 | TCP | HTTP API + WS |
| BrewPi | 80 | TCP | BrewPi web interface |

### Useful Commands

```bash
# View all bridge logs
docker-compose logs -f --tail=100

# Restart single bridge
docker-compose restart tilt-bridge

# Update Node.js bridges
cd tilt-bridge && git pull && npm install && npm run build && sudo systemctl restart brewcraft-tilt-bridge

# Check MQTT topics in real-time
mosquitto_sub -h localhost -u brewcraft -P pass -t 'brewcraft/#' -v

# Test bridge health
curl http://localhost:3090/health
curl http://localhost:3091/health
curl http://localhost:3093/health

# Force RAPT sync
curl -X POST http://localhost:3093/sync

# Calibrate Tilt (offset)
curl -X POST http://localhost:3090/calibrate \
  -H "Content-Type: application/json" \
  -d '{"color":"Red","gravity_offset":0.002,"temp_offset":-0.5}'
```

### File Locations

| File | Location |
|------|----------|
| Bridge firmware | `bridges/firmware/` |
| PlatformIO config | `bridges/firmware/platformio.ini` |
| Node.js bridges | `bridges/tilt-bridge/`, `bridges/ispindel-bridge/`, `bridges/rapt-bridge/` |
| Shared library | `bridges/shared/` |
| Docker compose | `bridges/docker-compose.yml` |
| Env template | `bridges/.env.example` |
| MQTT config | `bridges/mqtt-config.example.yaml` |
| Mosquitto config | `/etc/mosquitto/conf.d/brewcraft.conf` |
| Mosquitto passwords | `/etc/mosquitto/passwd` |
| Systemd services | `/etc/systemd/system/brewcraft-*.service` |

---

*Document Version: 1.0*  
*Last Updated: 2026*  
*Project: BrewCraft / BrewFather Web Kitchen*
