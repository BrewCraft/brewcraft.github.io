#include "ha_discovery.h"

void HADiscovery::begin() {
    if (_initialized) return;
    _deviceId = ConfigManager::instance().getDeviceId();
    _initialized = true;
}

String HADiscovery::getDiscoveryTopic(const char* component, const char* objectId) const {
    auto& cfg = ConfigManager::instance().config();
    String topic = cfg.ha.discovery_prefix;
    topic += "/";
    topic += component;
    topic += "/";
    topic += _deviceId;
    topic += "/";
    topic += objectId;
    topic += "/config";
    return topic;
}

String HADiscovery::getStateTopic(const char* objectId) const {
    String topic = MQTTClient::instance().getBaseTopic();
    topic += "/sensor/";
    topic += objectId;
    topic += "/state";
    return topic;
}

String HADiscovery::getAvailabilityTopic() const {
    return MQTTClient::instance().getLwtTopic();
}

void HADiscovery::publishDeviceInfo(JsonObject& obj) {
    auto& cfg = ConfigManager::instance().config();
    obj["name"] = cfg.ha.device_name;
    obj["model"] = cfg.ha.device_model;
    obj["manufacturer"] = cfg.ha.device_manufacturer;
    obj["sw_version"] = cfg.ha.device_sw_version;
    obj["hw_version"] = cfg.ha.device_hw_version;
    obj["serial_number"] = _deviceId;
    JsonArray identifiers = obj.createNestedArray("identifiers");
    identifiers.add(_deviceId);
    JsonArray connections = obj.createNestedArray("connections");
    JsonArray conn = connections.createNestedArray();
    conn.add("mac");
    conn.add(WiFi.macAddress());
}

void HADiscovery::_publishConfig(const char* component, const char* objectId, JsonDocument& doc) {
    if (!MQTTClient::instance().isConnected()) return;
    
    JsonObject device = doc.createNestedObject("device");
    publishDeviceInfo(device);
    
    doc["availability"] = JsonArray();
    JsonArray avail = doc["availability"].as<JsonArray>();
    JsonObject availObj = avail.createNestedObject();
    availObj["topic"] = getAvailabilityTopic();
    availObj["payload_available"] = MQTTClient::ONLINE_PAYLOAD;
    availObj["payload_not_available"] = MQTTClient::OFFLINE_PAYLOAD;
    
    String topic = getDiscoveryTopic(component, objectId);
    String payload;
    serializeJson(doc, payload);
    
    MQTTClient::instance().publish(topic, payload, true);
}

void HADiscovery::publishSensor(const char* objectId, const char* name, const char* deviceClass,
                                const char* unitOfMeasurement, const char* stateClass,
                                const char* valueTemplate, const char* icon) {
    if (!_initialized) begin();
    
    StaticJsonDocument<1024> doc;
    doc["name"] = name;
    doc["unique_id"] = _deviceId + "_" + objectId;
    doc["state_topic"] = getStateTopic(objectId);
    doc["device_class"] = deviceClass;
    doc["unit_of_measurement"] = unitOfMeasurement;
    doc["state_class"] = stateClass;
    doc["force_update"] = true;
    
    if (valueTemplate) {
        doc["value_template"] = valueTemplate;
    }
    if (icon) {
        doc["icon"] = icon;
    }
    
    _publishConfig("sensor", objectId, doc);
}

void HADiscovery::publishBinarySensor(const char* objectId, const char* name, const char* deviceClass,
                                      const char* payloadOn, const char* payloadOff) {
    if (!_initialized) begin();
    
    StaticJsonDocument<1024> doc;
    doc["name"] = name;
    doc["unique_id"] = _deviceId + "_" + objectId;
    doc["state_topic"] = getStateTopic(objectId);
    doc["device_class"] = deviceClass;
    doc["payload_on"] = payloadOn;
    doc["payload_off"] = payloadOff;
    
    _publishConfig("binary_sensor", objectId, doc);
}

void HADiscovery::clearEntity(const char* objectId) {
    if (!MQTTClient::instance().isConnected()) return;
    
    String topic = getDiscoveryTopic("sensor", objectId);
    MQTTClient::instance().publish(topic, "", true);
    
    topic = getDiscoveryTopic("binary_sensor", objectId);
    MQTTClient::instance().publish(topic, "", true);
}

void HADiscovery::clearAll() {
    if (!MQTTClient::instance().isConnected()) return;
    
    String baseTopic = ConfigManager::instance().config().ha.discovery_prefix;
    baseTopic += "/";
    baseTopic += _deviceId;
    baseTopic += "/#";
    
    MQTTClient::instance().publish(baseTopic, "", true);
}

void HADiscovery::publishAll() {
    if (!ConfigManager::instance().config().ha.enabled) return;
    if (!MQTTClient::instance().isConnected()) return;
    
    publishSensor("gravity", "Gravity", "density", "°P", "measurement", nullptr, "mdi:beer");
    publishSensor("temperature", "Temperature", "temperature", "°C", "measurement", nullptr, "mdi:thermometer");
    publishSensor("battery", "Battery", "battery", "%", "measurement", nullptr, "mdi:battery");
    publishSensor("rssi", "RSSI", "signal_strength", "dBm", "measurement", nullptr, "mdi:wifi");
    publishSensor("angle", "Angle", "angle", "°", "measurement", nullptr, "mdi:angle-acute");
    publishBinarySensor("active", "Active", "running");
}
