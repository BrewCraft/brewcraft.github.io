#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include "tilt_scanner.h"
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
    void publishReading(const TiltReading& reading);
    void publishAllReadings();
    void publishStatus(const char* status);
    void publishDiscovery();
    
private:
    DataPublisher() = default;
    
    void _publishMQTT(const TiltReading& reading);
    void _publishHTTP(const TiltReading& reading);
    String _buildJSONPayload(const TiltReading& reading);
    String _buildStatusJSON(const char* status);
    bool _shouldPublish(const TiltReading& reading);
    
    uint32_t _lastPublish = 0;
    uint32_t _lastDiscovery = 0;
    std::vector<String> _publishedColors;
};
