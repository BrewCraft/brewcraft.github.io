#pragma once

#include <Arduino.h>
#include <NimBLEDevice.h>
#include <vector>
#include <functional>

struct TiltReading {
    String uuid;
    String color;
    uint16_t major;
    uint16_t minor;
    int8_t rssi;
    float gravity;
    float temperature;
    uint32_t timestamp;
    uint32_t txPower;
};

class TiltScanner {
public:
    using ReadingCallback = std::function<void(const TiltReading&)>;
    
    static TiltScanner& instance() {
        static TiltScanner inst;
        return inst;
    }
    
    bool begin();
    void loop();
    void startScan(uint32_t duration = 0);
    void stopScan();
    bool isScanning() const { return _scanning; }
    void setCallback(ReadingCallback cb) { _callback = cb; }
    const std::vector<TiltReading>& getLastReadings() const { return _lastReadings; }
    void clearReadings() { _lastReadings.clear(); }
    
    static String uuidToColor(const String& uuid);
    static float majorToGravity(uint16_t major);
    static float minorToTemperature(uint16_t minor);

private:
    TiltScanner() = default;
    
    static void _onAdvertisedDevice(BLEAdvertisedDevice* device);
    bool _parseTiltData(BLEAdvertisedDevice* device, TiltReading& reading);
    void _addReading(const TiltReading& reading);
    
    NimBLEScan* _scan = nullptr;
    ReadingCallback _callback;
    std::vector<TiltReading> _lastReadings;
    bool _scanning = false;
    uint32_t _scanDuration = 10000;
    uint32_t _scanStartTime = 0;
    
    static const char* TILT_UUIDS[16];
    static const char* TILT_COLORS[16];
};
