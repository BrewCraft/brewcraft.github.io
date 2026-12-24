/** E2E Test Runner - Bridges Playwright with Diagnostics engine. */

import type {
  E2ETestContext,
  TestDefinition,
  TestResult,
  TestCategory,
  LogEntry,
} from "./types";

interface PlaywrightModule {
  chromium: { launch: (options?: unknown) => Promise<Browser> };
  firefox: { launch: (options?: unknown) => Promise<Browser> };
  webkit: { launch: (options?: unknown) => Promise<Browser> };
}

interface Browser {
  version: () => Promise<string>;
  newContext: (options?: unknown) => Promise<BrowserContext>;
  close: () => Promise<void>;
}

interface BrowserContext {
  on: {
    (event: "console", listener: (msg: ConsoleMessage) => void): void;
    (event: "pageerror", listener: (error: Error) => void): void;
  };
  newPage: () => Promise<Page>;
  close: () => Promise<void>;
  tracing: {
    start: (options: { screenshots: boolean; snapshots: boolean }) => Promise<void>;
    stop: (options: { path: string }) => Promise<void>;
  };
}

interface Page {
  goto: (url: string, options?: { waitUntil: string; timeout: number }) => Promise<unknown>;
  waitForLoadState: (state: string) => Promise<void>;
  waitForSelector: (selector: string, options?: { timeout: number }) => Promise<unknown>;
  click: (selector: string, options?: { timeout: number }) => Promise<void>;
  fill: (selector: string, value: string, options?: { timeout: number }) => Promise<void>;
  selectOption: (selector: string, value: string) => Promise<void>;
  screenshot: (options?: { path: string; fullPage: boolean }) => Promise<Buffer>;
  evaluate: <T>(fn: () => T) => Promise<T>;
  on: {
    (event: "console", listener: (msg: ConsoleMessage) => void): void;
    (event: "pageerror", listener: (error: Error) => void): void;
  };
  url: () => string;
  close: () => Promise<void>;
}

interface ConsoleMessage {
  type: () => string;
  text: () => string;
}

let playwrightModule: PlaywrightModule | null = null;
let isPlaywrightAvailable = false;

async function loadPlaywright(): Promise<PlaywrightModule | null> {
  if (playwrightModule) return playwrightModule;
  if (typeof window !== "undefined") {
    return null; // Playwright only runs in Node.js
  }
  try {
    const mod = await import("@playwright/test");
    playwrightModule = {
      chromium: mod.chromium,
      firefox: mod.firefox,
      webkit: mod.webkit,
    };
    isPlaywrightAvailable = true;
    return playwrightModule;
  } catch {
    isPlaywrightAvailable = false;
    return null;
  }
}

export async function checkPlaywrightAvailability(): Promise<boolean> {
  const mod = await loadPlaywright();
  return mod !== null;
}

export interface E2ETestOptions {
  browsers?: ("chromium" | "firefox" | "webkit")[];
  headless?: boolean;
  baseURL?: string;
  timeout?: number;
  retries?: number;
  trace?: boolean;
  screenshots?: boolean;
}

interface BrowserTestResult {
  browser: string;
  results: TestResult[];
  logs: Array<{ timestamp: string; level: string; message: string }>;
}

async function runTestInBrowser(
  test: TestDefinition,
  browserName: "chromium" | "firefox" | "webkit",
  options: E2ETestOptions,
): Promise<BrowserTestResult> {
  const pw = await loadPlaywright();
  if (!pw) {
    return {
      browser: browserName,
      results: [{
        id: test.id,
        name: test.name,
        module: test.module,
        status: "BLOCKED",
        duration: 0,
        expectedResult: test.description,
        actualResult: "Playwright não disponível neste ambiente",
        details: "Playwright só pode ser executado em ambiente Node.js, não no navegador",
        prerequisitesMet: false,
        testType: "e2e",
      }],
      logs: [{ timestamp: new Date().toISOString(), level: "warn", message: "Playwright não disponível" }],
    };
  }

  const consoleErrors: string[] = [];
  const logs: Array<{ timestamp: string; level: string; message: string }> = [];

  const browser = await pw[browserName].launch({ 
    headless: options.headless ?? true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });
  
  // Verify browser is responsive
  const version = await browser.version();
  logs.push({ timestamp: new Date().toISOString(), level: "info", message: `Browser launched: ${version}` });

  const context = await browser.newContext({
    baseURL: options.baseURL,
    ignoreHTTPSErrors: true,
  });

  // Capture console errors
  context.on("pageerror", (error: Error) => {
    consoleErrors.push(error.message);
    logs.push({ timestamp: new Date().toISOString(), level: "error", message: `Page error: ${error.message}` });
  });

  const page = await context.newPage();
  page.on("console", (msg: ConsoleMessage) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
      logs.push({ timestamp: new Date().toISOString(), level: "error", message: `Console error: ${msg.text()}` });
    }
  });

  // Test navigation to baseURL to verify server is accessible
  try {
    await page.goto(options.baseURL, { waitUntil: "domcontentloaded", timeout: 15000 });
    logs.push({ timestamp: new Date().toISOString(), level: "info", message: `Base URL accessible: ${options.baseURL}` });
  } catch (error) {
    logs.push({ timestamp: new Date().toISOString(), level: "error", message: `Base URL not accessible: ${error instanceof Error ? error.message : String(error)}` });
    await page.close();
    await context.close();
    await browser.close();
    return {
      browser: browserName,
      results: [{
        id: test.id,
        name: test.name,
        module: test.module,
        status: "BLOCKED",
        duration: 0,
        expectedResult: test.description,
        actualResult: `Servidor de desenvolvimento não acessível em ${options.baseURL}`,
        details: `Não foi possível conectar ao servidor: ${error instanceof Error ? error.message : String(error)}`,
        prerequisitesMet: false,
        testType: "e2e",
      }],
      logs,
    };
  }

  const testLogs: LogEntry[] = [];
  const abortController = new AbortController();
  const timeoutMs = options.timeout ?? 30000;

  const e2eContext: E2ETestContext = {
    abortSignal: abortController.signal,
    logs: testLogs,
    addLog: (entry) => {
      testLogs.push({
        timestamp: new Date().toISOString(),
        testId: test.id,
        level: entry.level,
        message: entry.message,
        data: entry.data,
      });
    },
    page,
    baseURL: options.baseURL ?? "http://localhost:8080",
  };

  const startedAt = performance.now();
  let result: TestResult;

  try {
    if (abortController.signal.aborted) {
      result = createResult(test, "SKIPPED", "Teste cancelado antes do início.", false);
    } else {
      try {
        const testFn = test.run as (context: E2ETestContext) => Promise<TestResult>;
        result = await Promise.race([
          testFn(e2eContext),
          new Promise<TestResult>((_, reject) =>
            setTimeout(() => reject(new Error(`Timeout após ${timeoutMs}ms`)), timeoutMs)
          ),
        ]);
        result = { ...result, testType: "e2e", consoleErrors: consoleErrors.length > 0 ? consoleErrors : undefined };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Erro desconhecido no teste E2E";
        const isBlocked = message.includes("Playwright não disponível") || message.includes("não disponível neste ambiente");
        result = isBlocked
          ? createResult(test, "BLOCKED", message, false)
          : {
              ...createResult(test, "FAIL", message, true),
              error: { message },
            };
      }
    }
  } finally {
    try {
      await page.close();
      await context.close();
      await browser.close();
    } catch {
      // Ignore cleanup errors
    }
  }

  return {
    browser: browserName,
    results: [{ ...result, duration: Math.max(0, performance.now() - startedAt) }],
    logs,
  };
}

function createResult(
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
    testType: "e2e",
  };
}

export async function runE2ETests(
  tests: TestDefinition[],
  options: E2ETestOptions = {},
): Promise<{
  results: TestResult[];
  summary: { total: number; passed: number; failed: number; blocked: number; skipped: number };
  logs: Array<{ timestamp: string; level: string; message: string; browser?: string }>;
}> {
  const browsers = options.browsers ?? ["chromium"];
  const allResults: TestResult[] = [];
  const allLogs: Array<{ timestamp: string; level: string; message: string; browser?: string }> = [];

  for (const browserName of browsers) {
    const pw = await loadPlaywright();
    if (!pw) {
      // All tests blocked
      for (const test of tests) {
        allResults.push({
          id: test.id,
          name: test.name,
          module: test.module,
          status: "BLOCKED",
          duration: 0,
          expectedResult: test.description,
          actualResult: "Playwright não disponível neste ambiente",
          details: "Playwright só pode ser executado em ambiente Node.js, não no navegador",
          prerequisitesMet: false,
          testType: "e2e",
        });
      }
      continue;
    }

    // Launch browser once per browser type
    const browser = await pw[browserName].launch({ 
      headless: options.headless ?? true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
    });
    
    const version = await browser.version();
    allLogs.push({ timestamp: new Date().toISOString(), level: "info", message: `Browser launched: ${version}`, browser: browserName });

    for (const test of tests) {
      const consoleErrors: string[] = [];
      const logs: Array<{ timestamp: string; level: string; message: string }> = [];

      const context = await browser.newContext({
        baseURL: options.baseURL,
        ignoreHTTPSErrors: true,
      });

      context.on("pageerror", (error: Error) => {
        consoleErrors.push(error.message);
        logs.push({ timestamp: new Date().toISOString(), level: "error", message: `Page error: ${error.message}` });
      });

      const page = await context.newPage();
      page.on("console", (msg: ConsoleMessage) => {
        if (msg.type() === "error") {
          consoleErrors.push(msg.text());
          logs.push({ timestamp: new Date().toISOString(), level: "error", message: `Console error: ${msg.text()}` });
        }
      });

      // Test navigation to baseURL to verify server is accessible
      try {
        await page.goto(options.baseURL, { waitUntil: "domcontentloaded", timeout: 15000 });
        logs.push({ timestamp: new Date().toISOString(), level: "info", message: `Base URL accessible: ${options.baseURL}` });
      } catch (error) {
        logs.push({ timestamp: new Date().toISOString(), level: "error", message: `Base URL not accessible: ${error instanceof Error ? error.message : String(error)}` });
        await page.close();
        await context.close();
        allResults.push({
          id: test.id,
          name: test.name,
          module: test.module,
          status: "BLOCKED",
          duration: 0,
          expectedResult: test.description,
          actualResult: `Servidor de desenvolvimento não acessível em ${options.baseURL}`,
          details: `Não foi possível conectar ao servidor: ${error instanceof Error ? error.message : String(error)}`,
          prerequisitesMet: false,
          testType: "e2e",
        });
        allLogs.push(...logs.map(l => ({ ...l, browser: browserName })));
        continue;
      }

      const testLogs: LogEntry[] = [];
      const abortController = new AbortController();
      const timeoutMs = options.timeout ?? 30000;

      const e2eContext: E2ETestContext = {
        abortSignal: abortController.signal,
        logs: testLogs,
        addLog: (entry) => {
          testLogs.push({
            timestamp: new Date().toISOString(),
            testId: test.id,
            level: entry.level,
            message: entry.message,
            data: entry.data,
          });
        },
        page,
        baseURL: options.baseURL ?? "http://localhost:8080",
      };

      const startedAt = performance.now();
      let result: TestResult;

      try {
        if (abortController.signal.aborted) {
          result = createResult(test, "SKIPPED", "Teste cancelado antes do início.", false);
        } else {
          try {
            const testFn = test.run as (context: E2ETestContext) => Promise<TestResult>;
            result = await Promise.race([
              testFn(e2eContext),
              new Promise<TestResult>((_, reject) =>
                setTimeout(() => reject(new Error(`Timeout após ${timeoutMs}ms`)), timeoutMs)
              ),
            ]);
            result = { ...result, testType: "e2e", consoleErrors: consoleErrors.length > 0 ? consoleErrors : undefined };
          } catch (error) {
            const message = error instanceof Error ? error.message : "Erro desconhecido no teste E2E";
            const isBlocked = message.includes("Playwright não disponível") || message.includes("não disponível neste ambiente");
            result = isBlocked
              ? createResult(test, "BLOCKED", message, false)
              : {
                  ...createResult(test, "FAIL", message, true),
                  error: { message },
                };
          }
        }
      } finally {
        try {
          await page.close();
          await context.close();
        } catch {
          // Ignore cleanup errors
        }
      }

      allResults.push({ ...result, duration: Math.max(0, performance.now() - startedAt) });
      allLogs.push(...logs.map(l => ({ ...l, browser: browserName })));
    }

    await browser.close();
  }

  // Aggregate results across browsers
  const aggregatedResults: TestResult[] = [];
  for (const test of tests) {
    const testResults = allResults.filter(r => r.id === test.id);
    const hasFail = testResults.some(r => r.status === "FAIL");
    const hasBlocked = testResults.some(r => r.status === "BLOCKED");
    const allPass = testResults.every(r => r.status === "PASS");
    const allSkipped = testResults.every(r => r.status === "SKIPPED");

    let aggregatedStatus: TestResult["status"];
    if (hasFail) aggregatedStatus = "FAIL";
    else if (hasBlocked && !allPass) aggregatedStatus = "BLOCKED";
    else if (allPass) aggregatedStatus = "PASS";
    else if (allSkipped) aggregatedStatus = "SKIPPED";
    else aggregatedStatus = "FAIL";

    const aggregatedResult: TestResult = {
      ...testResults[0],
      status: aggregatedStatus,
      duration: Math.max(...testResults.map(r => r.duration)),
      details: testResults.map(r => `[${r.module}] ${r.status}: ${r.details}`).join("; "),
      consoleErrors: testResults.flatMap(r => r.consoleErrors ?? []),
    };

    aggregatedResults.push(aggregatedResult);
  }

  const summary = {
    total: aggregatedResults.length,
    passed: aggregatedResults.filter(r => r.status === "PASS").length,
    failed: aggregatedResults.filter(r => r.status === "FAIL").length,
    blocked: aggregatedResults.filter(r => r.status === "BLOCKED").length,
    skipped: aggregatedResults.filter(r => r.status === "SKIPPED").length,
  };

  return { results: aggregatedResults, summary, logs: allLogs };
}

export function createE2ETest(
  id: string,
  name: string,
  module: TestCategory,
  description: string,
  run: (context: E2ETestContext) => Promise<TestResult>,
  prerequisites: string[] = [],
): TestDefinition {
  return {
    id,
    name,
    module,
    description,
    prerequisites,
    run,
    testType: "e2e",
  };
}

export function createE2EAssertionTest(
  id: string,
  name: string,
  module: TestCategory,
  description: string,
  assertion: (context: E2ETestContext) => Promise<boolean>,
  expectedMessage: string,
  failureMessage: string,
  prerequisites: string[] = [],
): TestDefinition {
  return createE2ETest(id, name, module, description, async (context) => {
    const passed = await assertion(context);
    return {
      id,
      name,
      module,
      status: passed ? "PASS" : "FAIL",
      duration: 0,
      expectedResult: expectedMessage,
      actualResult: passed ? expectedMessage : failureMessage,
      details: passed ? "Asserção verificada no navegador" : "Asserção falhou no navegador",
      prerequisitesMet: true,
      testType: "e2e",
    };
  }, prerequisites);
}