/** Report generation for BrewCraft Diagnostics. */

import type {
  DiagnosticsRun,
  DiagnosticsSummary,
  LogEntry,
  ReportFormat,
  ReportOptions,
  TestResult,
  TestStatus,
} from "./types";

const SECRET_PROPERTY = /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|password|passwd|secret|credential|token|key|session[_-]?id|subscription|endpoint|salt)/i;
const SECRET_ASSIGNMENT =
  /([\w.-]*(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|authorization|password|passwd|secret|credential|token|key|session[_ -]?id|subscription|endpoint|salt)[\w.-]*\s*[:=]\s*)(?:"[^"]*"|'[^']*'|Bearer\s+[^\s,;&]+|[^\s,;&]+)/gi;
const SECRET_QUERY_PARAMETER =
  /([?&](?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|password|secret|token|key|session[_-]?id|subscription|endpoint|salt)=)[^&#\s]+/gi;
const KNOWN_SECRET = /\b(?:AIza[0-9A-Za-z_-]{20,}|nvapi-[0-9A-Za-z_-]{12,}|sk-[0-9A-Za-z_-]{20,})\b/g;

function redactSensitiveText(value: string): string {
  return value
    .replace(SECRET_ASSIGNMENT, "$1[REDACTED]")
    .replace(SECRET_QUERY_PARAMETER, "$1[REDACTED]")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[REDACTED]")
    .replace(/([a-z][a-z\d+.-]*:\/\/)[^/@\s]+@/gi, "$1[REDACTED]@")
    .replace(KNOWN_SECRET, "[REDACTED]");
}

function sanitizeSensitiveData(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return redactSensitiveText(value);
  if (Array.isArray(value)) {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    return value.map((item) => sanitizeSensitiveData(item, seen));
  }
  if (value && typeof value === "object") {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        SECRET_PROPERTY.test(key) ? "[REDACTED]" : sanitizeSensitiveData(item, seen),
      ]),
    );
  }
  return value;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function htmlText(value: unknown): string {
  return escapeHtml(redactSensitiveText(String(value)));
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms.toFixed(0)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}min`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return redactSensitiveText(iso);
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function filterTests(run: DiagnosticsRun, options: ReportOptions): TestResult[] {
  return run.tests.filter((test) => {
    if (!options.includePassed && test.status === "PASS") return false;
    if (!options.includeBlocked && test.status === "BLOCKED") return false;
    if (!options.includeSkipped && test.status === "SKIPPED") return false;
    return true;
  });
}

function summarize(tests: TestResult[]): DiagnosticsSummary {
  return {
    total: tests.length,
    passed: tests.filter((test) => test.status === "PASS").length,
    failed: tests.filter((test) => test.status === "FAIL").length,
    blocked: tests.filter((test) => test.status === "BLOCKED").length,
    skipped: tests.filter((test) => test.status === "SKIPPED").length,
    running: tests.filter((test) => test.status === "RUNNING").length,
    pending: tests.filter((test) => test.status === "PENDING").length,
  };
}

function createReportData(run: DiagnosticsRun, options: ReportOptions): unknown {
  const tests = filterTests(run, options);
  return sanitizeSensitiveData({
    ...run,
    tests,
    summary: summarize(tests),
    logs: options.includeLogs ? run.logs : [],
  });
}

export function generateJsonReport(run: DiagnosticsRun, options: ReportOptions): string {
  return JSON.stringify(createReportData(run, options), null, 2);
}

const STATUS_COLORS: Record<TestStatus, string> = {
  PASS: "#22c55e",
  FAIL: "#ef4444",
  BLOCKED: "#f59e0b",
  SKIPPED: "#6b7280",
  RUNNING: "#3b82f6",
  PENDING: "#9ca3af",
};

const STATUS_LABELS: Record<TestStatus, string> = {
  PASS: "Aprovado",
  FAIL: "Falhou",
  BLOCKED: "Bloqueado",
  SKIPPED: "Ignorado",
  RUNNING: "Executando",
  PENDING: "Pendente",
};

const MODULE_LABELS: Record<string, string> = {
  application: "Aplicação",
  recipes: "Receitas",
  batches: "Brassagem e Lotes",
  equipment: "Equipamentos",
  calculators: "Calculadoras",
  inventory: "Estoque",
  "ai-assistant": "Assistente IA",
  "backup-restore": "Backup e Restauração",
  sync: "Sincronização",
  "pwa-offline": "PWA e Offline",
  database: "Banco de Dados",
};

function renderHtmlTest(test: TestResult): string {
  const details = [
    ["Módulo", MODULE_LABELS[test.module] ?? test.module],
    ...(test.expectedResult ? [["Esperado", test.expectedResult]] : []),
    ...(test.actualResult ? [["Obtido", test.actualResult]] : []),
    ...(test.details ? [["Detalhes", test.details]] : []),
  ];
  const detailMarkup = details
    .map(
      ([label, value]) =>
        `<div class="detail"><span class="label">${htmlText(label)}</span><span>${htmlText(value)}</span></div>`,
    )
    .join("");
  const errorMarkup = test.error
    ? `<pre class="error">${htmlText(
        [test.error.message, test.error.code, test.error.stack].filter(Boolean).join("\n"),
      )}</pre>`
    : "";

  return `<article class="test">
    <header class="test-header">
      <span class="status" style="background:${STATUS_COLORS[test.status]}"></span>
      <strong>${htmlText(test.name)}</strong>
      <span class="status-label">${STATUS_LABELS[test.status]}</span>
      <span class="duration">${htmlText(formatDuration(test.duration))}</span>
    </header>
    <div class="test-details">${detailMarkup}</div>
    ${errorMarkup}
  </article>`;
}

function renderHtmlLog(log: LogEntry): string {
  const data = log.data === undefined ? "" : ` ${JSON.stringify(sanitizeSensitiveData(log.data))}`;
  return `<li class="log ${log.level}"><time>${htmlText(formatDate(log.timestamp))}</time> <strong>${htmlText(log.level.toUpperCase())}</strong> ${htmlText(log.message + data)}</li>`;
}

export function generateHtmlReport(run: DiagnosticsRun, options: ReportOptions): string {
  const tests = filterTests(run, options);
  const summary = summarize(tests);
  const groupedTests = new Map<string, TestResult[]>();
  for (const test of tests) {
    const moduleTests = groupedTests.get(test.module) ?? [];
    moduleTests.push(test);
    groupedTests.set(test.module, moduleTests);
  }

  const modulesMarkup = [...groupedTests.entries()]
    .map(
      ([module, moduleTests]) => `<section class="module">
        <h2>${htmlText(MODULE_LABELS[module] ?? module)} <span>${moduleTests.length}</span></h2>
        ${moduleTests.map(renderHtmlTest).join("\n")}
      </section>`,
    )
    .join("\n");
  const environment = run.environment;
  const environmentItems: Array<[string, string]> = [
    ["Navegador", environment.userAgent],
    ["Idioma", environment.language],
    ["Plataforma", environment.platform],
    ["Online", environment.isOnline ? "Sim" : "Não"],
    ["PWA", environment.isPWA ? "Sim" : "Não"],
    ["Standalone", environment.isStandalone ? "Sim" : "Não"],
    ["Localização", environment.location],
    ["localStorage", environment.localStorageAvailable ? "Disponível" : "Indisponível"],
    ["IndexedDB", environment.indexedDBAvailable ? "Disponível" : "Indisponível"],
    ["Service Worker", environment.serviceWorkerSupported ? "Suportado" : "Não suportado"],
    ["Notificações", environment.notificationPermission],
    ["Resolução", environment.screenResolution],
    ["Viewport", environment.viewportSize],
    ["Versão do aplicativo", environment.appVersion],
    ["Build", environment.buildTimestamp],
  ];
  const environmentMarkup = environmentItems
    .map(([label, value]) => `<div><dt>${htmlText(label)}</dt><dd>${htmlText(value)}</dd></div>`)
    .join("");
  const logsMarkup =
    options.includeLogs && run.logs.length > 0
      ? `<section><h2>Logs</h2><ul class="logs">${run.logs.map(renderHtmlLog).join("\n")}</ul></section>`
      : "";

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>BrewCraft Diagnostics - Relatório</title>
  <style>
    body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;padding:24px;background:#f8fafc;color:#1e293b}
    main{max-width:1000px;margin:auto;background:#fff;border-radius:12px;box-shadow:0 4px 12px #0f172a18;overflow:hidden}
    header.hero{padding:28px;background:#1e3a5f;color:#fff}
    h1{margin:0 0 12px;font-size:26px}
    .meta,.summary,.environment{display:flex;flex-wrap:wrap;gap:12px}
    .meta span,.summary div{padding:8px 12px;background:#ffffff20;border-radius:8px}
    .summary{padding:20px;background:#f1f5f9}
    .summary div{flex:1;text-align:center;background:#fff;min-width:100px}
    .summary strong{display:block;font-size:24px}
    .content{padding:24px}
    .module{margin:0 0 28px}
    h2{font-size:18px;border-bottom:1px solid #e2e8f0;padding-bottom:8px}
    h2 span{font-size:13px;color:#64748b}
    .test{border:1px solid #e2e8f0;border-radius:8px;margin:12px 0;overflow:hidden}
    .test-header{display:flex;align-items:center;gap:10px;padding:12px;background:#f8fafc}
    .status{width:11px;height:11px;border-radius:50%;flex:none}
    .status-label,.duration{font-size:12px;color:#64748b}
    .duration{margin-left:auto;font-family:monospace}
    .test-details{padding:12px 16px}
    .detail{display:grid;grid-template-columns:130px 1fr;gap:12px;padding:3px 0;overflow-wrap:anywhere}
    .label,dt{color:#64748b}
    .error{white-space:pre-wrap;overflow-wrap:anywhere;margin:0 12px 12px;padding:12px;background:#fef2f2;color:#991b1b;border-radius:6px}
    .environment{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}
    .environment div{padding:10px;background:#f8fafc;border-radius:6px;overflow-wrap:anywhere}
    dt{font-size:11px;text-transform:uppercase}dd{margin:4px 0 0}
    .logs{padding-left:20px}.log{font:12px monospace;margin:7px 0;overflow-wrap:anywhere}
    .log time{color:#64748b}
    footer{text-align:center;padding:18px;color:#64748b;border-top:1px solid #e2e8f0;font-size:12px}
    @media print{body{padding:0;background:#fff}main{box-shadow:none}}
  </style>
</head>
<body>
  <main>
    <header class="hero">
      <h1>BrewCraft Diagnostics</h1>
      <div class="meta">
        <span>Versão: ${htmlText(run.version)}</span>
        <span>Iniciado: ${htmlText(formatDate(run.startedAt))}</span>
        <span>Duração: ${htmlText(formatDuration(run.duration ?? 0))}</span>
        <span>ID: ${htmlText(run.id)}</span>
      </div>
    </header>
    <section class="summary" aria-label="Resumo">
      <div><strong>${summary.passed}</strong>Aprovados</div>
      <div><strong>${summary.failed}</strong>Falhas</div>
      <div><strong>${summary.blocked}</strong>Bloqueados</div>
      <div><strong>${summary.skipped}</strong>Ignorados</div>
      <div><strong>${summary.total}</strong>Total</div>
    </section>
    <div class="content">
      <section><h2>Ambiente</h2><dl class="environment">${environmentMarkup}</dl></section>
      ${modulesMarkup}
      ${logsMarkup}
    </div>
    <footer>Relatório gerado pelo BrewCraft Diagnostics</footer>
  </main>
</body>
</html>`;
}

function textValue(value: unknown): string {
  return redactSensitiveText(String(value)).replace(/\r?\n/g, "\n  ");
}

function renderTextTest(test: TestResult): string {
  const lines = [
    `[${test.status}] ${textValue(test.name)} (${formatDuration(test.duration)})`,
    `  Módulo: ${textValue(MODULE_LABELS[test.module] ?? test.module)}`,
  ];
  if (test.expectedResult) lines.push(`  Esperado: ${textValue(test.expectedResult)}`);
  if (test.actualResult) lines.push(`  Obtido: ${textValue(test.actualResult)}`);
  if (test.details) lines.push(`  Detalhes: ${textValue(test.details)}`);
  if (test.error) {
    lines.push(`  Erro: ${textValue(test.error.message)}`);
    if (test.error.code) lines.push(`  Código: ${textValue(test.error.code)}`);
    if (test.error.stack) lines.push(`  Stack: ${textValue(test.error.stack)}`);
  }
  return lines.join("\n");
}

export function generateTxtReport(run: DiagnosticsRun, options: ReportOptions): string {
  const tests = filterTests(run, options);
  const summary = summarize(tests);
  const lines = [
    "BrewCraft Diagnostics - Relatório",
    `ID: ${textValue(run.id)}`,
    `Versão: ${textValue(run.version)}`,
    `Iniciado: ${textValue(formatDate(run.startedAt))}`,
    `Duração: ${formatDuration(run.duration ?? 0)}`,
    "",
    "RESUMO",
    `Aprovados: ${summary.passed}`,
    `Falhas: ${summary.failed}`,
    `Bloqueados: ${summary.blocked}`,
    `Ignorados: ${summary.skipped}`,
    `Total: ${summary.total}`,
    "",
    "AMBIENTE",
    `Navegador: ${textValue(run.environment.userAgent)}`,
    `Idioma: ${textValue(run.environment.language)}`,
    `Plataforma: ${textValue(run.environment.platform)}`,
    `Online: ${run.environment.isOnline ? "Sim" : "Não"}`,
    `PWA: ${run.environment.isPWA ? "Sim" : "Não"}`,
    `Standalone: ${run.environment.isStandalone ? "Sim" : "Não"}`,
    `Localização: ${textValue(run.environment.location)}`,
    `localStorage: ${run.environment.localStorageAvailable ? "Disponível" : "Indisponível"}`,
    `IndexedDB: ${run.environment.indexedDBAvailable ? "Disponível" : "Indisponível"}`,
    `Service Worker: ${run.environment.serviceWorkerSupported ? "Suportado" : "Não suportado"}`,
    `Notificações: ${textValue(run.environment.notificationPermission)}`,
    `Resolução: ${textValue(run.environment.screenResolution)}`,
    `Viewport: ${textValue(run.environment.viewportSize)}`,
    `Versão do aplicativo: ${textValue(run.environment.appVersion)}`,
    `Build: ${textValue(run.environment.buildTimestamp)}`,
    "",
    "TESTES",
  ];

  for (const test of tests) lines.push("", renderTextTest(test));

  if (options.includeLogs && run.logs.length > 0) {
    lines.push("", "LOGS");
    for (const log of run.logs) {
      const data = log.data === undefined ? "" : ` ${JSON.stringify(sanitizeSensitiveData(log.data))}`;
      lines.push(
        `${formatDate(log.timestamp)} [${log.level.toUpperCase()}] ${textValue(log.testId)}: ${textValue(log.message + data)}`,
      );
    }
  }

  return lines.join("\n");
}

export function generateAndDownloadReport(
  run: DiagnosticsRun,
  format: ReportFormat,
  options: ReportOptions,
): void {
  const content =
    format === "html"
      ? generateHtmlReport(run, options)
      : format === "txt"
        ? generateTxtReport(run, options)
        : generateJsonReport(run, options);
  const mimeType = format === "html" ? "text/html" : format === "txt" ? "text/plain" : "application/json";
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  const date = run.startedAt.slice(0, 10).replace(/[^0-9-]/g, "") || "run";
  link.download = `brewcraft-diagnostics-${date}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
