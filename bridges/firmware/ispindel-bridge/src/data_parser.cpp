#include "data_parser.h"

bool DataParser::_parseCommon(JsonDocument& doc, iSpindelData& data) {
    if (doc.containsKey("name")) data.name = doc["name"].as<String>();
    if (doc.containsKey("ID")) data.id = doc["ID"].as<String>();
    if (doc.containsKey("angle")) data.angle = doc["angle"].as<float>();
    if (doc.containsKey("temperature")) data.temperature = doc["temperature"].as<float>();
    if (doc.containsKey("gravity")) data.gravity = doc["gravity"].as<float>();
    if (doc.containsKey("battery")) data.battery = doc["battery"].as<float>();
    if (doc.containsKey("RSSI")) data.rssi = doc["RSSI"].as<int>();
    if (doc.containsKey("interval")) data.interval = doc["interval"].as<uint32_t>();
    if (doc.containsKey("sleep")) data.sleep = doc["sleep"].as<uint32_t>();
    if (doc.containsKey("token")) data.token = doc["token"].as<String>();
    if (doc.containsKey("voltage")) data.voltage = doc["voltage"].as<float>();
    if (doc.containsKey("version")) data.version = doc["version"].as<String>();
    if (doc.containsKey("hw_version")) data.hw_version = doc["hw_version"].as<String>();
    
    data.timestamp = millis();
    return true;
}

bool DataParser::parseHTTP(const String& json, iSpindelData& data) {
    StaticJsonDocument<1024> doc;
    DeserializationError err = deserializeJson(doc, json);
    if (err) return false;
    return _parseCommon(doc, data);
}

bool DataParser::parseUDP(const String& json, iSpindelData& data) {
    StaticJsonDocument<1024> doc;
    DeserializationError err = deserializeJson(doc, json);
    if (err) return false;
    return _parseCommon(doc, data);
}

String DataParser::toJSON(const iSpindelData& data) {
    StaticJsonDocument<1024> doc;
    doc["name"] = data.name;
    doc["ID"] = data.id;
    doc["angle"] = data.angle;
    doc["temperature"] = data.temperature;
    doc["gravity"] = data.gravity;
    doc["battery"] = data.battery;
    doc["RSSI"] = data.rssi;
    doc["interval"] = data.interval;
    doc["sleep"] = data.sleep;
    doc["token"] = data.token;
    doc["voltage"] = data.voltage;
    doc["version"] = data.version;
    doc["hw_version"] = data.hw_version;
    doc["timestamp"] = data.timestamp;
    doc["bridge_id"] = ConfigManager::instance().getDeviceId();
    doc["bridge_ip"] = WiFi.localIP().toString();
    
    String output;
    serializeJson(doc, output);
    return output;
}

String DataParser::toInfluxLineProtocol(const iSpindelData& data, const String& measurement) {
    String line = measurement;
    line += ",device_id=" + data.id;
    line += ",bridge_id=" + ConfigManager::instance().getDeviceId();
    line += " angle=" + String(data.angle, 2);
    line += ",temperature=" + String(data.temperature, 2);
    line += ",gravity=" + String(data.gravity, 3);
    line += ",battery=" + String(data.battery, 1);
    line += ",rssi=" + String(data.rssi);
    line += ",voltage=" + String(data.voltage, 2);
    line += ",interval=" + String(data.interval);
    line += " " + String(data.timestamp * 1000000ULL);
    return line;
}
