import { Workbox } from "workbox-window";
import { isDirty, requestReload, onDirtyResolved } from "./dirty-state";
import {
  extractServiceWorkerVersion,
  hasInstallPrompt,
  inspectPwaRuntime,
} from "./pwa-diagnostics";

export {
  extractServiceWorkerVersion,
  hasBrewCraftCache,
  hasBrewCraftCacheAvailable,
  hasInstallPrompt,
  inspectPwaRuntime,
} from "./pwa-diagnostics";

let wb: Workbox | null = null;
let installPromptEvent: BeforeInstallPromptEvent | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

interface ServiceWorkerRegistrationWithSync extends ServiceWorkerRegistration {
  sync: {
    register(tag: string): Promise<void>;
  };
  periodicSync: {
    register(tag: string, options: { minInterval: number }): Promise<void>;
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerSW(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }

  try {
    wb = new Workbox("/sw.js");
    
    wb.addEventListener("installed", (event) => {
      if (!event.isUpdate) {
        console.log("Service worker installed for the first time");
      } else {
        console.log("Service worker updated");
        // Auto reload when update is ready
        if (wb) {
          wb.messageSkipWaiting();
        }
      }
    });

    wb.addEventListener("waiting", (event) => {
      console.log("Service worker waiting");
      if (wb) {
        wb.messageSkipWaiting();
      }
    });

    wb.addEventListener("controlling", (event) => {
      console.log("Service worker controlling");
      // Check for unsaved changes before reloading
      const reloaded = requestReload(() => {
        console.log("Service worker controlling - reloading (no pending changes)");
        window.location.reload();
      });
      if (!reloaded) {
        console.log("Service worker controlling - reload deferred due to unsaved changes");
        // Notify user that update is pending
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          new Notification("Atualização do BrewCraft aguardando", {
            body: "Existem alterações não salvas. A atualização será aplicada automaticamente após salvar ou descartar as alterações.",
            icon: "/icons/icon-192x192.png",
            tag: "sw-update-pending",
          });
        }
      }
    });

    wb.addEventListener("offline", () => {
      console.log("App is offline");
    });

    wb.addEventListener("online", () => {
      console.log("App is online");
    });

    // Listen for version updates from SW
    wb.addEventListener("message", (event) => {
      if (event.data?.type === "VERSION_UPDATE") {
        console.log("[PWA] Version update available:", event.data.version);
        // The controlling event will handle reload
      }
    });

    swRegistration = await wb.register();
    console.log("Service worker registered:", swRegistration.scope);
    return swRegistration;
  } catch (error) {
    console.error("Service worker registration failed:", error);
    return null;
  }
}

export async function subscribeToPush(vapidPublicKey: string): Promise<PushSubscription | null> {
  if (!swRegistration) {
    await registerSW();
  }
  
  if (!swRegistration) {
    return null;
  }

  try {
    const subscription = await swRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
    return subscription;
  } catch (error) {
    console.error("Push subscription failed:", error);
    return null;
  }
}

export async function unsubscribeFromPush(): Promise<boolean> {
  if (!swRegistration) {
    return false;
  }

  try {
    const subscription = await swRegistration.pushManager.getSubscription();
    if (subscription) {
      await subscription.unsubscribe();
      return true;
    }
    return false;
  } catch (error) {
    console.error("Push unsubscription failed:", error);
    return false;
  }
}

export async function getSubscription(): Promise<PushSubscription | null> {
  if (!swRegistration) {
    return null;
  }
  return swRegistration.pushManager.getSubscription();
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "denied";
  }
  return Notification.requestPermission();
}

export function registerBackgroundSync(tag: string): Promise<void> {
  if (!swRegistration || !("sync" in swRegistration)) {
    return Promise.reject(new Error("Background sync not supported"));
  }
  return (swRegistration as ServiceWorkerRegistrationWithSync).sync.register(tag);
}

export function registerPeriodicBackgroundSync(tag: string, minInterval: number): Promise<void> {
  if (!swRegistration || !("periodicSync" in swRegistration)) {
    return Promise.reject(new Error("Periodic background sync not supported"));
  }
  return (swRegistration as ServiceWorkerRegistrationWithSync).periodicSync.register(tag, { minInterval });
}

export function setupInstallPrompt(): void {
  if (typeof window === "undefined") return;
  
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPromptEvent = event as BeforeInstallPromptEvent;
  });
}

export async function promptInstall(): Promise<boolean> {
  if (!installPromptEvent) {
    return false;
  }
  
  try {
    await installPromptEvent.prompt();
    const choice = await installPromptEvent.userChoice;
    installPromptEvent = null;
    return choice.outcome === "accepted";
  } catch (error) {
    console.error("Install prompt failed:", error);
    return false;
  }
}

export function isInstallable(): boolean {
  return hasInstallPrompt(installPromptEvent);
}

export function isOnline(): boolean {
  if (typeof window === "undefined") return true;
  return inspectPwaRuntime({
    online: navigator.onLine,
    displayModeStandalone: false,
  }).online;
}

export function isPWA(): boolean {
  if (typeof window === "undefined") return false;
  return inspectPwaRuntime({
    online: navigator.onLine,
    displayModeStandalone: window.matchMedia("(display-mode: standalone)").matches,
    legacyStandalone: (window.navigator as { standalone?: boolean }).standalone === true,
  }).isPwa;
}

export function getSWVersion(): string | null {
  return extractServiceWorkerVersion(swRegistration?.active?.scriptURL);
}

export const pwa = {
  registerSW,
  subscribeToPush,
  unsubscribeFromPush,
  getSubscription,
  requestNotificationPermission,
  registerBackgroundSync,
  registerPeriodicBackgroundSync,
  setupInstallPrompt,
  promptInstall,
  isInstallable,
  isOnline,
  isPWA,
  getSWVersion,
};

export default pwa;
