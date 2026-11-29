# Arquitetura do BrewCraft (Auditoria e Plano de Integração)

## 1. Armazenamento Atual (Client-Side / Offline-First)

O BrewCraft é uma SPA estática (**Vite + React + TypeScript**) que funciona 100% offline e em modo standalone (`dist/index.html` via `vite-plugin-singlefile` + `HashRouter` em `file:` e `github.io`).

| Coleção / Recurso | Chave `localStorage` | Módulo Principal |
|---|---|---|
| Receitas | `brewfather-recipes` | `src/lib/store.ts` |
| Lotes (com snapshot da receita e medições) | `brewfather-batches` | `src/lib/store.ts` |
| Inventário | `brewfather-inventory` | `src/lib/store.ts` |
| Perfis (`equipamento`, `mostura`, `fermentacao`, `agua`, `estilos`) | `brewfather-profiles-<tipo>` | `src/lib/store.ts` |
| Dispositivos de fermentação | `brewfather-devices` | `src/lib/device-persistence.ts` |
| Leituras brutas de dispositivos | `brewfather-device-readings` | `src/lib/device-persistence.ts` |
| Configurações de alertas por lote | `brewfather-alert-configs` | `src/lib/device-persistence.ts` |
| Histórico de alertas disparados | `brewfather-alert-history` | `src/lib/device-persistence.ts` |
| Temporizadores sincronizáveis | `brewfather-timers` | `src/lib/device-persistence.ts` / `src/lib/timer-sync.ts` |
| Preferências e unidades | `brewfather-settings` | `src/lib/settings.ts` |
| Favoritos de calculadoras | `brewfather-calculator-favorites` | `src/lib/backup.ts` |
| Histórico local de snapshots | `brewfather-backup-history` | `src/lib/backup.ts` |
| Cloud Sync (Dropbox / Google Drive / OneDrive) | `brewfather-cloud-sync-<provider>` | `src/lib/cloud-sync.ts` |

### Sincronização entre Abas/Componentes
- Toda escrita em `store.ts` e `device-persistence.ts` dispara `window.dispatchEvent(new CustomEvent("brewfather-store", { detail: key }))`.
- Alterações em outras abas são propagadas via evento nativo `storage`.

### Segurança de Backups (`src/lib/backup.ts`)
- `makeBackup()` e `restoreBackup()` removem automaticamente campos sensíveis (`geminiApiKey`, `apiKey`, `token`, `secret`, `password`, `oauthToken`, `refreshToken`, `accessToken`, `clientSecret`, `webhookSecret`).
- Backups legados (v1/v2 sem coleções novas como `dispositivos` ou `alertas-config`) são restaurados sem falha e sem apagar dados ou chaves locais.
- Antes de qualquer restauração ou limpeza (`clearData`), um snapshot automático é gravado em `brewfather-backup-history`.

---

## 2. Modelos de Dados Estendidos e Adaptadores (Etapas 1 e 2)

- **`Measurement` (`src/lib/recipe-calc.ts`)**: estendido de forma retrocompatível com `source` (`"automatic" | "manual"`), `deviceId`, `deviceKind` (`"tilt" | "ispindel" | "rapt" | "manual"`), `angle`, `batteryV`, `rssi`, `valid` e `invalidReason`. Medições antigas sem `source`/`valid` são normalizadas em leitura para `source: "manual"` e `valid: true`.
- **`FermentationDevice` e `DeviceReading` (`src/lib/fermentation-monitor.ts`)**: modelam Tilt, iSpindel e RAPT Pill com `status` (`"connected" | "idle" | "disconnected" | "error"`), `lastSeen`, `lastReadingAt`, `lastGravity`, `lastTemperatureC`, `lastBatteryV`, `lastRssi`, `lastError`, `disconnectTimeoutMinutes`, `expectedIntervalMinutes`, offsets de calibração (`gravityOffset`, `tempOffsetC`) e `color`.
- **Adaptadores de Telemetria (`src/lib/device-adapters.ts`)**: contratos e normalizadores reais (`normalizeTiltPayload`, `parseTiltIBeaconManufacturerData`, `normalizeISpindelPayload`, `normalizeRaptPillPayload`, `normalizeDevicePayload`) com conversão °F→°C, Plato/Points→SG e detecção de suporte Web Bluetooth (`describeTiltBluetoothSupport`).
- **Motor de Ingestão e Monitoramento (`src/lib/fermentation-ingestion.ts`)**: `ingestDeviceReading` e `ingestDevicePayload` validam, deduplicam, preservam o histórico sem sobrescrever medições anteriores, atualizam o dispositivo e o lote ativo (protegendo lotes encerrados), disparam alertas válidos respeitando `minIntervalMinutes` e expõem `window.__brewcraftDeviceBridge` + evento `brewcraft-device-reading` para a Etapa 3. `evaluateProlongedAbsenceAcrossBatches` monitora ausência prolongada sem gerar falsos positivos em lotes sem medições.
- **`AlertConfig` e `AlertEvent` (`src/lib/fermentation-monitor.ts`)**: limites configuráveis e ativáveis/desativáveis individualmente por lote (`rules`: temperatura min/max, gravidade min/max, variação anormal SG/h, ausência de leituras, estabilização com janela/tolerância) e janela anti-duplicidade (`minIntervalMinutes`).
- **Notificações Locais (`src/lib/notifications.ts`)**: utilizam a Notification API apenas com o BrewCraft aberto, solicitando permissão exclusivamente sob ação explícita do usuário; notificações com o navegador fechado dependem do serviço auxiliar/backend (Web Push).
- **`SyncedTimer` (`src/lib/timer-sync.ts`)**: baseado em timestamps (`startedAt`, `pausedAt`, `expectedEndAt`, `accumulatedMs`, `completedAt`, `updatedAt`, `deletedAt`) com resolução de conflitos `last-write-wins` (`mergeTimers`).

---

## 3. O que Exige Serviço/Backend Auxiliar Independente

Como uma aplicação estática no navegador **não** pode abrir servidores HTTP/UDP, manter processos em segundo plano com o navegador fechado ou proteger segredos OAuth/API:

| Funcionalidade | Por que exige serviço auxiliar | Arquitetura recomendada |
|---|---|---|
| **iSpindel (HTTP / UDP)** | O iSpindel envia pacotes HTTP POST ou UDP periódicos na rede local; um SPA estático não escuta portas. | Serviço auxiliar local/self-hosted (Node.js/Bun) escutando porta HTTP/UDP configurável + ponte para o BrewCraft. |
| **Tilt Hydrometer (BLE)** | Web Bluetooth exige gesto do usuário, não roda em segundo plano/aba fechada e varia por OS/navegador. | Ponte BLE local opcional (ex.: agente local) para captura contínua + suporte direto a Web Bluetooth no navegador quando disponível. |
| **RAPT Pill (API / OAuth)** | Requer autenticação segura com segredos/tokens que não devem ficar expostos no bundle frontend. | Proxy/backend auxiliar armazenando credenciais e fazendo polling/sync autorizado com `docs.rapt.io`. |
| **API REST do BrewCraft** | Exige endpoints HTTP reais, autenticação por token/chave, rate limiting e controle de acesso por recurso. | Servidor REST independente (Node.js/Bun) com persistência própria e documentação OpenAPI/exemplos. |
| **Webhooks (saída)** | Disparo confiável com assinatura HMAC, fila de reenvios com backoff e proteção anti-SSRF não podem rodar com segurança só no browser. | Motor de Webhooks integrado ao backend auxiliar com validação de URL/IP privado e assinatura HMAC-SHA256. |
| **Notificações com app fechado** | A Notification API do navegador funciona apenas com o app/aba ativo (ou Service Worker Push com servidor VAPID). | Notificações locais nativas quando aberto + documentação de Web Push/backend para entrega com navegador fechado. |
