#include "data_publisher.h"
#include <WiFi.h>
#include <HTTPClient.h>

void DataPublisher::begin() {
    MQTTClient::instance().begin();
    HADiscovery::instance().begin();
    
    MQTTClient::instance().setCallback([this](char* topic, uint8_t* payload, unsigned int length) {
        // Handle commands if needed
    });
}

void DataPublisher::loop() {
    MQTTClient::instance().loop();
    
    auto& cfg = ConfigManager::instance().config();
    uint32_t now = millis();
    
    if (cfg.ha.enabled && now - _lastDiscovery >= 300000) {
        _lastDiscovery = now;
        publishDiscovery();
    }
}

void DataPublisher::publishData(const iSpindelData& data) {
    _publishMQTT(data);
    _publishHTTP(data);
    _lastDeviceId = data.id;
    _lastPublish = millis();
}

void DataPublisher::publishStatus(const char* status) {
    if (!MQTTClient::instance().isConnected()) return;
    
    String topic = MQTTClient::instance().getBaseTopic() + "/status";
    String payload = _buildStatusJSON(status);
    MQTTClient::instance().publish(topic, payload, true);
}

void DataPublisher::publishDiscovery() {
    if (_lastDeviceId.length() == 0) return;
    if (!MQTTClient::instance().isConnected()) return;
    
    String baseId = _lastDeviceId;
    baseId.replace(" ", "_");
    baseId.toLowerCase();
    
    HADiscovery::instance().publishSensor(
        ("angle_" + baseId).c_str(),
        ("Angle " + _lastDeviceId).c_str(),
        "angle", "°", "measurement", nullptr, "mdi:angle-acute"
    );
    HADiscovery::instance().publishSensor(
        ("temperature_" + baseId).c_str(),
        ("Temperature " + _lastDeviceId).c_str(),
        "temperature", "°C", "measurement", nullptr, "mdi:thermometer"
    );
    HADiscovery::instance().publishSensor(
        ("gravity_" + baseId).c_str(),
        ("Gravity " + _lastDeviceId).c_str(),
        "density", "°P", "measurement", nullptr, "mdi:beer"
    );
    HADiscovery::instance().publishSensor(
        ("battery_" + baseId).c_str(),
        ("Battery " + _lastDeviceId).c_str(),
        "battery", "%", "measurement", nullptr, "mdi:battery"
    );
    HADiscovery::instance().publishSensor(
        ("rssi_" + baseId).c_str(),
        ("RSSI " + _lastDeviceId).c_str(),
        "signal_strength", "dBm", "measurement", nullptr, "mdi:wifi"
    );
    HADiscovery::instance().publishSensor(
        ("voltage_" + baseId).c_str(),
        ("Voltage " + _lastDeviceId).c_str(),
        "voltage", "V", "measurement", nullptr, "mdi:flash"
    );
}

void DataPublisher::_publishMQTT(const iSpindelData& data) {
    if (!MQTTClient::instance().isConnected()) return;
    
    String baseTopic = MQTTClient::instance().getBaseTopic();
    String deviceId = data.id;
    deviceId.replace(" ", "_");
    deviceId.toLowerCase();
    
    String payload = _buildJSONPayload(data);
    String stateTopic = baseTopic + "/sensor/" + deviceId + "/state";
    MQTTClient::instance().publish(stateTopic, payload);
    
    String angleTopic = baseTopic + "/angle/" + deviceId;
    MQTTClient::instance().publish(angleTopic, String(data.angle, 2));
    
    String tempTopic = baseTopic + "/temperature/" + deviceId;
    MQTTClient::instance().publish(tempTopic, String(data.temperature, 2));
    
    String gravTopic = baseTopic + "/gravity/" + deviceId;
    MQTTClient::instance().publish(gravTopic, String(data.gravity, 3));
    
    String battTopic = baseTopic + "/battery/" + deviceId;
    MQTTClient::instance().publish(battTopic, String(data.battery, 1));
    
    String rssiTopic = baseTopic + "/rssi/" + deviceId;
    MQTTClient::instance().publish(rssiTopic, String(data.rssi));
    
    String voltTopic = baseTopic + "/voltage/" + deviceId;
    MQTTClient::instance().publish(voltTopic, String(data.voltage, 2));
    
    String intervalTopic = baseTopic + "/interval/" + deviceId;
    MQTTClient::instance().publish(intervalTopic, String(data.interval));
}

void DataPublisher::_publishHTTP(const iSpindelData& data) {
    auto& cfg = ConfigManager::instance().config();
    if (cfg.mqtt.host[0] == 0) return;
    
    HTTPClient http;
    String url = "http://";
    url += cfg.mqtt.host;
    url += ":";
    url += cfg.mqtt.port;
    url += "/api/ispindel";
    
    http.begin(url);
    http.addHeader("Content-Type", "application/json");
    if (strlen(cfg.mqtt.username) > 0) {
        http.setAuthorization(cfg.mqtt.username, cfg.mqtt.password);
    }
    
    String payload = _buildJSONPayload(data);
    int code = http.POST(payload);
    http.end();
}

String DataPublisher::_buildJSONPayload(const iSpindelData& data) {
    return DataParser::instance().toJSON(data);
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
    doc["last_device"] = _lastDeviceId;
    doc["last_update"] = _lastPublish;
    
    String payload;
    serializeJson(doc, payload);
    return payload;
}
