#pragma once

#include <Arduino.h>
#include <ESPAsyncWebServer.h>
#include "data_parser.h"

class HTTPServer {
public:
    static HTTPServer& instance() {
        static HTTPServer inst;
        return inst;
    }
    
    bool begin(AsyncWebServer* server);
    void loop();
    void setDataCallback(std::function<void(const iSpindelData&)> cb) { _dataCallback = cb; }
    
private:
    HTTPServer() = default;
    
    void _handleData(AsyncWebServerRequest* request);
    void _handleInfo(AsyncWebServerRequest* request);
    void _handleConfig(AsyncWebServerRequest* request);
    void _handleUpdate(AsyncWebServerRequest* request);
    
    AsyncWebServer* _server = nullptr;
    std::function<void(const iSpindelData&)> _dataCallback;
};
