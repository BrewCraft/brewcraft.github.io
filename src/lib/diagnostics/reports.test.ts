import assert from "node:assert/strict";
import test from "node:test";
import type { DiagnosticsRun, ReportOptions } from "./types";
import { generateHtmlReport, generateJsonReport, generateTxtReport } from "./reports";

const options: ReportOptions = {
  format: "json",
  includeLogs: true,
  includePassed: true,
  includeBlocked: true,
  includeSkipped: true,
};

function createRun(): DiagnosticsRun {
  return {
    id: "run-1",
    startedAt: "2026-12-11T12:00:00.000Z",
    completedAt: "2026-12-11T12:00:01.000Z",
    duration: 1000,
    version: "1.0",
    environment: {
      userAgent: "test browser",
      language: "pt-BR",
      platform: "test",
      isOnline: true,
      isPWA: false,
      isStandalone: false,
      location: "https://diagnostics:access-pass@example.test/?api_key=AIzaSyA-1234567890123456789012345&other=nvapi-AbCdEfGhIjKlMnOpQrStUvWx",
      localStorageAvailable: true,
      indexedDBAvailable: true,
      serviceWorkerSupported: true,
      notificationPermission: "default",
      screenResolution: "1920x1080",
      viewportSize: "1280x720",
      buildTimestamp: "2026-12-11T11:00:00.000Z",
      appVersion: "1.0",
    },
    tests: [
      {
        id: "pass",
        name: "Aprovado",
        module: "application",
        status: "PASS",
        duration: 1,
        prerequisitesMet: true,
      },
      {
        id: "fail",
        name: '<img src=x onerror="alert(1)"> & check',
        module: "database",
        status: "FAIL",
        duration: 2,
        details: "key=detail-secret syncSalt=fixture-sync-salt sessionId=fixture-session-id endpoint=https://push.example/fixture-endpoint",
        prerequisitesMet: true,
      },
      {
        id: "blocked",
        name: "Bloqueado",
        module: "sync",
        status: "BLOCKED",
        duration: 0,
        prerequisitesMet: false,
      },
      {
        id: "skipped",
        name: "Ignorado",
        module: "recipes",
        status: "SKIPPED",
        duration: 0,
        prerequisitesMet: false,
      },
    ],
    summary: { total: 4, passed: 1, failed: 1, blocked: 1, skipped: 1, running: 0, pending: 0 },
    logs: [
      {
        timestamp: "2026-12-11T12:00:00.000Z",
        testId: "fail",
        level: "error",
        message: "Authorization: Bearer authorization-secret; geminiApiKey=inline-secret; syncSalt=inline-sync-salt; sessionId=inline-session-id",
        data: {
          geminiApiKey: "object-secret",
          nvidiaApiKey: "nvapi-AbCdEfGhIjKlMnOpQrStUvWx",
          detail: "token=query-secret",
          syncSalt: "object-sync-salt",
          sessionId: "object-session-id",
          pushSubscription: { endpoint: "https://push.example/object-endpoint" },
        },
      },
    ],
  };
}

test("JSON report applies test/log options and redacts credentials", () => {
  const reportOptions = { ...options, includeLogs: false, includePassed: false, includeBlocked: false, includeSkipped: false };
  const report = JSON.parse(generateJsonReport(createRun(), reportOptions)) as DiagnosticsRun;

  assert.deepEqual(report.tests.map((result) => result.id), ["fail"]);
  assert.deepEqual(report.logs, []);
  assert.deepEqual(report.summary, {
    total: 1,
    passed: 0,
    failed: 1,
    blocked: 0,
    skipped: 0,
    running: 0,
    pending: 0,
  });
  const serialized = JSON.stringify(report);
  for (const secret of ["access-pass", "AIzaSyA-", "nvapi-AbCdEfGhIjKlMnOpQrStUvWx", "detail-secret"]) {
    assert.equal(serialized.includes(secret), false);
  }

  const withLogs = JSON.stringify(JSON.parse(generateJsonReport(createRun(), options)));
  for (const secret of [
    "authorization-secret",
    "inline-secret",
    "object-secret",
    "nvapi-AbCdEfGhIjKlMnOpQrStUvWx",
    "query-secret",
    "fixture-sync-salt",
    "inline-sync-salt",
    "object-sync-salt",
    "fixture-session-id",
    "inline-session-id",
    "object-session-id",
    "fixture-endpoint",
    "object-endpoint",
  ]) {
    assert.equal(withLogs.includes(secret), false);
  }
});

test("HTML report escapes dynamic markup and omits credentials", () => {
  const reportOptions = { ...options, includePassed: false, includeBlocked: false, includeSkipped: false };
  const report = generateHtmlReport(createRun(), reportOptions);

  assert.match(report, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.doesNotMatch(report, /<img src=x/);
  assert.match(report, /<strong>0<\/strong>Aprovados/);
  assert.match(report, /<strong>1<\/strong>Falhas/);
  for (const secret of [
    "access-pass",
    "AIzaSyA-",
    "nvapi-AbCdEfGhIjKlMnOpQrStUvWx",
    "authorization-secret",
    "inline-secret",
    "object-secret",
    "query-secret",
    "fixture-sync-salt",
    "inline-sync-salt",
    "object-sync-salt",
    "fixture-session-id",
    "inline-session-id",
    "object-session-id",
    "fixture-endpoint",
    "object-endpoint",
  ]) {
    assert.equal(report.includes(secret), false);
  }
});

test("TXT report honors filters and redacts credentials", () => {
  const reportOptions = { ...options, includeLogs: false, includePassed: false, includeBlocked: false, includeSkipped: false };
  const report = generateTxtReport(createRun(), reportOptions);

  assert.match(report, /\[FAIL\]/);
  assert.match(report, /Aprovados: 0/);
  assert.match(report, /Total: 1/);
  assert.doesNotMatch(report, /\[PASS\]|\[BLOCKED\]|\[SKIPPED\]/);
  assert.doesNotMatch(report, /Authorization: Bearer/);
  for (const secret of ["access-pass", "AIzaSyA-", "nvapi-AbCdEfGhIjKlMnOpQrStUvWx", "detail-secret", "authorization-secret", "inline-secret"]) {
    assert.equal(report.includes(secret), false);
  }
  const withLogs = generateTxtReport(createRun(), options);
  for (const secret of [
    "authorization-secret",
    "inline-secret",
    "object-secret",
    "nvapi-AbCdEfGhIjKlMnOpQrStUvWx",
    "query-secret",
    "fixture-sync-salt",
    "inline-sync-salt",
    "object-sync-salt",
    "fixture-session-id",
    "inline-session-id",
    "object-session-id",
    "fixture-endpoint",
    "object-endpoint",
  ]) {
    assert.equal(withLogs.includes(secret), false);
  }
});
