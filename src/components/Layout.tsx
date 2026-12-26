import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ReactNode, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { Cloud, CloudOff, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import {
  evaluateProlongedAbsenceAcrossBatches,
  registerBrewCraftDeviceBridge,
} from "@/lib/fermentation-ingestion";
import { cloudProviderLabels, initAutoCloudSync, useCloudSyncStatus } from "@/lib/cloud-sync";
import { initDeviceBridges } from "@/lib/device-bridge-client";
import { initSpotlightGlow } from "@/lib/spotlight-glow";

interface LayoutProps {
  children: ReactNode;
}

export default function Layout({ children }: LayoutProps) {
  const location = useLocation();
  const syncStatus = useCloudSyncStatus();

  useEffect(() => {
    return initSpotlightGlow();
  }, []);

  useEffect(() => {
    if (location.pathname === "/diagnostics") return;

    const unregister = registerBrewCraftDeviceBridge();
    const uninitSync = initAutoCloudSync();
    const stopBridges = initDeviceBridges();
    evaluateProlongedAbsenceAcrossBatches();
    const interval = window.setInterval(() => {
      evaluateProlongedAbsenceAcrossBatches();
    }, 60_000);
    return () => {
      unregister();
      uninitSync();
      stopBridges();
      window.clearInterval(interval);
    };
  }, [location.pathname]);

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full bg-background text-foreground">
        <AppSidebar />
        <main className="min-w-0 flex-1 flex flex-col bg-background">
          <header className="sticky top-0 z-50 h-20 border-b border-border bg-[#eef3fb]/95 dark:bg-[#171b20]/95 flex items-center justify-between gap-3 px-4 sm:px-6 shadow-[0_4px_18px_rgba(15,23,42,0.06)] backdrop-blur-sm">
            <div className="flex items-center gap-3 min-w-0">
              <SidebarTrigger className="shrink-0 text-slate-700 hover:text-slate-900 dark:text-foreground/80 dark:hover:text-foreground" />
              <div className="flex items-center gap-3 min-w-0">
                <img src="./logo-transparent.png" alt="BrewCraft" className="h-14 sm:h-16 w-auto object-contain shrink-0" />
                <span className="text-lg font-semibold tracking-[0.14em] text-slate-800 uppercase dark:text-foreground truncate">BrewCraft</span>
              </div>
            </div>

            {/* Indicador discreto de sincronização em nuvem */}
            <div className="shrink-0">
              {syncStatus.phase === "syncing" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="hidden sm:inline">Sincronizando...</span>
                </span>
              ) : syncStatus.phase === "offline" ? (
                <Link
                  to="/cloud-sync"
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300 transition-colors hover:bg-amber-500/20"
                  title={syncStatus.message}
                >
                  <CloudOff className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Offline</span>
                </Link>
              ) : syncStatus.phase === "error" ? (
                <Link
                  to="/cloud-sync"
                  className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive transition-colors hover:bg-destructive/20"
                  title={syncStatus.message}
                >
                  <TriangleAlert className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Erro na nuvem</span>
                </Link>
              ) : syncStatus.pendingPush ? (
                <button
                  type="button"
                  onClick={syncStatus.refreshNow}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted"
                  title="Alterações locais prontas para enviar à nuvem"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Enviando...</span>
                </button>
              ) : syncStatus.lastSyncAt ? (
                <Link
                  to="/cloud-sync"
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 transition-colors hover:bg-emerald-500/20"
                  title={`${cloudProviderLabels[syncStatus.provider]} · ${syncStatus.message}`}
                >
                  <Cloud className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sincronizado</span>
                </Link>
              ) : null}
            </div>
          </header>
          <div className="flex-1 min-w-0 p-4 sm:p-6">
            <ErrorBoundary resetKey={location.pathname}>
              {children}
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </SidebarProvider>
  );
}
