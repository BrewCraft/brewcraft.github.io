#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include "data_parser.h"
#include "mqtt_client.h"
#include "ha_discovery.h"
#include "config.h"

class DataPublisher {
public:
    static DataPublisher& instance() {
        static DataPublisher inst;
        return inst;
    }
    
    void begin();
    void loop();
    void publishData(const iSpindelData& data);
    void publishStatus(const char* status);
    void publishDiscovery();
    
private:
    DataPublisher() = default;
    
    void _publishMQTT(const iSpindelData& data);
    void _publishHTTP(const iSpindelData& data);
    String _buildJSONPayload(const iSpindelData& data);
    String _buildStatusJSON(const char* status);
    
    uint32_t _lastPublish = 0;
    uint32_t _lastDiscovery = 0;
    String _lastDeviceId;
};
