#include "udp_server.h"
#include "config.h"

bool UDPServer::begin(uint16_t port) {
    _port = port;
    _listening = _udp.listen(_port);
    
    if (_listening) {
        _udp.onPacket([](AsyncUDPPacket packet) {
            UDPServer::instance()._onPacket(packet);
        });
        Serial.printf("UDP Server listening on port %d\n", _port);
    } else {
        Serial.println("Failed to start UDP server");
    }
    
    return _listening;
}

void UDPServer::loop() {
    // AsyncUDP handles packets in callback
}

void UDPServer::_onPacket(AsyncUDPPacket packet) {
    String data = "";
    for (size_t i = 0; i < packet.length(); i++) {
        data += (char)packet.data()[i];
    }
    
    iSpindelData parsedData;
    if (DataParser::instance().parseUDP(data, parsedData)) {
        if (_dataCallback) {
            _dataCallback(parsedData);
        }
    }
}
