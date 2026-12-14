/** Test engine for BrewCraft Diagnostics. */

import type {
  DiagnosticsHistoryEntry,
  DiagnosticsRun,
  DiagnosticsSummary,
  EnvironmentInfo,
  LogEntry,
  TestContext,
  TestDefinition,
  TestResult,
} from "./types";
import { DiagnosticsCapabilityError, DiagnosticsSandbox } from "./sandbox";

declare const __APP_VERSION__: string;
declare const __BUILD_TIMESTAMP__: string;

const HISTORY_KEY = "brewcraft-diagnostics-history";
const MAX_HISTORY_ENTRIES = 20;

function generateId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function getEnvironmentInfo(): EnvironmentInfo {
  const browser = typeof window !== "undefined";
  const isStandalone = browser && window.location.protocol === "file:";
  const isPWA =
    browser &&
    ((window.matchMedia?.("(display-mode: standalone)")?.matches ?? false) ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
  let localStorageAvailable = false;
  let indexedDBAvailable = false;
  try {
    localStorageAvailable = browser && typeof window.localStorage !== "undefined";
  } catch {
    localStorageAvailable = false;
  }
  try {
    indexedDBAvailable = browser && typeof window.indexedDB !== "undefined";
  } catch {
    indexedDBAvailable = false;
  }

  return {
    userAgent: typeof navigator === "undefined" ? "unknown" : navigator.userAgent,
    language: typeof navigator === "undefined" ? "unknown" : navigator.language,
    platform: typeof navigator === "undefined" ? "unknown" : navigator.platform,
    isOnline: typeof navigator === "undefined" || navigator.onLine,
    isPWA,
    isStandalone,
    location: browser ? window.location.origin : "unknown",
    localStorageAvailable,
    indexedDBAvailable,
    serviceWorkerSupported: typeof navigator !== "undefined" && "serviceWorker" in navigator,
    notificationPermission:
      typeof Notification === "undefined" ? "default" : Notification.permission,
    screenResolution: typeof screen === "undefined" ? "0x0" : `${screen.width}x${screen.height}`,
    viewportSize: browser ? `${window.innerWidth}x${window.innerHeight}` : "0x0",
    buildTimestamp:
      typeof __BUILD_TIMESTAMP__ === "undefined" ? "unknown" : __BUILD_TIMESTAMP__,
    appVersion: typeof __APP_VERSION__ === "undefined" ? "unknown" : __APP_VERSION__,
  };
}

function createTestContext(abortSignal: AbortSignal, logs: LogEntry[], testId: string): TestContext {
  const sandbox = new DiagnosticsSandbox();
  const tempStorage = new Map<string, unknown>();

  return {
    abortSignal,
    tempStorage,
    sandbox,
    logs,
    addLog: (entry) => {
      logs.push({
        timestamp: new Date().toISOString(),
        testId,
        level: entry.level,
        message: entry.message,
      });
    },
    getSetting: <T>(key: string) => sandbox.getSetting<T>(key),
    setSetting: <T>(key: string, value: T) => sandbox.setSetting(key, value),
  };
}

function resultFor(
  test: TestDefinition,
  status: TestResult["status"],
  details: string,
  prerequisitesMet: boolean,
): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status,
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet,
  };
}

function validateTestResult(test: TestDefinition, result: TestResult): TestResult {
  if (
    !result ||
    result.id !== test.id ||
    result.name !== test.name ||
    result.module !== test.module
  ) {
    const message = `O teste '${test.id}' retornou um resultado incompatível com sua definição.`;
    return {
      ...resultFor(test, "FAIL", message, true),
      error: { message },
    };
  }

  if (!["PASS", "FAIL", "BLOCKED", "SKIPPED"].includes(result.status)) {
    const message = `O teste '${test.id}' retornou um status não terminal: ${result.status}.`;
    return {
      ...resultFor(test, "FAIL", message, true),
      error: { message },
    };
  }

  return result;
}

function checkPrerequisite(name: string): boolean {
  switch (name) {
    case "localStorage":
      try {
        return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
      } catch {
        return false;
      }
    case "indexedDB":
      return typeof indexedDB !== "undefined";
    case "serviceWorker":
      return typeof navigator !== "undefined" && "serviceWorker" in navigator;
    case "online":
      return typeof navigator !== "undefined" && navigator.onLine;
    case "geminiApiKey":
    case "nvidiaApiKey":
      return false;
    default:
      return false;
  }
}

export async function runSingleTest(
  test: TestDefinition,
  context: TestContext,
  options: { skipApiTests?: boolean } = {},
): Promise<TestResult> {
  const startedAt = performance.now();
  let result: TestResult;

  if (context.abortSignal.aborted) {
    result = resultFor(test, "SKIPPED", "Execução cancelada antes do início.", false);
  } else if (options.skipApiTests !== false && test.requiresApiKey) {
    result = resultFor(test, "SKIPPED", "Teste de API desativado; nenhuma chamada externa foi feita.", false);
  } else if (test.isolated !== true) {
    result = resultFor(
      test,
      "BLOCKED",
      "Teste bloqueado: ainda não foi migrado para o ambiente isolado de Diagnostics.",
      false,
    );
  } else {
    const unmet = test.prerequisites.filter((prerequisite) => !checkPrerequisite(prerequisite));
    if (unmet.length > 0) {
      result = resultFor(test, "BLOCKED", `Pré-requisitos indisponíveis: ${unmet.join(", ")}.`, false);
    } else {
      try {
        result = validateTestResult(test, await test.run(context));
      } catch (error) {
        const isBlocked = error instanceof DiagnosticsCapabilityError;
        const message = error instanceof Error ? error.message : "O teste lançou um erro não reconhecido.";
        result = isBlocked
          ? resultFor(test, "BLOCKED", message, false)
          : {
              ...resultFor(test, "FAIL", message, true),
              error: { message },
            };
      }
    }
  }

  let cleanupError: unknown;
  try {
    if (test.isolated === true) await test.cleanup?.(context);
  } catch (error) {
    cleanupError = error;
  } finally {
    context.sandbox.clear();
    context.tempStorage.clear();
  }

  if (cleanupError) {
    const message = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
    result = {
      ...result,
      status: "FAIL",
      details: [result.details, `Falha na limpeza temporária: ${message}`].filter(Boolean).join(" "),
      error: { message: `Falha na limpeza temporária: ${message}` },
    };
  }

  return { ...result, duration: Math.max(0, performance.now() - startedAt) };
}

export async function runDiagnostics(
  tests: TestDefinition[],
  options: {
    onProgress?: (completed: number, total: number, currentTest: TestResult) => void;
    onComplete?: (run: DiagnosticsRun) => void;
    skipApiTests?: boolean;
    abortSignal?: AbortSignal;
  } = {},
): Promise<DiagnosticsRun> {
  const {
    onProgress,
    onComplete,
    skipApiTests = true,
    abortSignal = new AbortController().signal,
  } = options;
  const testIds = new Set<string>();
  for (const test of tests) {
    if (testIds.has(test.id)) {
      throw new Error(`ID de teste duplicado no Diagnostics: ${test.id}`);
    }
    testIds.add(test.id);
  }

  const runId = generateId();
  const startedAt = new Date().toISOString();
  const logs: LogEntry[] = [{
    timestamp: startedAt,
    testId: "system",
    level: "info",
    message: "Diagnóstico iniciado em ambiente isolado",
  }];
  const results: TestResult[] = [];

  for (const test of tests) {
    const context = createTestContext(abortSignal, logs, test.id);
    const running = resultFor(test, "RUNNING", "Teste em execução no sandbox temporário.", true);
    onProgress?.(results.length, tests.length, running);
    const result = await runSingleTest(test, context, { skipApiTests });
    results.push(result);
    onProgress?.(results.length, tests.length, result);
  }

  const completedAt = new Date().toISOString();
  const summary: DiagnosticsSummary = {
    total: results.length,
    passed: results.filter((result) => result.status === "PASS").length,
    failed: results.filter((result) => result.status === "FAIL").length,
    blocked: results.filter((result) => result.status === "BLOCKED").length,
    skipped: results.filter((result) => result.status === "SKIPPED").length,
    running: results.filter((result) => result.status === "RUNNING").length,
    pending: results.filter((result) => result.status === "PENDING").length,
  };
  const run: DiagnosticsRun = {
    id: runId,
    startedAt,
    completedAt,
    duration: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
    version: typeof __APP_VERSION__ === "undefined" ? "unknown" : __APP_VERSION__,
    environment: getEnvironmentInfo(),
    tests: results,
    summary,
    logs,
  };

  await saveToHistory(run);
  onComplete?.(run);
  return run;
}

function historyStorage(): Storage {
  if (typeof localStorage === "undefined") throw new Error("Armazenamento de histórico indisponível.");
  return localStorage;
}

export async function getHistory(): Promise<DiagnosticsHistoryEntry[]> {
  const raw = historyStorage().getItem(HISTORY_KEY);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("O histórico do Diagnostics está corrompido.");
  const sanitized = parsed.map((entry): DiagnosticsHistoryEntry => {
    if (!entry || typeof entry !== "object") throw new Error("Entrada inválida no histórico do Diagnostics.");
    const value = entry as Record<string, unknown>;
    const summary = value.summary;
    if (!summary || typeof summary !== "object") throw new Error("Resumo inválido no histórico do Diagnostics.");
    const counts = summary as Record<string, unknown>;
    const count = (key: keyof DiagnosticsSummary): number => {
      const current = counts[key];
      if (typeof current !== "number" || !Number.isFinite(current) || current < 0) {
        throw new Error(`Contagem inválida no histórico do Diagnostics: ${key}.`);
      }
      return current;
    };
    const environment = value.environment && typeof value.environment === "object"
      ? value.environment as Record<string, unknown>
      : {};
    if (
      typeof value.id !== "string" ||
      typeof value.runId !== "string" ||
      typeof value.startedAt !== "string" ||
      typeof value.completedAt !== "string" ||
      typeof value.version !== "string" ||
      typeof value.duration !== "number" ||
      !Number.isFinite(value.duration)
    ) {
      throw new Error("Metadados inválidos no histórico do Diagnostics.");
    }
    return {
      id: value.id,
      runId: value.runId,
      startedAt: value.startedAt,
      completedAt: value.completedAt,
      duration: value.duration,
      version: value.version,
      summary: {
        total: count("passed") + count("failed") + count("blocked") + count("skipped"),
        passed: count("passed"),
        failed: count("failed"),
        blocked: count("blocked"),
        skipped: count("skipped"),
        running: 0,
        pending: 0,
      },
      environment: {
        platform: typeof environment.platform === "string" ? environment.platform : "unknown",
        isPWA: environment.isPWA === true,
        isStandalone: environment.isStandalone === true,
      },
    };
  }).slice(0, MAX_HISTORY_ENTRIES);
  const sanitizedRaw = JSON.stringify(sanitized);
  if (sanitizedRaw !== raw) historyStorage().setItem(HISTORY_KEY, sanitizedRaw);
  return sanitized;
}

async function saveToHistory(run: DiagnosticsRun): Promise<void> {
  try {
    const environment: DiagnosticsHistoryEntry["environment"] = {
      platform: run.environment.platform,
      isPWA: run.environment.isPWA,
      isStandalone: run.environment.isStandalone,
    };
    const entry: DiagnosticsHistoryEntry = {
      id: generateId(),
      runId: run.id,
      startedAt: run.startedAt,
      completedAt: run.completedAt ?? new Date().toISOString(),
      duration: run.duration ?? 0,
      version: run.version,
      summary: run.summary,
      environment,
    };
    const history = await getHistory();
    historyStorage().setItem(HISTORY_KEY, JSON.stringify([entry, ...history].slice(0, MAX_HISTORY_ENTRIES)));
  } catch (error) {
    run.logs.push({
      timestamp: new Date().toISOString(),
      testId: "history",
      level: "warn",
      message: `Não foi possível salvar o histórico: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}

export async function deleteHistoryEntry(id: string): Promise<void> {
  const history = await getHistory();
  historyStorage().setItem(HISTORY_KEY, JSON.stringify(history.filter((entry) => entry.id !== id)));
}

export async function clearHistory(): Promise<void> {
  historyStorage().removeItem(HISTORY_KEY);
}

export async function getHistoryEntry(id: string): Promise<DiagnosticsHistoryEntry | null> {
  const history = await getHistory();
  return history.find((entry) => entry.id === id) ?? null;
}

export function createPassingTest(
  id: string,
  name: string,
  module: TestDefinition["module"],
  description: string,
): TestDefinition {
  return {
    id,
    name,
    module,
    description,
    prerequisites: [],
    isolated: true,
    run: async () => ({
      id,
      name,
      module,
      status: "PASS",
      duration: 0,
      expectedResult: description,
      actualResult: "Test passed",
      details: "Test executed successfully",
      prerequisitesMet: true,
    }),
  };
}

export function createConditionTest(
  id: string,
  name: string,
  module: TestDefinition["module"],
  description: string,
  condition: (context: TestContext) => Promise<boolean>,
  expectedMessage: string,
  failureMessage: string,
): TestDefinition {
  return {
    id,
    name,
    module,
    description,
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const met = await condition(context);
      return {
        id,
        name,
        module,
        status: met ? "PASS" : "FAIL",
        duration: 0,
        expectedResult: expectedMessage,
        actualResult: met ? expectedMessage : failureMessage,
        details: met ? "Condição atendida no sandbox" : "Condição não atendida no sandbox",
        prerequisitesMet: true,
      };
    },
  };
}
