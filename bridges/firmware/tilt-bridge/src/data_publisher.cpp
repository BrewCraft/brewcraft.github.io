#include "data_publisher.h"
#include <WiFi.h>
#include <HTTPClient.h>

void DataPublisher::begin() {
    MQTTClient::instance().begin();
    HADiscovery::instance().begin();
    
    MQTTClient::instance().setCallback([this](char* topic, uint8_t* payload, unsigned int length) {
        String msg;
        for (unsigned int i = 0; i < length; i++) {
            msg += (char)payload[i];
        }
        // Handle commands if needed
    });
}

void DataPublisher::loop() {
    MQTTClient::instance().loop();
    
    auto& cfg = ConfigManager::instance().config();
    uint32_t now = millis();
    
    if (now - _lastPublish >= cfg.update_interval) {
        _lastPublish = now;
        publishAllReadings();
    }
    
    if (cfg.ha.enabled && now - _lastDiscovery >= 300000) {
        _lastDiscovery = now;
        publishDiscovery();
    }
}

void DataPublisher::publishReading(const TiltReading& reading) {
    _publishMQTT(reading);
    _publishHTTP(reading);
}

void DataPublisher::publishAllReadings() {
    auto readings = TiltScanner::instance().getLastReadings();
    for (const auto& reading : readings) {
        _publishMQTT(reading);
        _publishHTTP(reading);
    }
    publishStatus("online");
}

void DataPublisher::publishStatus(const char* status) {
    if (!MQTTClient::instance().isConnected()) return;
    
    String topic = MQTTClient::instance().getBaseTopic() + "/status";
    String payload = _buildStatusJSON(status);
    MQTTClient::instance().publish(topic, payload, true);
}

void DataPublisher::publishDiscovery() {
    HADiscovery::instance().publishAll();
}

void DataPublisher::_publishMQTT(const TiltReading& reading) {
    if (!MQTTClient::instance().isConnected()) return;
    if (!_shouldPublish(reading)) return;
    
    String baseTopic = MQTTClient::instance().getBaseTopic();
    String payload = _buildJSONPayload(reading);
    
    String stateTopic = baseTopic + "/sensor/" + reading.color + "/state";
    MQTTClient::instance().publish(stateTopic, payload);
    
    String gravityTopic = baseTopic + "/gravity/" + reading.color;
    MQTTClient::instance().publish(gravityTopic, String(reading.gravity, 3));
    
    String tempTopic = baseTopic + "/temperature/" + reading.color;
    MQTTClient::instance().publish(tempTopic, String(reading.temperature, 1));
    
    String rssiTopic = baseTopic + "/rssi/" + reading.color;
    MQTTClient::instance().publish(rssiTopic, String(reading.rssi));
    
    String batteryTopic = baseTopic + "/battery/" + reading.color;
    float battery = 100.0f; // Tilt doesn't report battery, estimate from RSSI
    if (reading.rssi > -50) battery = 100;
    else if (reading.rssi > -60) battery = 80;
    else if (reading.rssi > -70) battery = 60;
    else if (reading.rssi > -80) battery = 40;
    else battery = 20;
    MQTTClient::instance().publish(batteryTopic, String((int)battery));
    
    if (ConfigManager::instance().config().ha.enabled) {
        HADiscovery::instance().publishSensor(
            ("gravity_" + reading.color).c_str(),
            ("Gravity " + reading.color).c_str(),
            "density", "°P", "measurement", nullptr, "mdi:beer"
        );
        HADiscovery::instance().publishSensor(
            ("temperature_" + reading.color).c_str(),
            ("Temperature " + reading.color).c_str(),
            "temperature", "°C", "measurement", nullptr, "mdi:thermometer"
        );
        HADiscovery::instance().publishSensor(
            ("battery_" + reading.color).c_str(),
            ("Battery " + reading.color).c_str(),
            "battery", "%", "measurement", nullptr, "mdi:battery"
        );
        HADiscovery::instance().publishSensor(
            ("rssi_" + reading.color).c_str(),
            ("RSSI " + reading.color).c_str(),
            "signal_strength", "dBm", "measurement", nullptr, "mdi:wifi"
        );
    }
}

void DataPublisher::_publishHTTP(const TiltReading& reading) {
    auto& cfg = ConfigManager::instance().config();
    if (cfg.mqtt.host[0] == 0) return;
    
    HTTPClient http;
    String url = "http://";
    url += cfg.mqtt.host;
    url += ":";
    url += cfg.mqtt.port;
    url += "/api/tilt";
    
    http.begin(url);
    http.addHeader("Content-Type", "application/json");
    if (strlen(cfg.mqtt.username) > 0) {
        http.setAuthorization(cfg.mqtt.username, cfg.mqtt.password);
    }
    
    String payload = _buildJSONPayload(reading);
    int code = http.POST(payload);
    http.end();
}

String DataPublisher::_buildJSONPayload(const TiltReading& reading) {
    StaticJsonDocument<512> doc;
    doc["device_id"] = ConfigManager::instance().getDeviceId();
    doc["tilt_color"] = reading.color;
    doc["uuid"] = reading.uuid;
    doc["gravity"] = reading.gravity;
    doc["temperature"] = reading.temperature;
    doc["temperature_f"] = reading.temperature * 9.0f / 5.0f + 32.0f;
    doc["rssi"] = reading.rssi;
    doc["tx_power"] = reading.txPower;
    doc["major"] = reading.major;
    doc["minor"] = reading.minor;
    doc["timestamp"] = reading.timestamp;
    doc["uptime"] = millis();
    doc["wifi_rssi"] = WiFi.RSSI();
    doc["free_heap"] = ESP.getFreeHeap();
    
    String payload;
    serializeJson(doc, payload);
    return payload;
}

String DataPublisher::_buildStatusJSON(const char* status) {
    StaticJsonDocument<256> doc;
    doc["device_id"] = ConfigManager::instance().getDeviceId();
    doc["status"] = status;
    doc["uptime"] = millis();
    doc["wifi_rssi"] = WiFi.RSSI();
    doc["free_heap"] = ESP.getFreeHeap();
    doc["ip"] = WiFi.localIP().toString();
    doc["mac"] = WiFi.macAddress();
    
    String payload;
    serializeJson(doc, payload);
    return payload;
}

bool DataPublisher::_shouldPublish(const TiltReading& reading) {
    for (const auto& color : _publishedColors) {
        if (color == reading.color) return true;
    }
    _publishedColors.push_back(reading.color);
    return true;
}
