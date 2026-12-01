#include <Arduino.h>
#include <ArduinoOTA.h>
#include <AsyncUDP.h>
#include "config.h"
#include "wifi_manager.h"
#include "mqtt_client.h"
#include "ha_discovery.h"
#include "http_server.h"
#include "udp_server.h"
#include "data_parser.h"

AsyncWebServer server(80);

void setup() {
    Serial.begin(115200);
    delay(100);
    
    Serial.println("\n\n=== iSpindel Bridge Starting ===");
    
    ConfigManager::instance().begin();
    ConfigManager::instance().printConfig();
    
    WiFiManager::instance().begin(&server);
    WiFiManager::instance().setConnectCallback([]() {
        Serial.println("WiFi Connected!");
        HTTPServer::instance().begin(&server);
        UDPServer::instance().begin(9501);
        ArduinoOTA.begin();
    });
    WiFiManager::instance().setDisconnectCallback([]() {
        Serial.println("WiFi Disconnected!");
    });
    
    HTTPServer::instance().setDataCallback([](const iSpindelData& data) {
        DataPublisher::instance().publishData(data);
    });
    
    UDPServer::instance().setDataCallback([](const iSpindelData& data) {
        DataPublisher::instance().publishData(data);
    });
    
    MQTTClient::instance().begin();
    HADiscovery::instance().begin();
    
    ArduinoOTA.setHostname(ConfigManager::instance().config().wifi.hostname);
    ArduinoOTA.onStart([]() {
        String type = ArduinoOTA.getCommand() == U_FLASH ? "sketch" : "filesystem";
        Serial.println("OTA Update: " + type);
    });
    ArduinoOTA.onEnd([]() {
        Serial.println("\nOTA Complete");
    });
    ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
        Serial.printf("OTA Progress: %u%%\r", (progress * 100) / total);
    });
    ArduinoOTA.onError([](ota_error_t error) {
        Serial.printf("OTA Error[%u]: ", error);
    });
    
    server.begin();
    
    if (strlen(ConfigManager::instance().config().wifi.ssid) == 0) {
        WiFiManager::instance().startConfigPortal();
    }
    
    Serial.println("=== iSpindel Bridge Ready ===");
}

void loop() {
    WiFiManager::instance().loop();
    HTTPServer::instance().loop();
    UDPServer::instance().loop();
    MQTTClient::instance().loop();
    DataPublisher::instance().loop();
    ArduinoOTA.handle();
    
    static uint32_t lastHeapLog = 0;
    if (millis() - lastHeapLog > 60000) {
        lastHeapLog = millis();
        if (ConfigManager::instance().config().debug) {
            Serial.printf("Free heap: %d, WiFi: %s, MQTT: %s\n",
                          ESP.getFreeHeap(),
                          WiFiManager::instance().isConnected() ? "OK" : "FAIL",
                          MQTTClient::instance().isConnected() ? "OK" : "FAIL");
        }
    }
}
