# BrewCraft — Arquitetura dos Bridges de Dispositivos (Etapa 3)

## Visão Geral

O frontend (React/TypeScript) **não** implementa transporte de rede/BLE diretamente. Em vez disso, expõe uma **interface de bridge** (`DeviceIngestionBridge`) que serviços auxiliares locais implementam. O frontend roda 100% offline (modo standalone) — os bridges são **opcionais** para leitura automática.

```
┌─────────────────────────────────────────────────────────────────┐
│                      BREWCRAFT FRONTEND                         │
│  (React + Vite, roda em file:// ou https://)                    │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  registerBrewCraftDeviceBridge(bridge)                  │   │
│  │  window.__brewcraftDeviceBridge = { ingestReading,      │   │
│  │                                       ingestPayload }   │   │
│  └─────────────────────────────────────────────────────────┘   │
│                              ▲                                  │
│              HTTP/WS localhost │                                │
│                              ▼                                  │
└──────────────────────────────┼──────────────────────────────────┘
                               │
        ┌──────────────────────┼──────────────────────┐
        ▼                      ▼                      ▼
┌───────────────┐    ┌─────────────────┐    ┌─────────────────┐
│  TILT BRIDGE  │    │ ISPINDEL BRIDGE │    │  RAPT BRIDGE    │
│  (Node.js)    │    │   (Node.js)     │    │   (Node.js)     │
│               │    │                 │    │                 │
│ • Web Bluetooth│   │ • HTTP POST     │    │ • RAPT API      │
│ • Noble BLE   │    │ • UDP listener  │    │   (OAuth2)      │
│   (fallback)  │    │   (fallback)    │    │ • Polling       │
└───────────────┘    └─────────────────┘    └─────────────────┘
        │                      │                      │
        └──────────────────────┼──────────────────────┘
                               ▼
                    ┌───────────────────────┐
                    │  Dispositivos Físicos │
                    │  Tilt / iSpindel /    │
                    │  RAPT Pill            │
                    └───────────────────────┘
```

## 1. Tilt Hydrometer Bridge

### Protocolo Real
- **Transporte**: Bluetooth LE iBeacon advertisements (passivo, sem pairing)
- **Formato**: Apple iBeacon Manufacturer Data (Company ID 0x004C)
- **UUID por cor**: 16 UUIDs conhecidos (Red, Green, Black, Purple, Orange, Blue, Yellow, Pink, Teal, Lime, etc.)
- **Major**: Temperatura em °F × 10 (ex: 725 = 72.5°F)
- **Minor**: Gravidade específica × 1000 (ex: 1050 = 1.050 SG)
- **TX Power**: RSSI calibrado para estimativa de distância

### Limitações Web Bluetooth
| Limitação | Impacto | Mitigação |
|-----------|---------|-----------|
| Não escaneia iBeacon passivamente em background | Só funciona com aba aberta e focada | Bridge Node.js com `noble`/`@abandonware/noble` |
| Requer permissão do usuário a cada sessão | UX ruim | Bridge roda como serviço persistente |
| iOS Safari não suporta Web Bluetooth | Não funciona no iPhone | Bridge local no computador/raspberry |
| Chrome limita scan a 30s sem interação | Para de receber dados | Bridge mantém scan contínuo |

### Arquitetura do Bridge Tilt
```
┌─────────────────────────────────────────────────────────────┐
│  tilt-bridge (Node.js)                                       │
│                                                              │
│  Config (env):                                               │
│  - TILT_BRIDGE_PORT=3090      # HTTP API para frontend      │
│  - TILT_BLE_ADAPTER=webbluetooth|noble  # preferência       │
│  - TILT_SCAN_INTERVAL=5000    # ms entre scans (noble)      │
│  - TILT_DEDUP_WINDOW=30000    # ms para deduplicação        │
│  - TILT_ALLOWED_COLORS=Red,Green,Black...  # filtro opcional│
│                                                              │
│  Endpoints HTTP:                                             │
│  GET  /health                    # status do bridge         │
│  GET  /devices                   # Tilt descobertos         │
│  GET  /readings?since=ISO       # leituras recentes         │
│  WS   /stream                    # stream tempo real        │
│  POST /calibrate                 # offset gravidade/temp    │
│                                                              │
│  Fluxo:                                                      │
│  1. Inicia scan BLE (Web Bluetooth API OU noble)            │
│  2. Para cada advertisement iBeacon válido:                 │
│     - Decodifica UUID → cor                                 │
│     - Decodifica Major/Minor → temp°F, SG                   │
│     - Aplica calibração (offsets por cor)                   │
│     - Deduplica (mesmo device + janela 30s)                 │
│     - POST para frontend via /ingestPayload OU              │
│       emite via WebSocket /stream                           │
└─────────────────────────────────────────────────────────────┘
```

### Integração Frontend
```typescript
// Em App.tsx ou Layout.tsx - auto-detecção
if (await tiltBridgeClient.checkHealth()) {
  registerBrewCraftDeviceBridge(tiltBridgeClient.asBridge());
}
```

## 2. iSpindel Bridge

### Protocolo Real (Ref: https://github.com/universam1/iSpindel)

**HTTP POST JSON** (padrão):
```json
{
  "name": "iSpindel001",
  "ID": 12345678,
  "angle": 25.4,
  "temperature": 22.5,
  "temp_units": "C",
  "battery": 4.1,
  "gravity": 1.048,
  "interval": 900,
  "RSSI": -45
}
```

**TCP/UDP** (formato similar, envio bruto para IP:porta configurada no iSpindel)

### Arquitetura do Bridge iSpindel
```
┌─────────────────────────────────────────────────────────────┐
│  ispindel-bridge (Node.js)                                   │
│                                                              │
│  Config (env):                                               │
│  - ISPINDEL_HTTP_PORT=3091      # HTTP server para POST     │
│  - ISPINDEL_UDP_PORT=3092       # UDP listener (opcional)   │
│  - ISPINDEL_AUTH_TOKEN=secret   # token opcional no header  │
│  - ISPINDEL_DEDUP_WINDOW=60000  # ms deduplicação           │
│  - ISPINDEL_MAX_AGE=3600000     # max age leitura válida    │
│  - ISPINDEL_ALLOWED_NAMES=*     # filtro por name (regex)   │
│                                                              │
│  Endpoints HTTP:                                             │
│  POST /data                      # Recebe payload iSpindel  │
│  GET  /health                    # Status                   │
│  GET  /devices                   # Dispositivos vistos      │
│  GET  /readings?since=ISO       # Leituras recentes         │
│  WS   /stream                    # Stream tempo real        │
│                                                              │
│  Fluxo HTTP:                                                 │
│  1. Recebe POST /data com JSON                              │
│  2. Valida schema (name, angle, temperature, battery, etc) │
│  3. Converte: angle → Plato → SG (fórmula oficial)         │
│  4. Aplica calibração (offsets por device)                  │
│  5. Deduplica (mesmo ID + janela 60s)                       │
│  6. Encaminha para frontend via bridge interface            │
│                                                              │
│  Fluxo UDP:                                                  │
│  1. Escuta pacotes UDP na porta                             │
│  2. Parse JSON ou formato legacy                            │
│  3. Mesmo processamento do HTTP                             │
└─────────────────────────────────────────────────────────────┘
```

### Fórmula iSpindel (oficial)
```
Plato = -0.00031 * angle² + 0.0574 * angle - 1.794
SG = Plato / (258.6 - (Plato / 258.2 * 227.1)) + 1
```
*Já implementada em `normalizeISpindelPayload()`*

## 3. RAPT Pill Bridge

### API Oficial (Ref: https://docs.rapt.io/)

**Autenticação**: OAuth2 Client Credentials → Bearer Token
- `client_id` + `client_secret` → `POST /oauth/token` → `access_token`
- Token expira (geralmente 1h), renova automaticamente

**Endpoints principais**:
- `GET /api/devices` — lista dispositivos do usuário
- `GET /api/devices/{id}/telemetry` — telemetria atual (gravity, temp, battery, rssi)
- `GET /api/devices/{id}/telemetry/history` — histórico

**Formato telemetria**:
```json
{
  "device_id": "RAPI001234",
  "gravity": 1.045,
  "temperature": 19.2,
  "battery": 85,
  "rssi": -52,
  "timestamp": "2026-01-15T10:30:00Z",
  "status": "active"
}
```

### Arquitetura do Bridge RAPT
```
┌─────────────────────────────────────────────────────────────┐
│  rapt-bridge (Node.js)                                       │
│                                                              │
│  Config (env):                                               │
│  - RAPT_CLIENT_ID=xxx          # OAuth client ID            │
│  - RAPT_CLIENT_SECRET=xxx      # OAuth client secret        │
│  - RAPT_API_BASE=https://api.rapt.io  # base URL           │
│  - RAPT_POLL_INTERVAL=60000    # ms entre polls             │
│  - RAPT_BRIDGE_PORT=3093       # HTTP API para frontend     │
│  - RAPT_DEVICE_FILTER=*        # regex device_id permitidos │
│  - RAPT_DEDUP_WINDOW=120000    # ms deduplicação            │
│                                                              │
│  Endpoints HTTP:                                             │
│  GET  /health                    # Status + token válido    │
│  GET  /devices                   # Dispositivos sincronizados│
│  GET  /readings?since=ISO       # Leituras recentes         │
│  WS   /stream                    # Stream tempo real        │
│  POST /sync                      # Força sync imediato      │
│                                                              │
│  Fluxo:                                                      │
│  1. Inicia → obtém token OAuth (client credentials)         │
│  2. Loop a cada RAPT_POLL_INTERVAL:                         │
│     - GET /api/devices → lista devices                      │
│     - Para cada device: GET /api/devices/{id}/telemetry     │
│     - Normaliza payload (já em SG/°C)                       │
│     - Aplica calibração (offsets por device)                │
│     - Deduplica (device_id + timestamp janela 2min)         │
│     - Encaminha para frontend                               │
│  3. Renova token proativamente (5min antes expirar)         │
│  4. Trata 401/403 → re-autentica                            │
│  5. Trata 429/5xx → backoff exponencial                     │
└─────────────────────────────────────────────────────────────┘
```

## Interface Comum dos Bridges (para Frontend)

Todos os bridges expõem a mesma interface HTTP + WebSocket para o frontend consumir:

### HTTP
| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/health` | `{ status: "ok", bridge: "tilt|ispindel|rapt", version, uptime, connectedDevices }` |
| GET | `/devices` | Array de `{ id, label, kind, identifier, lastSeen, lastReading, status, offsets }` |
| GET | `/readings?since=ISO&limit=100` | Leituras brutas recentes |
| WS | `/stream` | Stream de `DeviceReading` em tempo real (JSON lines) |

### Registro no Frontend
```typescript
// Cada bridge client implementa DeviceIngestionBridge
interface DeviceIngestionBridge {
  kind: "tilt" | "ispindel" | "rapt";
  ingestReading(reading: IncomingDeviceReading): Promise<void>;
  ingestPayload(kind: "tilt" | "ispindel" | "rapt", payload: unknown): Promise<void>;
  getDevices(): Promise<FermentationDevice[]>;
  getReadings(since?: string): Promise<IncomingDeviceReading[]>;
  connect(): Promise<void>;
  disconnect(): void;
  onReading(callback: (r: IncomingDeviceReading) => void): () => void;
}
```

## Variáveis de Ambiente Comuns

| Bridge | Variáveis Obrigatórias | Variáveis Opcionais |
|--------|------------------------|---------------------|
| **Tilt** | `TILT_BRIDGE_PORT` | `TILT_BLE_ADAPTER`, `TILT_SCAN_INTERVAL`, `TILT_DEDUP_WINDOW`, `TILT_ALLOWED_COLORS` |
| **iSpindel** | `ISPINDEL_HTTP_PORT` | `ISPINDEL_UDP_PORT`, `ISPINDEL_AUTH_TOKEN`, `ISPINDEL_DEDUP_WINDOW`, `ISPINDEL_MAX_AGE`, `ISPINDEL_ALLOWED_NAMES` |
| **RAPT** | `RAPT_CLIENT_ID`, `RAPT_CLIENT_SECRET` | `RAPT_API_BASE`, `RAPT_POLL_INTERVAL`, `RAPT_BRIDGE_PORT`, `RAPT_DEVICE_FILTER`, `RAPT_DEDUP_WINDOW` |

## Segurança

1. **Frontend NUNCA recebe segredos** (client_secret, tokens OAuth, chaves API)
2. Bridges rodam **localmente** (localhost) — não expostos à internet
3. iSpindel: token opcional no header `X-ISPINDEL-TOKEN` para autenticar POSTs
4. RAPT: client_secret apenas no bridge, token OAuth renovado automaticamente
5. Tilt: sem autenticação (BLE passivo), mas bridge só aceita conexões localhost
6. CORS configurado para `http://localhost:*` e `file://` (modo standalone)

## Modo Standalone (Frontend Offline)

- Frontend funciona **sem bridges** — entrada manual de medições
- Bridges são **descobertos automaticamente** via health check em `localhost:3090-3093`
- Se bridge não responde → UI mostra "Dispositivo: Manual" e permite entrada manual
- Dados de bridges entram como `source: "automatic"`; manuais entram como `source: "manual"`
- Nenhuma funcionalidade core quebrada sem bridges

## Estrutura de Arquivos Proposta

```
brewfather-web-kitchen-main/
├── bridges/
│   ├── tilt-bridge/
│   │   ├── package.json
│   │   ├── src/
│   │   │   ├── index.ts           # Entry point
│   │   │   ├── ble-scanner.ts     # Web Bluetooth + Noble abstraction
│   │   │   ├── http-server.ts     # Express + WS server
│   │   │   ├── parser.ts          # iBeacon → TiltPayload
│   │   │   └── config.ts          # Env config validation
│   │   ├── tsconfig.json
│   │   └── README.md
│   │
│   ├── ispindel-bridge/
│   │   ├── package.json
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── http-server.ts     # Express + WS + UDP
│   │   │   ├── parser.ts          # JSON → ISpindelPayload
│   │   │   └── config.ts
│   │   ├── tsconfig.json
│   │   └── README.md
│   │
│   ├── rapt-bridge/
│   │   ├── package.json
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── rapt-client.ts     # OAuth + API client
│   │   │   ├── http-server.ts     # Express + WS
│   │   │   ├── parser.ts          # RAPT telemetry → RaptPillPayload
│   │   │   └── config.ts
│   │   ├── tsconfig.json
│   │   └── README.md
│   │
│   └── shared/
│       ├── package.json
│       ├── src/
│       │   ├── bridge-interface.ts   # DeviceIngestionBridge client
│       │   ├── http-client.ts        # HTTP + WS client base
│       │   └── types.ts              # Tipos compartilhados
│       └── tsconfig.json
│
├── src/
│   ├── lib/
│   │   ├── device-bridge-client.ts   # Auto-descoberta e registro bridges
│   │   ├── device-adapters.ts        # (existente) parsers + normalizers
│   │   ├── fermentation-monitor.ts   # (existente) validação + alertas
│   │   └── fermentation-ingestion.ts # (existente) pipeline ingestão
│   └── components/
│       └── DevicesPage.tsx           # UI gerenciamento dispositivos
```

## Próximos Passos de Implementação

### Fase 1: Infraestrutura Comum
1. `bridges/shared/` — cliente HTTP/WS base, tipos, interface `DeviceIngestionBridge`
2. `src/lib/device-bridge-client.ts` — auto-descoberta, health check, registro no frontend

### Fase 2: Bridges Individuais (paralelos)
3. `bridges/tilt-bridge/` — BLE scanner (Web Bluetooth + Noble), HTTP/WS server
4. `bridges/ispindel-bridge/` — HTTP POST + UDP server
5. `bridges/rapt-bridge/` — OAuth2 client + polling scheduler

### Fase 3: Integração Frontend
6. `DevicesPage.tsx` — UI listar, parear, calibrar, ver status
7. Integração em `App.tsx`/`Layout.tsx` — auto-conexão bridges na inicialização

### Fase 4: Documentação e Validação
8. READMEs por bridge + guia de instalação
9. Testes de integração (mock bridges)
10. `npm run lint && npm run build && npm run build:standalone`
