#include "wifi_manager.h"
#include <ESPmDNS.h>

WiFiManager::~WiFiManager() {
    stopConfigPortal();
}

bool WiFiManager::begin(AsyncWebServer* server) {
    _server = server;
    _useInternalServer = (server == nullptr);
    
    if (_useInternalServer) {
        _server = &_internalServer;
    }
    
    WiFi.mode(WIFI_STA);
    WiFi.setHostname(ConfigManager::instance().config().wifi.hostname);
    
    WiFi.onEvent([this](WiFiEvent_t event, WiFiEventInfo_t info) {
        switch (event) {
            case ARDUINO_EVENT_WIFI_STA_CONNECTED:
                break;
            case ARDUINO_EVENT_WIFI_STA_GOT_IP:
                _connected = true;
                if (_connectCallback) _connectCallback();
                break;
            case ARDUINO_EVENT_WIFI_STA_DISCONNECTED:
                _connected = false;
                if (_disconnectCallback) _disconnectCallback();
                break;
            default:
                break;
        }
    });
    
    return connect();
}

void WiFiManager::loop() {
    if (_portalActive) {
        _dnsServer.processNextRequest();
        if (millis() - _portalStartTime > _portalTimeout * 1000) {
            stopConfigPortal();
            ESP.restart();
        }
    }
    
    if (!_connected && WiFi.status() == WL_CONNECTED) {
        _connected = true;
        if (_connectCallback) _connectCallback();
    } else if (_connected && WiFi.status() != WL_CONNECTED) {
        _connected = false;
        if (_disconnectCallback) _disconnectCallback();
    }
}

bool WiFiManager::connect() {
    auto& cfg = ConfigManager::instance().config();
    
    if (strlen(cfg.wifi.ssid) == 0) {
        return false;
    }
    
    WiFi.disconnect(true);
    delay(100);
    
    if (!cfg.wifi.dhcp) {
        WiFi.config(cfg.wifi.static_ip, cfg.wifi.gateway, cfg.wifi.subnet, cfg.wifi.dns1, cfg.wifi.dns2);
    }
    
    WiFi.begin(cfg.wifi.ssid, cfg.wifi.password);
    
    uint32_t start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
        delay(100);
    }
    
    if (WiFi.status() == WL_CONNECTED) {
        _connected = true;
        if (MDNS.begin(cfg.wifi.hostname)) {
            MDNS.addService("http", "tcp", 80);
        }
        if (_connectCallback) _connectCallback();
        return true;
    }
    
    return false;
}

void WiFiManager::startConfigPortal(uint16_t timeout) {
    _portalTimeout = timeout;
    _portalActive = true;
    _portalStartTime = millis();
    
    auto& cfg = ConfigManager::instance().config();
    _apSSID = String(cfg.wifi.hostname) + "-" + ConfigManager::instance().getDeviceId();
    
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP(_apSSID.c_str(), _apPassword.c_str());
    
    _dnsServer.start(53, "*", WiFi.softAPIP());
    _setupConfigServer();
    _server->begin();
    
    if (_portalCallback) _portalCallback();
}

void WiFiManager::stopConfigPortal() {
    if (!_portalActive) return;
    _portalActive = false;
    _dnsServer.stop();
    WiFi.softAPdisconnect(true);
    WiFi.mode(WIFI_STA);
}

void WiFiManager::_setupConfigServer() {
    _server->on("/", HTTP_GET, [this](AsyncWebServerRequest* request) { _handleRoot(request); });
    _server->on("/save", HTTP_POST, [this](AsyncWebServerRequest* request) { _handleSave(request); });
    _server->on("/scan", HTTP_GET, [this](AsyncWebServerRequest* request) { _handleScan(request); });
    _server->on("/reset", HTTP_POST, [this](AsyncWebServerRequest* request) { _handleReset(request); });
    _server->on("/reboot", HTTP_POST, [this](AsyncWebServerRequest* request) { _handleReboot(request); });
    _server->onNotFound([](AsyncWebServerRequest* request) {
        request->redirect("/");
    });
}

void WiFiManager::_handleRoot(AsyncWebServerRequest* request) {
    request->send(200, "text/html", _generateConfigPage());
}

void WiFiManager::_handleSave(AsyncWebServerRequest* request) {
    auto& cfg = ConfigManager::instance().config();
    
    if (request->hasParam("ssid", true)) {
        String ssid = request->getParam("ssid", true)->value();
        ssid.toCharArray(cfg.wifi.ssid, sizeof(cfg.wifi.ssid));
    }
    if (request->hasParam("password", true)) {
        String pass = request->getParam("password", true)->value();
        pass.toCharArray(cfg.wifi.password, sizeof(cfg.wifi.password));
    }
    if (request->hasParam("hostname", true)) {
        String host = request->getParam("hostname", true)->value();
        host.toCharArray(cfg.wifi.hostname, sizeof(cfg.wifi.hostname));
    }
    if (request->hasParam("dhcp", true)) {
        cfg.wifi.dhcp = request->getParam("dhcp", true)->value() == "on";
    }
    if (request->hasParam("static_ip", true) && !cfg.wifi.dhcp) {
        cfg.wifi.static_ip.fromString(request->getParam("static_ip", true)->value());
    }
    if (request->hasParam("gateway", true) && !cfg.wifi.dhcp) {
        cfg.wifi.gateway.fromString(request->getParam("gateway", true)->value());
    }
    if (request->hasParam("subnet", true) && !cfg.wifi.dhcp) {
        cfg.wifi.subnet.fromString(request->getParam("subnet", true)->value());
    }
    if (request->hasParam("dns1", true) && !cfg.wifi.dhcp) {
        cfg.wifi.dns1.fromString(request->getParam("dns1", true)->value());
    }
    if (request->hasParam("mqtt_host", true)) {
        String mqtt = request->getParam("mqtt_host", true)->value();
        mqtt.toCharArray(cfg.mqtt.host, sizeof(cfg.mqtt.host));
    }
    if (request->hasParam("mqtt_port", true)) {
        cfg.mqtt.port = request->getParam("mqtt_port", true)->value().toInt();
    }
    if (request->hasParam("mqtt_user", true)) {
        String user = request->getParam("mqtt_user", true)->value();
        user.toCharArray(cfg.mqtt.username, sizeof(cfg.mqtt.username));
    }
    if (request->hasParam("mqtt_pass", true)) {
        String pass = request->getParam("mqtt_pass", true)->value();
        pass.toCharArray(cfg.mqtt.password, sizeof(cfg.mqtt.password));
    }
    if (request->hasParam("mqtt_base_topic", true)) {
        String topic = request->getParam("mqtt_base_topic", true)->value();
        topic.toCharArray(cfg.mqtt.base_topic, sizeof(cfg.mqtt.base_topic));
    }
    if (request->hasParam("mqtt_enabled", true)) {
        cfg.mqtt.enabled = request->getParam("mqtt_enabled", true)->value() == "on";
    }
    if (request->hasParam("ha_enabled", true)) {
        cfg.ha.enabled = request->getParam("ha_enabled", true)->value() == "on";
    }
    if (request->hasParam("update_interval", true)) {
        cfg.update_interval = request->getParam("update_interval", true)->value().toInt();
    }
    
    ConfigManager::instance().save();
    
    request->send(200, "text/html", "<html><body><h1>Saved! Rebooting...</h1></body></html>");
    delay(1000);
    ESP.restart();
}

void WiFiManager::_handleScan(AsyncWebServerRequest* request) {
    request->send(200, "application/json", _generateScanResults());
}

void WiFiManager::_handleReset(AsyncWebServerRequest* request) {
    ConfigManager::instance().reset();
    request->send(200, "text/html", "<html><body><h1>Config Reset! Rebooting...</h1></body></html>");
    delay(1000);
    ESP.restart();
}

void WiFiManager::_handleReboot(AsyncWebServerRequest* request) {
    request->send(200, "text/html", "<html><body><h1>Rebooting...</h1></body></html>");
    delay(1000);
    ESP.restart();
}

String WiFiManager::_generateConfigPage() {
    auto& cfg = ConfigManager::instance().config();
    String html = R"(
<!DOCTYPE html>
<html>
<head>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Brew Bridge Config</title>
    <style>
        body { font-family: sans-serif; max-width: 600px; margin: 20px auto; padding: 0 10px; }
        h1 { color: #2c3e50; }
        .section { background: #f8f9fa; padding: 15px; margin: 10px 0; border-radius: 5px; }
        label { display: block; margin: 10px 0 5px; font-weight: bold; }
        input, select { width: 100%; padding: 8px; box-sizing: border-box; }
        button { background: #3498db; color: white; border: none; padding: 10px 20px; border-radius: 3px; cursor: pointer; }
        button:hover { background: #2980b9; }
        .btn-danger { background: #e74c3c; }
        .btn-danger:hover { background: #c0392b; }
        .scan-results { max-height: 200px; overflow-y: auto; }
        .network { padding: 5px; cursor: pointer; }
        .network:hover { background: #e9ecef; }
    </style>
</head>
<body>
    <h1>Brew Bridge Configuration</h1>
    <form action="/save" method="POST">
        <div class="section">
            <h2>WiFi Settings</h2>
            <label>SSID:</label>
            <input type="text" name="ssid" value=")")" + String(cfg.wifi.ssid) + R"(" required>
            <label>Password:</label>
            <input type="password" name="password" value=")")" + String(cfg.wifi.password) + R"(">
            <label>Hostname:</label>
            <input type="text" name="hostname" value=")")" + String(cfg.wifi.hostname) + R"(">
            <label><input type="checkbox" name="dhcp" )")" + String(cfg.wifi.dhcp ? "checked" : "") + R"("> Use DHCP</label>
            <div id="static-fields" style="display: )")" + String(cfg.wifi.dhcp ? "none" : "block") + R"(";>
                <label>Static IP:</label>
                <input type="text" name="static_ip" value=")")" + cfg.wifi.static_ip.toString() + R"(">
                <label>Gateway:</label>
                <input type="text" name="gateway" value=")")" + cfg.wifi.gateway.toString() + R"(">
                <label>Subnet:</label>
                <input type="text" name="subnet" value=")")" + cfg.wifi.subnet.toString() + R"(">
                <label>DNS 1:</label>
                <input type="text" name="dns1" value=")")" + cfg.wifi.dns1.toString() + R"(">
            </div>
        </div>
        <div class="section">
            <h2>MQTT Settings</h2>
            <label><input type="checkbox" name="mqtt_enabled" )")" + String(cfg.mqtt.enabled ? "checked" : "") + R"("> Enable MQTT</label>
            <label>Broker Host:</label>
            <input type="text" name="mqtt_host" value=")")" + String(cfg.mqtt.host) + R"(">
            <label>Port:</label>
            <input type="number" name="mqtt_port" value=")")" + String(cfg.mqtt.port) + R"(">
            <label>Username:</label>
            <input type="text" name="mqtt_user" value=")")" + String(cfg.mqtt.username) + R"(">
            <label>Password:</label>
            <input type="password" name="mqtt_pass" value=")")" + String(cfg.mqtt.password) + R"(">
            <label>Base Topic:</label>
            <input type="text" name="mqtt_base_topic" value=")")" + String(cfg.mqtt.base_topic) + R"(">
        </div>
        <div class="section">
            <h2>Home Assistant</h2>
            <label><input type="checkbox" name="ha_enabled" )")" + String(cfg.ha.enabled ? "checked" : "") + R"("> Enable MQTT Discovery</label>
        </div>
        <div class="section">
            <h2>General</h2>
            <label>Update Interval (ms):</label>
            <input type="number" name="update_interval" value=")")" + String(cfg.update_interval) + R"(">
        </div>
        <button type="submit">Save & Reboot</button>
        <a href="/scan" style="margin-left: 10px;">Scan Networks</a>
    </form>
    <div class="section">
        <h2>Actions</h2>
        <form action="/reboot" method="POST" style="display:inline;"><button type="submit">Reboot</button></form>
        <form action="/reset" method="POST" style="display:inline; margin-left:10px;"><button type="submit" class="btn-danger" onclick="return confirm('Reset all settings?')">Factory Reset</button></form>
    </div>
    <script>
        document.querySelector('[name=dhcp]').addEventListener('change', function() {
            document.getElementById('static-fields').style.display = this.checked ? 'none' : 'block';
        });
    </script>
</body>
</html>
)";
    return html;
}

String WiFiManager::_generateScanResults() {
    int n = WiFi.scanComplete();
    if (n == -2) {
        WiFi.scanNetworks(true);
        return "[]";
    }
    if (n == -1) {
        return "[]";
    }
    
    String json = "[";
    for (int i = 0; i < n; i++) {
        if (i > 0) json += ",";
        json += "{\"ssid\":\"" + WiFi.SSID(i) + "\",";
        json += "\"rssi\":" + String(WiFi.RSSI(i)) + ",";
        json += "\"encryption\":\"" + String(WiFi.encryptionType(i)) + "\"}";
    }
    json += "]";
    WiFi.scanDelete();
    WiFi.scanNetworks(true);
    return json;
}

String WiFiManager::getIP() const {
    return WiFi.localIP().toString();
}

String WiFiManager::getMacAddress() const {
    return WiFi.macAddress();
}
