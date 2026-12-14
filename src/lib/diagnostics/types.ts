/** Core types for BrewCraft Diagnostics module. */

import type { DiagnosticsSandbox } from "./sandbox";

export type TestStatus = "PASS" | "FAIL" | "BLOCKED" | "SKIPPED" | "RUNNING" | "PENDING";

export type TestCategory =
  | "application"
  | "recipes"
  | "batches"
  | "equipment"
  | "calculators"
  | "inventory"
  | "ai-assistant"
  | "backup-restore"
  | "sync"
  | "pwa-offline"
  | "database"
  | "e2e-navigation"
  | "e2e-recipes"
  | "e2e-batches"
  | "e2e-equipment"
  | "e2e-inventory"
  | "e2e-calculators"
  | "e2e-ai-assistant"
  | "e2e-backup-restore"
  | "e2e-settings-sync"
  | "e2e-pwa-offline";

export interface TestDefinition {
  id: string;
  name: string;
  module: TestCategory;
  description: string;
  prerequisites: string[];
  run: (context: TestContext) => Promise<TestResult>;
  cleanup?: (context: TestContext) => Promise<void>;
  estimatedDuration?: number; // milliseconds
  requiresApiKey?: boolean;
  optional?: boolean; // If true, failure doesn't count as FAIL in summary
  isolated?: boolean;
  testType?: "unit" | "e2e"; // Distinguish unit tests from E2E tests
}

export interface TestContext {
  abortSignal: AbortSignal;
  tempStorage: Map<string, unknown>;
  sandbox: DiagnosticsSandbox;
  logs: LogEntry[];
  addLog: (entry: Omit<LogEntry, "timestamp" | "testId">) => void;
  getSetting: <T>(key: string) => T | undefined;
  setSetting: <T>(key: string, value: T) => void;
}

export interface E2ETestContext {
  abortSignal: AbortSignal;
  logs: LogEntry[];
  addLog: (entry: Omit<LogEntry, "timestamp" | "testId">) => void;
  page: unknown; // Playwright Page type (imported dynamically)
  baseURL: string;
}

export interface LogEntry {
  timestamp: string;
  testId: string;
  level: "info" | "warn" | "error" | "debug";
  message: string;
  data?: unknown;
}

export interface TestResult {
  id: string;
  name: string;
  module: TestCategory;
  status: TestStatus;
  duration: number;
  expectedResult?: string;
  actualResult?: string;
  details?: string;
  error?: {
    message: string;
    stack?: string;
    code?: string;
  };
  prerequisitesMet: boolean;
  testType?: "unit" | "e2e";
  screenshot?: string; // Base64 encoded screenshot for E2E failures
  consoleErrors?: string[]; // Console errors captured during E2E test
}

export interface DiagnosticsRun {
  id: string;
  startedAt: string;
  completedAt?: string;
  duration?: number;
  version: string;
  environment: EnvironmentInfo;
  tests: TestResult[];
  summary: DiagnosticsSummary;
  logs: LogEntry[];
}

export interface DiagnosticsSummary {
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
  running: number;
  pending: number;
}

export interface EnvironmentInfo {
  userAgent: string;
  language: string;
  platform: string;
  isOnline: boolean;
  isPWA: boolean;
  isStandalone: boolean;
  location: string;
  localStorageAvailable: boolean;
  indexedDBAvailable: boolean;
  serviceWorkerSupported: boolean;
  notificationPermission: NotificationPermission;
  screenResolution: string;
  viewportSize: string;
  buildTimestamp: string;
  appVersion: string;
}

export interface DiagnosticsHistoryEntry {
  id: string;
  runId: string;
  startedAt: string;
  completedAt: string;
  duration: number;
  version: string;
  summary: DiagnosticsSummary;
  environment: Pick<EnvironmentInfo, "platform" | "isPWA" | "isStandalone">;
}

export type ReportFormat = "json" | "html" | "txt";

export interface ReportOptions {
  format: ReportFormat;
  includeLogs: boolean;
  includePassed: boolean;
  includeBlocked: boolean;
  includeSkipped: boolean;
}

export const DEFAULT_REPORT_OPTIONS: ReportOptions = {
  format: "json",
  includeLogs: true,
  includePassed: true,
  includeBlocked: true,
  includeSkipped: true,
};