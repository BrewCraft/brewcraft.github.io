#include <Arduino.h>
#include <ArduinoOTA.h>
#include "config.h"
#include "wifi_manager.h"
#include "mqtt_client.h"
#include "ha_discovery.h"
#include "rapt_client.h"

AsyncWebServer server(80);

void setup() {
    Serial.begin(115200);
    delay(100);
    
    Serial.println("\n\n=== RAPT Bridge Starting ===");
    
    ConfigManager::instance().begin();
    ConfigManager::instance().printConfig();
    
    WiFiManager::instance().begin(&server);
    WiFiManager::instance().setConnectCallback([]() {
        Serial.println("WiFi Connected!");
        RAPTClient::instance().begin();
        ArduinoOTA.begin();
    });
    WiFiManager::instance().setDisconnectCallback([]() {
        Serial.println("WiFi Disconnected!");
    });
    
    MQTTClient::instance().begin();
    HADiscovery::instance().begin();
    
    RAPTClient::instance().setDeviceCallback([](const std::vector<RAPTDevice>& devices) {
        DataPublisher::instance().publishDevices(devices);
    });
    
    RAPTClient::instance().setBatchCallback([](const std::vector<RAPTBatch>& batches) {
        DataPublisher::instance().publishBatches(batches);
    });
    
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
    
    Serial.println("=== RAPT Bridge Ready ===");
}

void loop() {
    WiFiManager::instance().loop();
    MQTTClient::instance().loop();
    RAPTClient::instance().loop();
    DataPublisher::instance().loop();
    ArduinoOTA.handle();
    
    static uint32_t lastHeapLog = 0;
    if (millis() - lastHeapLog > 60000) {
        lastHeapLog = millis();
        if (ConfigManager::instance().config().debug) {
            Serial.printf("Free heap: %d, WiFi: %s, MQTT: %s, RAPT: %s\n",
                          ESP.getFreeHeap(),
                          WiFiManager::instance().isConnected() ? "OK" : "FAIL",
                          MQTTClient::instance().isConnected() ? "OK" : "FAIL",
                          RAPTClient::instance().isAuthenticated() ? "OK" : "FAIL");
        }
    }
}
