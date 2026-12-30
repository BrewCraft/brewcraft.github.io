import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Activity,
  AlertTriangle,
  Battery,
  Bell,
  BellRing,
  Bluetooth,
  CheckCircle2,
  Link2,
  Link2Off,
  Loader2,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Settings2,
  Signal,
  Trash2,
  Wifi,
  WifiOff,
  X,
  ChevronDown,
  ChevronUp,
  History,
  Zap,
  Database,
  Package,
  Download,
  Upload,
  RotateCcw,
  AlertCircle,
  CheckCircle,
  Wrench,
  Cloud,
  RefreshCw as RefreshCwIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  formatAlertConditionLabel,
  isDeviceDisconnected,
  type AlertEvent,
  type DeviceKind,
  type DeviceReading,
  type FermentationDevice,
} from "@/lib/fermentation-monitor";
import {
  dismissAlertEvent,
  dismissAllAlerts,
  readAlertHistory,
  readDeviceReadings,
  readDevices,
  removeDevice,
  upsertDevice,
} from "@/lib/device-persistence";
import { describeTiltBluetoothSupport } from "@/lib/device-adapters";
import { evaluateProlongedAbsenceAcrossBatches } from "@/lib/fermentation-ingestion";
import {
  getNotificationPermission,
  NOTIFICATION_LIMITATION_NOTE,
  requestNotificationPermission,
  sendTestLocalNotification,
} from "@/lib/notifications";
import { uid, useBatches } from "@/lib/store";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { useSettings } from "@/lib/settings";
import { apiClient } from "@/lib/api-client";
import type { FirmwareManifest, OTAProgressResponse } from "@/lib/api-client";

const TILT_COLORS = [
  { value: "Red", label: "Vermelho (Red)" },
  { value: "Green", label: "Verde (Green)" },
  { value: "Black", label: "Preto (Black)" },
  { value: "Purple", label: "Roxo (Purple)" },
  { value: "Orange", label: "Laranja (Orange)" },
  { value: "Blue", label: "Azul (Blue)" },
  { value: "Yellow", label: "Amarelo (Yellow)" },
  { value: "Pink", label: "Rosa (Pink)" },
];

const KIND_LABELS: Record<DeviceKind, string> = {
  tilt: "Tilt Hydrometer",
  ispindel: "iSpindel",
  rapt: "RAPT Pill",
  manual: "Manual",
};

const KIND_ICONS: Record<DeviceKind, React.ReactNode> = {
  tilt: <Bluetooth className="h-4 w-4 text-primary shrink-0" />,
  ispindel: <Wifi className="h-4 w-4 text-primary shrink-0" />,
  rapt: <Radio className="h-4 w-4 text-primary shrink-0" />,
  manual: <Database className="h-4 w-4 text-muted-foreground shrink-0" />,
};

type EffectiveStatusKey = "connected" | "idle" | "disconnected" | "error" | "disabled";

function getEffectiveStatus(device: FermentationDevice): {
  key: EffectiveStatusKey;
  label: string;
  variant: "default" | "secondary" | "destructive" | "outline";
  icon: React.ReactNode;
} {
  if (!device.enabled) return { key: "disabled", label: "Desativado", variant: "secondary", icon: <Zap className="h-3 w-3" /> };
  if (device.status === "error" || device.lastError) return { key: "error", label: "Erro", variant: "destructive", icon: <AlertTriangle className="h-3 w-3" /> };
  if (isDeviceDisconnected(device)) {
    return device.lastSeen || device.lastReadingAt
      ? { key: "disconnected", label: "Desconectado", variant: "destructive", icon: <WifiOff className="h-3 w-3" /> }
      : { key: "idle", label: "Aguardando dados", variant: "outline", icon: <Activity className="h-3 w-3" /> };
  }
  return { key: "connected", label: "Conectado", variant: "default", icon: <CheckCircle2 className="h-3 w-3" /> };
}

interface BridgeStatus {
  name: string;
  type: "ble" | "http_udp" | "api_proxy";
  status: "online" | "offline" | "unknown";
  connectedDevices: number;
  lastCheck: string | null;
}

const MOCK_BRIDGES: BridgeStatus[] = [
  { name: "Tilt BLE Bridge", type: "ble", status: "unknown", connectedDevices: 0, lastCheck: null },
  { name: "iSpindel HTTP/UDP Bridge", type: "http_udp", status: "unknown", connectedDevices: 0, lastCheck: null },
  { name: "RAPT Pill API Proxy", type: "api_proxy", status: "unknown", connectedDevices: 0, lastCheck: null },
];

export default function DevicesPage() {
  const [settings] = useSettings();
  const locale = settings.language || "pt-BR";
  const [batches] = useBatches();

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [devices, setDevices] = useState<FermentationDevice[]>([]);
  const [readings, setReadings] = useState<DeviceReading[]>([]);
  const [alerts, setAlerts] = useState<AlertEvent[]>([]);
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermission());

  const [kindFilter, setKindFilter] = useState<"all" | "tilt" | "ispindel" | "rapt" | "manual">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | EffectiveStatusKey>("all");
  const [readingDeviceFilter, setReadingDeviceFilter] = useState<string>("all");
  const [readingValidityFilter, setReadingValidityFilter] = useState<"all" | "valid" | "invalid">("all");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FermentationDevice | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<FermentationDevice | null>(null);
  const [editing, setEditing] = useState<FermentationDevice | null>(null);
  const [detailTarget, setDetailTarget] = useState<FermentationDevice | null>(null);

  const [formKind, setFormKind] = useState<Exclude<DeviceKind, "manual">>("tilt");
  const [formLabel, setFormLabel] = useState("");
  const [formIdentifier, setFormIdentifier] = useState("Red");
  const [formBatchId, setFormBatchId] = useState<string>("none");
  const [formTimeoutMin, setFormTimeoutMin] = useState("120");
  const [formExpectedIntervalMin, setFormExpectedIntervalMin] = useState("15");
  const [formGravityOffset, setFormGravityOffset] = useState("0");
  const [formTempOffset, setFormTempOffset] = useState("0");
  const [formEnabled, setFormEnabled] = useState(true);

  const [bridges, setBridges] = useState<BridgeStatus[]>(MOCK_BRIDGES);
  const [bridgeRefreshing, setBridgeRefreshing] = useState<Record<string, boolean>>({});

  // Firmware state
  const [firmwareTab, setFirmwareTab] = useState<"list" | "upload" | "check">("list");
  const [firmwareKind, setFirmwareKind] = useState<"tilt" | "ispindel" | "rapt">("tilt");
  const [firmwares, setFirmwares] = useState<FirmwareManifest[]>([]);
  const [firmwareLoading, setFirmwareLoading] = useState(false);
  const [firmwareError, setFirmwareError] = useState<string | null>(null);
  const [selectedFirmware, setSelectedFirmware] = useState<FirmwareManifest | null>(null);
  const [otaProgress, setOtaProgress] = useState<Record<string, OTAProgressResponse>>({});
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadManifest, setUploadManifest] = useState<FirmwareManifest | null>(null);

  const loadSnapshot = useCallback(() => {
    try {
      setDevices(readDevices());
      setReadings(readDeviceReadings());
      setAlerts(readAlertHistory());
      setPageError(null);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Erro ao carregar dispositivos e telemetria.");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadSnapshot();
      setIsLoading(false);
    }, 60);
    window.addEventListener("brewfather-store", loadSnapshot);
    window.addEventListener("storage", loadSnapshot);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("brewfather-store", loadSnapshot);
      window.removeEventListener("storage", loadSnapshot);
    };
  }, [loadSnapshot]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    try {
      evaluateProlongedAbsenceAcrossBatches();
      loadSnapshot();
      toast.success("Status dos dispositivos atualizado");
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Falha ao atualizar status.");
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 180);
    }
  };

  const handleBridgeRefresh = async (bridgeName: string) => {
    setBridgeRefreshing(prev => ({ ...prev, [bridgeName]: true }));
    try {
      await new Promise(resolve => setTimeout(resolve, 800));
      const deviceCount = devices.filter(d => {
        if (bridgeName === "Tilt BLE Bridge") return d.kind === "tilt";
        if (bridgeName === "iSpindel HTTP/UDP Bridge") return d.kind === "ispindel";
        if (bridgeName === "RAPT Pill API Proxy") return d.kind === "rapt";
        return false;
      }).length;
      const now = new Date().toISOString();
      setBridges(prev => prev.map(b =>
        b.name === bridgeName
          ? { ...b, status: deviceCount > 0 ? "online" : "offline", connectedDevices: deviceCount, lastCheck: now }
          : b
      ));
      toast.success(`Bridge "${bridgeName}" verificado`);
    } catch (err) {
      setBridges(prev => prev.map(b =>
        b.name === bridgeName ? { ...b, status: "offline" } : b
      ));
      toast.error(`Falha ao verificar bridge "${bridgeName}"`);
    } finally {
      setBridgeRefreshing(prev => ({ ...prev, [bridgeName]: false }));
    }
  };

  const fetchFirmwares = useCallback(async () => {
    setFirmwareLoading(true);
    setFirmwareError(null);
    try {
      const res = await apiClient.listFirmware(firmwareKind);
      setFirmwares(res.firmwares ?? []);
    } catch (err) {
      setFirmwareError(err instanceof Error ? err.message : "Erro ao buscar firmware");
    } finally {
      setFirmwareLoading(false);
    }
  }, [firmwareKind]);

  const handleCheckUpdate = useCallback(async (deviceId: string) => {
    try {
      const res = await apiClient.checkFirmwareUpdate(firmwareKind, deviceId);
      toast.success(res.updateAvailable ? "Atualização disponível!" : "Já está na versão mais recente");
      await fetchFirmwares();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao verificar atualização");
    }
  }, [firmwareKind, fetchFirmwares]);

  const handleTriggerUpdate = useCallback(async (deviceId: string) => {
    try {
      const res = await apiClient.triggerFirmwareUpdate(firmwareKind, deviceId);
      setOtaProgress(prev => ({ ...prev, [deviceId]: res }));
      toast.success("Atualização iniciada");
      // Poll progress
      const poll = setInterval(async () => {
        try {
          const prog = await apiClient.getOTAProgress(firmwareKind, deviceId);
          setOtaProgress(p => ({ ...p, [deviceId]: prog }));
          if (prog.status === "success" || prog.status === "failed" || prog.status === "rollback") {
            clearInterval(poll);
            toast[prog.status === "success" ? "success" : "error"](prog.status === "success" ? "Atualização concluída!" : `Atualização falhou: ${prog.error}`);
            await fetchFirmwares();
          }
        } catch { clearInterval(poll); }
      }, 5000);
      return () => clearInterval(poll);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao iniciar atualização");
    }
  }, [firmwareKind, fetchFirmwares]);

  const handleUploadFirmware = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) { toast.error("Selecione um arquivo"); return; }
    if (!uploadManifest && firmwareKind !== "rapt") { toast.error("Preencha o manifesto (JSON)"); return; }
    const formData = new FormData();
    formData.append("file", uploadFile);
    if (uploadManifest) formData.append("manifest", JSON.stringify(uploadManifest));
    formData.append("kind", firmwareKind);
    setFirmwareLoading(true);
    try {
      const res = await apiClient.uploadFirmware(formData);
      toast.success(res.success ? `Firmware ${res.version} enviado!` : `Erro: ${res.error}`);
      setUploadFile(null);
      setUploadManifest(null);
      await fetchFirmwares();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro no upload");
    } finally {
      setFirmwareLoading(false);
    }
  }, [firmwareKind, uploadFile, uploadManifest, fetchFirmwares]);

  useEffect(() => {
    fetchFirmwares();
  }, [fetchFirmwares]);

  const filteredDevices = useMemo(
    () =>
      devices.filter(d => {
        if (kindFilter !== "all" && d.kind !== kindFilter) return false;
        if (statusFilter !== "all" && getEffectiveStatus(d).key !== statusFilter) return false;
        return true;
      }),
    [devices, kindFilter, statusFilter],
  );

  const filteredReadings = useMemo(
    () =>
      readings.filter(r => {
        if (readingDeviceFilter !== "all" && r.deviceId !== readingDeviceFilter) return false;
        if (readingValidityFilter === "valid" && !r.valid) return false;
        if (readingValidityFilter === "invalid" && r.valid) return false;
        return true;
      }),
    [readings, readingDeviceFilter, readingValidityFilter],
  );

  const activeAlerts = useMemo(() => alerts.filter(a => !a.dismissed), [alerts]);

  const stats = useMemo(() => {
    const total = devices.length;
    const connected = devices.filter(d => getEffectiveStatus(d).key === "connected").length;
    const disconnectedOrError = devices.filter(d => {
      const k = getEffectiveStatus(d).key;
      return k === "disconnected" || k === "error";
    }).length;
    const linkedBatches = new Set(devices.map(d => d.batchId).filter(Boolean)).size;
    return { total, connected, disconnectedOrError, linkedBatches };
  }, [devices]);

  const btSupport = useMemo(() => describeTiltBluetoothSupport(), []);

  const openCreate = () => {
    setEditing(null);
    setFormError(null);
    setFormKind("tilt");
    setFormLabel("");
    setFormIdentifier("Red");
    setFormBatchId("none");
    setFormTimeoutMin("120");
    setFormExpectedIntervalMin("15");
    setFormGravityOffset("0");
    setFormTempOffset("0");
    setFormEnabled(true);
    setDialogOpen(true);
  };

  const openEdit = (d: FermentationDevice) => {
    setEditing(d);
    setFormError(null);
    setFormKind((d.kind === "manual" ? "tilt" : d.kind) as Exclude<DeviceKind, "manual">);
    setFormLabel(d.label);
    setFormIdentifier(d.identifier);
    setFormBatchId(d.batchId ?? "none");
    setFormTimeoutMin(String(d.disconnectTimeoutMinutes ?? 120));
    setFormExpectedIntervalMin(String(d.expectedIntervalMinutes ?? 15));
    setFormGravityOffset(String(d.gravityOffset ?? 0));
    setFormTempOffset(String(d.tempOffsetC ?? 0));
    setFormEnabled(d.enabled);
    setDialogOpen(true);
  };

  const openDetail = (d: FermentationDevice) => {
    setDetailTarget(d);
  };

  const handleSaveDevice = () => {
    const identifier = formIdentifier.trim();
    if (!identifier) {
      setFormError(formKind === "tilt" ? "Selecione a cor do Tilt." : "Informe o identificador do dispositivo.");
      return;
    }

    const duplicate = devices.find(
      d =>
        d.id !== editing?.id &&
        d.kind === formKind &&
        d.identifier.trim().toLowerCase() === identifier.toLowerCase(),
    );
    if (duplicate) {
      setFormError(`Já existe um ${KIND_LABELS[formKind]} cadastrado com o identificador "${identifier}".`);
      return;
    }

    const timeoutMin = Number(formTimeoutMin);
    if (!Number.isFinite(timeoutMin) || timeoutMin < 5 || timeoutMin > 1440) {
      setFormError("O tempo limite de desconexão deve estar entre 5 e 1440 minutos.");
      return;
    }

    const expectedIntervalMin = Number(formExpectedIntervalMin);
    if (!Number.isFinite(expectedIntervalMin) || expectedIntervalMin < 1 || expectedIntervalMin > 1440) {
      setFormError("O intervalo esperado de envio deve estar entre 1 e 1440 minutos.");
      return;
    }

    const gravityOffset = Number(formGravityOffset.replace(",", ".")) || 0;
    const tempOffsetC = Number(formTempOffset.replace(",", ".")) || 0;
    if (Math.abs(gravityOffset) > 0.05 || Math.abs(tempOffsetC) > 15) {
      setFormError("Offsets de calibração fora da faixa segura (±0.050 SG / ±15 °C).");
      return;
    }

    const label = formLabel.trim() || `${KIND_LABELS[formKind]} (${identifier})`;
    const nowIso = new Date().toISOString();

    const next: FermentationDevice = {
      ...(editing ?? {}),
      id: editing?.id ?? uid(),
      kind: formKind,
      label,
      identifier,
      color: formKind === "tilt" ? identifier : undefined,
      batchId: formBatchId === "none" ? undefined : formBatchId,
      disconnectTimeoutMinutes: Math.round(timeoutMin),
      expectedIntervalMinutes: Math.round(expectedIntervalMin),
      gravityOffset,
      tempOffsetC,
      enabled: formEnabled,
      status: editing?.status ?? "idle",
      createdAt: editing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    try {
      upsertDevice(next);
      toast.success(editing ? "Dispositivo atualizado" : "Dispositivo cadastrado");
      setDialogOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Erro ao salvar dispositivo.");
    }
  };

  const applyBatchLink = (device: FermentationDevice, batchId: string) => {
    try {
      upsertDevice({
        ...device,
        batchId: batchId === "none" ? undefined : batchId,
      });
      toast.success(batchId === "none" ? "Dispositivo desassociado do lote" : "Dispositivo associado ao lote");
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Não foi possível atualizar a associação do lote.");
    }
  };

  const handleBatchSelectChange = (device: FermentationDevice, nextBatchId: string) => {
    if (nextBatchId === "none" && device.batchId) {
      const currentBatch = batches.find(b => b.id === device.batchId);
      if (currentBatch && (currentBatch.status === "fermentacao" || currentBatch.status === "condicionamento")) {
        setUnlinkTarget(device);
        return;
      }
    }
    applyBatchLink(device, nextBatchId);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    try {
      removeDevice(deleteTarget.id);
      toast.success(`Dispositivo "${deleteTarget.label}" excluído`);
      setDeleteTarget(null);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Erro ao excluir dispositivo.");
    }
  };

  const clearDeviceError = (device: FermentationDevice) => {
    upsertDevice({
      ...device,
      lastError: undefined,
      status: device.lastSeen ? "connected" : "idle",
    });
    toast.success(`Erro limpo para "${device.label}"`);
  };

  const getDeviceReadings = (deviceId: string, limit = 50) => {
    return readings.filter(r => r.deviceId === deviceId).slice(0, limit);
  };

  const getBatchStatusLabel = (batchId?: string) => {
    if (!batchId) return { label: "Nenhum lote", variant: "secondary" as const };
    const batch = batches.find(b => b.id === batchId);
    if (!batch) return { label: "Lote não encontrado", variant: "destructive" as const };
    if (batch.status === "fermentacao" || batch.status === "condicionamento") {
      return { label: `Ativo (#${batch.number} ${batch.name})`, variant: "default" as const };
    }
    return { label: `Concluído (#${batch.number} ${batch.name})`, variant: "outline" as const };
  };

  return (
    <div className="space-y-6 pb-12 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Telemetria e Fermentação</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Central de Dispositivos</h1>
        </div>
        <SectionInfoButton sectionId="devices" />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleRefresh} disabled={isRefreshing || isLoading}>
            {isRefreshing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            Atualizar status
          </Button>
          <Button onClick={openCreate} className="bg-gradient-primary text-primary-foreground shadow-brew">
            <Plus className="h-4 w-4 mr-2" />Cadastrar dispositivo
          </Button>
        </div>
      </div>

      {pageError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Erro na Central de Dispositivos</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{pageError}</span>
            <Button size="sm" variant="outline" onClick={() => setPageError(null)}>Fechar</Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Bridge Status Panel */}
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Zap className="h-5 w-5 text-primary" />Status das Pontes (Bridges) - Etapa 3
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-3">
            {bridges.map(bridge => {
              const isRefreshing = bridgeRefreshing[bridge.name];
              const statusConfig = bridge.status === "online"
                ? { color: "text-emerald-600 dark:text-emerald-400", label: "Online", icon: <CheckCircle2 className="h-4 w-4" /> }
                : bridge.status === "offline"
                ? { color: "text-destructive", label: "Offline", icon: <WifiOff className="h-4 w-4" /> }
                : { color: "text-muted-foreground", label: "Desconhecido", icon: <Activity className="h-4 w-4 animate-pulse" /> };
              return (
                <div key={bridge.name} className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={statusConfig.color}>{statusConfig.icon}</span>
                      <div>
                        <div className="font-semibold text-foreground">{bridge.name}</div>
                        <div className="text-xs text-muted-foreground capitalize">{bridge.type.replace("_", " ")}</div>
                      </div>
                    </div>
                    <Badge variant={bridge.status === "online" ? "default" : bridge.status === "offline" ? "destructive" : "outline"}>
                      {statusConfig.label}
                    </Badge>
                  </div>
                  <Separator />
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <div className="text-xs text-muted-foreground">Dispositivos conectados</div>
                      <div className="font-mono font-semibold text-lg">{bridge.connectedDevices}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Última verificação</div>
                      <div className="font-mono text-xs">
                        {bridge.lastCheck ? new Date(bridge.lastCheck).toLocaleString(locale) : "Nunca"}
                      </div>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => handleBridgeRefresh(bridge.name)}
                    disabled={isRefreshing}
                  >
                    {isRefreshing ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4 mr-2" />
                    )}
                    Reconectar / Verificar
                  </Button>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Resumo */}
      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <Card key={i} className="shadow-card">
              <CardHeader className="pb-2"><Skeleton className="h-4 w-28" /></CardHeader>
              <CardContent><Skeleton className="h-8 w-12" /></CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="shadow-card">
            <CardHeader className="pb-2"><CardTitle className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Cadastrados</CardTitle></CardHeader>
            <CardContent><div className="text-2xl font-bold">{stats.total}</div></CardContent>
          </Card>
          <Card className="shadow-card">
            <CardHeader className="pb-2"><CardTitle className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Conectados</CardTitle></CardHeader>
            <CardContent><div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.connected}</div></CardContent>
          </Card>
          <Card className="shadow-card">
            <CardHeader className="pb-2"><CardTitle className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Desconectados / Erro</CardTitle></CardHeader>
            <CardContent><div className="text-2xl font-bold text-destructive">{stats.disconnectedOrError}</div></CardContent>
          </Card>
          <Card className="shadow-card">
            <CardHeader className="pb-2"><CardTitle className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Lotes Monitorados</CardTitle></CardHeader>
            <CardContent><div className="text-2xl font-bold">{stats.linkedBatches}</div></CardContent>
          </Card>
        </div>
      )}

      <Tabs defaultValue="devices" className="space-y-4">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="devices">Dispositivos ({devices.length})</TabsTrigger>
          <TabsTrigger value="readings">Leituras ({readings.length})</TabsTrigger>
          <TabsTrigger value="alerts">
            Alertas {activeAlerts.length > 0 ? `(${activeAlerts.length} ativos)` : `(${alerts.length})`}
          </TabsTrigger>
          <TabsTrigger value="adapters">Adaptadores (Etapa 3)</TabsTrigger>
          <TabsTrigger value="firmware">Firmware</TabsTrigger>
        </TabsList>

        <TabsContent value="devices" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(["all", "tilt", "ispindel", "rapt", "manual"] as const).map(k => (
                <Button
                  key={k}
                  size="sm"
                  variant={kindFilter === k ? "default" : "outline"}
                  onClick={() => setKindFilter(k)}
                >
                  {k === "all" ? "Todos os tipos" : KIND_LABELS[k]}
                </Button>
              ))}
            </div>
            <Select value={statusFilter} onValueChange={v => setStatusFilter(v as "all" | EffectiveStatusKey)}>
              <SelectTrigger className="w-full sm:w-52">
                <SelectValue placeholder="Filtrar estado" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os estados</SelectItem>
                <SelectItem value="connected">Conectados</SelectItem>
                <SelectItem value="idle">Aguardando dados</SelectItem>
                <SelectItem value="disconnected">Desconectados</SelectItem>
                <SelectItem value="error">Com erro</SelectItem>
                <SelectItem value="disabled">Desativados</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {isLoading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {[1, 2].map(i => (
                <Card key={i} className="shadow-card">
                  <CardHeader><Skeleton className="h-6 w-48" /></CardHeader>
                  <CardContent className="space-y-3">
                    <Skeleton className="h-20 w-full" />
                    <Skeleton className="h-9 w-full" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : filteredDevices.length === 0 ? (
            <Card className="shadow-card">
              <CardContent className="py-12 text-center space-y-3">
                <WifiOff className="h-10 w-10 mx-auto text-muted-foreground/60" />
                <div className="space-y-1">
                  <p className="font-medium text-foreground">
                    {devices.length === 0 ? "Nenhum dispositivo cadastrado" : "Nenhum dispositivo corresponde aos filtros"}
                  </p>
                  <p className="text-sm text-muted-foreground max-w-lg mx-auto">
                    {devices.length === 0
                      ? "Cadastre um Tilt Hydrometer, iSpindel ou RAPT Pill para associá-lo aos seus lotes e acompanhar gravidade, temperatura e alertas automaticamente."
                      : "Ajuste os filtros de tipo ou estado para visualizar seus dispositivos cadastrados."}
                  </p>
                </div>
                {devices.length === 0 ? (
                  <Button variant="outline" onClick={openCreate}>
                    <Plus className="h-4 w-4 mr-2" />Adicionar primeiro dispositivo
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => { setKindFilter("all"); setStatusFilter("all"); }}>
                    Limpar filtros
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card className="shadow-card">
              <CardContent className="p-0">
                <ScrollArea className="max-h-[600px]">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-24">Tipo</TableHead>
                        <TableHead className="w-36">Identificador</TableHead>
                        <TableHead>Label</TableHead>
                        <TableHead className="w-32">Status</TableHead>
                        <TableHead className="w-40">Última leitura</TableHead>
                        <TableHead className="w-32">Gravidade</TableHead>
                        <TableHead className="w-32">Temperatura</TableHead>
                        <TableHead className="w-24">Bateria</TableHead>
                        <TableHead className="w-24">RSSI</TableHead>
                        <TableHead className="w-40">Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredDevices.map(device => {
                        const status = getEffectiveStatus(device);
                        const linkedBatch = batches.find(b => b.id === device.batchId);
                        const batchStatus = getBatchStatusLabel(device.batchId);
                        return (
                          <TableRow key={device.id} className="cursor-pointer hover:bg-muted/50" onClick={() => openDetail(device)}>
                            <TableCell className="flex items-center gap-2">
                              {KIND_ICONS[device.kind]}
                              <Badge variant="outline" className="text-xs">{KIND_LABELS[device.kind]}</Badge>
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {device.kind === "tilt" && device.color ? (
                                <span className="capitalize">{device.color.toLowerCase()}</span>
                              ) : (
                                device.identifier
                              )}
                            </TableCell>
                            <TableCell className="font-medium truncate max-w-xs">{device.label}</TableCell>
                            <TableCell>
                              <Badge variant={status.variant} className="gap-1">
                                {status.icon} {status.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground font-mono">
                              {device.lastSeen ? new Date(device.lastSeen).toLocaleString(locale) : "Nunca"}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {device.lastGravity !== undefined ? `${device.lastGravity.toFixed(3)} SG` : "—"}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {device.lastTemperatureC !== undefined ? `${device.lastTemperatureC.toFixed(1)} °C` : "—"}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground font-mono">
                              {device.lastBatteryV !== undefined ? `${device.lastBatteryV.toFixed(2)}V` : "—"}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground font-mono">
                              {device.lastRssi !== undefined ? `${device.lastRssi} dBm` : "—"}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1.5">
                                <Button variant="ghost" size="icon" onClick={(e) => { e.stopPropagation(); openEdit(device); }} aria-label="Configurar">
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" onClick={(e) => { e.stopPropagation(); setDeleteTarget(device); }} aria-label="Excluir">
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

        <TabsContent value="readings" className="space-y-4">
          <Card className="shadow-card">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Activity className="h-5 w-5 text-primary" />Histórico de leituras dos dispositivos
              </CardTitle>
              <div className="flex flex-wrap gap-2">
                <Select value={readingDeviceFilter} onValueChange={setReadingDeviceFilter}>
                  <SelectTrigger className="w-full sm:w-48"><SelectValue placeholder="Dispositivo" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os dispositivos</SelectItem>
                    {devices.map(d => (
                      <SelectItem key={d.id} value={d.id}>{d.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={readingValidityFilter} onValueChange={v => setReadingValidityFilter(v as "all" | "valid" | "invalid")}>
                  <SelectTrigger className="w-full sm:w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas</SelectItem>
                    <SelectItem value="valid">Apenas válidas</SelectItem>
                    <SelectItem value="invalid">Inválidas</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              {filteredReadings.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Nenhuma leitura automática registrada para os filtros selecionados.
                </p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {filteredReadings.slice(0, 100).map(r => {
                    const dev = devices.find(d => d.id === r.deviceId);
                    const batch = r.batchId ? batches.find(b => b.id === r.batchId) : undefined;
                    return (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={r.valid ? "secondary" : "destructive"}>
                              {r.valid ? (dev?.label ?? KIND_LABELS[r.deviceKind]) : "Leitura inválida"}
                            </Badge>
                            {batch && (
                              <Link to={`/batches/${batch.id}`} className="text-xs text-primary underline">
                                #{batch.number} · {batch.name}
                              </Link>
                            )}
                            <span className="font-mono text-xs text-muted-foreground">
                              {new Date(r.timestamp).toLocaleString(locale)}
                            </span>
                          </div>
                          {!r.valid && r.invalidReason && (
                            <p className="text-xs text-destructive mt-1">{r.invalidReason}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 font-mono text-xs sm:text-sm">
                          <span>{r.gravity !== undefined ? `${r.gravity.toFixed(3)} SG` : "—"}</span>
                          <span>{r.temperatureC !== undefined ? `${r.temperatureC.toFixed(1)} °C` : "—"}</span>
                          {r.angle !== undefined && <span className="text-muted-foreground">{r.angle.toFixed(1)}°</span>}
                          {r.batteryV !== undefined && <span className="text-muted-foreground">{r.batteryV.toFixed(2)}V</span>}
                          {r.rssi !== undefined && <span className="text-muted-foreground">{r.rssi} dBm</span>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="alerts" className="space-y-4">
          <Card className="shadow-card">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Bell className="h-5 w-5 text-primary" />Histórico global de alertas
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-1">{NOTIFICATION_LIMITATION_NOTE}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={notifPermission === "unsupported" || notifPermission === "granted"}
                  onClick={async () => {
                    const res = await requestNotificationPermission();
                    setNotifPermission(res);
                    if (res === "granted") {
                      toast.success("Notificações locais ativadas (com a aplicação aberta).");
                    } else if (res === "denied") {
                      toast.error("Permissão bloqueada no navegador. Libere nas configurações do site se desejar notificações.");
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
                    : "Ativar notificações locais"}
                </Button>
                {notifPermission === "granted" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const res = sendTestLocalNotification();
                      if (!res.sent) toast.error(res.reason ?? "Falha ao enviar notificação de teste.");
                    }}
                  >
                    Testar notificação
                  </Button>
                )}
                {activeAlerts.length > 0 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      dismissAllAlerts();
                      toast.success("Todos os alertas ativos foram dispensados");
                    }}
                  >
                    Dispensar todos
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {alerts.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Nenhum alerta disparado até o momento. Configure os limites individuais na página de cada lote.
                </p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {alerts.map(ev => {
                    const batch = batches.find(b => b.id === ev.batchId);
                    return (
                      <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={ev.dismissed ? "secondary" : "destructive"}>
                              {formatAlertConditionLabel(ev.condition)}
                            </Badge>
                            {batch ? (
                              <Link to={`/batches/${batch.id}`} className="text-xs font-medium text-primary underline">
                                Lote #{batch.number} · {batch.name}
                              </Link>
                            ) : (
                              <span className="text-xs text-muted-foreground">Lote {ev.batchId}</span>
                            )}
                            <span className="text-xs text-muted-foreground">
                              {new Date(ev.triggeredAt).toLocaleString(locale)}
                            </span>
                          </div>
                          <p className={`text-xs mt-1 ${ev.dismissed ? "text-muted-foreground line-through" : "text-foreground"}`}>
                            {ev.message}
                          </p>
                        </div>
                        {!ev.dismissed && (
                          <Button size="sm" variant="ghost" onClick={() => dismissAlertEvent(ev.id)}>
                            Dispensar
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="adapters" className="space-y-4">
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Zap className="h-5 w-5 text-primary" />Pontos de entrada e adaptadores reais (Etapa 3)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-foreground">Motor de ingestão e ponte local prontos no cliente</p>
                  <p className="text-muted-foreground">
                    Os adaptadores normalizam payloads reais de Tilt Hydrometer, iSpindel e RAPT Pill via{" "}
                    <code className="font-mono">ingestDevicePayload</code> e o barramento{" "}
                    <code className="font-mono">window.__brewcraftDeviceBridge</code> / evento{" "}
                    <code className="font-mono">brewcraft-device-reading</code>, preservando o histórico sem segredos no frontend.
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-lg border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold flex items-center gap-1.5"><Bluetooth className="h-4 w-4 text-primary" />Tilt Hydrometer</span>
                    <Badge variant={btSupport.supported ? "default" : "outline"}>
                      {btSupport.supported ? "Web BLE disponível" : "Via ponte BLE"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{btSupport.detail}</p>
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Adaptador: normalizeTiltPayload / parseTiltIBeaconManufacturerData
                  </p>
                </div>

                <div className="rounded-lg border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold flex items-center gap-1.5"><Wifi className="h-4 w-4 text-primary" />iSpindel</span>
                    <Badge variant="outline">HTTP / UDP (Etapa 3)</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Recebe pacotes HTTP POST / UDP no serviço auxiliar (SPA estática não escuta portas de rede) e encaminha para o motor de fermentação com conversão °F/°C e Plato/SG.
                  </p>
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Adaptador: normalizeISpindelPayload
                  </p>
                </div>

                <div className="rounded-lg border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold flex items-center gap-1.5"><Radio className="h-4 w-4 text-primary" />RAPT Pill</span>
                    <Badge variant="outline">Proxy API (Etapa 3)</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Sincronização autenticada via serviço auxiliar/proxy na Etapa 3 para proteger credenciais OAuth/API fora do bundle do navegador.
                  </p>
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Adaptador: normalizeRaptPillPayload
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="firmware" className="space-y-4">
          {/* Device kind selector */}
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Package className="h-5 w-5 text-primary" />Gerenciamento de Firmware
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <Label className="text-sm">Tipo de dispositivo:</Label>
                  <Select value={firmwareKind} onValueChange={v => { setFirmwareKind(v as "tilt" | "ispindel" | "rapt"); setFirmwareTab("list"); }}>
                    <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tilt">Tilt Hydrometer</SelectItem>
                      <SelectItem value="ispindel">iSpindel</SelectItem>
                      <SelectItem value="rapt">RAPT Pill</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2 border-l pl-4">
                  <Button
                    variant={firmwareTab === "list" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFirmwareTab("list")}
                  >
                    <Package className="h-3.5 w-3.5 mr-1.5" />Lista
                  </Button>
                  <Button
                    variant={firmwareTab === "check" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFirmwareTab("check")}
                  >
                    <RefreshCwIcon className="h-3.5 w-3.5 mr-1.5" />Verificar atualizações
                  </Button>
                  <Button
                    variant={firmwareTab === "upload" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFirmwareTab("upload")}
                  >
                    <Upload className="h-3.5 w-3.5 mr-1.5" />Enviar firmware
                  </Button>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  {firmwareError && (
                    <Badge variant="destructive" className="gap-1">
                      <AlertCircle className="h-3 w-3" />{firmwareError}
                    </Badge>
                  )}
                  <Button variant="outline" size="sm" onClick={fetchFirmwares} disabled={firmwareLoading}>
                    {firmwareLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>

              {firmwareTab === "list" && (
                <div className="space-y-4">
                  {firmwareLoading ? (
                    <div className="flex justify-center py-8">
                      <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    </div>
                  ) : firmwares.length === 0 ? (
                    <Alert variant="outline">
                      <Package className="h-4 w-4" />
                      <AlertTitle>Nenhum firmware encontrado</AlertTitle>
                      <AlertDescription>
                        Não há versões de firmware cadastradas para {KIND_LABELS[firmwareKind]}. Use a aba "Enviar firmware" para adicionar a primeira versão.
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <ScrollArea className="max-h-[500px]">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/50">
                            <TableHead className="w-32">Versão</TableHead>
                            <TableHead className="w-40">Dispositivo</TableHead>
                            <TableHead className="w-40">Data</TableHead>
                            <TableHead>Changelog</TableHead>
                            <TableHead className="w-32">Status</TableHead>
                            <TableHead className="w-48">Ações</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {firmwares.map((fw: FirmwareManifest) => (
                            <TableRow key={fw.version}>
                              <TableCell className="font-mono font-medium">
                                <Badge variant="outline">{fw.version}</Badge>
                              </TableCell>
                              <TableCell className="text-sm">
                                {fw.deviceModel || "Universal"}
                                {fw.deviceId && <span className="text-xs text-muted-foreground ml-2">({fw.deviceId})</span>}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground font-mono">
                                {fw.createdAt ? new Date(fw.createdAt).toLocaleString(locale) : "—"}
                              </TableCell>
                              <TableCell className="text-sm max-w-xs truncate">
                                {fw.changelog || "—"}
                              </TableCell>
                              <TableCell>
                                <Badge variant={
                                  fw.isLatest ? "default" :
                                  fw.deprecated ? "secondary" : "outline"
                                } className="gap-1">
                                  {fw.isLatest && <CheckCircle className="h-3 w-3" />}
                                  {fw.isLatest ? "Atual" : fw.deprecated ? "Depreciado" : "Disponível"}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-1.5">
                                  <Button variant="ghost" size="icon" onClick={() => handleCheckUpdate(fw.deviceId || "")} aria-label="Verificar atualização">
                                    <RefreshCwIcon className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon" onClick={() => handleTriggerUpdate(fw.deviceId || "")} aria-label="Iniciar atualização OTA">
                                    <Cloud className="h-3.5 w-3.5" />
                                  </Button>
                                  {otaProgress[fw.deviceId] && (
                                    <Badge variant="outline" className="text-xs gap-1">
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                      {otaProgress[fw.deviceId].progress || 0}%
                                    </Badge>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </ScrollArea>
                  )}
                </div>
              )}

              {firmwareTab === "check" && (
                <div className="space-y-4">
                  <Card className="border-border/50">
                    <CardContent className="pt-4">
                      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
                        <div>
                          <h4 className="font-semibold">Verificar atualizações por dispositivo</h4>
                          <p className="text-xs text-muted-foreground">Selecione um dispositivo cadastrado para verificar se há firmware mais recente disponível.</p>
                        </div>
                        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                          {devices.filter(d => d.kind === firmwareKind).map(device => (
                            <Button
                              key={device.id}
                              variant="outline"
                              size="sm"
                              onClick={() => handleCheckUpdate(device.id)}
                              disabled={firmwareLoading}
                            >
                              {device.label} ({device.identifier})
                            </Button>
                          ))}
                          {devices.filter(d => d.kind === firmwareKind).length === 0 && (
                            <Badge variant="outline">Nenhum dispositivo {KIND_LABELS[firmwareKind]} cadastrado</Badge>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}

              {firmwareTab === "upload" && (
                <form onSubmit={handleUploadFirmware} className="space-y-4">
                  <Card className="border-border/50">
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <Upload className="h-5 w-5 text-primary" />Enviar novo firmware
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4 pt-0">
                      <div className="space-y-1.5">
                        <Label>Arquivo de firmware (.bin, .hex, .elf)</Label>
                        <Input
                          type="file"
                          accept=".bin,.hex,.elf"
                          onChange={e => setUploadFile(e.target.files?.[0] ?? null)}
                          disabled={firmwareLoading}
                        />
                        {uploadFile && (
                          <p className="text-xs text-muted-foreground">Selecionado: {uploadFile.name} ({Math.round(uploadFile.size / 1024)} KB)</p>
                        )}
                      </div>

                      {firmwareKind !== "rapt" && (
                        <div className="space-y-1.5">
                          <Label>Manifesto do firmware (JSON)</Label>
                          <p className="text-xs text-muted-foreground">
                            Obrigatório para Tilt e iSpindel. Inclua version, deviceModel, changelog, checksum, etc.
                          </p>
                          <ScrollArea className="max-h-48">
                            <textarea
                              className="w-full font-mono text-xs p-2 rounded border border-input bg-background"
                              rows={10}
                              placeholder={`{
  "version": "1.2.3",
  "deviceModel": "iSpindel 7.0",
  "changelog": "Melhorias na estabilidade WiFi",
  "checksum": "sha256:...",
  "minHardwareVersion": "7.0",
  "releaseDate": "2024-01-15"
}`}
                              onChange={e => {
                                try {
                                  setUploadManifest(JSON.parse(e.target.value));
                                } catch {
                                  setUploadManifest(null);
                                }
                              }}
                              defaultValue={uploadManifest ? JSON.stringify(uploadManifest, null, 2) : ""}
                              disabled={firmwareLoading}
                            />
                          </ScrollArea>
                          {uploadManifest && (
                            <p className="text-xs text-emerald-600 dark:text-emerald-400">Manifesto válido ✓</p>
                          )}
                        </div>
                      )}

                      <div className="flex justify-end gap-2 pt-2">
                        <Button type="button" variant="outline" onClick={() => { setUploadFile(null); setUploadManifest(null); }}>
                          Limpar
                        </Button>
                        <Button type="submit" disabled={firmwareLoading || !uploadFile}>
                          {firmwareLoading ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                              Enviando...
                            </>
                          ) : (
                            <>
                              <Upload className="h-3.5 w-3.5 mr-1.5" />
                              Enviar firmware
                            </>
                          )}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </form>
              )}

              {/* OTA Progress Panel */}
              {Object.keys(otaProgress).length > 0 && (
                <Card className="border-primary/30 bg-primary/5">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <RotateCcw className="h-5 w-5 text-primary" />Atualizações OTA em andamento
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {Object.entries(otaProgress).map(([deviceId, prog]) => (
                      <div key={deviceId} className="space-y-1.5 p-3 rounded-lg border border-border bg-background">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Badge variant={
                              prog.status === "success" ? "default" :
                              prog.status === "failed" ? "destructive" :
                              prog.status === "rollback" ? "secondary" : "outline"
                            } className="gap-1">
                              {prog.status === "downloading" && <Download className="h-3 w-3" />}
                              {prog.status === "flashing" && <Wrench className="h-3 w-3" />}
                              {prog.status === "verifying" && <CheckCircle className="h-3 w-3" />}
                              {prog.status === "success" && <CheckCircle2 className="h-3 w-3" />}
                              {prog.status === "failed" && <AlertCircle className="h-3 w-3" />}
                              {prog.status === "rollback" && <RotateCcw className="h-3 w-3" />}
                              {prog.status || "Iniciando..."}
                            </Badge>
                            <span className="text-sm font-mono text-muted-foreground">Device: {deviceId}</span>
                          </div>
                          {prog.error && (
                            <Badge variant="destructive" className="text-xs">{prog.error}</Badge>
                          )}
                        </div>
                        {(prog.status === "downloading" || prog.status === "flashing") && prog.progress !== undefined && (
                          <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary transition-all duration-300"
                              style={{ width: `${Math.min(100, Math.max(0, prog.progress))}%` }}
                            />
                          </div>
                        )}
                        {prog.status === "failed" && prog.rollback && (
                          <Badge variant="secondary" className="text-xs">Rollback automático iniciado</Badge>
                        )}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modal Cadastro / Edição */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings2 className="h-5 w-5 text-primary" />
              {editing ? "Configurar dispositivo" : "Cadastrar dispositivo"}
            </DialogTitle>
            <DialogDescription>
              Configure o dispositivo de fermentação e associe-o a um lote ativo. Nenhum token ou segredo é armazenado no navegador.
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
              <Label>Tipo de dispositivo</Label>
              <Select
                value={formKind}
                onValueChange={val => {
                  const k = val as Exclude<DeviceKind, "manual">;
                  setFormKind(k);
                  setFormError(null);
                  if (k === "tilt" && !TILT_COLORS.some(c => c.value === formIdentifier)) {
                    setFormIdentifier("Red");
                  } else if (k !== "tilt" && TILT_COLORS.some(c => c.value === formIdentifier)) {
                    setFormIdentifier("");
                  }
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tilt">Tilt Hydrometer (Bluetooth / Ponte BLE)</SelectItem>
                  <SelectItem value="ispindel">iSpindel (HTTP / UDP via serviço auxiliar)</SelectItem>
                  <SelectItem value="rapt">RAPT Pill (API oficial via serviço auxiliar)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Nome de exibição</Label>
              <Input
                value={formLabel}
                onChange={e => setFormLabel(e.target.value)}
                placeholder={formKind === "tilt" ? "Ex: Tilt Fermentador 1" : "Ex: iSpindel Inox"}
              />
            </div>

            {formKind === "tilt" ? (
              <div className="space-y-1.5">
                <Label>Cor do Tilt</Label>
                <Select value={formIdentifier} onValueChange={setFormIdentifier}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TILT_COLORS.map(c => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>Identificador do dispositivo</Label>
                <Input
                  value={formIdentifier}
                  onChange={e => setFormIdentifier(e.target.value)}
                  placeholder={formKind === "ispindel" ? "Ex: iSpindel001" : "Ex: RAPT-Pill-MAC ou ID"}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Lote associado</Label>
              <Select value={formBatchId} onValueChange={setFormBatchId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nenhum lote</SelectItem>
                  {batches.map(b => (
                    <SelectItem key={b.id} value={b.id}>#{b.number} · {b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Intervalo esperado (min)</Label>
                <Input
                  type="number"
                  min={1}
                  max={1440}
                  value={formExpectedIntervalMin}
                  onChange={e => setFormExpectedIntervalMin(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Timeout desconexão (min)</Label>
                <Input
                  type="number"
                  min={5}
                  max={1440}
                  value={formTimeoutMin}
                  onChange={e => setFormTimeoutMin(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Calibração gravidade (SG)</Label>
                <Input
                  type="number"
                  step="0.001"
                  value={formGravityOffset}
                  onChange={e => setFormGravityOffset(e.target.value)}
                  placeholder="0.000"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Calibração temperatura (°C)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={formTempOffset}
                  onChange={e => setFormTempOffset(e.target.value)}
                  placeholder="0.0"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <div className="text-sm font-medium">Dispositivo ativo</div>
                <div className="text-xs text-muted-foreground">Aceitar leituras e monitorar desconexão</div>
              </div>
              <Switch checked={formEnabled} onCheckedChange={setFormEnabled} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button>
            <Button onClick={handleSaveDevice}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Device Detail Modal */}
      <Dialog open={Boolean(detailTarget)} onOpenChange={open => { if (!open) setDetailTarget(null); }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          {detailTarget && (
            <>
              <DialogHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {KIND_ICONS[detailTarget.kind]}
                    <DialogTitle className="flex items-center gap-2">
                      {detailTarget.label}
                      <Badge variant="outline" className="ml-2">{KIND_LABELS[detailTarget.kind]}</Badge>
                    </DialogTitle>
                  </div>
                  <Badge variant={getEffectiveStatus(detailTarget).variant}>
                    {getEffectiveStatus(detailTarget).icon} {getEffectiveStatus(detailTarget).label}
                  </Badge>
                </div>
                <DialogDescription>
                  Identificador: <span className="font-mono">{detailTarget.identifier}</span>{" "}
                  {detailTarget.batchId && (
                    <>
                      | Lote: <Link to={`/batches/${detailTarget.batchId}`} className="text-primary underline">
                        #{batches.find(b => b.id === detailTarget.batchId)?.number} {batches.find(b => b.id === detailTarget.batchId)?.name}
                      </Link>
                    </>
                  )}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 rounded-lg border border-border bg-muted/30 p-4">
                  <div>
                    <div className="text-xs text-muted-foreground">Última gravidade</div>
                    <div className="font-mono font-semibold text-lg">
                      {detailTarget.lastGravity !== undefined ? `${detailTarget.lastGravity.toFixed(3)} SG` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Temperatura</div>
                    <div className="font-mono font-semibold text-lg">
                      {detailTarget.lastTemperatureC !== undefined ? `${detailTarget.lastTemperatureC.toFixed(1)} °C` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Bateria</div>
                    <div className="font-mono font-semibold text-lg">
                      {detailTarget.lastBatteryV !== undefined ? `${detailTarget.lastBatteryV.toFixed(2)}V` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">RSSI</div>
                    <div className="font-mono font-semibold text-lg">
                      {detailTarget.lastRssi !== undefined ? `${detailTarget.lastRssi} dBm` : "—"}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Lote associado</Label>
                  <Select
                    value={detailTarget.batchId ?? "none"}
                    onValueChange={val => handleBatchSelectChange(detailTarget!, val)}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Nenhum lote</SelectItem>
                      {batches.map(b => (
                        <SelectItem key={b.id} value={b.id}>#{b.number} · {b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Calibração gravidade (SG)</Label>
                    <Input
                      type="number"
                      step="0.001"
                      value={String(detailTarget.gravityOffset ?? 0)}
                      onChange={e => upsertDevice({ ...detailTarget, gravityOffset: Number(e.target.value.replace(",", ".")) || 0 })}
                      placeholder="0.000"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Calibração temperatura (°C)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={String(detailTarget.tempOffsetC ?? 0)}
                      onChange={e => upsertDevice({ ...detailTarget, tempOffsetC: Number(e.target.value.replace(",", ".")) || 0 })}
                      placeholder="0.0"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-md border border-border p-3">
                  <div>
                    <div className="text-sm font-medium">Dispositivo ativo</div>
                    <div className="text-xs text-muted-foreground">Aceitar leituras e monitorar desconexão</div>
                  </div>
                  <Switch
                    checked={detailTarget.enabled}
                    onCheckedChange={checked => upsertDevice({ ...detailTarget, enabled: checked })}
                  />
                </div>

                <Separator />

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <History className="h-5 w-5 text-primary" />
                    <h3 className="font-semibold">Histórico de leituras (últimas 50)</h3>
                  </div>
                </div>

                <ScrollArea className="max-h-64">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-40">Data/Hora</TableHead>
                        <TableHead className="w-32">Gravidade</TableHead>
                        <TableHead className="w-32">Temperatura</TableHead>
                        <TableHead className="w-24">Bateria</TableHead>
                        <TableHead className="w-24">RSSI</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="w-28">Fonte</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {getDeviceReadings(detailTarget.id, 50).map(r => (
                        <TableRow key={r.id}>
                          <TableCell className="text-xs font-mono text-muted-foreground">
                            {new Date(r.timestamp).toLocaleString(locale)}
                          </TableCell>
                          <TableCell className="font-mono text-sm">
                            {r.gravity !== undefined ? `${r.gravity.toFixed(3)} SG` : "—"}
                          </TableCell>
                          <TableCell className="font-mono text-sm">
                            {r.temperatureC !== undefined ? `${r.temperatureC.toFixed(1)} °C` : "—"}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground font-mono">
                            {r.batteryV !== undefined ? `${r.batteryV.toFixed(2)}V` : "—"}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground font-mono">
                            {r.rssi !== undefined ? `${r.rssi} dBm` : "—"}
                          </TableCell>
                          <TableCell>
                            <Badge variant={r.valid ? "secondary" : "destructive"}>
                              {r.valid ? "Válida" : "Inválida"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs capitalize">{r.source}</TableCell>
                        </TableRow>
                      ))}
                      {getDeviceReadings(detailTarget.id, 50).length === 0 && (
                        <TableRow>
                          <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                            Nenhuma leitura registrada para este dispositivo.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </ScrollArea>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setDetailTarget(null)}>Fechar</Button>
                <Button variant="outline" onClick={() => { setDetailTarget(null); openEdit(detailTarget); }}>
                  <Pencil className="h-3.5 w-3.5 mr-1.5" />Editar
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => { setDetailTarget(null); setDeleteTarget(detailTarget!); }}
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1.5" />Remover dispositivo
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmação de desassociação de lote ativo */}
      <Dialog open={Boolean(unlinkTarget)} onOpenChange={open => { if (!open) setUnlinkTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Desassociar dispositivo do lote</DialogTitle>
            <DialogDescription>
              O dispositivo <b>{unlinkTarget?.label}</b> está associado a um lote em andamento. Desassociá-lo interromperá o registro de novas leituras automáticas nesse lote, mas preservará todo o histórico já gravado.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUnlinkTarget(null)}>Cancelar</Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (unlinkTarget) {
                  applyBatchLink(unlinkTarget, "none");
                  setUnlinkTarget(null);
                }
              }}
            >
              Desassociar lote
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmação de exclusão */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir dispositivo</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir <b>{deleteTarget?.label}</b>? As medições já gravadas nos lotes não serão apagadas.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmDelete}>Excluir dispositivo</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
