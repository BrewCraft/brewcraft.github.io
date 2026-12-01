#pragma once

#include <Arduino.h>
#include <Preferences.h>

#define NVS_NAMESPACE "bridge_cfg"
#define CONFIG_VERSION 1

struct WiFiConfig {
    char ssid[33] = "";
    char password[65] = "";
    char hostname[33] = "esp-bridge";
    bool dhcp = true;
    IPAddress static_ip;
    IPAddress gateway;
    IPAddress subnet;
    IPAddress dns1;
    IPAddress dns2;
};

struct MQTTConfig {
    char host[65] = "";
    uint16_t port = 1883;
    char username[33] = "";
    char password[65] = "";
    char client_id[33] = "";
    char base_topic[65] = "brewbridge";
    bool enabled = false;
    bool use_tls = false;
    char ca_cert[1024] = "";
    char client_cert[1024] = "";
    char client_key[1024] = "";
    uint16_t keepalive = 60;
    bool clean_session = true;
    uint8_t qos = 1;
    bool retain = false;
    char lwt_topic[65] = "";
    char lwt_payload[65] = "offline";
    uint8_t lwt_qos = 1;
    bool lwt_retain = true;
};

struct HAConfig {
    bool enabled = false;
    char discovery_prefix[33] = "homeassistant";
    char device_name[65] = "Brew Bridge";
    char device_model[33] = "ESP32";
    char device_manufacturer[33] = "BrewFather";
    char device_sw_version[17] = "1.0.0";
    char device_hw_version[17] = "1.0";
    char device_serial[33] = "";
};

struct BridgeConfig {
    uint8_t version = CONFIG_VERSION;
    WiFiConfig wifi;
    MQTTConfig mqtt;
    HAConfig ha;
    uint32_t update_interval = 30000;
    uint32_t scan_duration = 10000;
    bool debug = false;
    char ntp_server[65] = "pool.ntp.org";
    int8_t timezone_offset = 0;
    bool use_dst = false;
};

class ConfigManager {
public:
    static ConfigManager& instance() {
        static ConfigManager inst;
        return inst;
    }

    bool begin();
    bool load();
    bool save();
    bool reset();
    
    BridgeConfig& config() { return _config; }
    const BridgeConfig& config() const { return _config; }
    
    String getDeviceId() const;
    String getBaseTopic() const;
    String getLwtTopic() const;
    
    void setDefaults();
    void printConfig() const;

private:
    ConfigManager() = default;
    Preferences _prefs;
    BridgeConfig _config;
    bool _initialized = false;
};
