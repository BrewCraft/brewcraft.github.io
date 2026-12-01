#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include "config.h"

struct RAPTDevice {
    String id;
    String name;
    String type;
    float temperature = 0.0;
    float target_temperature = 0.0;
    float gravity = 0.0;
    float battery = 0.0;
    int rssi = 0;
    bool online = false;
    uint32_t last_seen = 0;
};

struct RAPTBatch {
    String id;
    String name;
    String status;
    float og = 0.0;
    float fg = 0.0;
    float abv = 0.0;
    String yeast;
    uint32_t start_date = 0;
    String device_id;
};

class RAPTClient {
public:
    using DeviceCallback = std::function<void(const std::vector<RAPTDevice>&)>;
    using BatchCallback = std::function<void(const std::vector<RAPTBatch>&)>;
    
    static RAPTClient& instance() {
        static RAPTClient inst;
        return inst;
    }
    
    bool begin();
    void loop();
    void pollDevices();
    void pollBatches();
    void setDeviceCallback(DeviceCallback cb) { _deviceCallback = cb; }
    void setBatchCallback(BatchCallback cb) { _batchCallback = cb; }
    const std::vector<RAPTDevice>& getDevices() const { return _devices; }
    const std::vector<RAPTBatch>& getBatches() const { return _batches; }
    bool isAuthenticated() const { return _authenticated; }
    String getAccessToken() const { return _accessToken; }
    
private:
    RAPTClient() = default;
    
    bool _authenticate();
    bool _refreshToken();
    bool _fetchDevices();
    bool _fetchBatches();
    bool _makeRequest(const String& method, const String& endpoint, const String& payload, String& response, bool auth = true);
    String _getAuthHeader() const;
    
    WiFiClientSecure _client;
    HTTPClient _http;
    String _accessToken;
    String _refreshToken;
    uint32_t _tokenExpiry = 0;
    bool _authenticated = false;
    std::vector<RAPTDevice> _devices;
    std::vector<RAPTBatch> _batches;
    DeviceCallback _deviceCallback;
    BatchCallback _batchCallback;
    uint32_t _lastDevicePoll = 0;
    uint32_t _lastBatchPoll = 0;
    const uint32_t _devicePollInterval = 60000;
    const uint32_t _batchPollInterval = 300000;
    
    static const char* BASE_URL;
    static const char* CLIENT_ID;
    static const char* CLIENT_SECRET;
};
