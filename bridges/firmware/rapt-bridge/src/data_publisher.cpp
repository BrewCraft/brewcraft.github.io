#include "data_publisher.h"
#include <WiFi.h>
#include <HTTPClient.h>

void DataPublisher::begin() {
    MQTTClient::instance().begin();
    HADiscovery::instance().begin();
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

void DataPublisher::publishDevices(const std::vector<RAPTDevice>& devices) {
    for (const auto& device : devices) {
        _publishDeviceMQTT(device);
    }
    
    auto& published = _publishedDevices;
    for (const auto& device : devices) {
        bool found = false;
        for (const auto& pub : published) {
            if (pub == device.id) {
                found = true;
                break;
            }
        }
        if (!found) {
            published.push_back(device.id);
        }
    }
}

void DataPublisher::publishBatches(const std::vector<RAPTBatch>& batches) {
    for (const auto& batch : batches) {
        _publishBatchMQTT(batch);
    }
    
    auto& published = _publishedBatches;
    for (const auto& batch : batches) {
        bool found = false;
        for (const auto& pub : published) {
            if (pub == batch.id) {
                found = true;
                break;
            }
        }
        if (!found) {
            published.push_back(batch.id);
        }
    }
}

void DataPublisher::publishStatus(const char* status) {
    if (!MQTTClient::instance().isConnected()) return;
    
    String topic = MQTTClient::instance().getBaseTopic() + "/status";
    String payload = _buildStatusJSON(status);
    MQTTClient::instance().publish(topic, payload, true);
}

void DataPublisher::publishDiscovery() {
    if (!MQTTClient::instance().isConnected()) return;
    
    for (const auto& deviceId : _publishedDevices) {
        String baseId = deviceId;
        baseId.replace(" ", "_");
        baseId.toLowerCase();
        
        HADiscovery::instance().publishSensor(
            ("temperature_" + baseId).c_str(),
            ("Temperature " + deviceId).c_str(),
            "temperature", "°C", "measurement", nullptr, "mdi:thermometer"
        );
        HADiscovery::instance().publishSensor(
            ("target_temperature_" + baseId).c_str(),
            ("Target Temperature " + deviceId).c_str(),
            "temperature", "°C", "measurement", nullptr, "mdi:thermometer"
        );
        HADiscovery::instance().publishSensor(
            ("gravity_" + baseId).c_str(),
            ("Gravity " + deviceId).c_str(),
            "density", "°P", "measurement", nullptr, "mdi:beer"
        );
        HADiscovery::instance().publishSensor(
            ("battery_" + baseId).c_str(),
            ("Battery " + deviceId).c_str(),
            "battery", "%", "measurement", nullptr, "mdi:battery"
        );
        HADiscovery::instance().publishSensor(
            ("rssi_" + baseId).c_str(),
            ("RSSI " + deviceId).c_str(),
            "signal_strength", "dBm", "measurement", nullptr, "mdi:wifi"
        );
        HADiscovery::instance().publishBinarySensor(
            ("online_" + baseId).c_str(),
            ("Online " + deviceId).c_str(),
            "connectivity"
        );
    }
    
    for (const auto& batchId : _publishedBatches) {
        String baseId = batchId;
        baseId.replace(" ", "_");
        baseId.toLowerCase();
        
        HADiscovery::instance().publishSensor(
            ("og_" + baseId).c_str(),
            ("OG " + batchId).c_str(),
            "density", "°P", "measurement", nullptr, "mdi:beer"
        );
        HADiscovery::instance().publishSensor(
            ("fg_" + baseId).c_str(),
            ("FG " + batchId).c_str(),
            "density", "°P", "measurement", nullptr, "mdi:beer"
        );
        HADiscovery::instance().publishSensor(
            ("abv_" + baseId).c_str(),
            ("ABV " + batchId).c_str(),
            "alcohol", "%", "measurement", nullptr, "mdi:beer"
        );
    }
}

void DataPublisher::_publishDeviceMQTT(const RAPTDevice& device) {
    if (!MQTTClient::instance().isConnected()) return;
    
    String baseTopic = MQTTClient::instance().getBaseTopic();
    String deviceId = device.id;
    deviceId.replace(" ", "_");
    deviceId.toLowerCase();
    
    String payload = _buildDeviceJSON(device);
    String stateTopic = baseTopic + "/device/" + deviceId + "/state";
    MQTTClient::instance().publish(stateTopic, payload);
    
    String tempTopic = baseTopic + "/device/" + deviceId + "/temperature";
    MQTTClient::instance().publish(tempTopic, String(device.temperature, 2));
    
    String targetTempTopic = baseTopic + "/device/" + deviceId + "/target_temperature";
    MQTTClient::instance().publish(targetTempTopic, String(device.target_temperature, 2));
    
    String gravTopic = baseTopic + "/device/" + deviceId + "/gravity";
    MQTTClient::instance().publish(gravTopic, String(device.gravity, 3));
    
    String battTopic = baseTopic + "/device/" + deviceId + "/battery";
    MQTTClient::instance().publish(battTopic, String(device.battery, 1));
    
    String rssiTopic = baseTopic + "/device/" + deviceId + "/rssi";
    MQTTClient::instance().publish(rssiTopic, String(device.rssi));
    
    String onlineTopic = baseTopic + "/device/" + deviceId + "/online";
    MQTTClient::instance().publish(onlineTopic, device.online ? "ON" : "OFF");
    
    String nameTopic = baseTopic + "/device/" + deviceId + "/name";
    MQTTClient::instance().publish(nameTopic, device.name, true);
    
    String typeTopic = baseTopic + "/device/" + deviceId + "/type";
    MQTTClient::instance().publish(typeTopic, device.type, true);
}

void DataPublisher::_publishBatchMQTT(const RAPTBatch& batch) {
    if (!MQTTClient::instance().isConnected()) return;
    
    String baseTopic = MQTTClient::instance().getBaseTopic();
    String batchId = batch.id;
    batchId.replace(" ", "_");
    batchId.toLowerCase();
    
    String payload = _buildBatchJSON(batch);
    String stateTopic = baseTopic + "/batch/" + batchId + "/state";
    MQTTClient::instance().publish(stateTopic, payload);
    
    String ogTopic = baseTopic + "/batch/" + batchId + "/og";
    MQTTClient::instance().publish(ogTopic, String(batch.og, 2));
    
    String fgTopic = baseTopic + "/batch/" + batchId + "/fg";
    MQTTClient::instance().publish(fgTopic, String(batch.fg, 2));
    
    String abvTopic = baseTopic + "/batch/" + batchId + "/abv";
    MQTTClient::instance().publish(abvTopic, String(batch.abv, 2));
    
    String nameTopic = baseTopic + "/batch/" + batchId + "/name";
    MQTTClient::instance().publish(nameTopic, batch.name, true);
    
    String statusTopic = baseTopic + "/batch/" + batchId + "/status";
    MQTTClient::instance().publish(statusTopic, batch.status, true);
    
    String yeastTopic = baseTopic + "/batch/" + batchId + "/yeast";
    MQTTClient::instance().publish(yeastTopic, batch.yeast, true);
    
    String deviceTopic = baseTopic + "/batch/" + batchId + "/device_id";
    MQTTClient::instance().publish(deviceTopic, batch.device_id, true);
}

String DataPublisher::_buildDeviceJSON(const RAPTDevice& device) {
    StaticJsonDocument<1024> doc;
    doc["id"] = device.id;
    doc["name"] = device.name;
    doc["type"] = device.type;
    doc["temperature"] = device.temperature;
    doc["target_temperature"] = device.target_temperature;
    doc["gravity"] = device.gravity;
    doc["battery"] = device.battery;
    doc["rssi"] = device.rssi;
    doc["online"] = device.online;
    doc["last_seen"] = device.last_seen;
    doc["timestamp"] = millis();
    doc["bridge_id"] = ConfigManager::instance().getDeviceId();
    doc["bridge_ip"] = WiFi.localIP().toString();
    
    String output;
    serializeJson(doc, output);
    return output;
}

String DataPublisher::_buildBatchJSON(const RAPTBatch& batch) {
    StaticJsonDocument<1024> doc;
    doc["id"] = batch.id;
    doc["name"] = batch.name;
    doc["status"] = batch.status;
    doc["og"] = batch.og;
    doc["fg"] = batch.fg;
    doc["abv"] = batch.abv;
    doc["yeast"] = batch.yeast;
    doc["start_date"] = batch.start_date;
    doc["device_id"] = batch.device_id;
    doc["timestamp"] = millis();
    doc["bridge_id"] = ConfigManager::instance().getDeviceId();
    doc["bridge_ip"] = WiFi.localIP().toString();
    
    String output;
    serializeJson(doc, output);
    return output;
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
    doc["rapt_authenticated"] = RAPTClient::instance().isAuthenticated();
    doc["device_count"] = _publishedDevices.size();
    doc["batch_count"] = _publishedBatches.size();
    
    String payload;
    serializeJson(doc, payload);
    return payload;
}
