#include "tilt_scanner.h"
#include "config.h"

const char* TiltScanner::TILT_UUIDS[16] = {
    "a495bb10c5b14b44b5121370f02d74de", // Red
    "a495bb20c5b14b44b5121370f02d74de", // Green
    "a495bb30c5b14b44b5121370f02d74de", // Black
    "a495bb40c5b14b44b5121370f02d74de", // Purple
    "a495bb50c5b14b44b5121370f02d74de", // Orange
    "a495bb60c5b14b44b5121370f02d74de", // Blue
    "a495bb70c5b14b44b5121370f02d74de", // Yellow
    "a495bb80c5b14b44b5121370f02d74de", // Pink
    "a495bb90c5b14b44b5121370f02d74de", // Teal
    "a495bba0c5b14b44b5121370f02d74de", // Grey
    "a495bbb0c5b14b44b5121370f02d74de", // White
    "a495bbc0c5b14b44b5121370f02d74de", // Light Blue
    "a495bbd0c5b14b44b5121370f02d74de", // Light Green
    "a495bbe0c5b14b44b5121370f02d74de", // Light Pink
    "a495bbf0c5b14b44b5121370f02d74de", // Light Yellow
    "a495bb00c5b14b44b5121370f02d74de"  // Pro (Black)
};

const char* TiltScanner::TILT_COLORS[16] = {
    "Red", "Green", "Black", "Purple", "Orange", "Blue", "Yellow", "Pink",
    "Teal", "Grey", "White", "Light Blue", "Light Green", "Light Pink", "Light Yellow", "Pro"
};

bool TiltScanner::begin() {
    NimBLEDevice::init("TiltBridge");
    _scan = NimBLEDevice::getScan();
    _scan->setAdvertisedDeviceCallbacks(new BLEAdvertisedDeviceCallbacks());
    _scan->setActiveScan(true);
    _scan->setInterval(100);
    _scan->setWindow(99);
    return true;
}

void TiltScanner::loop() {
    if (_scanning && _scanDuration > 0) {
        if (millis() - _scanStartTime > _scanDuration) {
            stopScan();
        }
    }
}

void TiltScanner::startScan(uint32_t duration) {
    if (_scanning) return;
    
    _scanDuration = duration > 0 ? duration : ConfigManager::instance().config().scan_duration;
    _scanning = true;
    _scanStartTime = millis();
    _scan->start(_scanDuration / 1000, false);
}

void TiltScanner::stopScan() {
    if (!_scanning) return;
    _scan->stop();
    _scanning = false;
}

void TiltScanner::_onAdvertisedDevice(BLEAdvertisedDevice* device) {
    TiltReading reading;
    if (_parseTiltData(device, reading)) {
        _addReading(reading);
    }
}

bool TiltScanner::_parseTiltData(BLEAdvertisedDevice* device, TiltReading& reading) {
    if (!device->haveManufacturerData()) return false;
    
    std::string mfrData = device->getManufacturerData();
    if (mfrData.length() < 25) return false;
    
    const uint8_t* data = (const uint8_t*)mfrData.data();
    if (data[0] != 0x4C || data[1] != 0x00) return false;
    if (data[2] != 0x02 || data[3] != 0x15) return false;
    
    char uuidStr[33];
    snprintf(uuidStr, sizeof(uuidStr), "%02x%02x%02x%02x%02x%02x%02x%02x%02x%02x%02x%02x%02x%02x%02x%02x",
             data[4], data[5], data[6], data[7], data[8], data[9], data[10], data[11],
             data[12], data[13], data[14], data[15], data[16], data[17], data[18], data[19]);
    
    reading.uuid = String(uuidStr).toLowerCase();
    reading.color = uuidToColor(reading.uuid);
    if (reading.color.length() == 0) return false;
    
    reading.major = (data[20] << 8) | data[21];
    reading.minor = (data[22] << 8) | data[23];
    reading.txPower = (int8_t)data[24];
    reading.rssi = device->getRSSI();
    reading.gravity = majorToGravity(reading.major);
    reading.temperature = minorToTemperature(reading.minor);
    reading.timestamp = millis();
    
    return true;
}

void TiltScanner::_addReading(const TiltReading& reading) {
    bool found = false;
    for (auto& r : _lastReadings) {
        if (r.uuid == reading.uuid) {
            r = reading;
            found = true;
            break;
        }
    }
    if (!found) {
        _lastReadings.push_back(reading);
    }
    
    if (_callback) {
        _callback(reading);
    }
}

String TiltScanner::uuidToColor(const String& uuid) {
    for (int i = 0; i < 16; i++) {
        if (uuid.equalsIgnoreCase(TILT_UUIDS[i])) {
            return String(TILT_COLORS[i]);
        }
    }
    return "";
}

float TiltScanner::majorToGravity(uint16_t major) {
    return major / 1000.0f;
}

float TiltScanner::minorToTemperature(uint16_t minor) {
    return (minor - 32) * 5.0f / 9.0f;
}

BLEAdvertisedDeviceCallbacks* TiltScanner::_createCallbacks() {
    return new BLEAdvertisedDeviceCallbacks();
}

class TiltAdvertisedCallbacks : public BLEAdvertisedDeviceCallbacks {
    void onResult(BLEAdvertisedDevice* device) override {
        TiltScanner::instance()._onAdvertisedDevice(device);
    }
};
