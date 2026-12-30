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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Plus,
  Pencil,
  Trash2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Copy,
  RefreshCw,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Bell,
  BellOff,
  Send,
  Shield,
  Eye,
  EyeOff,
  Key,
  RotateCcw,
  Trash,
  Search,
  Filter,
  MoreHorizontal,
  Menu,
  X,
  Link2,
  Link2Off,
  Zap,
  Database,
  Activity,
  Clock,
  Wifi,
  WifiOff,
  Globe,
} from "lucide-react";
import { toast } from "sonner";
import {
  readWebhooks,
  writeWebhooks,
  upsertWebhook,
  removeWebhook,
  readDeliveries,
  writeDeliveries,
  getDeliveriesForWebhook,
  clearDeliveries,
} from "@/lib/webhook-persistence";
import {
  apiClient,
  type Webhook,
  type WebhookEvent,
  type WebhookDelivery,
  type TestWebhookRequest,
  type TestWebhookResponse,
  getEventCategories,
  getEventLabel,
  getAllEvents,
  validateUrl,
  generateSecret,
  generateId,
} from "@/lib/api-client";
import { useSettings } from "@/lib/settings";
import { SectionInfoButton } from "@/components/SectionInfoButton";

const EVENT_CATEGORIES = getEventCategories();
const ALL_EVENTS = getAllEvents();

function getStatusConfig(webhook: Webhook) {
  if (!webhook.enabled) {
    return { label: "Inativo", variant: "secondary" as const, icon: <Zap className="h-3 w-3" />, color: "text-muted-foreground" };
  }
  if (webhook.consecutiveFailures >= 10) {
    return { label: "Erro (desabilitado)", variant: "destructive" as const, icon: <AlertTriangle className="h-3 w-3" />, color: "text-destructive" };
  }
  if (webhook.lastDeliveryStatus === "failed") {
    return { label: "Falha", variant: "destructive" as const, icon: <XCircle className="h-3 w-3" />, color: "text-destructive" };
  }
  if (webhook.lastDeliveryStatus === "pending") {
    return { label: "Pendente", variant: "outline" as const, icon: <Clock className="h-3 w-3" />, color: "text-amber-600" };
  }
  if (webhook.lastDeliveryStatus === "success") {
    return { label: "Ativo", variant: "default" as const, icon: <CheckCircle2 className="h-3 w-3" />, color: "text-emerald-600" };
  }
  return { label: "Nunca enviado", variant: "outline" as const, icon: <Activity className="h-3 w-3" />, color: "text-muted-foreground" };
}

function formatDate(value: string | undefined, locale: string) {
  if (!value) return "Nunca";
  const date = new Date(value);
  return date.toLocaleString(locale);
}

function formatRelativeTime(value: string | undefined, locale: string) {
  if (!value) return "Nunca";
  const date = new Date(value);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "Agora mesmo";
  if (diffMins < 60) return `Há ${diffMins} min`;
  if (diffHours < 24) return `Há ${diffHours}h`;
  if (diffDays < 7) return `Há ${diffDays}d`;
  return date.toLocaleDateString(locale);
}

async function generateExampleSignature(secret: string): Promise<string> {
  const payload = JSON.stringify({ test: "payload" });
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const hashArray = Array.from(new Uint8Array(signature));
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256=${hashHex}`;
}

export default function WebhooksPage() {
  const [settings] = useSettings();
  const locale = settings.language || "pt-BR";
  const isEnglish = locale.startsWith("en");

  const t = (pt: string, en: string) => (isEnglish ? en : pt);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [testDialogOpen, setTestDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Webhook | null>(null);
  const [editing, setEditing] = useState<Webhook | null>(null);
  const [detailTarget, setDetailTarget] = useState<Webhook | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [formName, setFormName] = useState("");
  const [formUrl, setFormUrl] = useState("");
  const [formEvents, setFormEvents] = useState<WebhookEvent[]>([]);
  const [formEnabled, setFormEnabled] = useState(true);
  const [formSecret, setFormSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [newWebhookSecret, setNewWebhookSecret] = useState("");

  const [testEvent, setTestEvent] = useState<WebhookEvent>("recipe.created");
  const [testPayload, setTestPayload] = useState("");
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState<TestWebhookResponse | null>(null);
  const [testingWebhookId, setTestingWebhookId] = useState<string | null>(null);

  const [detailDeliveries, setDetailDeliveries] = useState<WebhookDelivery[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [exampleSignature, setExampleSignature] = useState("");

  useEffect(() => {
    const loadSnapshot = () => {
      try {
        setWebhooks(readWebhooks());
        setPageError(null);
      } catch (err) {
        setPageError(err instanceof Error ? err.message : "Erro ao carregar webhooks.");
      } finally {
        setIsLoading(false);
      }
    };

    const timer = window.setTimeout(() => {
      loadSnapshot();
      setIsLoading(false);
    }, 60);

    window.addEventListener("brewfather-webhooks-change", loadSnapshot);
    window.addEventListener("storage", loadSnapshot);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("brewfather-webhooks-change", loadSnapshot);
      window.removeEventListener("storage", loadSnapshot);
    };
  }, []);

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    try {
      setWebhooks(readWebhooks());
      toast.success(t("Status dos webhooks atualizado", "Webhook status refreshed"));
    } catch (err) {
      setPageError(err instanceof Error ? err.message : t("Falha ao atualizar status", "Failed to refresh status"));
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 180);
    }
  }, [t]);

  const openCreate = useCallback(() => {
    setEditing(null);
    setFormError(null);
    setFormName("");
    setFormUrl("");
    setFormEvents([]);
    setFormEnabled(true);
    const secret = generateSecret();
    setFormSecret(secret);
    setNewWebhookSecret(secret);
    setShowSecret(true);
    setDialogOpen(true);
  }, []);

  const openEdit = useCallback((webhook: Webhook) => {
    setEditing(webhook);
    setFormError(null);
    setFormName(webhook.name);
    setFormUrl(webhook.url);
    setFormEvents(webhook.events);
    setFormEnabled(webhook.enabled);
    setFormSecret(webhook.secret);
    setShowSecret(false);
    setNewWebhookSecret("");
    setDialogOpen(true);
  }, []);

  const openDetail = useCallback(async (webhook: Webhook) => {
    setDetailTarget(webhook);
    setDetailLoading(true);
    try {
      const data = getDeliveriesForWebhook(webhook.id, 50);
      setDetailDeliveries(data);
      const sig = await generateExampleSignature(webhook.secret);
      setExampleSignature(sig);
    } catch (err) {
      toast.error(t("Erro ao carregar histórico", "Failed to load history"));
    } finally {
      setDetailLoading(false);
    }
  }, [t]);

  const handleSaveWebhook = useCallback(() => {
    const urlValidation = validateUrl(formUrl.trim());
    if (!urlValidation.valid) {
      setFormError(urlValidation.error || t("URL inválida", "Invalid URL"));
      return;
    }

    if (!formName.trim()) {
      setFormError(t("Informe um nome para o webhook", "Provide a name for the webhook"));
      return;
    }

    if (formEvents.length === 0) {
      setFormError(t("Selecione pelo menos um evento", "Select at least one event"));
      return;
    }

    const duplicate = webhooks.find(
      (w) => w.id !== editing?.id && w.url.trim().toLowerCase() === formUrl.trim().toLowerCase()
    );
    if (duplicate) {
      setFormError(t("Já existe um webhook cadastrado com esta URL", "A webhook with this URL already exists"));
      return;
    }

    const nowIso = new Date().toISOString();
    const next: Webhook = {
      ...(editing ?? {}),
      id: editing?.id ?? generateId(),
      name: formName.trim(),
      url: formUrl.trim(),
      events: formEvents,
      secret: editing?.secret ?? formSecret,
      enabled: formEnabled,
      createdAt: editing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      consecutiveFailures: editing?.consecutiveFailures ?? 0,
      lastDeliveryAt: editing?.lastDeliveryAt,
      lastDeliveryStatus: editing?.lastDeliveryStatus,
    };

    try {
      upsertWebhook(next);
      toast.success(editing ? t("Webhook atualizado", "Webhook updated") : t("Webhook cadastrado", "Webhook created"));
      setDialogOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("Erro ao salvar webhook", "Error saving webhook"));
    }
  }, [formName, formUrl, formEvents, formEnabled, formSecret, editing, webhooks, t]);

  const confirmDelete = useCallback(() => {
    if (!deleteTarget) return;
    try {
      removeWebhook(deleteTarget.id);
      clearDeliveries(deleteTarget.id);
      toast.success(t(`Webhook "${deleteTarget.name}" excluído`, `Webhook "${deleteTarget.name}" deleted`));
      setDeleteTarget(null);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : t("Erro ao excluir webhook", "Error deleting webhook"));
    }
  }, [deleteTarget, t]);

  const handleTestWebhook = useCallback(async (webhookId: string) => {
    setTestingWebhookId(webhookId);
    setTestEvent("recipe.created");
    setTestPayload(JSON.stringify({ test: true, timestamp: new Date().toISOString() }, null, 2));
    setTestResult(null);
    setTestDialogOpen(true);
  }, []);

  const handleSendTest = useCallback(async () => {
    if (!testingWebhookId) return;
    setTestLoading(true);
    try {
      let payload: unknown;
      try {
        payload = JSON.parse(testPayload);
      } catch {
        payload = { raw: testPayload };
      }
      const request: TestWebhookRequest = { event: testEvent, payload };
      const result = await apiClient.testWebhook(testingWebhookId, request);
      setTestResult(result);
      toast.success(result.success ? t("Teste enviado com sucesso", "Test sent successfully") : t("Teste falhou", "Test failed"));
    } catch (err) {
      setTestResult({ success: false, error: err instanceof Error ? err.message : t("Erro desconhecido", "Unknown error") });
      toast.error(t("Erro ao enviar teste", "Error sending test"));
    } finally {
      setTestLoading(false);
    }
  }, [testingWebhookId, testEvent, testPayload, t]);

  const handleRegenerateSecret = useCallback(async (webhook: Webhook) => {
    try {
      const result = await apiClient.regenerateSecret(webhook.id);
      upsertWebhook({ ...webhook, secret: result.secret });
      toast.success(t("Segredo regenerado", "Secret regenerated"));
      openDetail(webhook);
    } catch (err) {
      toast.error(t("Erro ao regenerar segredo", "Error regenerating secret"));
    }
  }, [t, openDetail]);

  const handleRetryFailed = useCallback(async (webhook: Webhook) => {
    try {
      const result = await apiClient.retryFailedDeliveries(webhook.id);
      toast.success(t(`${result.retried} entregas reenviadas`, `${result.retried} deliveries retried`));
      openDetail(webhook);
    } catch (err) {
      toast.error(t("Erro ao reenviar falhas", "Error retrying failed deliveries"));
    }
  }, [t, openDetail]);

  const handleClearHistory = useCallback(async (webhook: Webhook) => {
    try {
      await apiClient.clearDeliveryHistory(webhook.id);
      clearDeliveries(webhook.id);
      toast.success(t("Histórico limpo", "History cleared"));
      openDetail(webhook);
    } catch (err) {
      toast.error(t("Erro ao limpar histórico", "Error clearing history"));
    }
  }, [t, openDetail]);

  const handleCopySecret = useCallback((secret: string) => {
    navigator.clipboard.writeText(secret);
    toast.success(t("Segredo copiado", "Secret copied"));
  }, [t]);

  const handleCopyUrl = useCallback((url: string) => {
    navigator.clipboard.writeText(url);
    toast.success(t("URL copiada", "URL copied"));
  }, [t]);

  const stats = useMemo(() => {
    const total = webhooks.length;
    const active = webhooks.filter((w) => w.enabled && w.consecutiveFailures < 10).length;
    const errors = webhooks.filter((w) => w.consecutiveFailures >= 10).length;
    const inactive = webhooks.filter((w) => !w.enabled).length;
    return { total, active, errors, inactive };
  }, [webhooks]);

  const filteredWebhooks = useMemo(() => webhooks, [webhooks]);

  return (
    <div className="space-y-6 pb-12 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">{t("Integrações", "Integrations")}</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground">{t("Gerenciamento de Webhooks", "Webhook Management")}</h1>
        </div>
        <SectionInfoButton sectionId="webhooks" />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleRefresh} disabled={isRefreshing || isLoading}>
            {isRefreshing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            {t("Atualizar", "Refresh")}
          </Button>
          <Button onClick={openCreate} className="bg-gradient-primary text-primary-foreground shadow-brew">
            <Plus className="h-4 w-4 mr-2" />{t("Adicionar webhook", "Add webhook")}
          </Button>
        </div>
      </div>

      {pageError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("Erro nos Webhooks", "Webhooks Error")}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{pageError}</span>
            <Button size="sm" variant="outline" onClick={() => setPageError(null)}>
              {t("Fechar", "Close")}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="shadow-card">
          <CardHeader className="pb-2"><CardTitle className="text-xs uppercase tracking-[0.12em] text-muted-foreground">{t("Total", "Total")}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{stats.total}</div></CardContent>
        </Card>
        <Card className="shadow-card">
          <CardHeader className="pb-2"><CardTitle className="text-xs uppercase tracking-[0.12em] text-muted-foreground">{t("Ativos", "Active")}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.active}</div></CardContent>
        </Card>
        <Card className="shadow-card">
          <CardHeader className="pb-2"><CardTitle className="text-xs uppercase tracking-[0.12em] text-muted-foreground">{t("Com Erro", "Errors")}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-destructive">{stats.errors}</div></CardContent>
        </Card>
        <Card className="shadow-card">
          <CardHeader className="pb-2"><CardTitle className="text-xs uppercase tracking-[0.12em] text-muted-foreground">{t("Inativos", "Inactive")}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-muted-foreground">{stats.inactive}</div></CardContent>
        </Card>
      </div>

      <Card className="shadow-card">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full mb-4" />
              ))}
            </div>
          ) : filteredWebhooks.length === 0 ? (
            <CardContent className="py-12 text-center space-y-3">
              <Globe className="h-10 w-10 mx-auto text-muted-foreground/60" />
              <div className="space-y-1">
                <p className="font-medium text-foreground">{t("Nenhum webhook cadastrado", "No webhooks registered")}</p>
                <p className="text-sm text-muted-foreground max-w-lg mx-auto">
                  {t(
                    "Configure webhooks para receber notificações em tempo real sobre eventos de receitas, lotes, inventário, fermentação e temporizadores.",
                    "Configure webhooks to receive real-time notifications about recipe, batch, inventory, fermentation, and timer events."
                  )}
                </p>
              </div>
              <Button variant="outline" onClick={openCreate}>
                <Plus className="h-4 w-4 mr-2" />{t("Adicionar primeiro webhook", "Add first webhook")}
              </Button>
            </CardContent>
          ) : (
            <ScrollArea className="max-h-[600px]">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-8"><input type="checkbox" className="h-4 w-4 rounded border-border" /></TableHead>
                    <TableHead>{t("Nome", "Name")}</TableHead>
                    <TableHead className="w-60">{t("URL", "URL")}</TableHead>
                    <TableHead className="w-80">{t("Eventos", "Events")}</TableHead>
                    <TableHead className="w-48">{t("Status", "Status")}</TableHead>
                    <TableHead className="w-48">{t("Último envio", "Last delivery")}</TableHead>
                    <TableHead className="w-36">{t("Falhas", "Failures")}</TableHead>
                    <TableHead className="w-60">{t("Ações", "Actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredWebhooks.map((webhook) => {
                    const status = getStatusConfig(webhook);
                    const eventBadges = webhook.events.slice(0, 3).map((event) => (
                      <Badge key={event} variant="outline" className="mr-1 mb-1 text-xs">
                        {getEventLabel(event)}
                      </Badge>
                    ));
                    const moreEvents = webhook.events.length > 3 ? (
                      <Badge variant="secondary" className="text-xs">
                        +{webhook.events.length - 3}
                      </Badge>
                    ) : null;

                    return (
                      <TableRow key={webhook.id} className="cursor-pointer hover:bg-muted/50" onClick={() => openDetail(webhook)}>
                        <TableCell className="flex items-center">
                          <input type="checkbox" className="h-4 w-4 rounded border-border" />
                        </TableCell>
                        <TableCell className="font-medium truncate max-w-xs">{webhook.name}</TableCell>
                        <TableCell className="font-mono text-sm truncate max-w-[200px]">
                          <a href={webhook.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-primary hover:underline">
                            <ExternalLink className="h-3 w-3" />
                            {webhook.url}
                          </a>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {eventBadges}
                            {moreEvents}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={status.variant} className="gap-1">
                            {status.icon} {status.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground font-mono">
                          {webhook.lastDeliveryAt ? formatRelativeTime(webhook.lastDeliveryAt, locale) : t("Nunca", "Never")}
                        </TableCell>
                        <TableCell className="font-mono text-sm">
                          {webhook.consecutiveFailures > 0 ? (
                            <span className={webhook.consecutiveFailures >= 10 ? "text-destructive" : "text-amber-600"}>
                              {webhook.consecutiveFailures}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">0</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Button variant="ghost" size="icon" onClick={(e) => { e.stopPropagation(); openEdit(webhook); }} aria-label={t("Editar", "Edit")}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={(e) => { e.stopPropagation(); handleTestWebhook(webhook.id); }} aria-label={t("Testar", "Test")}>
                              <Send className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" onClick={(e) => { e.stopPropagation(); setDeleteTarget(webhook); }} aria-label={t("Excluir", "Delete")}>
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
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-primary" />
              {editing ? t("Editar webhook", "Edit webhook") : t("Cadastrar webhook", "Create webhook")}
            </DialogTitle>
            <DialogDescription>
              {t("Configure o webhook para receber notificações de eventos. O segredo HMAC é usado para validar a autenticidade das entregas.", "Configure the webhook to receive event notifications. The HMAC secret is used to validate delivery authenticity.")}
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
              <Label>{t("Nome", "Name")}</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder={t("Ex: Meu Sistema ERP", "Ex: My ERP System")}
              />
            </div>

            <div className="space-y-1.5">
              <Label>{t("URL", "URL")}</Label>
              <Input
                value={formUrl}
                onChange={(e) => setFormUrl(e.target.value)}
                placeholder="https://exemplo.com/webhook"
              />
              <p className="text-xs text-muted-foreground">{t("Prefira HTTPS. URLs HTTP funcionam apenas para localhost.", "Prefer HTTPS. HTTP URLs work only for localhost.")}</p>
            </div>

            <div className="space-y-1.5">
              <Label>{t("Eventos", "Events")}</Label>
              <div className="space-y-3">
                {Object.entries(EVENT_CATEGORIES).map(([categoryKey, category]) => (
                  <div key={categoryKey} className="space-y-2 p-3 rounded-lg border border-border bg-muted/30">
                    <div className="font-medium text-sm">{category.label}</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {category.events.map((event) => (
                        <label key={event} className="flex items-center gap-2 text-sm cursor-pointer">
                          <Checkbox
                            checked={formEvents.includes(event)}
                            onCheckedChange={(checked) =>
                              setFormEvents((prev) =>
                                checked ? [...prev, event] : prev.filter((e) => e !== event)
                              )
                            }
                          />
                          <span>{getEventLabel(event)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <div className="text-sm font-medium">{t("Webhook ativo", "Webhook active")}</div>
                <div className="text-xs text-muted-foreground">{t("Receber e processar entregas de eventos", "Receive and process event deliveries")}</div>
              </div>
              <Switch checked={formEnabled} onCheckedChange={setFormEnabled} />
            </div>

            {!editing && newWebhookSecret && (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-emerald-600" />
                    <span className="font-medium text-emerald-700 dark:text-emerald-300">{t("Segredo HMAC (apenas na criação)", "HMAC Secret (creation only)")}</span>
                  </div>
                  <Button variant="ghost" size="icon" onClick={() => handleCopySecret(newWebhookSecret)} aria-label={t("Copiar segredo", "Copy secret")}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type={showSecret ? "text" : "password"}
                    value={newWebhookSecret}
                    readOnly
                    className="font-mono text-sm flex-1"
                  />
                  <Button variant="outline" size="icon" onClick={() => setShowSecret(!showSecret)} aria-label={showSecret ? t("Ocultar", "Hide") : t("Mostrar", "Show")}>
                    {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  {t("Guarde este segredo! Ele não será exibido novamente. Use-o para validar a assinatura HMAC nas entregas.", "Save this secret! It won't be shown again. Use it to validate HMAC signature on deliveries.")}
                </p>
              </div>
            )}

            {editing && formSecret && (
              <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Key className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{t("Segredo HMAC atual", "Current HMAC Secret")}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" onClick={() => handleCopySecret(formSecret)} aria-label={t("Copiar segredo", "Copy secret")}>
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => handleRegenerateSecret(editing!)}>
                      <RotateCcw className="h-4 w-4 mr-1.5" />{t("Regenerar", "Regenerate")}
                    </Button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type={showSecret ? "text" : "password"}
                    value={formSecret}
                    readOnly
                    className="font-mono text-sm flex-1"
                  />
                  <Button variant="outline" size="icon" onClick={() => setShowSecret(!showSecret)} aria-label={showSecret ? t("Ocultar", "Hide") : t("Mostrar", "Show")}>
                    {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>{t("Cancelar", "Cancel")}</Button>
            <Button onClick={handleSaveWebhook}>{t("Salvar", "Save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detailTarget)} onOpenChange={(open) => { if (!open) setDetailTarget(null); }}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
          {detailTarget && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Link2 className="h-5 w-5 text-primary" />
                  {detailTarget.name}
                </DialogTitle>
                <DialogDescription className="flex items-center gap-2 text-sm">
                  <Badge variant={detailTarget.enabled ? "default" : "secondary"}>{detailTarget.enabled ? t("Ativo", "Active") : t("Inativo", "Inactive")}</Badge>
                  <span className="text-muted-foreground">{detailTarget.url}</span>
                </DialogDescription>
              </DialogHeader>

              <Tabs defaultValue="details" className="space-y-4">
                <TabsList className="flex-wrap h-auto">
                  <TabsTrigger value="details">{t("Detalhes", "Details")}</TabsTrigger>
                  <TabsTrigger value="deliveries">{t("Histórico de entregas", "Delivery history")} <Badge variant="secondary">{detailDeliveries.length}</Badge></TabsTrigger>
                  <TabsTrigger value="secret">{t("Segredo HMAC", "HMAC Secret")}</TabsTrigger>
                </TabsList>

                <TabsContent value="details" className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">{t("ID", "ID")}</Label>
                      <div className="font-mono text-sm flex items-center gap-2">
                        {detailTarget.id}
                        <Button variant="ghost" size="icon" onClick={() => handleCopySecret(detailTarget.id)} aria-label={t("Copiar ID", "Copy ID")}>
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">{t("URL", "URL")}</Label>
                      <div className="font-mono text-sm flex items-center gap-2 truncate">
                        <a href={detailTarget.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline flex-1 truncate">{detailTarget.url}</a>
                        <Button variant="ghost" size="icon" onClick={() => handleCopyUrl(detailTarget.url)} aria-label={t("Copiar URL", "Copy URL")}>
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">{t("Criado em", "Created at")}</Label>
                      <div className="font-mono text-sm">{formatDate(detailTarget.createdAt, locale)}</div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">{t("Atualizado em", "Updated at")}</Label>
                      <div className="font-mono text-sm">{formatDate(detailTarget.updatedAt, locale)}</div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">{t("Falhas consecutivas", "Consecutive failures")}</Label>
                      <div className="font-mono text-sm">
                        {detailTarget.consecutiveFailures >= 10 ? (
                          <span className="text-destructive font-bold">{detailTarget.consecutiveFailures} {t("(auto-desabilitado)", "(auto-disabled)")}</span>
                        ) : (
                          detailTarget.consecutiveFailures
                        )}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">{t("Último envio", "Last delivery")}</Label>
                      <div className="font-mono text-sm">{detailTarget.lastDeliveryAt ? formatDate(detailTarget.lastDeliveryAt, locale) : t("Nunca", "Never")}</div>
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">{t("Eventos inscritos", "Subscribed events")}</Label>
                    <div className="flex flex-wrap gap-2">
                      {detailTarget.events.map((event) => (
                        <Badge key={event} variant="outline">{getEventLabel(event)}</Badge>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => openEdit(detailTarget)}>
                      <Pencil className="h-4 w-4 mr-2" />{t("Editar", "Edit")}
                    </Button>
                    <Button variant="outline" onClick={() => handleTestWebhook(detailTarget.id)}>
                      <Send className="h-4 w-4 mr-2" />{t("Testar", "Test")}
                    </Button>
                    <Button variant="secondary" onClick={() => handleRetryFailed(detailTarget)}>
                      <RotateCcw className="h-4 w-4 mr-2" />{t("Reenviar falhas", "Retry failures")}
                    </Button>
                    <Button variant="outline" className="text-destructive border-destructive hover:bg-destructive/10" onClick={() => handleClearHistory(detailTarget)}>
                      <Trash className="h-4 w-4 mr-2" />{t("Limpar histórico", "Clear history")}
                    </Button>
                    <Button variant="ghost" className="text-destructive" onClick={() => setDeleteTarget(detailTarget)}>
                      <Trash2 className="h-4 w-4 mr-2" />{t("Excluir webhook", "Delete webhook")}
                    </Button>
                  </div>
                </TabsContent>

                <TabsContent value="deliveries" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => openDetail(detailTarget)} disabled={detailLoading}>
                        {detailLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}{t("Atualizar", "Refresh")}
                      </Button>
                    </div>
                  </div>

                  {detailLoading ? (
                    <div className="space-y-3">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <Skeleton key={i} className="h-12 w-full" />
                      ))}
                    </div>
                  ) : detailDeliveries.length === 0 ? (
                    <div className="py-12 text-center space-y-3">
                      <Activity className="h-10 w-10 mx-auto text-muted-foreground/60" />
                      <p className="font-medium text-foreground">{t("Nenhuma entrega registrada", "No deliveries recorded")}</p>
                      <p className="text-sm text-muted-foreground">{t("As entregas aparecerão aqui conforme os eventos forem disparados.", "Deliveries will appear here as events are triggered.")}</p>
                    </div>
                  ) : (
                    <ScrollArea className="max-h-[400px]">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/50">
                            <TableHead className="w-40">{t("Evento", "Event")}</TableHead>
                            <TableHead className="w-48">{t("Timestamp", "Timestamp")}</TableHead>
                            <TableHead className="w-32">{t("Status", "Status")}</TableHead>
                            <TableHead className="w-24">{t("Tentativas", "Attempts")}</TableHead>
                            <TableHead className="w-32">{t("Código HTTP", "HTTP Code")}</TableHead>
                            <TableHead>{t("Erro", "Error")}</TableHead>
                            <TableHead className="w-36">{t("Tempo resposta", "Response time")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {detailDeliveries.map((delivery) => (
                            <TableRow key={delivery.id}>
                              <TableCell className="font-medium text-sm">{getEventLabel(delivery.event)}</TableCell>
                              <TableCell className="text-xs text-muted-foreground font-mono">{formatDate(delivery.timestamp, locale)}</TableCell>
                              <TableCell>
                                <Badge
                                  variant={
                                    delivery.status === "success" ? "default" :
                                    delivery.status === "failed" ? "destructive" : "outline"
                                  }
                                >
                                  {delivery.status === "success" && <CheckCircle2 className="h-3 w-3 mr-1" />}
                                  {delivery.status === "failed" && <XCircle className="h-3 w-3 mr-1" />}
                                  {delivery.status === "pending" && <Clock className="h-3 w-3 mr-1" />}
                                  {t(delivery.status === "success" ? "Sucesso" : delivery.status === "failed" ? "Falha" : "Pendente",
                                    delivery.status === "success" ? "Success" : delivery.status === "failed" ? "Failed" : "Pending")}
                                </Badge>
                              </TableCell>
                              <TableCell className="font-mono text-sm text-center">{delivery.attempts}</TableCell>
                              <TableCell className="font-mono text-sm text-center">
                                {delivery.httpCode ? (
                                  <span className={delivery.httpCode >= 200 && delivery.httpCode < 300 ? "text-emerald-600" : "text-destructive"}>
                                    {delivery.httpCode}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-destructive max-w-xs truncate">{delivery.error || "—"}</TableCell>
                              <TableCell className="font-mono text-sm text-center text-muted-foreground">
                                {delivery.responseTimeMs ? `${delivery.responseTimeMs}ms` : "—"}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </ScrollArea>
                  )}
                </TabsContent>

                <TabsContent value="secret" className="space-y-4">
                  <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-4">
                    <div className="flex items-center gap-2">
                      <Shield className="h-5 w-5 text-primary" />
                      <div>
                        <div className="font-medium">{t("Segredo HMAC", "HMAC Secret")}</div>
                        <div className="text-sm text-muted-foreground">{t("Use este segredo para validar a assinatura HMAC-SHA256 nas entregas recebidas.", "Use this secret to validate HMAC-SHA256 signature on received deliveries.")}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        type={showSecret ? "text" : "password"}
                        value={detailTarget.secret}
                        readOnly
                        className="font-mono text-sm flex-1"
                      />
                      <Button variant="outline" size="icon" onClick={() => setShowSecret(!showSecret)} aria-label={showSecret ? t("Ocultar", "Hide") : t("Mostrar", "Show")}>
                        {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => handleCopySecret(detailTarget.secret)} aria-label={t("Copiar segredo", "Copy secret")}>
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button variant="outline" onClick={() => handleRegenerateSecret(detailTarget)}>
                        <RotateCcw className="h-4 w-4 mr-1.5" />{t("Regenerar segredo", "Regenerate secret")}
                      </Button>
                    </div>
                    <pre className="bg-background p-3 rounded text-xs overflow-x-auto font-mono text-muted-foreground">
{JSON.stringify({
  algorithm: "HMAC-SHA256",
  header: "X-Brewcraft-Signature",
  format: "sha256=<hex_digest>",
  example: exampleSignature || "Carregando..."
}, null, 2)}
                    </pre>
                  </div>
                </TabsContent>
              </Tabs>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={testDialogOpen} onOpenChange={setTestDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-5 w-5 text-primary" />
              {t("Testar webhook", "Test webhook")}
            </DialogTitle>
            <DialogDescription>{t("Envie um evento de teste para validar a configuração do webhook.", "Send a test event to validate webhook configuration.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>{t("Tipo de evento de teste", "Test event type")}</Label>
              <Select value={testEvent} onValueChange={(v) => setTestEvent(v as WebhookEvent)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ALL_EVENTS.map((event) => (
                    <SelectItem key={event} value={event}>{getEventLabel(event)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center justify-between">
                {t("Payload JSON (opcional)", "JSON Payload (optional)")}
                <Button variant="ghost" size="sm" onClick={() => setTestPayload(JSON.stringify({ test: true, timestamp: new Date().toISOString(), event: testEvent }, null, 2))}>
                  {t("Exemplo", "Example")}
                </Button>
              </Label>
              <textarea
                value={testPayload}
                onChange={(e) => setTestPayload(e.target.value)}
                className="w-full min-h-[150px] font-mono text-sm p-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                placeholder='{ "test": true, "timestamp": "2024-01-01T00:00:00.000Z" }'
              />
            </div>

            <Button className="w-full" onClick={handleSendTest} disabled={testLoading}>
              {testLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}{t("Enviar teste", "Send test")}
            </Button>

            {testResult && (
              <div className="space-y-3 p-3 rounded-lg border bg-muted/30">
                <div className="flex items-center gap-2">
                  {testResult.success ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <XCircle className="h-5 w-5 text-destructive" />
                  )}
                  <span className="font-medium">{testResult.success ? t("Teste bem-sucedido", "Test successful") : t("Teste falhou", "Test failed")}</span>
                  {testResult.httpCode && (
                    <Badge variant={testResult.httpCode >= 200 && testResult.httpCode < 300 ? "default" : "destructive"}>
                      HTTP {testResult.httpCode}
                    </Badge>
                  )}
                  {testResult.responseTimeMs && (
                    <Badge variant="secondary">{testResult.responseTimeMs}ms</Badge>
                  )}
                </div>

                {testResult.signature && (
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">{t("Assinatura HMAC", "HMAC Signature")}</Label>
                    <div className="font-mono text-xs bg-background p-2 rounded break-all">{testResult.signature}</div>
                  </div>
                )}

                {testResult.responseBody && (
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">{t("Resposta do servidor", "Server response")}</Label>
                    <pre className="font-mono text-xs bg-background p-2 rounded max-h-40 overflow-auto break-all">{testResult.responseBody}</pre>
                  </div>
                )}

                {testResult.error && (
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">{t("Erro", "Error")}</Label>
                    <div className="font-mono text-xs text-destructive bg-destructive/10 p-2 rounded break-all">{testResult.error}</div>
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTestDialogOpen(false)}>{t("Fechar", "Close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              {t("Excluir webhook", "Delete webhook")}
            </DialogTitle>
            <DialogDescription>{t(`Tem certeza que deseja excluir o webhook "${deleteTarget?.name}"? Esta ação não pode ser desfeita e o histórico de entregas também será removido.`, `Are you sure you want to delete webhook "${deleteTarget?.name}"? This action cannot be undone and the delivery history will also be removed.`)}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>{t("Cancelar", "Cancel")}</Button>
            <Button variant="destructive" onClick={confirmDelete}>{t("Excluir", "Delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
