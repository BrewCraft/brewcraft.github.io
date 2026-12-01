#include "mqtt_client.h"

const char* MQTTClient::ONLINE_PAYLOAD = "online";
const char* MQTTClient::OFFLINE_PAYLOAD = "offline";

bool MQTTClient::begin() {
    if (_initialized) return true;
    
    auto& cfg = ConfigManager::instance().config();
    if (!cfg.mqtt.enabled) {
        return false;
    }
    
    _initialized = _setupClient();
    if (_initialized) {
        connect();
    }
    return _initialized;
}

bool MQTTClient::_setupClient() {
    auto& cfg = ConfigManager::instance().config();
    
    if (cfg.mqtt.use_tls) {
        _secureClient.setInsecure();
        if (strlen(cfg.mqtt.ca_cert) > 0) {
            _secureClient.loadCACert(cfg.mqtt.ca_cert);
        }
        if (strlen(cfg.mqtt.client_cert) > 0 && strlen(cfg.mqtt.client_key) > 0) {
            _secureClient.loadCertificate(cfg.mqtt.client_cert);
            _secureClient.loadPrivateKey(cfg.mqtt.client_key);
        }
        _client = new PubSubClient(_secureClient);
    } else {
        _client = new PubSubClient(_wifiClient);
    }
    
    if (!_client) return false;
    
    _client->setServer(cfg.mqtt.host, cfg.mqtt.port);
    _client->setKeepAlive(cfg.mqtt.keepalive);
    _client->setCallback(_staticCallback);
    _client->setBufferSize(4096);
    
    return true;
}

bool MQTTClient::connect() {
    if (!_initialized || !_client) return false;
    if (_connected) return true;
    
    auto& cfg = ConfigManager::instance().config();
    String clientId = getClientId();
    
    bool result = false;
    if (strlen(cfg.mqtt.username) > 0) {
        result = _client->connect(clientId.c_str(), cfg.mqtt.username, cfg.mqtt.password,
                                  getLwtTopic().c_str(), cfg.mqtt.lwt_qos, cfg.mqtt.lwt_retain, OFFLINE_PAYLOAD);
    } else {
        result = _client->connect(clientId.c_str(),
                                  getLwtTopic().c_str(), cfg.mqtt.lwt_qos, cfg.mqtt.lwt_retain, OFFLINE_PAYLOAD);
    }
    
    if (result) {
        _connected = true;
        _publishLWT(true);
        
        String baseTopic = getBaseTopic();
        _client->subscribe((baseTopic + "/cmd/+").c_str(), cfg.mqtt.qos);
        _client->subscribe((baseTopic + "/set/+").c_str(), cfg.mqtt.qos);
    }
    
    return result;
}

void MQTTClient::disconnect() {
    if (_client && _connected) {
        _publishLWT(false);
        _client->disconnect();
        _connected = false;
    }
}

void MQTTClient::loop() {
    if (!_initialized || !_client) return;
    
    if (!_connected) {
        if (millis() - _lastReconnectAttempt > _reconnectInterval) {
            _lastReconnectAttempt = millis();
            connect();
        }
        return;
    }
    
    _client->loop();
    
    if (!_client->connected()) {
        _connected = false;
    }
}

bool MQTTClient::publish(const char* topic, const char* payload, bool retain, uint8_t qos) {
    if (!_client || !_connected) return false;
    return _client->publish(topic, payload, retain);
}

bool MQTTClient::publish(const String& topic, const String& payload, bool retain, uint8_t qos) {
    return publish(topic.c_str(), payload.c_str(), retain, qos);
}

bool MQTTClient::subscribe(const char* topic, uint8_t qos) {
    if (!_client || !_connected) return false;
    return _client->subscribe(topic, qos);
}

bool MQTTClient::unsubscribe(const char* topic) {
    if (!_client || !_connected) return false;
    return _client->unsubscribe(topic);
}

void MQTTClient::_publishLWT(bool online) {
    auto& cfg = ConfigManager::instance().config();
    if (strlen(cfg.mqtt.lwt_topic) == 0) return;
    _client->publish(cfg.mqtt.lwt_topic, online ? ONLINE_PAYLOAD : OFFLINE_PAYLOAD, cfg.mqtt.lwt_retain, cfg.mqtt.lwt_qos);
}

String MQTTClient::getClientId() const {
    String id = ConfigManager::instance().config().mqtt.client_id;
    if (id.length() == 0) {
        id = ConfigManager::instance().getDeviceId();
    }
    return id;
}

String MQTTClient::getBaseTopic() const {
    return ConfigManager::instance().getBaseTopic();
}

String MQTTClient::getLwtTopic() const {
    return ConfigManager::instance().getLwtTopic();
}

void MQTTClient::_staticCallback(char* topic, uint8_t* payload, unsigned int length) {
    MQTTClient& inst = MQTTClient::instance();
    if (inst._callback) {
        inst._callback(topic, payload, length);
    }
}
