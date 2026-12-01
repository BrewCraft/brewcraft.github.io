#include "rapt_client.h"
#include <base64.h>

const char* RAPTClient::BASE_URL = "https://api.rapt.io";
const char* RAPTClient::CLIENT_ID = "rapt-iot-client";
const char* RAPTClient::CLIENT_SECRET = "rapt-iot-secret";

bool RAPTClient::begin() {
    auto& cfg = ConfigManager::instance().config();
    
    if (strlen(cfg.mqtt.username) == 0 || strlen(cfg.mqtt.password) == 0) {
        Serial.println("RAPT credentials not configured");
        return false;
    }
    
    _client.setInsecure();
    
    return _authenticate();
}

void RAPTClient::loop() {
    uint32_t now = millis();
    
    if (!_authenticated) {
        if (now - _lastDevicePoll > 30000) {
            _lastDevicePoll = now;
            _authenticate();
        }
        return;
    }
    
    if (now - _lastDevicePoll > _devicePollInterval) {
        _lastDevicePoll = now;
        pollDevices();
    }
    
    if (now - _lastBatchPoll > _batchPollInterval) {
        _lastBatchPoll = now;
        pollBatches();
    }
    
    if (now > _tokenExpiry - 60000) {
        _refreshToken();
    }
}

bool RAPTClient::_authenticate() {
    auto& cfg = ConfigManager::instance().config();
    
    String payload = "grant_type=password&username=";
    payload += cfg.mqtt.username;
    payload += "&password=";
    payload += cfg.mqtt.password;
    payload += "&client_id=";
    payload += CLIENT_ID;
    payload += "&client_secret=";
    payload += CLIENT_SECRET;
    
    String response;
    if (!_makeRequest("POST", "/oauth/token", payload, response, false)) {
        return false;
    }
    
    StaticJsonDocument<1024> doc;
    DeserializationError err = deserializeJson(doc, response);
    if (err) return false;
    
    _accessToken = doc["access_token"].as<String>();
    _refreshToken = doc["refresh_token"].as<String>();
    int expiresIn = doc["expires_in"].as<int>();
    _tokenExpiry = millis() + (expiresIn * 1000UL);
    _authenticated = true;
    
    Serial.println("RAPT Authentication successful");
    return true;
}

bool RAPTClient::_refreshToken() {
    String payload = "grant_type=refresh_token&refresh_token=";
    payload += _refreshToken;
    payload += "&client_id=";
    payload += CLIENT_ID;
    payload += "&client_secret=";
    payload += CLIENT_SECRET;
    
    String response;
    if (!_makeRequest("POST", "/oauth/token", payload, response, false)) {
        _authenticated = false;
        return false;
    }
    
    StaticJsonDocument<1024> doc;
    DeserializationError err = deserializeJson(doc, response);
    if (err) return false;
    
    _accessToken = doc["access_token"].as<String>();
    _refreshToken = doc["refresh_token"].as<String>();
    int expiresIn = doc["expires_in"].as<int>();
    _tokenExpiry = millis() + (expiresIn * 1000UL);
    
    Serial.println("RAPT Token refreshed");
    return true;
}

bool RAPTClient::_makeRequest(const String& method, const String& endpoint, const String& payload, String& response, bool auth) {
    String url = BASE_URL;
    url += endpoint;
    
    _http.begin(_client, url);
    _http.addHeader("Content-Type", auth ? "application/json" : "application/x-www-form-urlencoded");
    _http.addHeader("Accept", "application/json");
    
    if (auth) {
        _http.addHeader("Authorization", _getAuthHeader());
    }
    
    int code = 0;
    if (method == "GET") {
        code = _http.GET();
    } else if (method == "POST") {
        code = _http.POST(payload);
    } else if (method == "PUT") {
        code = _http.PUT(payload);
    }
    
    response = _http.getString();
    _http.end();
    
    if (code == 401 && auth) {
        if (_refreshToken()) {
            return _makeRequest(method, endpoint, payload, response, auth);
        }
        return false;
    }
    
    return code >= 200 && code < 300;
}

String RAPTClient::_getAuthHeader() const {
    return "Bearer " + _accessToken;
}

bool RAPTClient::_fetchDevices() {
    String response;
    if (!_makeRequest("GET", "/api/v1/devices", "", response)) {
        return false;
    }
    
    StaticJsonDocument<8192> doc;
    DeserializationError err = deserializeJson(doc, response);
    if (err) return false;
    
    _devices.clear();
    JsonArray arr = doc.as<JsonArray>();
    for (JsonObject obj : arr) {
        RAPTDevice device;
        device.id = obj["id"].as<String>();
        device.name = obj["name"].as<String>();
        device.type = obj["type"].as<String>();
        device.temperature = obj["temperature"].as<float>();
        device.target_temperature = obj["target_temperature"] | 0.0;
        device.gravity = obj["gravity"] | 0.0;
        device.battery = obj["battery"] | 0.0;
        device.rssi = obj["rssi"] | 0;
        device.online = obj["online"] | false;
        device.last_seen = obj["last_seen"] | 0;
        _devices.push_back(device);
    }
    
    if (_deviceCallback) {
        _deviceCallback(_devices);
    }
    
    return true;
}

bool RAPTClient::_fetchBatches() {
    String response;
    if (!_makeRequest("GET", "/api/v1/batches", "", response)) {
        return false;
    }
    
    StaticJsonDocument<8192> doc;
    DeserializationError err = deserializeJson(doc, response);
    if (err) return false;
    
    _batches.clear();
    JsonArray arr = doc.as<JsonArray>();
    for (JsonObject obj : arr) {
        RAPTBatch batch;
        batch.id = obj["id"].as<String>();
        batch.name = obj["name"].as<String>();
        batch.status = obj["status"].as<String>();
        batch.og = obj["og"] | 0.0;
        batch.fg = obj["fg"] | 0.0;
        batch.abv = obj["abv"] | 0.0;
        batch.yeast = obj["yeast"].as<String>();
        batch.start_date = obj["start_date"] | 0;
        batch.device_id = obj["device_id"].as<String>();
        _batches.push_back(batch);
    }
    
    if (_batchCallback) {
        _batchCallback(_batches);
    }
    
    return true;
}

void RAPTClient::pollDevices() {
    _fetchDevices();
}

void RAPTClient::pollBatches() {
    _fetchBatches();
}
