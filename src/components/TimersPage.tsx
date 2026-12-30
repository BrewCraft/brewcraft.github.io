import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Plus,
  Pencil,
  Trash2,
  Play,
  Pause,
  RotateCcw,
  X,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Timer as TimerIcon,
  Package,
  BookOpen,
  Wifi,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Loader2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { fmt, uid, useBatches, useRecipes } from "@/lib/store";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { useSettings } from "@/lib/settings";
import {
  readTimers,
  upsertTimer,
  removeTimer,
  readDevices,
} from "@/lib/device-persistence";
import { sendTimerNotification } from "@/lib/notifications";
import {
  createTimer,
  renameTimer,
  startTimer,
  pauseTimer,
  resumeTimer,
  cancelTimer,
  completeTimer,
  remainingMs,
  type SyncedTimer,
} from "@/lib/timer-sync";
import { apiClient } from "@/lib/api-client";

const STATUS_LABELS: Record<SyncedTimer["status"], string> = {
  idle: "Ocioso",
  running: "Rodando",
  paused: "Pausado",
  completed: "Concluído",
  cancelled: "Cancelado",
};

const STATUS_VARIANTS: Record<SyncedTimer["status"], "default" | "secondary" | "destructive" | "outline"> = {
  idle: "secondary",
  running: "default",
  paused: "outline",
  completed: "default",
  cancelled: "destructive",
};

const STATUS_ICONS: Record<SyncedTimer["status"], React.ReactNode> = {
  idle: <Clock className="h-3 w-3" />,
  running: <Play className="h-3 w-3" />,
  paused: <Pause className="h-3 w-3" />,
  completed: <CheckCircle2 className="h-3 w-3" />,
  cancelled: <XCircle className="h-3 w-3" />,
};

function formatDuration(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 || h > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(" ");
}

function formatDate(value: string | null | undefined, locale: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(locale);
}

function parseDuration(hours: string, minutes: string, seconds: string): number {
  const h = Number(hours || 0);
  const m = Number(minutes || 0);
  const s = Number(seconds || 0);
  return ((h * 60 + m) * 60 + s) * 1000;
}

function useTimerSync(): () => void {
  const [, forceUpdate] = useState(0);

  const triggerRefresh = useCallback(() => {
    forceUpdate((n) => n + 1);
  }, []);

  useEffect(() => {
    const handler = () => triggerRefresh();
    window.addEventListener("brewfather-store", handler);
    window.addEventListener("storage", handler);
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("brewcraft-timers") : null;
    if (bc) bc.onmessage = () => triggerRefresh();
    return () => {
      window.removeEventListener("brewfather-store", handler);
      window.removeEventListener("storage", handler);
      bc?.close();
    };
  }, [triggerRefresh]);

  return triggerRefresh;
}

export default function TimersPage() {
  const [settings] = useSettings();
  const locale = settings.language || "pt-BR";
  const [batches] = useBatches();
  const [recipes] = useRecipes();
  const devices = readDevices();

  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SyncedTimer | null>(null);
  const [editingTimer, setEditingTimer] = useState<SyncedTimer | null>(null);

  const [formName, setFormName] = useState("");
  const [formHours, setFormHours] = useState("0");
  const [formMinutes, setFormMinutes] = useState("0");
  const [formSeconds, setFormSeconds] = useState("0");
  const [formAssociationType, setFormAssociationType] = useState<"batch" | "recipe" | "device" | "none">("none");
  const [formBatchId, setFormBatchId] = useState("");
  const [formRecipeId, setFormRecipeId] = useState("");
  const [formDeviceId, setFormDeviceId] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsLoading(false);
    }, 60);
    return () => window.clearTimeout(timer);
  }, []);

  const triggerRefresh = useTimerSync();

  const timers = useMemo(() => {
    triggerRefresh();
    return readTimers().sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [triggerRefresh]);

  const runningTimers = useMemo(() => timers.filter((t) => t.status === "running"), [timers]);
  const activeTimersCount = runningTimers.length;

  const openCreate = () => {
    setEditingTimer(null);
    setFormError(null);
    setFormName("");
    setFormHours("0");
    setFormMinutes("0");
    setFormSeconds("0");
    setFormAssociationType("none");
    setFormBatchId("");
    setFormRecipeId("");
    setFormDeviceId("");
    setDialogOpen(true);
  };

  const openEdit = (timer: SyncedTimer) => {
    setEditingTimer(timer);
    setFormError(null);
    setFormName(timer.name);
    const totalSec = Math.floor(timer.durationMs / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    setFormHours(String(h));
    setFormMinutes(String(m));
    setFormSeconds(String(s));
    if (timer.batchId) {
      setFormAssociationType("batch");
      setFormBatchId(timer.batchId);
    } else if (timer.recipeId) {
      setFormAssociationType("recipe");
      setFormRecipeId(timer.recipeId);
    } else if (timer.deviceId) {
      setFormAssociationType("device");
      setFormDeviceId(timer.deviceId);
    } else {
      setFormAssociationType("none");
      setFormBatchId("");
      setFormRecipeId("");
      setFormDeviceId("");
    }
    setEditDialogOpen(true);
  };

  const handleSaveTimer = async () => {
    const durationMs = parseDuration(formHours, formMinutes, formSeconds);
    if (durationMs <= 0) {
      setFormError("A duração deve ser maior que zero.");
      return;
    }
    if (!formName.trim()) {
      setFormError("Informe um nome para o temporizador.");
      return;
    }

    const nowIso = new Date().toISOString();
    const batchId = formAssociationType === "batch" ? formBatchId || undefined : undefined;
    const recipeId = formAssociationType === "recipe" ? formRecipeId || undefined : undefined;
    const deviceId = formAssociationType === "device" ? formDeviceId || undefined : undefined;

    let timer: SyncedTimer;
    if (editingTimer) {
      timer = renameTimer(editingTimer, formName.trim(), new Date());
      timer = { ...timer, durationMs, batchId, recipeId, deviceId, updatedAt: nowIso };
    } else {
      timer = createTimer({
        name: formName.trim(),
        durationMs,
        batchId,
        recipeId,
        deviceId,
      });
    }

    try {
      upsertTimer(timer);
      if (typeof BroadcastChannel !== "undefined") {
        new BroadcastChannel("brewcraft-timers").postMessage(timer);
      }
      toast.success(editingTimer ? "Temporizador atualizado" : "Temporizador criado");
      setDialogOpen(false);
      setEditDialogOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Erro ao salvar temporizador.");
    }
  };

  const handleTimerAction = async (timer: SyncedTimer, action: "start" | "pause" | "resume" | "cancel" | "complete" | "reset") => {
    const now = new Date();
    let next: SyncedTimer;

    switch (action) {
      case "start":
        next = startTimer(timer, now);
        break;
      case "pause":
        next = pauseTimer(timer, now);
        break;
      case "resume":
        next = resumeTimer(timer, now);
        break;
      case "cancel":
        next = cancelTimer(timer, now);
        break;
      case "complete":
        next = completeTimer(timer, now);
        break;
      case "reset":
        next = createTimer({ id: timer.id, name: timer.name, durationMs: timer.durationMs, batchId: timer.batchId, recipeId: timer.recipeId, deviceId: timer.deviceId });
        break;
      default:
        return;
    }

    try {
      upsertTimer(next);
      if (typeof BroadcastChannel !== "undefined") {
        new BroadcastChannel("brewcraft-timers").postMessage(next);
      }
      if (["start", "pause", "complete"].includes(action)) {
        const statusMap = { start: "started" as const, pause: "paused" as const, complete: "completed" as const };
        sendTimerNotification(next.name, undefined, next.id, statusMap[action]);
      }

      if (["start", "pause", "complete"].includes(action)) {
        try {
          if (action === "start") await apiClient.startTimer(next.id);
          else if (action === "pause") await apiClient.pauseTimer(next.id);
          else if (action === "complete") await apiClient.completeTimer(next.id);
        } catch {
          // API may not be configured; ignore
        }
      }

      toast.success(
        action === "start" ? "Temporizador iniciado" :
        action === "pause" ? "Temporizador pausado" :
        action === "resume" ? "Temporizador retomado" :
        action === "cancel" ? "Temporizador cancelado" :
        action === "complete" ? "Temporizador concluído" :
        "Temporizador reiniciado"
      );
      if (editingTimer?.id === timer.id) setEditingTimer(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao executar ação.");
    }
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    try {
      removeTimer(deleteTarget.id);
      if (typeof BroadcastChannel !== "undefined") {
        new BroadcastChannel("brewcraft-timers").postMessage({ ...deleteTarget, deletedAt: new Date().toISOString() });
      }
      toast.success(`Temporizador "${deleteTarget.name}" excluído`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir temporizador.");
    }
  };

  const getAssociationLabel = (timer: SyncedTimer): React.ReactNode => {
    if (timer.batchId) {
      const batch = batches.find((b) => b.id === timer.batchId);
      return batch ? (
        <span className="flex items-center gap-1">
          <Package className="h-3 w-3 text-primary" />
          <span className="text-xs font-medium">Lote #{batch.number}</span>
          <span className="text-xs text-muted-foreground">{batch.name}</span>
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">Lote não encontrado</span>
      );
    }
    if (timer.recipeId) {
      const recipe = recipes.find((r) => r.id === timer.recipeId);
      return recipe ? (
        <span className="flex items-center gap-1">
          <BookOpen className="h-3 w-3 text-primary" />
          <span className="text-xs font-medium">{recipe.name}</span>
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">Receita não encontrada</span>
      );
    }
    if (timer.deviceId) {
      const device = devices.find((d) => d.id === timer.deviceId);
      return device ? (
        <span className="flex items-center gap-1">
          <Wifi className="h-3 w-3 text-primary" />
          <span className="text-xs font-medium">{device.label}</span>
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">Dispositivo não encontrado</span>
      );
    }
    return <span className="text-xs text-muted-foreground">Nenhuma associação</span>;
  };

  const getStatusBadge = (timer: SyncedTimer) => {
    const status = timer.status;
    const variant = STATUS_VARIANTS[status];
    return (
      <Badge variant={variant} className="gap-1">
        {STATUS_ICONS[status]} {STATUS_LABELS[status]}
      </Badge>
    );
  };

  return (
    <div className="space-y-6 pb-12 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Temporizadores</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground">
            Gerenciamento Global de Temporizadores
            {activeTimersCount > 0 && (
              <Badge variant="default" className="ml-2 text-emerald-600 bg-emerald-500/10 border-emerald-500/30">
                <TimerIcon className="h-3 w-3 mr-1 animate-pulse" />
                {activeTimersCount} rodando
              </Badge>
            )}
          </h1>
        </div>
        <SectionInfoButton sectionId="timers" />
        <Button onClick={openCreate} className="bg-gradient-primary text-primary-foreground shadow-brew">
          <Plus className="h-4 w-4 mr-2" />Novo temporizador
        </Button>
      </div>

      {pageError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Erro nos Temporizadores</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{pageError}</span>
            <Button size="sm" variant="outline" onClick={() => setPageError(null)}>
              Fechar
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="list" className="space-y-4">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="list">Lista ({timers.length})</TabsTrigger>
          <TabsTrigger value="running">
            Rodando {runningTimers.length > 0 ? `(${runningTimers.length})` : ""}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="list" className="space-y-4">
          {isLoading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {[1, 2].map((i) => (
                <Card key={i} className="shadow-card">
                  <CardHeader><div className="h-6 w-48 animate-pulse bg-muted" /></CardHeader>
                  <CardContent className="space-y-3">
                    <div className="h-20 w-full animate-pulse bg-muted" />
                    <div className="h-9 w-full animate-pulse bg-muted" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : timers.length === 0 ? (
            <Card className="shadow-card">
              <CardContent className="py-12 text-center space-y-3">
                <TimerIcon className="h-10 w-10 mx-auto text-muted-foreground/60" />
                <div className="space-y-1">
                  <p className="font-medium text-foreground">Nenhum temporizador cadastrado</p>
                  <p className="text-sm text-muted-foreground max-w-lg mx-auto">
                    Crie temporizadores para acompanhar tempos de mostura, fervura, dry hop ou qualquer etapa do processo.
                  </p>
                </div>
                <Button variant="outline" onClick={openCreate}>
                  <Plus className="h-4 w-4 mr-2" />Criar primeiro temporizador
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card className="shadow-card">
              <CardContent className="p-0">
                <ScrollArea className="max-h-[600px]">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-40">Nome</TableHead>
                        <TableHead className="w-24">Duração</TableHead>
                        <TableHead className="w-28">Estado</TableHead>
                        <TableHead className="w-52">Associação</TableHead>
                        <TableHead className="w-36">Criado em</TableHead>
                        <TableHead className="w-36">Atualizado em</TableHead>
                        <TableHead className="w-40">Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {timers.map((timer) => {
                        const rem = remainingMs(timer);
                        const isRunning = timer.status === "running";
                        return (
                          <TableRow key={timer.id} className="cursor-pointer hover:bg-muted/50">
                            <TableCell className="font-medium truncate max-w-xs">{timer.name}</TableCell>
                            <TableCell className="font-mono text-sm">
                              {isRunning && rem > 0 ? (
                                <span className="text-primary font-bold" id={`timer-${timer.id}-countdown`}>
                                  {formatDuration(rem)}
                                </span>
                              ) : (
                                formatDuration(timer.durationMs)
                              )}
                            </TableCell>
                            <TableCell>{getStatusBadge(timer)}</TableCell>
                            <TableCell>{getAssociationLabel(timer)}</TableCell>
                            <TableCell className="text-xs text-muted-foreground font-mono">{formatDate(timer.updatedAt, locale)}</TableCell>
                            <TableCell className="text-xs text-muted-foreground font-mono">{formatDate(timer.updatedAt, locale)}</TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => openEdit(timer)}
                                  aria-label="Editar"
                                  disabled={timer.status === "completed" || timer.status === "cancelled"}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="text-destructive hover:text-destructive"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDeleteTarget(timer);
                                  }}
                                  aria-label="Excluir"
                                  disabled={timer.status === "running"}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </ScrollArea>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="running" className="space-y-4">
          {runningTimers.length === 0 ? (
            <Card className="shadow-card">
              <CardContent className="py-12 text-center space-y-3">
                <TimerIcon className="h-10 w-10 mx-auto text-muted-foreground/60" />
                <div className="space-y-1">
                  <p className="font-medium text-foreground">Nenhum temporizador rodando</p>
                  <p className="text-sm text-muted-foreground">Inicie um temporizador na aba Lista para vê-lo aqui.</p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {runningTimers.map((timer) => (
                <Card key={timer.id} className="shadow-card border-primary/30">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-lg truncate pr-2">{timer.name}</CardTitle>
                      <Badge variant="default" className="gap-1">
                        <Play className="h-3 w-3 animate-pulse" />Rodando
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">{getAssociationLabel(timer)}</div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="text-center py-4">
                      <div className="text-4xl sm:text-5xl font-mono font-bold text-primary" id={`running-${timer.id}`}>
                        {formatDuration(remainingMs(timer))}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">Tempo total: {formatDuration(timer.durationMs)}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => handleTimerAction(timer, "pause")}>
                        <Pause className="h-4 w-4 mr-1" />Pausar
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleTimerAction(timer, "cancel")}>
                        <X className="h-4 w-4 mr-1" />Cancelar
                      </Button>
                      <Button size="sm" onClick={() => handleTimerAction(timer, "complete")}>
                        <CheckCircle2 className="h-4 w-4 mr-1" />Concluir
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Create Timer Modal */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TimerIcon className="h-5 w-5 text-primary" />
              Novo temporizador
            </DialogTitle>
            <DialogDescription>
              Configure o nome, duração e associação opcional do temporizador.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {formError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label>Nome</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Ex: Mostura, Fervura, Dry Hop"
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label>Duração</Label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[80px]">
                  <Label className="text-xs text-muted-foreground">Horas</Label>
                  <Input
                    type="number"
                    min={0}
                    max={99}
                    value={formHours}
                    onChange={(e) => setFormHours(e.target.value)}
                    className="text-center"
                  />
                </div>
                <div className="flex-1 min-w-[80px]">
                  <Label className="text-xs text-muted-foreground">Minutos</Label>
                  <Input
                    type="number"
                    min={0}
                    max={59}
                    value={formMinutes}
                    onChange={(e) => setFormMinutes(e.target.value)}
                    className="text-center"
                  />
                </div>
                <div className="flex-1 min-w-[80px]">
                  <Label className="text-xs text-muted-foreground">Segundos</Label>
                  <Input
                    type="number"
                    min={0}
                    max={59}
                    value={formSeconds}
                    onChange={(e) => setFormSeconds(e.target.value)}
                    className="text-center"
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Total: {formatDuration(parseDuration(formHours, formMinutes, formSeconds))}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>Tipo de associação</Label>
              <Select value={formAssociationType} onValueChange={(v) => setFormAssociationType(v as "batch" | "recipe" | "device" | "none")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nenhuma</SelectItem>
                  <SelectItem value="batch">Lote</SelectItem>
                  <SelectItem value="recipe">Receita</SelectItem>
                  <SelectItem value="device">Dispositivo</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {formAssociationType === "batch" && batches.length > 0 && (
              <div className="space-y-1.5">
                <Label>Lote</Label>
                <Select value={formBatchId} onValueChange={setFormBatchId}>
                  <SelectTrigger><SelectValue placeholder="Selecione um lote" /></SelectTrigger>
                  <SelectContent>
                    {batches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>#{b.number} · {b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {formAssociationType === "recipe" && recipes.length > 0 && (
              <div className="space-y-1.5">
                <Label>Receita</Label>
                <Select value={formRecipeId} onValueChange={setFormRecipeId}>
                  <SelectTrigger><SelectValue placeholder="Selecione uma receita" /></SelectTrigger>
                  <SelectContent>
                    {recipes.map((r) => (
                      <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {formAssociationType === "device" && devices.length > 0 && (
              <div className="space-y-1.5">
                <Label>Dispositivo</Label>
                <Select value={formDeviceId} onValueChange={setFormDeviceId}>
                  <SelectTrigger><SelectValue placeholder="Selecione um dispositivo" /></SelectTrigger>
                  <SelectContent>
                    {devices.map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.label} ({d.kind})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {(formAssociationType === "batch" && batches.length === 0) ||
            (formAssociationType === "recipe" && recipes.length === 0) ||
            (formAssociationType === "device" && devices.length === 0) ? (
              <p className="text-xs text-muted-foreground">Nenhum item disponível para este tipo de associação.</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button>
            <Button onClick={handleSaveTimer}>Criar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Timer Modal */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TimerIcon className="h-5 w-5 text-primary" />
              {editingTimer ? "Editar temporizador" : "Detalhes do temporizador"}
            </DialogTitle>
            <DialogDescription>
              Altere o nome, duração, associação ou controle o temporizador.
            </DialogDescription>
          </DialogHeader>
          {editingTimer && (
            <div className="space-y-4 py-2">
              {formError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5">
                <Label>Nome</Label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ex: Mostura, Fervura, Dry Hop"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Duração</Label>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[80px]">
                    <Label className="text-xs text-muted-foreground">Horas</Label>
                    <Input
                      type="number"
                      min={0}
                      max={99}
                      value={formHours}
                      onChange={(e) => setFormHours(e.target.value)}
                      className="text-center"
                      disabled={editingTimer.status === "running" || editingTimer.status === "completed" || editingTimer.status === "cancelled"}
                    />
                  </div>
                  <div className="flex-1 min-w-[80px]">
                    <Label className="text-xs text-muted-foreground">Minutos</Label>
                    <Input
                      type="number"
                      min={0}
                      max={59}
                      value={formMinutes}
                      onChange={(e) => setFormMinutes(e.target.value)}
                      className="text-center"
                      disabled={editingTimer.status === "running" || editingTimer.status === "completed" || editingTimer.status === "cancelled"}
                    />
                  </div>
                  <div className="flex-1 min-w-[80px]">
                    <Label className="text-xs text-muted-foreground">Segundos</Label>
                    <Input
                      type="number"
                      min={0}
                      max={59}
                      value={formSeconds}
                      onChange={(e) => setFormSeconds(e.target.value)}
                      className="text-center"
                      disabled={editingTimer.status === "running" || editingTimer.status === "completed" || editingTimer.status === "cancelled"}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Total: {formatDuration(parseDuration(formHours, formMinutes, formSeconds))}
                </p>
                {(editingTimer.status === "running" || editingTimer.status === "completed" || editingTimer.status === "cancelled") && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    A duração não pode ser alterada enquanto o temporizador está rodando, concluído ou cancelado.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Tipo de associação</Label>
                <Select value={formAssociationType} onValueChange={(v) => setFormAssociationType(v as "batch" | "recipe" | "device" | "none")} disabled={editingTimer.status === "running"}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhuma</SelectItem>
                    <SelectItem value="batch">Lote</SelectItem>
                    <SelectItem value="recipe">Receita</SelectItem>
                    <SelectItem value="device">Dispositivo</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {formAssociationType === "batch" && batches.length > 0 && (
                <div className="space-y-1.5">
                  <Label>Lote</Label>
                  <Select value={formBatchId} onValueChange={setFormBatchId} disabled={editingTimer.status === "running"}>
                    <SelectTrigger><SelectValue placeholder="Selecione um lote" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">Nenhum</SelectItem>
                      {batches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>#{b.number} · {b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {formAssociationType === "recipe" && recipes.length > 0 && (
                <div className="space-y-1.5">
                  <Label>Receita</Label>
                  <Select value={formRecipeId} onValueChange={setFormRecipeId} disabled={editingTimer.status === "running"}>
                    <SelectTrigger><SelectValue placeholder="Selecione uma receita" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">Nenhuma</SelectItem>
                      {recipes.map((r) => (
                        <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {formAssociationType === "device" && devices.length > 0 && (
                <div className="space-y-1.5">
                  <Label>Dispositivo</Label>
                  <Select value={formDeviceId} onValueChange={setFormDeviceId} disabled={editingTimer.status === "running"}>
                    <SelectTrigger><SelectValue placeholder="Selecione um dispositivo" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">Nenhum</SelectItem>
                      {devices.map((d) => (
                        <SelectItem key={d.id} value={d.id}>{d.label} ({d.kind})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <Separator />

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">Estado atual</p>
                    <p className="text-xs text-muted-foreground">{STATUS_LABELS[editingTimer.status]}</p>
                  </div>
                  {getStatusBadge(editingTimer)}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {editingTimer.status === "idle" && (
                    <>
                      <Button size="sm" className="col-span-2 sm:col-span-1 bg-gradient-primary text-primary-foreground shadow-brew" onClick={() => handleTimerAction(editingTimer, "start")}>
                        <Play className="h-4 w-4 mr-1" />Iniciar
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleTimerAction(editingTimer, "reset")}>
                        <RotateCcw className="h-4 w-4 mr-1" />Reiniciar
                      </Button>
                    </>
                  )}
                  {editingTimer.status === "running" && (
                    <>
                      <Button size="sm" variant="outline" className="col-span-2 sm:col-span-1" onClick={() => handleTimerAction(editingTimer, "pause")}>
                        <Pause className="h-4 w-4 mr-1" />Pausar
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleTimerAction(editingTimer, "cancel")}>
                        <X className="h-4 w-4 mr-1" />Cancelar
                      </Button>
                      <Button size="sm" onClick={() => handleTimerAction(editingTimer, "complete")}>
                        <CheckCircle2 className="h-4 w-4 mr-1" />Concluir
                      </Button>
                    </>
                  )}
                  {editingTimer.status === "paused" && (
                    <>
                      <Button size="sm" className="col-span-2 sm:col-span-1 bg-gradient-primary text-primary-foreground shadow-brew" onClick={() => handleTimerAction(editingTimer, "resume")}>
                        <Play className="h-4 w-4 mr-1" />Retomar
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleTimerAction(editingTimer, "reset")}>
                        <RotateCcw className="h-4 w-4 mr-1" />Reiniciar
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleTimerAction(editingTimer, "cancel")}>
                        <X className="h-4 w-4 mr-1" />Cancelar
                      </Button>
                    </>
                  )}
                  {editingTimer.status === "completed" && (
                    <Button size="sm" variant="outline" onClick={() => handleTimerAction(editingTimer, "reset")}>
                      <RotateCcw className="h-4 w-4 mr-1" />Reiniciar
                    </Button>
                  )}
                  {editingTimer.status === "cancelled" && (
                    <Button size="sm" variant="outline" onClick={() => handleTimerAction(editingTimer, "reset")}>
                      <RotateCcw className="h-4 w-4 mr-1" />Reiniciar
                    </Button>
                  )}
                </div>

                <div className="pt-2 border-t">
                  <Button
                    size="sm"
                    variant="destructive"
                    className="w-full"
                    onClick={() => {
                      setDeleteTarget(editingTimer!);
                      setEditDialogOpen(false);
                    }}
                    disabled={editingTimer.status === "running"}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />Excluir temporizador
                  </Button>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>Fechar</Button>
            {editingTimer && (editingTimer.status === "idle" || editingTimer.status === "paused") && (
              <Button onClick={handleSaveTimer}>Salvar alterações</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Excluir temporizador
            </DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir o temporizador "{deleteTarget?.name}"? Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmDelete}>Excluir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
