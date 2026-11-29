import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Info,
  Loader2,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import {
  cloudProviderLabels,
  connectProvider,
  disconnectProvider,
  getConnectedProviderAccountName,
  getProviderConnectionStatus,
  readCloudSyncConfig,
  saveCloudSyncConfig,
  supportedCloudProviders,
  syncCloudData,
  useCloudSyncStatus,
  type CloudProvider,
} from "@/lib/cloud-sync";

const PROVIDERS: CloudProvider[] = supportedCloudProviders;

export default function CloudSyncPage() {
  const liveSync = useCloudSyncStatus();
  const [selectedProvider, setSelectedProvider] = useState<CloudProvider>(() => liveSync.provider);
  const [cloudConfig, setCloudConfig] = useState<ReturnType<typeof readCloudSyncConfig>>(() => readCloudSyncConfig(selectedProvider));
  const [draftCloudConfig, setDraftCloudConfig] = useState<ReturnType<typeof readCloudSyncConfig>>(() => readCloudSyncConfig(selectedProvider));
  const [cloudSyncMsg, setCloudSyncMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    const next = readCloudSyncConfig(selectedProvider);
    setDraftCloudConfig(next);
    setCloudConfig(next);
  }, [selectedProvider, liveSync.lastSyncAt]);

  useEffect(() => {
    if (!navigator.onLine) {
      setCloudSyncMsg({
        ok: false,
        text: "Você está offline no momento. Suas alterações locais estão salvas com segurança e serão sincronizadas automaticamente assim que a conexão for restabelecida.",
      });
    }
  }, []);

  const updateCloudConfig = (patch: Partial<typeof draftCloudConfig>) => {
    setDraftCloudConfig((prev) => ({ ...prev, ...patch }));
  };

  const refreshCloudConfig = () => {
    const next = readCloudSyncConfig(selectedProvider);
    setCloudConfig(next);
    setDraftCloudConfig(next);
  };

  const handleSaveCloudConfig = () => {
    const next = saveCloudSyncConfig({ ...draftCloudConfig, provider: selectedProvider, enabled: draftCloudConfig.enabled });
    setCloudConfig(next);
    setDraftCloudConfig(next);

    if (!next.enabled) {
      setCloudSyncMsg({ ok: true, text: "Configuração da nuvem salva. A sincronização automática foi desativada." });
      return;
    }

    setCloudSyncMsg({ ok: true, text: `Configuração salva para ${cloudProviderLabels[selectedProvider]}. A sincronização automática está ativa.` });
  };

  const handleConnectProvider = async (provider: CloudProvider) => {
    setIsBusy(true);
    try {
      const session = await connectProvider(provider);
      const next = readCloudSyncConfig(provider);
      setSelectedProvider(provider);
      setCloudConfig(next);
      setDraftCloudConfig(next);
      setCloudSyncMsg({ ok: true, text: `Conectado ao ${cloudProviderLabels[provider]} como ${session.accountName ?? "sua conta"}.` });
      await syncCloudData(provider);
    } catch (error) {
      setCloudSyncMsg({ ok: false, text: error instanceof Error ? error.message : `Não foi possível conectar ao ${cloudProviderLabels[provider]}.` });
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisconnectProvider = async (provider: CloudProvider) => {
    setIsBusy(true);
    try {
      await disconnectProvider(provider);
      refreshCloudConfig();
      setCloudSyncMsg({ ok: true, text: `Conexão com ${cloudProviderLabels[provider]} encerrada.` });
    } catch (error) {
      setCloudSyncMsg({ ok: false, text: error instanceof Error ? error.message : `Não foi possível desconectar o ${cloudProviderLabels[provider]}.` });
    } finally {
      setIsBusy(false);
    }
  };

  const handleSyncProvider = async (provider: CloudProvider) => {
    const next = saveCloudSyncConfig({ ...readCloudSyncConfig(provider), provider, enabled: true });
    setCloudConfig(next);
    setDraftCloudConfig(next);
    setSelectedProvider(provider);
    setIsBusy(true);

    try {
      const result = await syncCloudData(provider);
      setCloudSyncMsg({ ok: true, text: `Sincronização com ${cloudProviderLabels[provider]}: ${result.message}` });
    } catch (error) {
      setCloudSyncMsg({ ok: false, text: error instanceof Error ? error.message : `Não foi possível sincronizar com ${cloudProviderLabels[provider]}.` });
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl pb-12 min-w-0">
      <div>
        <h1 className="text-3xl font-bold text-foreground">Nuvem e sincronização</h1>
        <p className="text-muted-foreground">
          Sincronização automática em tempo real entre seus dispositivos (computador e celular) via Dropbox, Google Drive ou OneDrive.
        </p>
      </div>

      <Card className="shadow-foam border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Cloud className="h-5 w-5 text-accent" />
            Status da sincronização automática
          </CardTitle>
          <CardDescription>
            O BrewCraft verifica automaticamente a nuvem ao abrir, recarregar ou focar a aba, e envia suas alterações automaticamente após 1.8s de inatividade.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3.5">
            <div className="flex items-center gap-3 min-w-0">
              {liveSync.phase === "syncing" ? (
                <Loader2 className="h-5 w-5 text-primary animate-spin shrink-0" />
              ) : liveSync.phase === "offline" ? (
                <CloudOff className="h-5 w-5 text-amber-500 shrink-0" />
              ) : liveSync.phase === "error" ? (
                <TriangleAlert className="h-5 w-5 text-destructive shrink-0" />
              ) : (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-foreground">
                    {liveSync.phase === "syncing"
                      ? "Sincronizando..."
                      : liveSync.phase === "offline"
                        ? "Offline (alterações locais salvas)"
                        : liveSync.phase === "error"
                          ? "Atenção na sincronização"
                          : liveSync.lastSyncAt
                            ? "Tudo sincronizado"
                            : "Pronto para sincronizar"}
                  </span>
                  <Badge variant="outline" className="text-xs">
                    {cloudProviderLabels[liveSync.provider]}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5 break-words">{liveSync.message}</p>
                {liveSync.lastSyncAt && (
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Última sincronização: {new Date(liveSync.lastSyncAt).toLocaleString()}
                  </p>
                )}
              </div>
            </div>
            <Button size="sm" variant="outline" disabled={isBusy || liveSync.phase === "syncing"} onClick={liveSync.refreshNow}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Sincronizar agora
            </Button>
          </div>

          <Alert className="border-primary/20 bg-primary/5 text-xs text-foreground">
            <Info className="h-4 w-4 text-primary" />
            <AlertDescription>
              A sincronização é bidirecional e baseada em timestamps UTC/ISO e assinatura de conteúdo: ao abrir o app em outro dispositivo, a versão mais recente é baixada automaticamente sem disparar loops de upload, e edições locais sobrescrevem versões mais antigas da nuvem.
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>

      <Card className="shadow-foam border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Cloud className="h-5 w-5 text-accent" />
            Provedores de nuvem
          </CardTitle>
          <CardDescription>Conecte diretamente ao Dropbox, Google Drive ou OneDrive sem servidor próprio.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-3 md:grid-cols-3">
            {PROVIDERS.map((provider) => {
              const status = getProviderConnectionStatus(provider);
              const connectedName = getConnectedProviderAccountName(provider) ?? "Não conectada";
              const isSelected = selectedProvider === provider;
              return (
                <div
                  key={provider}
                  className={`cursor-pointer rounded-md border p-3 transition-colors ${isSelected ? "border-primary bg-primary/5" : "border-border bg-muted/20"}`}
                  onClick={() => setSelectedProvider(provider)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{cloudProviderLabels[provider]}</span>
                    <span className={`rounded-full border px-2 py-1 text-[10px] font-medium ${status.connected ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "border-border bg-muted text-muted-foreground"}`}>
                      {status.connected ? "Conectado" : "Desconectado"}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Conta: {connectedName}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Última sincronização: {status.lastSync ? new Date(status.lastSync).toLocaleString() : "Nunca"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Resultado: {status.lastSyncStatus}</p>
                  <div className="mt-3 flex flex-wrap gap-2" onClick={(event) => event.stopPropagation()}>
                    {!status.connected ? (
                      <Button size="sm" variant="outline" disabled={isBusy} onClick={() => void handleConnectProvider(provider)}>
                        Conectar
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled={isBusy} onClick={() => void handleDisconnectProvider(provider)}>
                        Desconectar
                      </Button>
                    )}
                    <Button size="sm" variant="default" disabled={isBusy} onClick={() => void handleSyncProvider(provider)}>
                      <RefreshCw className="h-4 w-4 mr-2" />
                      Sincronizar
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Provedor ativo</Label>
              <div className="flex h-10 items-center rounded-md border border-input bg-background px-3 py-2 text-sm font-medium">
                {cloudProviderLabels[selectedProvider]}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="cloud-enabled">Estado</Label>
              <div className="flex h-10 items-center rounded-md border border-input bg-background px-3 py-2 text-sm">
                {draftCloudConfig.enabled ? "Sincronização automática ativada" : "Sincronização desativada"}
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="cloud-folder">Pasta</Label>
              <Input
                id="cloud-folder"
                value={draftCloudConfig.folder}
                onChange={(event) => updateCloudConfig({ folder: event.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cloud-file">Arquivo de sincronização</Label>
              <Input
                id="cloud-file"
                value={draftCloudConfig.fileName}
                onChange={(event) => updateCloudConfig({ fileName: event.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button
              variant={draftCloudConfig.enabled ? "default" : "outline"}
              onClick={() => {
                const next = { ...draftCloudConfig, provider: selectedProvider, enabled: true };
                setDraftCloudConfig(next);
                saveCloudSyncConfig(next);
                setCloudConfig(next);
                setCloudSyncMsg({ ok: true, text: `Sincronização automática ativada para ${cloudProviderLabels[selectedProvider]}.` });
              }}
            >
              Ativar sincronização
            </Button>
            <Button
              variant={!draftCloudConfig.enabled ? "default" : "outline"}
              onClick={() => {
                const next = { ...draftCloudConfig, provider: selectedProvider, enabled: false };
                setDraftCloudConfig(next);
                saveCloudSyncConfig(next);
                setCloudConfig(next);
                setCloudSyncMsg({ ok: true, text: `Sincronização desativada para ${cloudProviderLabels[selectedProvider]}.` });
              }}
            >
              Desativar
            </Button>
            <Button onClick={handleSaveCloudConfig} className="bg-gradient-primary hover:bg-primary-glow text-primary-foreground shadow-brew">
              Salvar
            </Button>
          </div>

          <div className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            {cloudConfig.enabled && cloudConfig.token
              ? `Status: ${cloudConfig.lastSyncStatus || "pronto para sincronizar"}. Arquivo remoto: ${cloudConfig.folder}/${cloudConfig.fileName}`
              : "Ative a sincronização e conecte um provedor para sincronizar os dados automaticamente."}
          </div>

          {cloudSyncMsg && (
            <div
              role="status"
              className={
                cloudSyncMsg.ok
                  ? "mt-3 flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-900 dark:text-emerald-200"
                  : "mt-3 flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-900 dark:text-amber-200"
              }
            >
              {cloudSyncMsg.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <TriangleAlert className="h-4 w-4 shrink-0" />}
              <span>{cloudSyncMsg.text}</span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}