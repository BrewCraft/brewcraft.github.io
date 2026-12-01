#pragma once

#include <Arduino.h>
#include <WiFi.h>
#include <ESPAsyncWebServer.h>
#include <DNSServer.h>
#include "config.h"

class WiFiManager {
public:
    static WiFiManager& instance() {
        static WiFiManager inst;
        return inst;
    }

    bool begin(AsyncWebServer* server = nullptr);
    void loop();
    bool connect();
    void startConfigPortal(uint16_t timeout = 180);
    void stopConfigPortal();
    bool isConnected() const { return _connected; }
    bool isConfigPortalActive() const { return _portalActive; }
    String getIP() const;
    String getMacAddress() const;
    void setConfigPortalCallback(std::function<void()> cb) { _portalCallback = cb; }
    void setConnectCallback(std::function<void()> cb) { _connectCallback = cb; }
    void setDisconnectCallback(std::function<void()> cb) { _disconnectCallback = cb; }

private:
    WiFiManager() = default;
    ~WiFiManager();
    
    bool _connectToWiFi();
    void _startAP();
    void _setupConfigServer();
    void _handleRoot(AsyncWebServerRequest* request);
    void _handleSave(AsyncWebServerRequest* request);
    void _handleScan(AsyncWebServerRequest* request);
    void _handleReset(AsyncWebServerRequest* request);
    void _handleReboot(AsyncWebServerRequest* request);
    String _generateConfigPage();
    String _generateScanResults();
    
    AsyncWebServer* _server = nullptr;
    AsyncWebServer _internalServer{80};
    DNSServer _dnsServer;
    bool _connected = false;
    bool _portalActive = false;
    bool _useInternalServer = false;
    uint32_t _portalStartTime = 0;
    uint16_t _portalTimeout = 180;
    std::function<void()> _portalCallback;
    std::function<void()> _connectCallback;
    std::function<void()> _disconnectCallback;
    String _apSSID;
    String _apPassword = "brewbridge";
};
