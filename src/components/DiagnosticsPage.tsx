import { useState, useCallback, useEffect, useRef } from "react";
import { 
  Card, CardContent, CardDescription, CardHeader, CardTitle 
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { 
  Play, RefreshCw, StopCircle, Download, FileText, 
  CheckCircle, XCircle, AlertTriangle, MinusCircle, 
  ChevronDown, ChevronUp, History, Trash2, Settings,
  RotateCcw, BarChart2, Bug, Shield 
} from "lucide-react";
import { 
  runDiagnostics,
  getHistory,
  deleteHistoryEntry,
  clearHistory,
  allTests,
  testsByModule,
  moduleLabels,
  moduleOrder,
  type DiagnosticsRun,
  type DiagnosticsHistoryEntry,
  type TestDefinition,
  type TestResult,
  type TestStatus,
  DEFAULT_REPORT_OPTIONS,
  type ReportOptions,
  generateAndDownloadReport,
} from "@/lib/diagnostics";
import { useToast } from "@/hooks/use-toast";

const STATUS_COLORS: Record<TestStatus, string> = {
  PASS: "bg-success/10 text-success border-success/20",
  FAIL: "bg-destructive/10 text-destructive border-destructive/20",
  BLOCKED: "bg-warning/10 text-warning border-warning/20",
  SKIPPED: "bg-muted text-muted-foreground border-border",
  RUNNING: "bg-primary/10 text-primary border-primary/20",
  PENDING: "bg-muted/50 text-muted-foreground border-border",
};

const STATUS_ICONS: Record<TestStatus, React.ReactNode> = {
  PASS: <CheckCircle className="h-4 w-4" />,
  FAIL: <XCircle className="h-4 w-4" />,
  BLOCKED: <AlertTriangle className="h-4 w-4" />,
  SKIPPED: <MinusCircle className="h-4 w-4" />,
  RUNNING: <RotateCcw className="h-4 w-4 animate-spin" />,
  PENDING: <MinusCircle className="h-4 w-4" />,
};

const STATUS_LABELS: Record<TestStatus, string> = {
  PASS: "Aprovado",
  FAIL: "Falha",
  BLOCKED: "Bloqueado",
  SKIPPED: "Ignorado",
  RUNNING: "Executando",
  PENDING: "Pendente",
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms.toFixed(0)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}min`;
}

export default function DiagnosticsPage() {
  const { toast } = useToast();
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0, currentTest: null as TestResult | null });
  const [results, setResults] = useState<TestResult[]>([]);
  const [currentRun, setCurrentRun] = useState<DiagnosticsRun | null>(null);
  const [history, setHistory] = useState<DiagnosticsHistoryEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  const [reportOptions, setReportOptions] = useState<ReportOptions>(DEFAULT_REPORT_OPTIONS);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Load history on mount
  useEffect(() => {
    getHistory().then(setHistory).catch((error: unknown) => {
      toast({
        title: "Erro ao carregar histórico",
        description: error instanceof Error ? error.message : "Não foi possível ler o histórico do Diagnostics.",
        variant: "destructive",
      });
    });
  }, [toast]);

  const summary = {
    passed: results.filter((r) => r.status === "PASS").length,
    failed: results.filter((r) => r.status === "FAIL").length,
    blocked: results.filter((r) => r.status === "BLOCKED").length,
    skipped: results.filter((r) => r.status === "SKIPPED").length,
    total: results.length,
  };

  const handleStartDiagnostics = useCallback(async (selectedTests: TestDefinition[] = allTests) => {
    if (isRunning) return;

    abortControllerRef.current = new AbortController();
    setIsRunning(true);
    setResults([]);
    setCurrentRun(null);
    setProgress({ completed: 0, total: selectedTests.length, currentTest: null });

    try {
      const run = await runDiagnostics(selectedTests, {
        abortSignal: abortControllerRef.current.signal,
        onProgress: (completed, total, currentTest) => {
          setProgress({ completed, total, currentTest });
          setResults((previous) => {
            const index = previous.findIndex((result) => result.id === currentTest.id);
            if (index < 0) return [...previous, currentTest];
            const updated = [...previous];
            updated[index] = currentTest;
            return updated;
          });
        },
        onComplete: (run) => {
          setCurrentRun(run);
          getHistory().then(setHistory).catch((error: unknown) => {
            toast({
              title: "Erro ao atualizar histórico",
              description: error instanceof Error ? error.message : "Não foi possível salvar o histórico.",
              variant: "destructive",
            });
          });
        },
      });

      toast({
        title: "Diagnóstico concluído",
        description: `${run.summary.passed} aprovados, ${run.summary.failed} falhas, ${run.summary.blocked} bloqueados, ${run.summary.skipped} ignorados`,
        variant: run.summary.failed > 0 ? "destructive" : "default",
      });

      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification("BrewCraft Diagnostics Concluído", {
          body: `${run.summary.passed}/${run.summary.total} testes aprovados${run.summary.failed > 0 ? `, ${run.summary.failed} falhas` : ""}`,
          icon: "/icons/icon-192x192.png",
          tag: "diagnostics-complete",
        });
      }
    } catch (error) {
      toast({
        title: "Erro no diagnóstico",
        description: error instanceof Error ? error.message : "Erro desconhecido",
        variant: "destructive",
      });
    } finally {
      setIsRunning(false);
      abortControllerRef.current = null;
    }
  }, [isRunning, toast]);

  const handleStopDiagnostics = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleExportReport = useCallback((format: "json" | "html" | "txt") => {
    if (!currentRun) return;
    try {
      generateAndDownloadReport(currentRun, format, reportOptions);
      toast({ title: "Relatório exportado", description: `Relatório ${format.toUpperCase()} baixado` });
    } catch (error) {
      toast({
        title: "Erro ao exportar relatório",
        description: error instanceof Error ? error.message : "Não foi possível gerar o relatório.",
        variant: "destructive",
      });
    }
  }, [currentRun, reportOptions, toast]);

  const handleDeleteHistoryEntry = useCallback(async (id: string) => {
    try {
      await deleteHistoryEntry(id);
      setHistory((prev) => prev.filter((h) => h.id !== id));
      toast({ title: "Entrada removida", description: "Registro de diagnóstico excluído do histórico" });
    } catch (error) {
      toast({
        title: "Erro ao remover histórico",
        description: error instanceof Error ? error.message : "Não foi possível remover a entrada.",
        variant: "destructive",
      });
    }
  }, [toast]);

  const handleClearHistory = useCallback(async () => {
    if (!window.confirm("Limpar todo o histórico de diagnósticos?")) return;
    try {
      await clearHistory();
      setHistory([]);
      toast({ title: "Histórico limpo", description: "Todos os registros de diagnóstico foram removidos" });
    } catch (error) {
      toast({
        title: "Erro ao limpar histórico",
        description: error instanceof Error ? error.message : "Não foi possível limpar o histórico.",
        variant: "destructive",
      });
    }
  }, [toast]);

  const toggleModule = (module: string) => {
    setExpandedModules((prev) => ({ ...prev, [module]: !prev[module] }));
  };

  const isModuleExpanded = (module: string) => expandedModules[module] ?? true;

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
          <Bug className="h-8 w-8 text-accent" />
          BrewCraft Diagnostics
        </h1>
        <SectionInfoButton sectionId="diagnostics" />
        <p className="text-muted-foreground mt-1">
          Execute um diagnóstico completo do aplicativo, teste módulos individuais e gere relatórios técnicos.
        </p>
      </div>

      {/* Control Panel */}
      <Card className="shadow-foam border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Settings className="h-5 w-5 text-accent" />
            Controles de Diagnóstico
          </CardTitle>
          <CardDescription>Configure e execute os testes do sistema</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <Button
              onClick={() => handleStartDiagnostics()}
              disabled={isRunning}
              className="bg-gradient-primary hover:bg-primary-glow text-primary-foreground shadow-brew"
              size="lg"
            >
              {isRunning ? (
                <>
                  <RotateCcw className="h-4 w-4 animate-spin mr-2" />
                  Executando...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 mr-2" />
                  Executar diagnóstico completo
                </>
              )}
            </Button>

            {isRunning && (
              <Button
                onClick={handleStopDiagnostics}
                variant="destructive"
                size="lg"
              >
                <StopCircle className="h-4 w-4 mr-2" />
                Parar Diagnóstico
              </Button>
            )}

            {!isRunning && currentRun && (
              <Button onClick={() => handleStartDiagnostics()} variant="outline">
                <RefreshCw className="h-4 w-4 mr-2" />
                Executar Novamente
              </Button>
            )}

            <div className="flex items-center gap-2 ml-auto text-sm text-muted-foreground" role="status">
              <Shield className="h-4 w-4" />
              Testes isolados; chamadas externas e E2E não são executados
            </div>
          </div>

          <div className="border-t border-border pt-4 space-y-3">
            <p className="text-sm font-medium text-foreground">Executar diagnóstico por módulo</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {moduleOrder.map((module) => (
                <Button
                  key={module}
                  variant="outline"
                  disabled={isRunning}
                  onClick={() => handleStartDiagnostics(testsByModule[module])}
                  aria-label={`Executar diagnósticos de ${moduleLabels[module]}`}
                  className="justify-start"
                >
                  {moduleLabels[module]}
                </Button>
              ))}
            </div>
          </div>

          {/* Progress Bar */}
          {(isRunning || currentRun) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span>
                  {progress.currentTest ? (
                    <>
                      {STATUS_ICONS[progress.currentTest.status]}
                      <span className="ml-2">{progress.currentTest.name}</span>
                    </>
                  ) : (
                    "Aguardando..."
                  )}
                </span>
                <span className="text-muted-foreground">
                  {progress.completed} / {progress.total}
                </span>
              </div>
              <Progress value={(progress.total > 0 ? progress.completed / progress.total * 100 : 0)} className="h-3" />
            </div>
          )}

          {/* Summary Cards */}
          {(currentRun || results.length > 0) && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-2">
              <div className="p-3 rounded-lg bg-success/10 border border-success/20 text-center">
                <div className="text-2xl font-bold text-success">{summary.passed}</div>
                <div className="text-xs text-success/80">Aprovados</div>
              </div>
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-center">
                <div className="text-2xl font-bold text-destructive">{summary.failed}</div>
                <div className="text-xs text-destructive/80">Falhas</div>
              </div>
              <div className="p-3 rounded-lg bg-warning/10 border border-warning/20 text-center">
                <div className="text-2xl font-bold text-warning">{summary.blocked}</div>
                <div className="text-xs text-warning/80">Bloqueados</div>
              </div>
              <div className="p-3 rounded-lg bg-muted/50 border border-border text-center">
                <div className="text-2xl font-bold text-muted-foreground">{summary.skipped}</div>
                <div className="text-xs text-muted-foreground">Ignorados</div>
              </div>
              <div className="p-3 rounded-lg bg-primary/10 border border-primary/20 text-center">
                <div className="text-2xl font-bold text-primary">{summary.total}</div>
                <div className="text-xs text-primary/80">Total</div>
              </div>
            </div>
          )}

          {/* Export Buttons */}
          {currentRun && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
              <Button variant="outline" onClick={() => handleExportReport("json")}>
                <FileText className="h-4 w-4 mr-2" />
                Exportar JSON
              </Button>
              <Button variant="outline" onClick={() => handleExportReport("html")}>
                <FileText className="h-4 w-4 mr-2" />
                Exportar HTML
              </Button>
              <Button variant="outline" onClick={() => handleExportReport("txt")}>
                <FileText className="h-4 w-4 mr-2" />
                Exportar TXT
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Test Results */}
      {(currentRun || results.length > 0) && (
        <Card className="shadow-foam border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-foreground">
              <BarChart2 className="h-5 w-5 text-accent" />
              Resultados dos Testes
            </CardTitle>
            <CardDescription>
              {currentRun
                ? `Executado em ${new Date(currentRun.startedAt).toLocaleString("pt-BR")} • Duração: ${formatDuration(currentRun.duration || 0)}`
                : "Resultados da execução atual"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {/* Unit test modules */}
              {moduleOrder.map((module) => {
                const moduleTests = testsByModule[module];
                if (!moduleTests || moduleTests.length === 0) return null;

                const moduleResults = results.filter((r) => r.module === module);
                const modulePassed = moduleResults.filter((r) => r.status === "PASS").length;
                const moduleFailed = moduleResults.filter((r) => r.status === "FAIL").length;
                const moduleBlocked = moduleResults.filter((r) => r.status === "BLOCKED").length;
                const moduleSkipped = moduleResults.filter((r) => r.status === "SKIPPED").length;

                return (
                  <div key={module} className="border border-border rounded-lg overflow-hidden">
                    <div className="flex items-center gap-2 px-4 py-2 bg-muted/30">
                      <button
                      onClick={() => toggleModule(module)}
                        className="flex-1 py-1 flex items-center justify-between gap-4 hover:bg-muted/50 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        <ChevronDown
                          className={`h-5 w-5 text-muted-foreground transition-transform ${isModuleExpanded(module) ? "rotate-180" : ""}`}
                        />
                        <Shield className="h-5 w-5 text-accent" />
                        <span className="font-medium">{moduleLabels[module]}</span>
                        <Badge variant="secondary" className="text-xs">
                          {moduleResults.length}/{moduleTests.length}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        {modulePassed > 0 && (
                          <Badge className="bg-success/10 text-success border-success/20">
                            <CheckCircle className="h-3 w-3 mr-1" />{modulePassed}
                          </Badge>
                        )}
                        {moduleFailed > 0 && (
                          <Badge className="bg-destructive/10 text-destructive border-destructive/20">
                            <XCircle className="h-3 w-3 mr-1" />{moduleFailed}
                          </Badge>
                        )}
                        {moduleBlocked > 0 && (
                          <Badge className="bg-warning/10 text-warning border-warning/20">
                            <AlertTriangle className="h-3 w-3 mr-1" />{moduleBlocked}
                          </Badge>
                        )}
                        {moduleSkipped > 0 && (
                          <Badge className="bg-muted text-muted-foreground border-border">
                            <MinusCircle className="h-3 w-3 mr-1" />{moduleSkipped}
                          </Badge>
                        )}
                      </div>
                    </button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isRunning}
                      onClick={() => handleStartDiagnostics(moduleTests)}
                      aria-label={`Executar diagnósticos: ${moduleLabels[module]}`}
                    >
                      Executar módulo
                    </Button>
                  </div>

                    {isModuleExpanded(module) && (
                      <div className="divide-y divide-border">
                        {moduleTests.map((testDef) => {
                          const result = moduleResults.find((r) => r.id === testDef.id);
                          const status = result?.status || "PENDING";

                          return (
                            <div
                              key={testDef.id}
                              className={`px-4 py-3 flex items-start gap-3 ${STATUS_COLORS[status]} hover:bg-muted/30 transition-colors`}
                            >
                              <div className="flex-shrink-0 mt-0.5">{STATUS_ICONS[status]}</div>
                              <div className="flex-1 min-w-0">
                                <p className="font-medium">{testDef.name}</p>
                                <p className="text-sm text-muted-foreground mt-0.5">{testDef.description}</p>
                                {result && (
                                  <div className="mt-2 space-y-1 text-sm">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <Badge variant="outline" className="text-xs">{STATUS_LABELS[status]}</Badge>
                                      <span className="text-muted-foreground font-mono">{formatDuration(result.duration)}</span>
                                    </div>
                                    {result.details && (
                                      <p className="text-muted-foreground">{result.details}</p>
                                    )}
                                    {result.expectedResult && (
                                      <p className="text-success/80"><span className="font-medium">Esperado:</span> {result.expectedResult}</p>
                                    )}
                                    {result.actualResult && result.actualResult !== result.expectedResult && (
                                      <p className="text-destructive/80"><span className="font-medium">Obtido:</span> {result.actualResult}</p>
                                    )}
                                    {result.error && (
                                      <details className="mt-2">
                                        <summary className="text-xs text-destructive/80 cursor-pointer">Erro técnico</summary>
                                        <pre className="mt-1 text-xs bg-background p-2 rounded border border-border overflow-x-auto text-destructive/90">{result.error.message}{result.error.stack ? "\n\n" + result.error.stack : ""}</pre>
                                      </details>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* History */}
      <Card className="shadow-foam border-border/50">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <History className="h-5 w-5 text-accent" />
                Histórico de Diagnósticos
              </CardTitle>
              <CardDescription>{history.length} diagnóstico(s) anterior(es)</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowHistory(!showHistory)}>
                {showHistory ? <ChevronUp className="h-4 w-4 mr-2" /> : <ChevronDown className="h-4 w-4 mr-2" />}
                {showHistory ? "Ocultar" : "Mostrar"}
              </Button>
              {history.length > 0 && (
                <Button variant="destructive" size="sm" onClick={handleClearHistory}>
                  <Trash2 className="h-4 w-4 mr-2" />
                  Limpar histórico
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        {showHistory && (
          <CardContent>
            {history.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <History className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>Nenhum diagnóstico executado ainda</p>
              </div>
            ) : (
              <div className="space-y-2">
                {history.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between p-3 rounded-lg border border-border bg-background hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-primary/10 text-primary">
                        <BarChart2 className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-medium">Diagnóstico #{entry.runId.slice(0, 8)}</p>
                        <p className="text-sm text-muted-foreground">
                          {new Date(entry.startedAt).toLocaleString("pt-BR")} • {formatDuration(entry.duration)} • v{entry.version}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-xs">{entry.summary.passed} ✓</Badge>
                      <Badge variant="destructive" className="text-xs">{entry.summary.failed} ✗</Badge>
                      <Badge variant="outline" className="text-xs border-warning/30 text-warning">{entry.summary.blocked} ⚠</Badge>
                      <Badge variant="outline" className="text-xs">{entry.summary.skipped} ○</Badge>
                      <Button variant="ghost" size="icon" onClick={() => handleDeleteHistoryEntry(entry.id)} className="text-destructive hover:text-destructive">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        )}
      </Card>

      {/* Report Options */}
      {currentRun && (
        <Card className="shadow-foam border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-foreground">
              <FileText className="h-5 w-5 text-accent" />
              Opções de Relatório
            </CardTitle>
            <CardDescription>Configure o que incluir nos relatórios exportados</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={reportOptions.includeLogs}
                  onChange={(e) => setReportOptions({ ...reportOptions, includeLogs: e.target.checked })}
                  className="rounded border-border"
                />
                Incluir Logs
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={reportOptions.includePassed}
                  onChange={(e) => setReportOptions({ ...reportOptions, includePassed: e.target.checked })}
                  className="rounded border-border"
                />
                Incluir Aprovados
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={reportOptions.includeBlocked}
                  onChange={(e) => setReportOptions({ ...reportOptions, includeBlocked: e.target.checked })}
                  className="rounded border-border"
                />
                Incluir Bloqueados
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={reportOptions.includeSkipped}
                  onChange={(e) => setReportOptions({ ...reportOptions, includeSkipped: e.target.checked })}
                  className="rounded border-border"
                />
                Incluir Ignorados
              </label>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
