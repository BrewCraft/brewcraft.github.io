#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include "config.h"
#include "mqtt_client.h"

class HADiscovery {
public:
    static HADiscovery& instance() {
        static HADiscovery inst;
        return inst;
    }
    
    void begin();
    void publishAll();
    void publishSensor(const char* objectId, const char* name, const char* deviceClass, 
                       const char* unitOfMeasurement, const char* stateClass = "measurement",
                       const char* valueTemplate = nullptr, const char* icon = nullptr);
    void publishBinarySensor(const char* objectId, const char* name, const char* deviceClass,
                             const char* payloadOn = "ON", const char* payloadOff = "OFF");
    void publishDeviceInfo(JsonObject& obj);
    void clearEntity(const char* objectId);
    void clearAll();
    
    String getDiscoveryTopic(const char* component, const char* objectId) const;
    String getStateTopic(const char* objectId) const;
    String getAvailabilityTopic() const;

private:
    HADiscovery() = default;
    bool _initialized = false;
    String _deviceId;
    
    void _publishConfig(const char* component, const char* objectId, JsonDocument& doc);
};
