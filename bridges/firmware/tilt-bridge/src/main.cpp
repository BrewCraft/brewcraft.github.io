#include <Arduino.h>
#include <ArduinoOTA.h>
#include "config.h"
#include "wifi_manager.h"
#include "tilt_scanner.h"
#include "data_publisher.h"

AsyncWebServer server(80);

void setup() {
    Serial.begin(115200);
    delay(100);
    
    Serial.println("\n\n=== Tilt Bridge Starting ===");
    
    ConfigManager::instance().begin();
    ConfigManager::instance().printConfig();
    
    WiFiManager::instance().begin(&server);
    WiFiManager::instance().setConnectCallback([]() {
        Serial.println("WiFi Connected!");
        ArduinoOTA.begin();
    });
    WiFiManager::instance().setDisconnectCallback([]() {
        Serial.println("WiFi Disconnected!");
    });
    
    TiltScanner::instance().begin();
    TiltScanner::instance().setCallback([](const TiltReading& reading) {
        DataPublisher::instance().publishReading(reading);
    });
    
    DataPublisher::instance().begin();
    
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
    
    TiltScanner::instance().startScan();
    
    Serial.println("=== Tilt Bridge Ready ===");
}

void loop() {
    WiFiManager::instance().loop();
    TiltScanner::instance().loop();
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
