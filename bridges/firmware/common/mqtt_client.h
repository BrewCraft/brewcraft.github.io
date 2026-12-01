#pragma once

#include <Arduino.h>
#include <PubSubClient.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include "config.h"

class MQTTClient {
public:
    using Callback = std::function<void(char*, uint8_t*, unsigned int)>;
    
    static MQTTClient& instance() {
        static MQTTClient inst;
        return inst;
    }
    
    bool begin();
    void loop();
    bool connect();
    void disconnect();
    bool publish(const char* topic, const char* payload, bool retain = false, uint8_t qos = 1);
    bool publish(const String& topic, const String& payload, bool retain = false, uint8_t qos = 1);
    bool subscribe(const char* topic, uint8_t qos = 1);
    bool unsubscribe(const char* topic);
    void setCallback(Callback cb) { _callback = cb; }
    bool isConnected() const { return _connected; }
    String getClientId() const;
    String getBaseTopic() const;
    String getLwtTopic() const;
    
    static const char* ONLINE_PAYLOAD;
    static const char* OFFLINE_PAYLOAD;

private:
    MQTTClient() = default;
    
    bool _setupClient();
    void _publishLWT(bool online);
    static void _staticCallback(char* topic, uint8_t* payload, unsigned int length);
    
    WiFiClient _wifiClient;
    WiFiClientSecure _secureClient;
    PubSubClient* _client = nullptr;
    Callback _callback;
    bool _connected = false;
    bool _initialized = false;
    uint32_t _lastReconnectAttempt = 0;
    const uint32_t _reconnectInterval = 5000;
};
