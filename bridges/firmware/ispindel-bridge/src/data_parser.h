#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

struct iSpindelData {
    String name;
    String id;
    float angle = 0.0;
    float temperature = 0.0;
    float gravity = 0.0;
    float battery = 0.0;
    int rssi = 0;
    uint32_t interval = 0;
    uint32_t sleep = 0;
    uint32_t timestamp = 0;
    String token;
    float voltage = 0.0;
    String version;
    String hw_version;
};

class DataParser {
public:
    static DataParser& instance() {
        static DataParser inst;
        return inst;
    }
    
    bool parseHTTP(const String& json, iSpindelData& data);
    bool parseUDP(const String& json, iSpindelData& data);
    String toJSON(const iSpindelData& data);
    String toInfluxLineProtocol(const iSpindelData& data, const String& measurement = "ispindel");
    
private:
    DataParser() = default;
    
    bool _parseCommon(JsonDocument& doc, iSpindelData& data);
};
