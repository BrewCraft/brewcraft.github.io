import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock3,
  FileDown,
  Pause,
  Pencil,
  Play,
  Radio,
  RotateCcw,
  Trash2,
  PackageMinus,
  TrendingDown,
  X,
} from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import {
  batchAbv,
  batchAttenuation,
  batchStatuses,
  boilSchedule,
  checkFermentationStability,
  deductInventory,
  recipeStats,
  updateBatchMeasurement,
  type Batch,
  type Measurement,
} from "@/lib/recipe-calc";
import { exportBatchPdf } from "@/lib/pdf-export";
import { readSettings, useSettings } from "@/lib/settings";
import { fmt, uid, useBatches, useInventory } from "@/lib/store";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { setDirty, clearDirty, subscribe, onDirtyResolved } from "@/lib/dirty-state";
import {
  checkAlerts,
  computeFermentationSummary,
  dedupeAlerts,
  formatAlertConditionLabel,
  isRuleEnabled,
  validateReading,
  type AlertConfig,
  type AlertEvent,
  type AlertRuleKey,
  type DeviceReading,
  type FermentationDevice,
} from "@/lib/fermentation-monitor";
import {
  dismissAlertEvent,
  dismissAllAlerts,
  readAlertConfigs,
  readAlertHistory,
  readDevices,
  readTimers,
  saveAlertConfigs,
  saveAlertHistory,
  upsertTimer,
} from "@/lib/device-persistence";
import {
  getNotificationPermission,
  NOTIFICATION_LIMITATION_NOTE,
  requestNotificationPermission,
  sendFermentationAlert,
  sendTestLocalNotification,
} from "@/lib/notifications";
import { sendTimerNotification } from "@/lib/notifications";
import { remainingMs, startTimer, pauseTimer, resumeTimer, completeTimer, type SyncedTimer } from "@/lib/timer-sync";

const mmss = (s: number) => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, "0")}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;

function toLocalDateTimeInput(input?: string | Date): string {
  const d = input ? new Date(input) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}T${p(now.getHours())}:${p(now.getMinutes())}`;
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatOriginLabel(m: Pick<Measurement, "source" | "deviceKind">): string {
  if (m.source !== "automatic") return "Manual";
  if (m.deviceKind === "tilt") return "Automática · Tilt";
  if (m.deviceKind === "ispindel") return "Automática · iSpindel";
  if (m.deviceKind === "rapt") return "Automática · RAPT Pill";
  return "Automática · Dispositivo";
}

function useTimer(timerId: string, totalSec: number) {
  const [timer, setTimer] = useState<SyncedTimer>(() => {
    const existing = readTimers().find(t => t.id === timerId);
    if (existing) return existing;
    const now = new Date().toISOString();
    return { id: timerId, name: timerId, durationMs: totalSec * 1000, startedAt: null, pausedAt: null, accumulatedMs: 0, status: "idle", completedAt: null, updatedAt: now };
  });
  const [left, setLeft] = useState(() => Math.ceil(remainingMs(timer) / 1000));

  useEffect(() => {
    setTimer(prev => {
      if (prev.durationMs === totalSec * 1000) return prev;
      const next = { ...prev, durationMs: totalSec * 1000, updatedAt: new Date().toISOString() };
      upsertTimer(next);
      return next;
    });
  }, [totalSec]);

  useEffect(() => {
    const t = setInterval(() => {
      setLeft(Math.ceil(remainingMs(timer) / 1000));
      if (timer.status === "running" && remainingMs(timer) <= 0) {
        const completed = completeTimer(timer);
        setTimer(completed);
        upsertTimer(completed);
sendTimerNotification(timer.name, undefined, timer.id);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [timer]);

  useEffect(() => {
    const handler = () => {
      const updated = readTimers().find(t => t.id === timerId);
      if (updated) setTimer(updated);
    };
    window.addEventListener("storage", handler);
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("brewcraft-timers") : null;
    if (bc) bc.onmessage = (e) => { if (e.data?.id === timerId) setTimer(e.data); };
    return () => { window.removeEventListener("storage", handler); bc?.close(); };
  }, [timerId]);

  const toggle = () => {
    const now = new Date();
    let next: SyncedTimer;
    if (timer.status === "running") next = pauseTimer(timer, now);
    else if (timer.status === "paused") next = resumeTimer(timer, now);
    else next = startTimer(timer, now);
    setTimer(next);
    upsertTimer(next);
    if (typeof BroadcastChannel !== "undefined") new BroadcastChannel("brewcraft-timers").postMessage(next);
  };
  const reset = () => {
    const now = new Date().toISOString();
    const next: SyncedTimer = { id: timerId, name: timerId, durationMs: totalSec * 1000, startedAt: null, pausedAt: null, accumulatedMs: 0, status: "idle", completedAt: null, updatedAt: now };
    setTimer(next);
    upsertTimer(next);
    if (typeof BroadcastChannel !== "undefined") new BroadcastChannel("brewcraft-timers").postMessage(next);
  };

  return { left, running: timer.status === "running", toggle, reset, timer };
}

function TimerControls({ t }: { t: ReturnType<typeof useTimer> }) {
  return (
    <div className="flex gap-2">
      <Button size="sm" onClick={t.toggle}>{t.running ? <Pause className="h-4 w-4 mr-1" /> : <Play className="h-4 w-4 mr-1" />}{t.running ? "Pausar" : "Iniciar"}</Button>
      <Button size="sm" variant="outline" onClick={t.reset} aria-label="Reiniciar"><RotateCcw className="h-4 w-4" /></Button>
    </div>
  );
}

function BrewDay({ b }: { b: Batch }) {
  const r = b.recipe;
  const [step, setStep] = useState(0);
  const mash = r.mashSteps[step];
  const mashT = useTimer(`${b.id}-mash-${step}`, (mash?.minutes ?? 0) * 60);
  const boilT = useTimer(`${b.id}-boil`, r.equipment.boilMinutes * 60);
  const events = boilSchedule(r);
  const announced = useRef(new Set<number>());
  const boilMinLeft = boilT.left / 60;
  useEffect(() => {
    events.forEach((e, i) => {
      if (boilT.left !== r.equipment.boilMinutes * 60 && boilMinLeft <= e.minutes && !announced.current.has(i)) {
        announced.current.add(i); toast(`Adicionar: ${e.label}`, { description: `${e.minutes} min restantes` });
      }
    });
    if (boilT.left === r.equipment.boilMinutes * 60) announced.current.clear();
  }, [boilT.left]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mashT.left === 0 && mash) toast.success(`Passo "${mash.name}" concluído`); }, [mashT.left]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card className="shadow-card">
      <CardHeader><CardTitle>Dia de brassagem</CardTitle></CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <div className="space-y-3">
          <h3 className="font-semibold">Mostura</h3>
          <div className="flex flex-wrap gap-2">{r.mashSteps.map((s, i) => <Button key={i} size="sm" variant={i === step ? "default" : "outline"} onClick={() => setStep(i)}>{s.name} · {s.tempC}°C</Button>)}</div>
          {mash ? <><div className="text-5xl font-mono font-bold text-primary">{mmss(mashT.left)}</div><p className="text-sm text-muted-foreground">{mash.name}: manter {mash.tempC}°C por {mash.minutes} min</p><TimerControls t={mashT} /></> : <p className="text-sm text-muted-foreground">Sem passos de mostura.</p>}
        </div>
        <div className="space-y-3">
          <h3 className="font-semibold">Fervura</h3>
          <div className="text-5xl font-mono font-bold text-primary">{mmss(boilT.left)}</div>
          <TimerControls t={boilT} />
          <ul className="space-y-1 text-sm">
            {events.map((e, i) => {
              const done = boilT.left !== r.equipment.boilMinutes * 60 && boilMinLeft <= e.minutes;
              return <li key={i} className={`flex justify-between rounded px-2 py-1 ${done ? "bg-muted line-through text-muted-foreground" : ""}`}><span>{e.label}</span><span className="font-mono">{e.minutes} min</span></li>;
            })}
            {events.length === 0 && <li className="text-muted-foreground">Sem adições na fervura.</li>}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}

export default function BatchDetailPage() {
  const [settings] = useSettings();
  const locale = settings.language || "pt-BR";
  const { id } = useParams();
  const navigate = useNavigate();
  const [batches, saveBatches] = useBatches();
  const [inventory, saveInventory] = useInventory();
  const b = batches.find(x => x.id === id);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [m, setM] = useState({ date: toLocalDateTimeInput(), sg: "", tempC: "", note: "" });
  const [chartMode, setChartMode] = useState<"combined" | "gravity" | "temperature">("combined");
  const [originFilter, setOriginFilter] = useState<"all" | "automatic" | "manual">("all");

  const batchIdSafe = id ?? "";
  const [alertCfg, setAlertCfg] = useState<AlertConfig>(
    () => readAlertConfigs().find(c => c.batchId === batchIdSafe) ?? { batchId: batchIdSafe, minIntervalMinutes: 30, enabled: true },
  );
  const [alertHistory, setAlertHistory] = useState<AlertEvent[]>(() => readAlertHistory().filter(e => e.batchId === batchIdSafe));
  const [linkedDevices, setLinkedDevices] = useState<FermentationDevice[]>(() => readDevices().filter(d => d.batchId === batchIdSafe));
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermission());

  useEffect(() => {
    setAlertCfg(readAlertConfigs().find(c => c.batchId === batchIdSafe) ?? { batchId: batchIdSafe, minIntervalMinutes: 30, enabled: true });
    const sync = () => {
      setAlertHistory(readAlertHistory().filter(e => e.batchId === batchIdSafe));
      setLinkedDevices(readDevices().filter(d => d.batchId === batchIdSafe));
    };
    sync();
    window.addEventListener("brewfather-store", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("brewfather-store", sync);
      window.removeEventListener("storage", sync);
    };
  }, [batchIdSafe]);

  const saveAlertCfg = (cfg: AlertConfig) => {
    const all = readAlertConfigs().filter(c => c.batchId !== batchIdSafe);
    saveAlertConfigs([...all, cfg]);
    setAlertCfg(cfg);
  };

  const toggleAlertRule = (rule: AlertRuleKey, enabled: boolean) => {
    saveAlertCfg({
      ...alertCfg,
      rules: {
        ...(alertCfg.rules ?? {}),
        [rule]: enabled,
      },
    });
  };

  const sorted = useMemo(
    () => (b ? [...b.measurements].sort((a, c) => new Date(a.date).getTime() - new Date(c.date).getTime()) : []),
    [b],
  );

  const visibleMeasurements = useMemo(
    () =>
      sorted.filter(x => {
        if (originFilter === "automatic") return x.source === "automatic";
        if (originFilter === "manual") return x.source !== "automatic";
        return true;
      }),
    [sorted, originFilter],
  );

  const chartData = useMemo(
    () =>
      sorted
        .filter(x => x.valid !== false && Number.isFinite(x.sg))
        .map(x => ({
          data: new Date(x.date).toLocaleString(locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
          fullDate: new Date(x.date).toLocaleString(locale),
          SG: x.sg,
          Temp: x.tempC,
          origem: formatOriginLabel(x),
        })),
    [sorted, locale],
  );

  // Track dirty state for batch edits (in-flight measurement edits)
  const [isEditingMeasurement, setIsEditingMeasurement] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribe((hasDirty) => {
      // Global dirty state managed by batch page
    });

    // Track dirty state when editing a measurement
    if (b) {
      if (isEditingMeasurement) {
        setDirty("batch", b.id, `Lote #${b.number} · ${b.name || "editando medição"}`);
      } else {
        clearDirty("batch", b.id);
      }
    }

    return unsubscribe;
  }, [isEditingMeasurement, b?.id, b?.name, b]);

  if (!b) {
    return (
      <div className="py-12 text-center">
        <p className="text-muted-foreground">Lote não encontrado.</p>
        <Link to="/batches" className="text-primary underline">Voltar aos lotes</Link>
      </div>
    );
  }

  const update = (patch: Partial<Batch>) => saveBatches(batches.map(x => (x.id === b.id ? { ...x, ...patch } : x)));
  const stats = recipeStats(b.recipe, settings);
  const statusIdx = batchStatuses.findIndex(s => s.id === b.status);

  const deduct = () => {
    const allowNegative = readSettings().negativeStock === true;
    saveInventory(deductInventory(b.recipe, inventory, allowNegative));
    update({ inventoryDeducted: true });
    toast.success("Ingredientes descontados do inventário");
  };

  const setStatus = (s: Batch["status"]) => {
    update({ status: s });
    if (s === "brassagem" && !b.inventoryDeducted && confirm("Descontar os ingredientes do inventário agora?")) deduct();
  };

  const saveMeasurement = () => {
    const sg = m.sg.trim() === "" ? undefined : Number(m.sg.replace(",", "."));
    const tempC = m.tempC.trim() === "" ? undefined : Number(m.tempC.replace(",", "."));
    if (sg === undefined) {
      toast.error("Informe a densidade (SG) da medição.");
      return;
    }
    const v = validateReading({ gravity: sg, temperatureC: tempC });
    if (!v.valid) {
      toast.error(v.reason ?? "Medição inválida.");
      return;
    }
    const parsedDate = new Date(m.date);
    if (Number.isNaN(parsedDate.getTime())) {
      toast.error("Informe uma data e hora válidas.");
      return;
    }
    const measurementDate = parsedDate.toISOString();

    if (editingId) {
      update(updateBatchMeasurement(b, editingId, { date: measurementDate, sg, tempC, note: m.note }));
      setEditingId(null);
      setIsEditingMeasurement(false);
      setM({ date: toLocalDateTimeInput(), sg: "", tempC: "", note: "" });
      toast.success("Medição atualizada com sucesso");
      return;
    }

    const measurement: Measurement = {
      id: uid(),
      date: measurementDate,
      sg,
      tempC,
      note: m.note,
      source: "manual",
      deviceKind: "manual",
      valid: true,
    };
    const newMeasurements = [...b.measurements, measurement];
    update({ measurements: newMeasurements });
    setM({ date: toLocalDateTimeInput(), sg: "", tempC: m.tempC, note: "" });
    setIsEditingMeasurement(false);

    const historyAsReadings: DeviceReading[] = newMeasurements.map(mm => ({
      id: mm.id,
      deviceId: mm.deviceId ?? "manual",
      deviceKind: mm.deviceKind ?? "manual",
      batchId: b.id,
      timestamp: mm.date,
      gravity: mm.sg,
      temperatureC: mm.tempC,
      source: mm.source ?? "manual",
      valid: mm.valid ?? true,
    }));
    const latestReading: DeviceReading = {
      id: measurement.id,
      deviceId: "manual",
      deviceKind: "manual",
      batchId: b.id,
      timestamp: measurementDate,
      gravity: sg,
      temperatureC: tempC,
      source: "manual",
      valid: true,
    };
    const events = checkAlerts(alertCfg, latestReading, historyAsReadings, new Date());
    const accepted = dedupeAlerts(readAlertHistory(), events, alertCfg.minIntervalMinutes);
    if (accepted.length > 0) {
      saveAlertHistory([...accepted, ...readAlertHistory()]);
      setAlertHistory(prev => [...accepted, ...prev]);
      accepted.forEach(e => {
        toast.warning(e.message);
        sendFermentationAlert(e, b.name);
      });
    }
  };

  const startEdit = (x: Measurement) => {
    setEditingId(x.id);
    setIsEditingMeasurement(true);
    setM({
      date: toLocalDateTimeInput(x.date),
      sg: String(x.sg),
      tempC: x.tempC !== undefined ? String(x.tempC) : "",
      note: x.note || "",
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setIsEditingMeasurement(false);
    setM({ date: toLocalDateTimeInput(), sg: "", tempC: "", note: "" });
  };

  const abv = batchAbv(b, settings);
  const attenuation = batchAttenuation(b, settings);
  const stability = checkFermentationStability(b.measurements);
  const fermSummary = computeFermentationSummary(b.measurements, b.measuredOg ?? stats.og, {
    settings,
    ogSource: b.measuredOg ? "measured" : "recipe_estimated",
    stabilizationHours: alertCfg.stabilizationHours ?? 48,
    stabilizationToleranceSg: alertCfg.stabilizationToleranceSg ?? 0.001,
    absenceThresholdMinutes: alertCfg.noReadingMinutes ?? 180,
  });
  const dryHops = b.recipe.hops.filter(h => h.use === "dryhop");
  const addDays = (d: number) => {
    const t = new Date(b.brewDate + "T12:00");
    t.setDate(t.getDate() + d);
    return t.toLocaleDateString(locale);
  };
  const numOrUndef = (v: string) => {
    if (v.trim() === "") return undefined;
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) ? n : undefined;
  };
  const activeBatchAlerts = alertHistory.filter(e => !e.dismissed);

  return (
    <div className="space-y-6 pb-16 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="outline" size="icon" onClick={() => navigate("/batches")} aria-label="Voltar"><ArrowLeft className="h-4 w-4" /></Button>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground truncate">Lote #{b.number} · {b.name}</h1>
            <Link to={`/recipes/${b.recipeId}`} className="text-sm text-primary underline">Ver receita original</Link>
          </div>
        </div>
        <SectionInfoButton sectionId="batch-detail" />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => { try { exportBatchPdf(b); } catch { toast.error("Erro ao gerar PDF do lote"); } }}>
            <FileDown className="h-4 w-4 mr-2" />Exportar PDF
          </Button>
          <Button variant="outline" onClick={() => { if (confirm("Excluir este lote?")) { saveBatches(batches.filter(x => x.id !== b.id)); navigate("/batches"); } }}>
            <Trash2 className="h-4 w-4 mr-2" />Excluir
          </Button>
        </div>
      </div>

      <Card className="shadow-card">
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-2">
            {batchStatuses.map((s, i) => (
              <Button key={s.id} size="sm" variant={i === statusIdx ? "default" : i < statusIdx ? "secondary" : "outline"} onClick={() => setStatus(s.id)}>
                {i < statusIdx && <Check className="h-3 w-3 mr-1" />}{s.label}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="shadow-card lg:col-span-2">
          <CardHeader><CardTitle>Dados do lote</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1 col-span-2 sm:col-span-1">
              <Label className="text-xs text-muted-foreground">Data da brassagem</Label>
              <Input type="date" value={b.brewDate} onChange={e => update({ brewDate: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">OG medida · real (prev. {fmt(stats.og, 3)})</Label>
              <Input type="number" step="0.001" value={b.measuredOg ?? ""} onChange={e => update({ measuredOg: numOrUndef(e.target.value) })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">FG medida · real (prev. {fmt(stats.fg, 3)})</Label>
              <Input type="number" step="0.001" value={b.measuredFg ?? ""} onChange={e => update({ measuredFg: numOrUndef(e.target.value) })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Volume final (L)</Label>
              <Input type="number" step="0.1" value={b.measuredVolumeL ?? ""} onChange={e => update({ measuredVolumeL: numOrUndef(e.target.value) })} />
            </div>
            <div className="col-span-2 sm:col-span-4 flex flex-wrap gap-4 text-sm">
              <span>ABV (estimado): <b>{abv !== undefined ? `${fmt(abv)}%` : "—"}</b></span>
              <span>Atenuação aparente (calculada): <b>{attenuation !== undefined ? `${fmt(attenuation, 1)}%` : "—"}</b></span>
              <span>IBU (previsto): <b>{fmt(stats.ibu, 0)}</b></span>
              <span>Fermentação alvo: <b>{b.recipe.fermentationTempC}°C por {b.recipe.fermentationDays} dias</b> (até {addDays(b.recipe.fermentationDays)})</span>
            </div>
            <div className="col-span-2 sm:col-span-4 space-y-1">
              <Label className="text-xs text-muted-foreground">Anotações</Label>
              <Textarea value={b.notes} onChange={e => update({ notes: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-card">
          <CardHeader><CardTitle>Inventário e linha do tempo</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {b.inventoryDeducted ? (
              <Badge className="bg-success text-success-foreground">Ingredientes já descontados</Badge>
            ) : (
              <Button variant="outline" className="w-full" onClick={deduct}>
                <PackageMinus className="h-4 w-4 mr-2" />Descontar do inventário
              </Button>
            )}
            <ul className="space-y-1.5 text-xs sm:text-sm">
              <li>Início / Brassagem: <b>{addDays(0)}</b></li>
              {dryHops.map(h => (
                <li key={h.id}>Dry hop {h.grams} g {h.name}: <b>{addDays(h.dryHopDay ?? 3)}</b></li>
              ))}
              <li>Previsão de fim: <b>{addDays(b.recipe.fermentationDays)}</b></li>
              <li>
                Histórico registrado:{" "}
                <b>
                  {sorted.length === 0
                    ? "Nenhuma medição"
                    : `${sorted.length} medição(ões) (${fermSummary.automaticCount} auto / ${fermSummary.manualCount} manual)`}
                </b>
              </li>
              <li>
                Estado do lote: <b>{batchStatuses[statusIdx]?.label ?? b.status}</b>
                {b.status === "concluido" ? " (encerrado — histórico preservado)" : ""}
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <BrewDay b={b} />

      <Card className="shadow-card">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />Monitoramento e medições de fermentação
          </CardTitle>
          {linkedDevices.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <Radio className="h-3.5 w-3.5 text-primary" />
              {linkedDevices.map(d => (
                <Badge key={d.id} variant="outline">{d.label}</Badge>
              ))}
              <Link to="/devices" className="text-primary underline ml-1">Gerenciar</Link>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Status de tendência / estabilização e ausência prolongada */}
          {(stability.isStable || fermSummary.stabilizationStatus === "stabilized" || fermSummary.stabilizationStatus === "trending_stable") && (
            <div className="flex items-start gap-3 p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-sm">
              <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {fermSummary.stabilizationStatus === "stabilized" || stability.isStable
                    ? "Tendência de estabilização da fermentação"
                    : "Estabilização parcial observada"}
                </div>
                <p className="text-xs sm:text-sm">
                  {stability.isStable ? stability.message : fermSummary.stabilizationMessage}
                </p>
              </div>
            </div>
          )}

          {sorted.length === 1 && (
            <div className="flex items-start gap-3 p-3 rounded-lg border border-border bg-muted/40 text-xs sm:text-sm text-muted-foreground">
              <TrendingDown className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
              <span>{fermSummary.stabilizationMessage}</span>
            </div>
          )}

          {fermSummary.prolongedAbsence && (b.status === "fermentacao" || b.status === "condicionamento") && (
            <div className="flex items-start gap-3 p-3.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-sm">
              <Clock3 className="h-5 w-5 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Ausência prolongada de medições: </span>
                <span>
                  última leitura há {Math.round(fermSummary.minutesSinceLastReading ?? 0)} min (limite configurado:{" "}
                  {alertCfg.noReadingMinutes ?? 180} min).
                </span>
              </div>
            </div>
          )}

          {/* Resumo separando claramente medições reais vs estimativas */}
          {sorted.length > 0 && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 rounded-lg border border-border bg-muted/30 p-3 text-xs">
              <div>
                <div className="text-muted-foreground">Última leitura (medição real)</div>
                <div className="font-semibold text-sm">
                  {fermSummary.latestSg !== undefined ? `${fermSummary.latestSg.toFixed(3)} SG` : "—"} ·{" "}
                  {fermSummary.latestTempC !== undefined ? `${fermSummary.latestTempC.toFixed(1)} °C` : "—"}
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {fermSummary.latestDate ? new Date(fermSummary.latestDate).toLocaleString(locale) : "—"}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">
                  Variação de gravidade ({fermSummary.ogSource === "measured" ? "vs OG medida" : fermSummary.ogSource === "first_reading" ? "vs 1ª medição" : "vs OG prevista"})
                </div>
                <div className="font-semibold text-sm">
                  {fermSummary.gravityDelta !== undefined
                    ? `${fermSummary.gravityDelta >= 0 ? "-" : "+"}${Math.abs(fermSummary.gravityDelta).toFixed(3)} SG`
                    : "—"}
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {fermSummary.gravityRatePerDay !== undefined
                    ? `${fermSummary.gravityRatePerDay >= 0 ? "-" : "+"}${Math.abs(fermSummary.gravityRatePerDay).toFixed(4)} SG/dia`
                    : "Taxa indisponível"}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Atenuação aparente (calculada)</div>
                <div className="font-semibold text-sm">
                  {fermSummary.apparentAttenuationPct !== undefined ? `${fmt(fermSummary.apparentAttenuationPct, 1)}%` : "—"}
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  ABV estimado: <b>{fermSummary.estimatedAbv !== undefined ? `${fmt(fermSummary.estimatedAbv, 1)}%` : "—"}</b>
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Tendência / Origem das leituras</div>
                <div className="font-semibold text-sm">
                  {fermSummary.trend === "falling"
                    ? "Em queda"
                    : fermSummary.trend === "stable"
                      ? "Estável"
                      : fermSummary.trend === "rising"
                        ? "Subindo"
                        : "Insuficiente"}
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {fermSummary.automaticCount} automática(s) · {fermSummary.manualCount} manual(is)
                </div>
              </div>
            </div>
          )}

          {/* Registro manual de medição */}
          <div className="grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr_2fr_auto] gap-2 items-end">
            <div className="space-y-1 col-span-2 sm:col-span-1">
              <Label className="text-xs text-muted-foreground">Data e hora</Label>
              <Input type="datetime-local" value={m.date} onChange={e => setM({ ...m, date: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Densidade (SG)</Label>
              <Input type="number" step="0.001" placeholder="1.020" value={m.sg} onChange={e => setM({ ...m, sg: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Temp. (°C)</Label>
              <Input type="number" step="0.1" placeholder="19.5" value={m.tempC} onChange={e => setM({ ...m, tempC: e.target.value })} />
            </div>
            <div className="space-y-1 col-span-2 sm:col-span-1">
              <Label className="text-xs text-muted-foreground">Nota</Label>
              <Input value={m.note} onChange={e => setM({ ...m, note: e.target.value })} placeholder="Ex: medição com densímetro" />
            </div>
            <div className="flex gap-2 col-span-2 sm:col-span-1">
              <Button onClick={saveMeasurement} className="flex-1">{editingId ? "Salvar" : "Adicionar"}</Button>
              {editingId && (
                <Button variant="outline" size="icon" onClick={cancelEdit} title="Cancelar edição">
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {/* Gráficos de evolução histórica (Gravidade e Temperatura) */}
          {chartData.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Evolução histórica completa ({chartData[0].fullDate} → {chartData[chartData.length - 1].fullDate})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "combined", label: "Gravidade + Temp." },
                      { id: "gravity", label: "Gravidade (SG)" },
                      { id: "temperature", label: "Temperatura (°C)" },
                    ] as const
                  ).map(opt => (
                    <Button
                      key={opt.id}
                      size="sm"
                      variant={chartMode === opt.id ? "default" : "outline"}
                      className="h-7 text-xs"
                      onClick={() => setChartMode(opt.id)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="data" stroke="hsl(var(--muted-foreground))" fontSize={11} />
                    {(chartMode === "combined" || chartMode === "gravity") && (
                      <YAxis
                        yAxisId="sg"
                        domain={["auto", "auto"]}
                        stroke="hsl(var(--primary))"
                        fontSize={11}
                        tickFormatter={v => Number(v).toFixed(3)}
                      />
                    )}
                    {(chartMode === "combined" || chartMode === "temperature") && (
                      <YAxis
                        yAxisId="t"
                        orientation={chartMode === "combined" ? "right" : "left"}
                        stroke="hsl(var(--accent))"
                        fontSize={11}
                        tickFormatter={v => `${Number(v).toFixed(1)}°`}
                      />
                    )}
                    <Tooltip
                      formatter={(val: unknown, name: string) => {
                        if (name === "SG" && typeof val === "number") return [`${val.toFixed(3)} SG`, "Gravidade"];
                        if (name === "Temp" && typeof val === "number") return [`${val.toFixed(1)} °C`, "Temperatura"];
                        return [String(val), name];
                      }}
                      labelFormatter={(_label, payload) => {
                        const row = payload?.[0]?.payload as { fullDate?: string; origem?: string } | undefined;
                        return row ? `${row.fullDate} (${row.origem})` : String(_label);
                      }}
                    />
                    <Legend />
                    {(chartMode === "combined" || chartMode === "gravity") && (
                      <Line yAxisId="sg" type="monotone" dataKey="SG" name="Gravidade (SG)" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                    )}
                    {(chartMode === "combined" || chartMode === "temperature") && (
                      <Line yAxisId="t" type="monotone" dataKey="Temp" name="Temperatura (°C)" stroke="hsl(var(--accent))" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Lista histórica completa de medições */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">Histórico de medições ({visibleMeasurements.length})</span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all", label: `Todas (${sorted.length})` },
                    { id: "automatic", label: `Automáticas (${sorted.filter(x => x.source === "automatic").length})` },
                    { id: "manual", label: `Manuais (${sorted.filter(x => x.source !== "automatic").length})` },
                  ] as const
                ).map(tab => (
                  <Button
                    key={tab.id}
                    size="sm"
                    variant={originFilter === tab.id ? "default" : "outline"}
                    className="h-7 text-xs"
                    onClick={() => setOriginFilter(tab.id)}
                  >
                    {tab.label}
                  </Button>
                ))}
              </div>
            </div>

            {visibleMeasurements.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Nenhuma medição registrada para este filtro. Adicione manualmente acima ou associe um dispositivo na Central de Dispositivos.
              </p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {visibleMeasurements.map(x => {
                  const isAuto = x.source === "automatic";
                  return (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={isAuto ? "default" : "secondary"} className="text-[11px]">
                          {formatOriginLabel(x)}
                        </Badge>
                        {x.valid === false && <Badge variant="destructive" className="text-[11px]">Inválida</Badge>}
                        <span className="text-xs sm:text-sm">{new Date(x.date).toLocaleString(locale)}</span>
                      </div>
                      <span className="font-mono font-semibold">{x.sg.toFixed(3)} SG</span>
                      <span className="font-mono">{x.tempC !== undefined ? `${x.tempC.toFixed(1)} °C` : "—"}</span>
                      {x.batteryV !== undefined && <span className="text-xs text-muted-foreground">{x.batteryV.toFixed(2)}V</span>}
                      {x.rssi !== undefined && <span className="text-xs text-muted-foreground">{x.rssi} dBm</span>}
                      <span className="text-muted-foreground flex-1 min-w-[120px] text-xs sm:text-sm">{x.note}</span>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="icon" aria-label="Editar medição" onClick={() => startEdit(x)}><Pencil className="h-4 w-4" /></Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Remover medição"
                          onClick={() => {
                            if (editingId === x.id) cancelEdit();
                            update({ measurements: b.measurements.filter(y => y.id !== x.id) });
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Alertas configuráveis de fermentação */}
      <Card className="shadow-card">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-primary" />Alertas de fermentação do lote
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              disabled={notifPermission === "unsupported" || notifPermission === "granted"}
              onClick={async () => {
                const res = await requestNotificationPermission();
                setNotifPermission(res);
                if (res === "granted") {
                  toast.success("Notificações locais ativadas (enquanto o app estiver aberto).");
                } else if (res === "denied") {
                  toast.error("Permissão negada no navegador. Libere nas configurações do site se desejar notificações.");
                }
              }}
            >
              <BellRing className="h-4 w-4 mr-1.5" />
              {notifPermission === "granted"
                ? "Notificações ativas"
                : notifPermission === "denied"
                  ? "Permissão bloqueada"
                  : notifPermission === "unsupported"
                    ? "Sem suporte no navegador"
                    : "Ativar notificações no navegador"}
            </Button>
            {notifPermission === "granted" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const res = sendTestLocalNotification();
                  if (!res.sent) toast.error(res.reason ?? "Falha ao testar notificação.");
                }}
              >
                Testar
              </Button>
            )}
            <div className="flex items-center gap-2">
              <Switch
                checked={alertCfg.enabled}
                onCheckedChange={checked => saveAlertCfg({ ...alertCfg, enabled: checked })}
                aria-label="Ativar alertas do lote"
              />
              <span className="text-xs text-muted-foreground">{alertCfg.enabled ? "Alertas ativos" : "Alertas desativados"}</span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2 rounded-md border border-border bg-muted/30 p-2.5 text-xs text-muted-foreground">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
            <span>{NOTIFICATION_LIMITATION_NOTE} Medições inválidas nunca disparam alertas, e alertas respeitam o intervalo mínimo configurado.</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium">Temp. mínima (°C)</Label>
                <Switch
                  checked={isRuleEnabled(alertCfg, "tempMin")}
                  onCheckedChange={checked => toggleAlertRule("tempMin", checked)}
                  aria-label="Ativar alerta de temperatura mínima"
                />
              </div>
              <Input
                type="number"
                step="0.5"
                disabled={!isRuleEnabled(alertCfg, "tempMin")}
                value={alertCfg.tempMin ?? ""}
                placeholder="Ex: 17"
                onChange={e => saveAlertCfg({ ...alertCfg, tempMin: numOrUndef(e.target.value) })}
              />
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium">Temp. máxima (°C)</Label>
                <Switch
                  checked={isRuleEnabled(alertCfg, "tempMax")}
                  onCheckedChange={checked => toggleAlertRule("tempMax", checked)}
                  aria-label="Ativar alerta de temperatura máxima"
                />
              </div>
              <Input
                type="number"
                step="0.5"
                disabled={!isRuleEnabled(alertCfg, "tempMax")}
                value={alertCfg.tempMax ?? ""}
                placeholder="Ex: 22"
                onChange={e => saveAlertCfg({ ...alertCfg, tempMax: numOrUndef(e.target.value) })}
              />
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium">Gravidade mínima (SG)</Label>
                <Switch
                  checked={isRuleEnabled(alertCfg, "gravityMin")}
                  onCheckedChange={checked => toggleAlertRule("gravityMin", checked)}
                  aria-label="Ativar alerta de gravidade mínima"
                />
              </div>
              <Input
                type="number"
                step="0.001"
                disabled={!isRuleEnabled(alertCfg, "gravityMin")}
                value={alertCfg.gravityMin ?? ""}
                placeholder="Ex: 1.008"
                onChange={e => saveAlertCfg({ ...alertCfg, gravityMin: numOrUndef(e.target.value) })}
              />
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium">Gravidade máxima (SG)</Label>
                <Switch
                  checked={isRuleEnabled(alertCfg, "gravityMax")}
                  onCheckedChange={checked => toggleAlertRule("gravityMax", checked)}
                  aria-label="Ativar alerta de gravidade máxima"
                />
              </div>
              <Input
                type="number"
                step="0.001"
                disabled={!isRuleEnabled(alertCfg, "gravityMax")}
                value={alertCfg.gravityMax ?? ""}
                placeholder="Ex: 1.070"
                onChange={e => saveAlertCfg({ ...alertCfg, gravityMax: numOrUndef(e.target.value) })}
              />
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium">Variação anormal (SG/h)</Label>
                <Switch
                  checked={isRuleEnabled(alertCfg, "gravityDrop")}
                  onCheckedChange={checked => toggleAlertRule("gravityDrop", checked)}
                  aria-label="Ativar alerta de variação anormal de gravidade"
                />
              </div>
              <Input
                type="number"
                step="0.001"
                disabled={!isRuleEnabled(alertCfg, "gravityDrop")}
                value={alertCfg.maxGravityDropPerHour ?? ""}
                placeholder="Ex: 0.005"
                onChange={e => saveAlertCfg({ ...alertCfg, maxGravityDropPerHour: numOrUndef(e.target.value) })}
              />
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium">Ausência de leituras (min)</Label>
                <Switch
                  checked={isRuleEnabled(alertCfg, "noReading")}
                  onCheckedChange={checked => toggleAlertRule("noReading", checked)}
                  aria-label="Ativar alerta de ausência de leituras"
                />
              </div>
              <Input
                type="number"
                step="10"
                min={5}
                disabled={!isRuleEnabled(alertCfg, "noReading")}
                value={alertCfg.noReadingMinutes ?? ""}
                placeholder="Ex: 180"
                onChange={e => saveAlertCfg({ ...alertCfg, noReadingMinutes: numOrUndef(e.target.value) })}
              />
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium">Estabilização (h / tol. SG)</Label>
                <Switch
                  checked={isRuleEnabled(alertCfg, "stabilization")}
                  onCheckedChange={checked => toggleAlertRule("stabilization", checked)}
                  aria-label="Ativar alerta de estabilização"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  type="number"
                  step="6"
                  min={6}
                  disabled={!isRuleEnabled(alertCfg, "stabilization")}
                  value={alertCfg.stabilizationHours ?? ""}
                  placeholder="48h"
                  onChange={e => saveAlertCfg({ ...alertCfg, stabilizationHours: numOrUndef(e.target.value) })}
                />
                <Input
                  type="number"
                  step="0.001"
                  min={0.0005}
                  disabled={!isRuleEnabled(alertCfg, "stabilization")}
                  value={alertCfg.stabilizationToleranceSg ?? ""}
                  placeholder="0.001"
                  onChange={e => saveAlertCfg({ ...alertCfg, stabilizationToleranceSg: numOrUndef(e.target.value) })}
                />
              </div>
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <Label className="text-xs font-medium block">Intervalo mínimo (min)</Label>
              <Input
                type="number"
                step="5"
                min={1}
                value={alertCfg.minIntervalMinutes}
                onChange={e => saveAlertCfg({ ...alertCfg, minIntervalMinutes: Math.max(1, Number(e.target.value) || 30) })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Histórico de alertas do lote ({alertHistory.length})</h3>
              {activeBatchAlerts.length > 0 && (
                <Button size="sm" variant="outline" onClick={() => dismissAllAlerts(b.id)}>
                  Dispensar todos
                </Button>
              )}
            </div>
            {alertHistory.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhum alerta disparado para este lote.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {alertHistory.slice(0, 25).map(ev => (
                  <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={ev.dismissed ? "secondary" : "destructive"}>
                          {formatAlertConditionLabel(ev.condition)}
                        </Badge>
                        <span className="text-xs text-muted-foreground">{new Date(ev.triggeredAt).toLocaleString(locale)}</span>
                      </div>
                      <p className={`text-xs mt-1 ${ev.dismissed ? "text-muted-foreground line-through" : "text-foreground"}`}>{ev.message}</p>
                    </div>
                    {!ev.dismissed && (
                      <Button size="sm" variant="ghost" onClick={() => dismissAlertEvent(ev.id)}>Dispensar</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
