/** Sync checks avoid authentication, user configuration, and network operations. */

import {
  defaultCloudSyncConfig,
  deriveCloudProviderConnectionStatus,
  getCloudOAuthUrl,
  makeCloudPayload,
  normalizeCloudClientId,
  normalizeCloudSyncConfig,
  preparePayloadForManualUpload,
  preparePayloadForUpload,
  supportedCloudProviders,
  type CloudProvider,
} from "../../cloud-sync";
import type { TestDefinition, TestResult } from "../types";

function result(test: TestDefinition, passed: boolean, details: string): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status: passed ? "PASS" : "FAIL",
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet: true,
  };
}

export const syncTests: TestDefinition[] = [
  {
    id: "sync-config-001",
    name: "Configuração de sincronização",
    module: "sync",
    description: "Requer injeção isolada para ler configurações de sync",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const fixture = {
        provider: "dropbox" as const,
        enabled: true,
        token: "DIAGNOSTICS_FIXTURE_TOKEN",
        folder: "Fixture Folder",
        fileName: "fixture.json",
        lastSyncAt: "2026-01-02T03:04:05.000Z",
        lastSyncStatus: "Fixture status",
      };
      context.sandbox.setSetting("sync-fixture-config", fixture);
      const stored = context.getSetting<typeof fixture>("sync-fixture-config");
      const config = normalizeCloudSyncConfig("dropbox", stored);
      const passed =
        config.provider === "dropbox" &&
        config.enabled &&
        config.folder === fixture.folder &&
        config.fileName === fixture.fileName &&
        config.lastSyncAt === fixture.lastSyncAt;
      return result(syncTests[0], passed, "Configuração fictícia normalizada pelo mesmo helper usado na leitura de sync; nenhum token foi exibido.");
    },
  },
  {
    id: "sync-providers-002",
    name: "Provedores suportados",
    module: "sync",
    description: "Verifica a lista declarada de provedores sem iniciar sincronização",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const expected: CloudProvider[] = ["dropbox", "google-drive", "onedrive"];
      const missing = expected.filter((provider) => !supportedCloudProviders.includes(provider));
      return result(syncTests[1], missing.length === 0, missing.length ? `Provedores ausentes: ${missing.join(", ")}.` : `${supportedCloudProviders.length} provedores declarados; nenhuma conexão foi aberta.`);
    },
  },
  {
    id: "sync-client-ids-003",
    name: "Client IDs configurados",
    module: "sync",
    description: "Requer revisar configurações de build sem expor valores de ambiente",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const normalized = normalizeCloudClientId("  diagnostics-client-id-fixture  ");
      const missing = normalizeCloudClientId(undefined);
      return result(
        syncTests[2],
        normalized === "diagnostics-client-id-fixture" && missing === "",
        "Client ID fictício foi normalizado; configuração real do build não foi consultada.",
      );
    },
  },
  {
    id: "sync-auth-status-004",
    name: "Status de autenticação",
    module: "sync",
    description: "Requer sessão de usuário; não é consultada pelo Diagnostics",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const connectedFixture = {
        accessToken: "DIAGNOSTICS_FIXTURE_AUTH_TOKEN",
        accountName: "Diagnostics Fixture Account",
      };
      context.sandbox.setSetting("sync-fixture-session", connectedFixture);
      const session = context.getSetting<typeof connectedFixture>("sync-fixture-session") ?? null;
      const connected = deriveCloudProviderConnectionStatus(session, {
        ...defaultCloudSyncConfig,
        enabled: true,
      });
      const disconnected = deriveCloudProviderConnectionStatus(null, defaultCloudSyncConfig);
      const passed = connected.connected && !disconnected.connected && connected.accountName === "Diagnostics Fixture Account";
      return result(syncTests[3], passed, "Estados conectado/desconectado derivados de uma sessão fictícia, sem login ou acesso à sessão real.");
    },
  },
  {
    id: "sync-functionality-005",
    name: "Funções de sync exportadas",
    module: "sync",
    description: "Confirma a presença de funções puras sem executar envio, login ou sincronização",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const functions = [makeCloudPayload, preparePayloadForUpload, preparePayloadForManualUpload, getCloudOAuthUrl];
      const available = functions.every((fn) => typeof fn === "function");
      return result(syncTests[4], available, `${functions.length} exports verificados sem chamada de rede.`);
    },
  },
];
