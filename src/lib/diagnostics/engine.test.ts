import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { getHistory, runDiagnostics, runSingleTest } from "./engine";
import { DiagnosticsSandbox } from "./sandbox";
import {
  verifyComponentWiring,
  verifyNavigation,
  verifyNotFoundFallback,
  verifyStartupWiring,
} from "./application-inspection";
import { backupRestoreTests } from "./tests/backup-restore";
import { aiAssistantTests } from "./tests/ai-assistant";
import { databaseTests } from "./tests/database";
import { syncTests } from "./tests/sync";
import {
  extractExplicitServiceWorkerVersion,
  extractServiceWorkerVersion,
  hasBrewCraftCacheAvailable,
  hasInstallPrompt,
  inspectPushSubscription,
  inspectServiceWorkerState,
  inspectPwaRuntime,
} from "../pwa-diagnostics";
import type { LogEntry, TestContext, TestDefinition, TestResult } from "./types";

function context(): TestContext {
  const logs: LogEntry[] = [];
  const sandbox = new DiagnosticsSandbox();
  return {
    abortSignal: new AbortController().signal,
    tempStorage: new Map(),
    sandbox,
    logs,
    addLog: (entry) => logs.push({ ...entry, timestamp: new Date().toISOString(), testId: "unit" }),
    getSetting: (key) => sandbox.getSetting(key),
    setSetting: (key, value) => sandbox.setSetting(key, value),
  };
}

async function applicationSources() {
  const [html, entry, bootstrap, app, layout, errorBoundary, notFound] = await Promise.all([
    readFile(new URL("../../../index.html", import.meta.url), "utf8"),
    readFile(new URL("../../main.tsx", import.meta.url), "utf8"),
    readFile(new URL("../application-bootstrap.ts", import.meta.url), "utf8"),
    readFile(new URL("../../App.tsx", import.meta.url), "utf8"),
    readFile(new URL("../../components/Layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../../components/ErrorBoundary.tsx", import.meta.url), "utf8"),
    readFile(new URL("../../pages/NotFound.tsx", import.meta.url), "utf8"),
  ]);
  return { html, entry, bootstrap, app, layout, errorBoundary, notFound };
}

function definition(
  overrides: Partial<TestDefinition> = {},
  run: (context: TestContext) => Promise<TestResult> = async () => ({
    id: "unit-test",
    name: "Unit test",
    module: "application",
    status: "PASS",
    duration: 0,
    prerequisitesMet: true,
  }),
): TestDefinition {
  return {
    id: "unit-test",
    name: "Unit test",
    module: "application",
    description: "Test-only behavior",
    prerequisites: [],
    isolated: true,
    run,
    ...overrides,
  };
}

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number { return this.values.size; }
  clear(): void { this.values.clear(); }
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string): void { this.values.delete(key); }
  setItem(key: string, value: string): void { this.values.set(key, String(value)); }
}

test("sandbox data is independent and cleared after an individual run", async () => {
  const diagnosticsContext = context();
  const current = definition({}, async (testContext) => {
    testContext.sandbox.setItem("fixture", "temporary");
    return {
      id: "unit-test",
      name: "Unit test",
      module: "application",
      status: "PASS",
      duration: 0,
      prerequisitesMet: true,
    };
  });

  const result = await runSingleTest(current, diagnosticsContext);

  assert.equal(result.status, "PASS");
  assert.equal(diagnosticsContext.sandbox.getItem("fixture"), null);
});

test("non-isolated tests are blocked without invoking test or cleanup", async () => {
  let invoked = false;
  const current = definition({
    isolated: false,
    cleanup: async () => { invoked = true; },
  }, async () => {
    invoked = true;
    throw new Error("must not run");
  });

  const result = await runSingleTest(current, context());

  assert.equal(result.status, "BLOCKED");
  assert.equal(invoked, false);
});

test("runner reports pass, fail, blocked, and skipped states without external calls", async () => {
  let externalCallMade = false;
  const tests = [
    definition(),
    definition({ id: "throws", name: "Throws" }, async () => { throw new Error("expected fixture failure"); }),
    definition({ id: "prerequisite", prerequisites: ["unknown-prerequisite"] }),
    definition({
      id: "api",
      requiresApiKey: true,
      run: async () => { externalCallMade = true; throw new Error("external request must not run"); },
    }),
    definition({ id: "legacy", isolated: false }),
  ];
  const progress: TestResult[] = [];
  const run = await runDiagnostics(tests, {
    onProgress: (_completed, _total, current) => progress.push(current),
  });

  assert.equal(externalCallMade, false);
  assert.deepEqual(run.tests.map((result) => result.status), ["PASS", "FAIL", "BLOCKED", "SKIPPED", "BLOCKED"]);
  assert.deepEqual(run.summary, {
    total: 5,
    passed: 1,
    failed: 1,
    blocked: 2,
    skipped: 1,
    running: 0,
    pending: 0,
  });
  assert.ok(progress.some((result) => result.status === "RUNNING"));
});

test("runner rejects duplicate IDs and counts only terminal statuses consistently", async () => {
  const duplicate = definition();
  await assert.rejects(runDiagnostics([duplicate, duplicate]), /ID de teste duplicado/);

  const optionalFailure = definition({
    id: "optional-failure",
    name: "Optional failure",
    optional: true,
  }, async () => ({
    id: "optional-failure",
    name: "Optional failure",
    module: "application",
    status: "FAIL",
    duration: 0,
    prerequisitesMet: true,
  }));
  const nonTerminal = definition({
    id: "non-terminal",
    name: "Non-terminal result",
  }, async () => ({
    id: "non-terminal",
    name: "Non-terminal result",
    module: "application",
    status: "RUNNING",
    duration: 0,
    prerequisitesMet: true,
  }));

  const run = await runDiagnostics([optionalFailure, nonTerminal]);
  assert.deepEqual(run.tests.map((result) => result.status), ["FAIL", "FAIL"]);
  assert.deepEqual(run.summary, {
    total: 2,
    passed: 0,
    failed: 2,
    blocked: 0,
    skipped: 0,
    running: 0,
    pending: 0,
  });
  assert.equal(run.summary.total, run.tests.length);
});

test("isolated adapters exercise backup, sync, and store behavior", async () => {
  const selectedIds = new Set([
    "backup-create-001",
    "backup-structure-002",
    "backup-integrity-003",
    "backup-api-keys-004",
    "sync-config-001",
    "sync-client-ids-003",
    "sync-auth-status-004",
    "db-store-hooks-003",
    "db-storage-errors-006",
  ]);
  const definitions = [
    ...backupRestoreTests,
    ...syncTests,
    ...databaseTests,
  ].filter((definition) => selectedIds.has(definition.id));

  const results = await Promise.all(definitions.map((definition) => runSingleTest(definition, context())));

  assert.equal(definitions.length, selectedIds.size);
  assert.deepEqual(results.map((result) => result.status), Array.from({ length: selectedIds.size }, () => "PASS"));
});

test("AI provider configuration is validated with fixtures and key presence stays blocked", async () => {
  const configurationResult = await runSingleTest(aiAssistantTests[0], context());
  const keyPresenceResult = await runSingleTest(aiAssistantTests[1], context());

  assert.equal(configurationResult.status, "PASS");
  assert.match(configurationResult.details ?? "", /fixtures/);
  assert.doesNotMatch(configurationResult.details ?? "", /fixture-invalid-model/);
  assert.equal(keyPresenceResult.status, "BLOCKED");
  assert.match(keyPresenceResult.details ?? "", /accessor booleano isolado/);
});

test("PWA metadata and cache helpers accept fixtures without active browser state", async () => {
  const runtime = inspectPwaRuntime({
    online: true,
    displayModeStandalone: false,
    legacyStandalone: false,
  });
  const fixtureCacheStorage = { keys: async () => ["fixture-precache", "brewcraft-fixture-cache"] };
  const cacheFound = await hasBrewCraftCacheAvailable(fixtureCacheStorage);
  const promptAvailable = hasInstallPrompt(new Event("beforeinstallprompt"));
  const promptAbsent = hasInstallPrompt(null);
  const serviceWorkerVersion = extractServiceWorkerVersion("https://example.invalid/sw.js?v=fixture-42");

  assert.deepEqual(runtime, { online: true, isPwa: false });
  assert.equal(cacheFound, true);
  assert.equal(promptAvailable, true);
  assert.equal(promptAbsent, false);
  assert.equal(serviceWorkerVersion, "fixture-42");
});

test("PWA service-worker inspection reads registrations and states without lifecycle methods", async () => {
  let registrationsRead = 0;
  let currentRegistrationRead = 0;
  const registration = {
    scope: "https://brewcraft.example/",
    active: { state: "activated", scriptURL: "https://brewcraft.example/sw.js" },
    installing: null,
    waiting: { state: "installed", scriptURL: "https://brewcraft.example/sw.js" },
    pushManager: { getSubscription: async () => null },
  };
  const state = await inspectServiceWorkerState({
    supported: true,
    controller: { state: "activated", scriptURL: "https://brewcraft.example/sw.js" },
    pushManagerSupported: true,
    getRegistrations: async () => {
      registrationsRead += 1;
      return [registration];
    },
    getRegistration: async () => {
      currentRegistrationRead += 1;
      return registration;
    },
  });

  assert.equal(registrationsRead, 1);
  assert.equal(currentRegistrationRead, 1);
  assert.equal(state.controllerState, "activated");
  assert.equal(state.controllerVersion, null);
  assert.deepEqual(state.registrations, [{
    scope: "https://brewcraft.example/",
    activeState: "activated",
    installingState: null,
    waitingState: "installed",
    activeVersion: null,
    pushManagerAvailable: true,
  }]);
  assert.equal("scriptURL" in state.registrations[0], false);

  let unsupportedSourceCalls = 0;
  const unsupportedState = await inspectServiceWorkerState({
    supported: false,
    controller: null,
    pushManagerSupported: false,
    getRegistrations: async () => {
      unsupportedSourceCalls += 1;
      return [];
    },
    getRegistration: async () => {
      unsupportedSourceCalls += 1;
      return null;
    },
  });
  assert.equal(unsupportedState.supported, false);
  assert.equal(unsupportedSourceCalls, 0);
});

test("PWA version inspection accepts only explicit version metadata", () => {
  assert.equal(
    extractExplicitServiceWorkerVersion("https://brewcraft.example/sw.js?v=build-42"),
    "build-42",
  );
  assert.equal(extractExplicitServiceWorkerVersion("https://brewcraft.example/sw.js"), null);
  assert.equal(extractExplicitServiceWorkerVersion("https://brewcraft.example/assets/sw.js"), null);
  assert.equal(
    extractExplicitServiceWorkerVersion("https://brewcraft.example/sw.js?v=one&v=two"),
    null,
  );
});

test("push inspection reads only existing subscriptions and exposes no subscription data", async () => {
  let subscriptionQueries = 0;
  const activeRegistration = {
    scope: "https://brewcraft.example/",
    active: { state: "activated", scriptURL: "https://brewcraft.example/sw.js" },
    installing: null,
    waiting: null,
    pushManager: {
      getSubscription: async () => {
        subscriptionQueries += 1;
        return { endpoint: "fixture-private-endpoint" };
      },
    },
  };
  const source = {
    supported: true,
    controller: activeRegistration.active,
    pushManagerSupported: true,
    getRegistrations: async () => [activeRegistration],
    getRegistration: async () => activeRegistration,
  };

  const activeResult = await inspectPushSubscription(source);

  assert.equal(subscriptionQueries, 1);
  assert.equal(activeResult.subscriptionChecked, true);
  assert.equal(activeResult.subscriptionFound, true);
  assert.doesNotMatch(JSON.stringify(activeResult), /fixture-private-endpoint/);

  const inactiveResult = await inspectPushSubscription({
    ...source,
    getRegistration: async () => ({
      ...activeRegistration,
      active: null,
      pushManager: {
        getSubscription: async () => {
          subscriptionQueries += 1;
          return null;
        },
      },
    }),
  });
  assert.equal(inactiveResult.activeRegistration, false);
  assert.equal(inactiveResult.subscriptionChecked, false);
  assert.equal(subscriptionQueries, 1);
});

test("the bootstrap used by main.tsx is exercised with isolated adapters", async () => {
  const sources = await applicationSources();
  const details = verifyStartupWiring(sources);

  assert.match(details, /executou container → root → elemento → montagem/);
  assert.match(details, /sem iniciar App ou serviços/);
});

test("main component wiring is checked without rendering user-facing components", async () => {
  const sources = await applicationSources();
  const details = verifyComponentWiring(sources.app, sources.layout);

  assert.match(details, /nenhum componente foi montado ou declarado renderizado/);
});

test("navigation matches real application routes and parameters", async () => {
  const sources = await applicationSources();
  const details = verifyNavigation(sources.app);

  assert.match(details, /matchRoutes resolveu/);
  assert.match(details, /HashRouter para file:\/\/ e GitHub Pages/);
});

test("invalid paths select the application's real NotFound fallback", async () => {
  const sources = await applicationSources();
  const details = verifyNotFoundFallback(sources.app, sources.notFound);

  assert.match(details, /wildcard real ligado a NotFound/);
  assert.match(details, /não foi montado/);
});

test("cleanup failures are surfaced as failures", async () => {
  const current = definition({
    cleanup: async () => { throw new Error("cleanup fixture failure"); },
  });
  const result = await runSingleTest(current, context());

  assert.equal(result.status, "FAIL");
  assert.match(result.details ?? "", /cleanup fixture failure/);
});

test("legacy history is reduced to safe metadata and drops URLs", async () => {
  const storage = new MemoryStorage();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  storage.setItem("brewcraft-diagnostics-history", JSON.stringify([{
    id: "history-id",
    runId: "run-id",
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:00:01.000Z",
    duration: 1000,
    version: "1.0",
    summary: { total: 99, passed: 1, failed: 0, blocked: 0, skipped: 0, running: 4, pending: 3 },
    environment: {
      platform: "test",
      isPWA: false,
      isStandalone: false,
      location: "https://user:password@example.test/?token=private",
      userAgent: "private-agent",
    },
  }]));
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });

  try {
    const history = await getHistory();
    const persisted = storage.getItem("brewcraft-diagnostics-history") ?? "";
    assert.equal(history.length, 1);
    assert.deepEqual(history[0].summary, {
      total: 1,
      passed: 1,
      failed: 0,
      blocked: 0,
      skipped: 0,
      running: 0,
      pending: 0,
    });
    assert.deepEqual(Object.keys(history[0].environment).sort(), ["isPWA", "isStandalone", "platform"]);
    assert.doesNotMatch(persisted, /password|token=private|private-agent/);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
