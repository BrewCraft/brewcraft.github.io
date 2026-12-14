/** Backup tests use only the injected diagnostics sandbox adapter. */

import {
  CALCULATOR_FAVORITES_KEY,
  makeBackup,
  restoreBackup,
  storageKeys,
  type BackupAdapter,
} from "../../backup";
import { defaultSettings, type AppSettings } from "../../settings-model";
import type { TestDefinition, TestResult, TestContext } from "../types";

const fixtureSettings = (): AppSettings => ({
  ...defaultSettings,
  geminiApiKey: "DIAGNOSTICS_FIXTURE_GEMINI_SECRET",
  nvidiaApiKey: "DIAGNOSTICS_FIXTURE_NVIDIA_SECRET",
  apiJwtToken: "DIAGNOSTICS_FIXTURE_JWT_SECRET",
});

function adapterFor(context: TestContext): BackupAdapter {
  const settingsKey = "backup-fixture-settings";
  context.setSetting(settingsKey, fixtureSettings());
  const storage = {
    getItem: (key: string) => context.sandbox.getItem(`backup:${key}`),
    setItem: (key: string, value: string) => context.sandbox.setItem(`backup:${key}`, value),
  };
  const readCollection = (collection: string): unknown[] => {
    const raw = context.sandbox.getItem(`backup:collection:${collection}`);
    return raw ? JSON.parse(raw) as unknown[] : [];
  };
  const writeCollection = (collection: string, value: unknown[]) => {
    context.sandbox.setItem(`backup:collection:${collection}`, JSON.stringify(value));
  };

  return {
    storage,
    readCollection,
    writeCollection,
    readSettings: () => context.getSetting<AppSettings>(settingsKey) ?? fixtureSettings(),
    saveSettings: (settings) => context.setSetting(settingsKey, settings),
    markLocalMutation: () => {
      const count = context.tempStorage.get("backup-mutations");
      context.tempStorage.set("backup-mutations", typeof count === "number" ? count + 1 : 1);
    },
    dispatchStoreEvent: () => {
      const count = context.tempStorage.get("backup-events");
      context.tempStorage.set("backup-events", typeof count === "number" ? count + 1 : 1);
    },
    createId: () => "diagnostics-snapshot-fixture",
    now: () => "2026-01-02T03:04:05.000Z",
  };
}

function fixtureData() {
  return Object.fromEntries(
    Object.keys(storageKeys).map((collection) => [
      collection,
      [{ id: `diagnostics-fixture-${collection}`, label: "Fictitious diagnostics record" }],
    ]),
  );
}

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

export const backupRestoreTests: TestDefinition[] = [
  {
    id: "backup-create-001",
    name: "Geração de backup isolado",
    module: "backup-restore",
    description: "Executa a exportação real usando somente dados fictícios e armazenamento injetado",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const adapter = adapterFor(context);
      for (const [collection, records] of Object.entries(fixtureData())) {
        if (collection === "receitas") adapter.writeCollection("recipes", records);
        else if (collection === "lotes") adapter.writeCollection("batches", records);
        else if (collection === "inventário") adapter.writeCollection("inventory", records);
        else adapter.storage.setItem(storageKeys[collection], JSON.stringify(records));
      }
      adapter.storage.setItem(CALCULATOR_FAVORITES_KEY, JSON.stringify(["fixture-calculator"]));

      const backup = makeBackup(adapter);
      const complete = Object.keys(storageKeys).every((key) => Array.isArray(backup.data[key]));
      const serialized = JSON.stringify(backup);
      const secretsOmitted = !serialized.includes("DIAGNOSTICS_FIXTURE_");
      return result(backupRestoreTests[0], complete && secretsOmitted, "Exportação real validada com fixtures; credenciais fictícias foram omitidas.");
    },
  },
  {
    id: "backup-structure-002",
    name: "Estrutura e sanitização do backup",
    module: "backup-restore",
    description: "Confirma campos e coleções obrigatórios e remoção de propriedades sensíveis",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const adapter = adapterFor(context);
      const backup = makeBackup(adapter);
      const keys = Object.keys(backup.data).sort();
      const expectedKeys = Object.keys(storageKeys).sort();
      const hasRequiredShape =
        backup.app === "brewcraft-web" &&
        backup.version === 2 &&
        backup.exportedAt === "2026-01-02T03:04:05.000Z" &&
        JSON.stringify(keys) === JSON.stringify(expectedKeys);
      const safe = !JSON.stringify(backup).includes("DIAGNOSTICS_FIXTURE_");
      return result(backupRestoreTests[1], hasRequiredShape && safe, "Estrutura do payload e filtragem de campos sensíveis verificadas.");
    },
  },
  {
    id: "backup-integrity-003",
    name: "Restauração e integridade isoladas",
    module: "backup-restore",
    description: "Restaura fixtures pelo adaptador e verifica coleções, snapshot e evento de atualização",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const adapter = adapterFor(context);
      const input = {
        data: fixtureData(),
        settings: { ...defaultSettings, theme: "light" },
        calculatorFavorites: ["fixture-calculator"],
      };
      const restored = restoreBackup(input, adapter);
      const restoredCollections = Object.keys(storageKeys).every((collection) => {
        if (collection === "receitas") return adapter.readCollection("recipes")[0]?.id === "diagnostics-fixture-receitas";
        if (collection === "lotes") return adapter.readCollection("batches")[0]?.id === "diagnostics-fixture-lotes";
        if (collection === "inventário") return adapter.readCollection("inventory")[0]?.id === "diagnostics-fixture-inventário";
        return JSON.parse(adapter.storage.getItem(storageKeys[collection]) ?? "[]")[0]?.id === `diagnostics-fixture-${collection}`;
      });
      const snapshotSaved = JSON.parse(adapter.storage.getItem("brewfather-backup-history") ?? "[]").length === 1;
      const eventSent = context.tempStorage.get("backup-events") === 1;
      return result(backupRestoreTests[2], restored === Object.keys(storageKeys).length && restoredCollections && snapshotSaved && eventSent, "Restauração e snapshot ocorreram somente no armazenamento fictício.");
    },
  },
  {
    id: "backup-api-keys-004",
    name: "Preservação de credenciais locais fictícias",
    module: "backup-restore",
    description: "Garante que exportação omite credenciais e restauração mantém as credenciais locais do fixture",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const adapter = adapterFor(context);
      const backup = makeBackup(adapter);
      const payload = {
        data: fixtureData(),
        settings: {
          ...defaultSettings,
          geminiApiKey: "DIAGNOSTICS_FIXTURE_REPLACEMENT_GEMINI",
          nvidiaApiKey: "DIAGNOSTICS_FIXTURE_REPLACEMENT_NVIDIA",
          apiJwtToken: "DIAGNOSTICS_FIXTURE_REPLACEMENT_JWT",
        },
      };
      restoreBackup(payload, adapter);
      const local = adapter.readSettings();
      const serialized = JSON.stringify(backup);
      const preserved =
        local.geminiApiKey === "DIAGNOSTICS_FIXTURE_GEMINI_SECRET" &&
        local.nvidiaApiKey === "DIAGNOSTICS_FIXTURE_NVIDIA_SECRET" &&
        local.apiJwtToken === "DIAGNOSTICS_FIXTURE_JWT_SECRET";
      const omitted = !serialized.includes("DIAGNOSTICS_FIXTURE_");
      return result(backupRestoreTests[3], preserved && omitted, "Credenciais fictícias locais preservadas; nenhuma credencial foi incluída no payload.");
    },
  },
];
