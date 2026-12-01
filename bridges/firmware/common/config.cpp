#include "config.h"
#include <WiFi.h>
#include <esp_chip_info.h>

bool ConfigManager::begin() {
    if (_initialized) return true;
    _initialized = _prefs.begin(NVS_NAMESPACE, false);
    if (!_initialized) return false;
    return load();
}

bool ConfigManager::load() {
    if (!_initialized) return false;
    size_t size = _prefs.getBytesLength("config");
    if (size != sizeof(BridgeConfig)) {
        setDefaults();
        return save();
    }
    _prefs.getBytes("config", &_config, sizeof(BridgeConfig));
    if (_config.version != CONFIG_VERSION) {
        setDefaults();
        return save();
    }
    return true;
}

bool ConfigManager::save() {
    if (!_initialized) return false;
    _config.version = CONFIG_VERSION;
    return _prefs.putBytes("config", &_config, sizeof(BridgeConfig));
}

bool ConfigManager::reset() {
    if (!_initialized) return false;
    _prefs.clear();
    setDefaults();
    return save();
}

String ConfigManager::getDeviceId() const {
    uint64_t chipid = ESP.getEfuseMac();
    char buf[17];
    snprintf(buf, sizeof(buf), "%04X%08X", (uint16_t)(chipid >> 32), (uint32_t)chipid);
    return String(buf);
}

String ConfigManager::getBaseTopic() const {
    String topic = _config.mqtt.base_topic;
    topic += "/";
    topic += getDeviceId();
    return topic;
}

String ConfigManager::getLwtTopic() const {
    if (strlen(_config.mqtt.lwt_topic) > 0) {
        return String(_config.mqtt.lwt_topic);
    }
    return getBaseTopic() + "/status";
}

void ConfigManager::setDefaults() {
    memset(&_config, 0, sizeof(BridgeConfig));
    _config.version = CONFIG_VERSION;
    strcpy(_config.wifi.hostname, "brew-bridge");
    _config.wifi.dhcp = true;
    _config.mqtt.port = 1883;
    _config.mqtt.keepalive = 60;
    _config.mqtt.clean_session = true;
    _config.mqtt.qos = 1;
    _config.mqtt.retain = false;
    _config.mqtt.lwt_qos = 1;
    _config.mqtt.lwt_retain = true;
    strcpy(_config.mqtt.base_topic, "brewbridge");
    strcpy(_config.mqtt.lwt_payload, "offline");
    _config.ha.enabled = false;
    strcpy(_config.ha.discovery_prefix, "homeassistant");
    strcpy(_config.ha.device_name, "Brew Bridge");
    strcpy(_config.ha.device_model, "ESP32");
    strcpy(_config.ha.device_manufacturer, "BrewFather");
    strcpy(_config.ha.device_sw_version, "1.0.0");
    strcpy(_config.ha.device_hw_version, "1.0");
    _config.update_interval = 30000;
    _config.scan_duration = 10000;
    _config.debug = false;
    strcpy(_config.ntp_server, "pool.ntp.org");
    _config.timezone_offset = 0;
    _config.use_dst = false;
    
    String devId = getDeviceId();
    devId.toCharArray(_config.ha.device_serial, sizeof(_config.ha.device_serial));
    devId.toCharArray(_config.mqtt.client_id, sizeof(_config.mqtt.client_id));
}

void ConfigManager::printConfig() const {
    Serial.println("=== Bridge Config ===");
    Serial.printf("Version: %d\n", _config.version);
    Serial.printf("WiFi SSID: %s\n", _config.wifi.ssid);
    Serial.printf("WiFi Hostname: %s\n", _config.wifi.hostname);
    Serial.printf("MQTT Host: %s:%d\n", _config.mqtt.host, _config.mqtt.port);
    Serial.printf("MQTT Base Topic: %s\n", _config.mqtt.base_topic);
    Serial.printf("MQTT Enabled: %s\n", _config.mqtt.enabled ? "true" : "false");
    Serial.printf("HA Enabled: %s\n", _config.ha.enabled ? "true" : "false");
    Serial.printf("Update Interval: %d ms\n", _config.update_interval);
    Serial.printf("Device ID: %s\n", getDeviceId().c_str());
    Serial.println("=====================");
}
