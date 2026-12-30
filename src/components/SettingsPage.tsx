import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Download, Upload, Trash2, Database, CheckCircle2, SlidersHorizontal, Smartphone, CloudDownload, Globe, Wifi, Bell, Check, AlertTriangle, Settings, RefreshCw } from "lucide-react";
import SettingsPreferences from "@/components/SettingsPreferences";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { clearData, makeBackup, restoreBackup, storageKeys } from "@/lib/backup";
import { pwa, registerSW, setupInstallPrompt, isInstallable, isPWA, isOnline, getSWVersion, subscribeToPush, unsubscribeFromPush, getSubscription, requestNotificationPermission, registerBackgroundSync } from "@/lib/pwa";

type Backup = Record<string, unknown[]>;

const readAll = (): Backup => {
  const data: Backup = {};
  for (const [name, key] of Object.entries(storageKeys)) {
    try {
      const raw = localStorage.getItem(key);
      data[name] = raw === null ? [] : (JSON.parse(raw) as unknown[]);
    } catch {
      data[name] = [];
    }
  }
  return data;
};

interface PWAStatus {
  installable: boolean;
  isPWA: boolean;
  isOnline: boolean;
  swVersion: string | null;
  notificationPermission: NotificationPermission;
  pushSubscription: PushSubscription | null;
  loading: boolean;
}

export default function SettingsPage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [counts, setCounts] = useState(readAll);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwaStatus, setPwaStatus] = useState<PWAStatus>({
    installable: false,
    isPWA: false,
    isOnline: true,
    swVersion: null,
    notificationPermission: "default",
    pushSubscription: null,
    loading: true,
  });
  const [vapidKey, setVapidKey] = useState("");

  const totalItems = Object.values(counts).reduce((sum, list) => sum + list.length, 0);

  const exportData = () => {
    const payload = makeBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "brewcraft-backup.json";
    anchor.click();
    URL.revokeObjectURL(url);
    setImportMsg({ ok: true, text: "Backup exportado com sucesso." });
  };

  const importData = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const restored = restoreBackup(parsed);
      setCounts(readAll());
      setImportMsg({ ok: true, text: `Backup restaurado com segurança: ${restored} seções validadas.` });
    } catch (e) {
      setImportMsg({ ok: false, text: e instanceof Error ? e.message : "Não consegui restaurar o backup. Nada foi alterado." });
    }
  };

  const clearAll = () => {
    if (!window.confirm("Apagar TODOS os dados deste navegador (receitas, lotes, inventário, perfis e preferências)? Recomendo exportar um backup antes.")) return;
    clearData({ resetSettings: true });
    setCounts(readAll());
    setImportMsg({ ok: true, text: "Todos os dados foram apagados." });
  };

  const labels: Record<string, string> = {
    receitas: "Receitas",
    lotes: "Lotes",
    "inventário": "Itens de inventário",
    "perfil-equipamento": "Perfis de equipamento",
    "perfil-mostura": "Perfis de mostura",
    "perfil-fermentacao": "Perfis de fermentação",
    "perfil-agua": "Perfis de água",
    "perfil-estilos": "Estilos personalizados",
  };

  const refreshPWAStatus = async () => {
    setPwaStatus(prev => ({ ...prev, loading: true }));
    await registerSW();
    setupInstallPrompt();
    
    const [installable, isPWAStatus, online, swVersion, notificationPermission, pushSubscription] = await Promise.all([
      Promise.resolve(isInstallable()),
      Promise.resolve(isPWA()),
      Promise.resolve(isOnline()),
      Promise.resolve(getSWVersion()),
      Promise.resolve(Notification.permission),
      getSubscription(),
    ]);

    setPwaStatus({
      installable,
      isPWA: isPWAStatus,
      isOnline: online,
      swVersion,
      notificationPermission,
      pushSubscription,
      loading: false,
    });
  };

  useEffect(() => {
    refreshPWAStatus();
    
    const handleOnline = () => setPwaStatus(prev => ({ ...prev, isOnline: true }));
    const handleOffline = () => setPwaStatus(prev => ({ ...prev, isOnline: false }));
    
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const handleInstall = async () => {
    const success = await pwa.promptInstall();
    if (success) {
      await refreshPWAStatus();
    }
  };

  const handleSubscribePush = async () => {
    if (!vapidKey.trim()) {
      alert("Informe a chave pública VAPID.");
      return;
    }
    const permission = await requestNotificationPermission();
    if (permission !== "granted") {
      alert("Permissão de notificação negada.");
      return;
    }
    const subscription = await subscribeToPush(vapidKey.trim());
    if (subscription) {
      await refreshPWAStatus();
    } else {
      alert("Falha ao assinar push. Verifique a chave VAPID e o console.");
    }
  };

  const handleUnsubscribePush = async () => {
    const success = await unsubscribeFromPush();
    if (success) {
      await refreshPWAStatus();
    } else {
      alert("Falha ao cancelar inscrição.");
    }
  };

  const handleBackgroundSync = async () => {
    try {
      await registerBackgroundSync("brewcraft-sync");
      alert("Background sync registrado com sucesso.");
    } catch (error) {
      alert(`Background sync não suportado ou falhou: ${error instanceof Error ? error.message : "erro desconhecido"}`);
    }
  };

  const handleSWUpdate = async () => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
        window.location.reload();
      } else {
        alert("Nenhuma atualização de service worker pendente.");
      }
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-3xl font-bold text-foreground">Configurações</h1>
        <p className="text-muted-foreground">Gerencie seus dados: backup, restauração, limpeza e sincronização em nuvem.</p>
      </div>
      <SectionInfoButton sectionId="settings" />

      <Card className="shadow-foam border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Database className="h-5 w-5 text-accent" />
            Seus dados neste navegador
          </CardTitle>
          <CardDescription>
            {totalItems} itens salvos no total. Os dados ficam apenas neste navegador — exporte um backup para não perder nada.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            {Object.keys(storageKeys).map((name) => (
              <div key={name} className="flex items-center justify-between rounded-md border border-border px-3 py-2 bg-background">
                <dt className="text-muted-foreground">{labels[name]}</dt>
                <dd className="font-medium text-foreground">{counts[name]?.length ?? 0}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card className="shadow-foam border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <SlidersHorizontal className="h-5 w-5 text-accent" />
            Preferências
          </CardTitle>
          <CardDescription>Configure tema, fórmulas, unidades, impressão de datas e comportamento do app.</CardDescription>
        </CardHeader>
        <CardContent>
          <SettingsPreferences />
        </CardContent>
      </Card>

      <Card className="shadow-foam border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Download className="h-5 w-5 text-accent" />
            Backup
          </CardTitle>
          <CardDescription>Baixe um arquivo com todas as suas receitas, lotes, inventário, perfis e preferências.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button onClick={exportData} className="bg-gradient-primary hover:bg-primary-glow text-primary-foreground shadow-brew">
            <Download className="h-4 w-4 mr-2" />
            Exportar backup (.json)
          </Button>
          <Button variant="outline" onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4 mr-2" />
            Restaurar backup
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importData(file);
              event.target.value = "";
            }}
          />
        </CardContent>
      </Card>

      {importMsg && (
        <div
          role="status"
          className={
            importMsg.ok
              ? "flex items-center gap-2 rounded-md border border-success/40 bg-success/10 px-4 py-3 text-sm text-foreground"
              : "flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-foreground"
          }
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {importMsg.text}
        </div>
      )}

      <Card className="shadow-foam border-destructive/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-destructive">
            <Trash2 className="h-5 w-5" />
            Zona de perigo
          </CardTitle>
          <CardDescription>Apaga tudo de uma vez. Não dá para desfazer.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" onClick={clearAll}>
            <Trash2 className="h-4 w-4 mr-2" />
            Apagar todos os dados
          </Button>
        </CardContent>
      </Card>

      <Card className="shadow-foam border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Smartphone className="h-5 w-5 text-accent" />
            PWA (App Instalável)
          </CardTitle>
          <CardDescription>Configure instalação, notificações push, sincronização em background e atualizações do service worker.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {pwaStatus.loading ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <RefreshCw className="h-4 w-4 animate-spin" />
              Carregando status PWA...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex items-center gap-3 p-3 rounded-md border border-border bg-background">
                  <Wifi className={`h-5 w-5 ${pwaStatus.isOnline ? "text-success" : "text-destructive"}`} />
                  <div>
                    <p className="font-medium text-foreground">Status de conexão</p>
                    <p className="text-sm text-muted-foreground">{pwaStatus.isOnline ? "Online" : "Offline"}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 rounded-md border border-border bg-background">
                  <Smartphone className={`h-5 w-5 ${pwaStatus.isPWA ? "text-success" : "text-muted-foreground"}`} />
                  <div>
                    <p className="font-medium text-foreground">Executando como PWA</p>
                    <p className="text-sm text-muted-foreground">{pwaStatus.isPWA ? "Sim (modo standalone)" : "Não (navegador normal)"}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 rounded-md border border-border bg-background">
                  <CloudDownload className={`h-5 w-5 ${pwaStatus.installable ? "text-accent" : "text-muted-foreground"}`} />
                  <div>
                    <p className="font-medium text-foreground">Instalável</p>
                    <p className="text-sm text-muted-foreground">{pwaStatus.installable ? "Sim — prompt disponível" : "Não disponível no momento"}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 rounded-md border border-border bg-background">
                  <Settings className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium text-foreground">Service Worker</p>
                    <p className="text-sm text-muted-foreground">{pwaStatus.swVersion ? "Ativo" : "Não registrado"}</p>
                  </div>
                </div>
              </div>

              {pwaStatus.installable && !pwaStatus.isPWA && (
                <div className="flex items-center gap-3 p-4 rounded-md border border-accent/40 bg-accent/10">
                  <CloudDownload className="h-5 w-5 text-accent" />
                  <div className="flex-1">
                    <p className="font-medium text-foreground">O app pode ser instalado</p>
                    <p className="text-sm text-muted-foreground">Clique no botão abaixo para adicionar à tela inicial.</p>
                  </div>
                  <Button onClick={handleInstall} className="bg-gradient-primary hover:bg-primary-glow text-primary-foreground shadow-brew">
                    <Smartphone className="h-4 w-4 mr-2" />
                    Instalar App
                  </Button>
                </div>
              )}

              <div className="space-y-4">
                <h4 className="font-medium text-foreground flex items-center gap-2">
                  <Bell className="h-5 w-5 text-accent" />
                  Notificações Push
                </h4>
                
                <div className="flex items-center gap-3 p-3 rounded-md border border-border bg-background">
                  <Bell className={`h-5 w-5 ${pwaStatus.notificationPermission === "granted" ? "text-success" : pwaStatus.notificationPermission === "denied" ? "text-destructive" : "text-muted-foreground"}`} />
                  <div className="flex-1">
                    <p className="font-medium text-foreground">Permissão de notificação</p>
                    <p className="text-sm text-muted-foreground">
                      {pwaStatus.notificationPermission === "granted" 
                        ? "Concedida" 
                        : pwaStatus.notificationPermission === "denied" 
                          ? "Negada (configure nas configurações do navegador)" 
                          : "Não solicitada"}
                    </p>
                  </div>
                </div>

                {pwaStatus.pushSubscription ? (
                  <div className="flex items-center gap-3 p-3 rounded-md border border-success/40 bg-success/10">
                    <Check className="h-5 w-5 text-success" />
                    <div className="flex-1">
                      <p className="font-medium text-foreground">Inscrito em push notifications</p>
                      <p className="text-sm text-muted-foreground font-mono break-all">
                        {pwaStatus.pushSubscription.endpoint.substring(0, 80)}...
                      </p>
                    </div>
                    <Button variant="destructive" onClick={handleUnsubscribePush} size="sm">
                      Cancelar inscrição
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3 p-3 rounded-md border border-border bg-background">
                    <p className="font-medium text-foreground">Inscrever-se para notificações push</p>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <Input
                        type="text"
                        placeholder="Chave pública VAPID (base64)"
                        value={vapidKey}
                        onChange={(e) => setVapidKey(e.target.value)}
                        className="flex-1 font-mono text-sm"
                      />
                      <Button onClick={handleSubscribePush} disabled={!vapidKey.trim()}>
                        <Bell className="h-4 w-4 mr-2" />
                        Inscrever
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      A chave VAPID pode ser obtida no console do Firebase ou gerada com web-push.
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-4 pt-4 border-t border-border">
                <h4 className="font-medium text-foreground flex items-center gap-2">
                  <Globe className="h-5 w-5 text-accent" />
                  Sincronização em Background
                </h4>
                <div className="flex items-center gap-3 p-3 rounded-md border border-border bg-background">
                  <div className="flex-1">
                    <p className="font-medium text-foreground">Forçar sincronização agora</p>
                    <p className="text-sm text-muted-foreground">Registra um evento de background sync para sincronizar dados quando online.</p>
                  </div>
                  <Button onClick={handleBackgroundSync} variant="outline">
                    <RefreshCw className="h-4 w-4 mr-2" />
                    Sincronizar Agora
                  </Button>
                </div>
              </div>

              <div className="space-y-4 pt-4 border-t border-border">
                <h4 className="font-medium text-foreground flex items-center gap-2">
                  <RefreshCw className="h-5 w-5 text-accent" />
                  Atualização do Service Worker
                </h4>
                <div className="flex items-center gap-3 p-3 rounded-md border border-border bg-background">
                  <div className="flex-1">
                    <p className="font-medium text-foreground">Versão do SW</p>
                    <p className="text-sm text-muted-foreground font-mono break-all">
                      {pwaStatus.swVersion || "Não disponível"}
                    </p>
                  </div>
                  <Button onClick={handleSWUpdate} variant="outline">
                    <RefreshCw className="h-4 w-4 mr-2" />
                    Verificar Atualização
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  O app verifica atualizações automaticamente. Use este botão para forçar a aplicação de uma atualização pendente.
                </p>
              </div>

              <div className="flex items-center gap-3 pt-4 border-t border-border">
                <Button variant="outline" onClick={refreshPWAStatus}>
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Atualizar Status
                </Button>
                <span className="text-sm text-muted-foreground">Recarrega todas as informações acima</span>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
