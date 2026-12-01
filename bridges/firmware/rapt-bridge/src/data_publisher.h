#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include "rapt_client.h"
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
    void publishDevices(const std::vector<RAPTDevice>& devices);
    void publishBatches(const std::vector<RAPTBatch>& batches);
    void publishStatus(const char* status);
    void publishDiscovery();
    
private:
    DataPublisher() = default;
    
    void _publishDeviceMQTT(const RAPTDevice& device);
    void _publishBatchMQTT(const RAPTBatch& batch);
    String _buildDeviceJSON(const RAPTDevice& device);
    String _buildBatchJSON(const RAPTBatch& batch);
    String _buildStatusJSON(const char* status);
    
    uint32_t _lastDiscovery = 0;
    std::vector<String> _publishedDevices;
    std::vector<String> _publishedBatches;
};
