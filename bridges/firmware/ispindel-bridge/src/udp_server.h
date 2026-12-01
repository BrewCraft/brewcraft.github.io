#pragma once

#include <Arduino.h>
#include <AsyncUDP.h>
#include "data_parser.h"

class UDPServer {
public:
    static UDPServer& instance() {
        static UDPServer inst;
        return inst;
    }
    
    bool begin(uint16_t port = 9501);
    void loop();
    void setDataCallback(std::function<void(const iSpindelData&)> cb) { _dataCallback = cb; }
    bool isListening() const { return _listening; }
    
private:
    UDPServer() = default;
    
    static void _onPacket(AsyncUDPPacket packet);
    
    AsyncUDP _udp;
    std::function<void(const iSpindelData&)> _dataCallback;
    bool _listening = false;
    uint16_t _port = 9501;
};
