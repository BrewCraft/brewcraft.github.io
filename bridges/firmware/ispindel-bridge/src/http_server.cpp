#include "http_server.h"
#include "config.h"
#include <ArduinoJson.h>
#include <Update.h>

bool HTTPServer::begin(AsyncWebServer* server) {
    _server = server;
    
    _server->on("/data", HTTP_POST, [this](AsyncWebServerRequest* request) { _handleData(request); });
    _server->on("/info", HTTP_GET, [this](AsyncWebServerRequest* request) { _handleInfo(request); });
    _server->on("/config", HTTP_GET, [this](AsyncWebServerRequest* request) { _handleConfig(request); });
    _server->on("/update", HTTP_POST, [this](AsyncWebServerRequest* request) { _handleUpdate(request); });
    
    return true;
}

void HTTPServer::loop() {
    // Nothing needed for async server
}

void HTTPServer::_handleData(AsyncWebServerRequest* request) {
    if (request->contentType() != "application/json") {
        request->send(400, "application/json", "{\"error\":\"Content-Type must be application/json\"}");
        return;
    }
    
    if (!request->hasParam("plain", true)) {
        request->send(400, "application/json", "{\"error\":\"No JSON payload\"}");
        return;
    }
    
    String json = request->getParam("plain", true)->value();
    iSpindelData data;
    
    if (DataParser::instance().parseHTTP(json, data)) {
        if (_dataCallback) {
            _dataCallback(data);
        }
        
        StaticJsonDocument<256> response;
        response["success"] = true;
        response["message"] = "Data received";
        String responseStr;
        serializeJson(response, responseStr);
        request->send(200, "application/json", responseStr);
    } else {
        request->send(400, "application/json", "{\"error\":\"Invalid JSON format\"}");
    }
}

void HTTPServer::_handleInfo(AsyncWebServerRequest* request) {
    StaticJsonDocument<512> doc;
    doc["name"] = "iSpindel Bridge";
    doc["version"] = "1.0.0";
    doc["device_id"] = ConfigManager::instance().getDeviceId();
    doc["uptime"] = millis();
    doc["free_heap"] = ESP.getFreeHeap();
    doc["wifi_rssi"] = WiFi.RSSI();
    doc["ip"] = WiFi.localIP().toString();
    doc["mac"] = WiFi.macAddress();
    
    auto& cfg = ConfigManager::instance().config();
    doc["mqtt_enabled"] = cfg.mqtt.enabled;
    doc["mqtt_host"] = cfg.mqtt.host;
    
    String response;
    serializeJson(doc, response);
    request->send(200, "application/json", response);
}

void HTTPServer::_handleConfig(AsyncWebServerRequest* request) {
    auto& cfg = ConfigManager::instance().config();
    
    if (request->method() == HTTP_GET) {
        StaticJsonDocument<1024> doc;
        doc["ssid"] = cfg.wifi.ssid;
        doc["hostname"] = cfg.wifi.hostname;
        doc["dhcp"] = cfg.wifi.dhcp;
        doc["mqtt_host"] = cfg.mqtt.host;
        doc["mqtt_port"] = cfg.mqtt.port;
        doc["mqtt_username"] = cfg.mqtt.username;
        doc["mqtt_base_topic"] = cfg.mqtt.base_topic;
        doc["mqtt_enabled"] = cfg.mqtt.enabled;
        doc["ha_enabled"] = cfg.ha.enabled;
        doc["update_interval"] = cfg.update_interval;
        
        String response;
        serializeJson(doc, response);
        request->send(200, "application/json", response);
    } else if (request->method() == HTTP_POST) {
        if (!request->hasParam("plain", true)) {
            request->send(400, "application/json", "{\"error\":\"No JSON payload\"}");
            return;
        }
        
        String json = request->getParam("plain", true)->value();
        StaticJsonDocument<1024> doc;
        DeserializationError err = deserializeJson(doc, json);
        
        if (err) {
            request->send(400, "application/json", "{\"error\":\"Invalid JSON\"}");
            return;
        }
        
        bool changed = false;
        
        if (doc.containsKey("ssid")) {
            String v = doc["ssid"].as<String>();
            v.toCharArray(cfg.wifi.ssid, sizeof(cfg.wifi.ssid));
            changed = true;
        }
        if (doc.containsKey("password")) {
            String v = doc["password"].as<String>();
            v.toCharArray(cfg.wifi.password, sizeof(cfg.wifi.password));
            changed = true;
        }
        if (doc.containsKey("hostname")) {
            String v = doc["hostname"].as<String>();
            v.toCharArray(cfg.wifi.hostname, sizeof(cfg.wifi.hostname));
            changed = true;
        }
        if (doc.containsKey("dhcp")) {
            cfg.wifi.dhcp = doc["dhcp"].as<bool>();
            changed = true;
        }
        if (doc.containsKey("mqtt_host")) {
            String v = doc["mqtt_host"].as<String>();
            v.toCharArray(cfg.mqtt.host, sizeof(cfg.mqtt.host));
            changed = true;
        }
        if (doc.containsKey("mqtt_port")) {
            cfg.mqtt.port = doc["mqtt_port"].as<uint16_t>();
            changed = true;
        }
        if (doc.containsKey("mqtt_username")) {
            String v = doc["mqtt_username"].as<String>();
            v.toCharArray(cfg.mqtt.username, sizeof(cfg.mqtt.username));
            changed = true;
        }
        if (doc.containsKey("mqtt_password")) {
            String v = doc["mqtt_password"].as<String>();
            v.toCharArray(cfg.mqtt.password, sizeof(cfg.mqtt.password));
            changed = true;
        }
        if (doc.containsKey("mqtt_base_topic")) {
            String v = doc["mqtt_base_topic"].as<String>();
            v.toCharArray(cfg.mqtt.base_topic, sizeof(cfg.mqtt.base_topic));
            changed = true;
        }
        if (doc.containsKey("mqtt_enabled")) {
            cfg.mqtt.enabled = doc["mqtt_enabled"].as<bool>();
            changed = true;
        }
        if (doc.containsKey("ha_enabled")) {
            cfg.ha.enabled = doc["ha_enabled"].as<bool>();
            changed = true;
        }
        if (doc.containsKey("update_interval")) {
            cfg.update_interval = doc["update_interval"].as<uint32_t>();
            changed = true;
        }
        
        if (changed) {
            ConfigManager::instance().save();
        }
        
        StaticJsonDocument<128> response;
        response["success"] = true;
        response["reboot_required"] = changed;
        String responseStr;
        serializeJson(response, responseStr);
        request->send(200, "application/json", responseStr);
        
        if (changed) {
            delay(500);
            ESP.restart();
        }
    }
}

void HTTPServer::_handleUpdate(AsyncWebServerRequest* request) {
    // Handle OTA update via HTTP
    request->send(200, "text/plain", "OTA update not implemented via HTTP. Use ArduinoOTA.");
}
