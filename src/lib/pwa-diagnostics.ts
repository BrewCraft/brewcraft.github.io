export interface PwaRuntimeSignals {
  online: boolean;
  displayModeStandalone: boolean;
  legacyStandalone?: boolean;
}

export function inspectPwaRuntime(signals: PwaRuntimeSignals) {
  return {
    online: signals.online,
    isPwa: signals.displayModeStandalone || signals.legacyStandalone === true,
  };
}

export function hasInstallPrompt(promptEvent: Event | null): boolean {
  return promptEvent !== null;
}

export function hasBrewCraftCache(cacheNames: readonly string[]): boolean {
  return cacheNames.some((name) => name.toLowerCase().includes("brewcraft"));
}

export async function hasBrewCraftCacheAvailable(
  cacheStorage?: Pick<CacheStorage, "keys">,
): Promise<boolean> {
  const target = cacheStorage ?? (typeof caches === "undefined" ? null : caches);
  if (!target) return false;
  return hasBrewCraftCache(await target.keys());
}

export function extractServiceWorkerVersion(scriptURL: string | null | undefined): string | null {
  if (!scriptURL) return null;
  const match = scriptURL.match(/sw\.js\?v=([^&]+)/);
  return match ? match[1] : scriptURL;
}

export function extractExplicitServiceWorkerVersion(scriptURL: string | null | undefined): string | null {
  if (!scriptURL) return null;

  let url: URL;
  try {
    url = new URL(scriptURL, "https://brewcraft.invalid");
  } catch {
    return null;
  }

  if (!url.pathname.endsWith("/sw.js")) return null;
  const versions = url.searchParams.getAll("v");
  return versions.length === 1 && versions[0].trim() ? versions[0].trim() : null;
}

export interface ReadOnlyServiceWorker {
  readonly state: string;
  readonly scriptURL: string;
}

export interface ReadOnlyPushManager {
  getSubscription(): Promise<object | null>;
}

export interface ReadOnlyServiceWorkerRegistration {
  readonly scope: string;
  readonly active: ReadOnlyServiceWorker | null;
  readonly installing: ReadOnlyServiceWorker | null;
  readonly waiting: ReadOnlyServiceWorker | null;
  readonly pushManager?: ReadOnlyPushManager | null;
}

export interface ServiceWorkerDiagnosticsSource {
  readonly supported: boolean;
  readonly controller: ReadOnlyServiceWorker | null;
  readonly pushManagerSupported: boolean;
  getRegistrations(): Promise<readonly ReadOnlyServiceWorkerRegistration[]>;
  getRegistration(): Promise<ReadOnlyServiceWorkerRegistration | null>;
}

export interface ServiceWorkerRegistrationSnapshot {
  scope: string;
  activeState: string | null;
  installingState: string | null;
  waitingState: string | null;
  activeVersion: string | null;
  pushManagerAvailable: boolean;
}

export interface ServiceWorkerDiagnosticsSnapshot {
  supported: boolean;
  controllerState: string | null;
  controllerVersion: string | null;
  pushManagerSupported: boolean;
  registrations: ServiceWorkerRegistrationSnapshot[];
  currentRegistration: ServiceWorkerRegistrationSnapshot | null;
}

export interface PushSubscriptionDiagnosticsSnapshot {
  serviceWorkerSupported: boolean;
  pushManagerSupported: boolean;
  activeRegistration: boolean;
  registrationPushManagerAvailable: boolean;
  subscriptionChecked: boolean;
  subscriptionFound: boolean | null;
}

export function createBrowserServiceWorkerDiagnosticsSource(): ServiceWorkerDiagnosticsSource {
  const pushManagerSupported = typeof PushManager !== "undefined";
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return {
      supported: false,
      controller: null,
      pushManagerSupported,
      getRegistrations: async () => [],
      getRegistration: async () => null,
    };
  }

  const serviceWorker = navigator.serviceWorker;
  return {
    supported: true,
    controller: serviceWorker.controller,
    pushManagerSupported,
    getRegistrations: () => serviceWorker.getRegistrations(),
    getRegistration: async () => (await serviceWorker.getRegistration()) ?? null,
  };
}

function registrationSnapshot(
  registration: ReadOnlyServiceWorkerRegistration,
): ServiceWorkerRegistrationSnapshot {
  return {
    scope: registration.scope,
    activeState: registration.active?.state ?? null,
    installingState: registration.installing?.state ?? null,
    waitingState: registration.waiting?.state ?? null,
    activeVersion: extractExplicitServiceWorkerVersion(registration.active?.scriptURL),
    pushManagerAvailable: typeof registration.pushManager?.getSubscription === "function",
  };
}

export async function inspectServiceWorkerState(
  source: ServiceWorkerDiagnosticsSource = createBrowserServiceWorkerDiagnosticsSource(),
): Promise<ServiceWorkerDiagnosticsSnapshot> {
  if (!source.supported) {
    return {
      supported: false,
      controllerState: null,
      controllerVersion: null,
      pushManagerSupported: source.pushManagerSupported,
      registrations: [],
      currentRegistration: null,
    };
  }

  const [registrations, currentRegistration] = await Promise.all([
    source.getRegistrations(),
    source.getRegistration(),
  ]);
  return {
    supported: true,
    controllerState: source.controller?.state ?? null,
    controllerVersion: extractExplicitServiceWorkerVersion(source.controller?.scriptURL),
    pushManagerSupported: source.pushManagerSupported,
    registrations: registrations.map(registrationSnapshot),
    currentRegistration: currentRegistration ? registrationSnapshot(currentRegistration) : null,
  };
}

export async function inspectPushSubscription(
  source: ServiceWorkerDiagnosticsSource = createBrowserServiceWorkerDiagnosticsSource(),
): Promise<PushSubscriptionDiagnosticsSnapshot> {
  if (!source.supported) {
    return {
      serviceWorkerSupported: false,
      pushManagerSupported: source.pushManagerSupported,
      activeRegistration: false,
      registrationPushManagerAvailable: false,
      subscriptionChecked: false,
      subscriptionFound: null,
    };
  }

  const registration = await source.getRegistration();
  const activeRegistration = registration?.active?.state === "activated";
  const pushManager = activeRegistration ? registration?.pushManager : null;
  const registrationPushManagerAvailable =
    source.pushManagerSupported &&
    typeof pushManager?.getSubscription === "function";
  if (!registrationPushManagerAvailable || !pushManager) {
    return {
      serviceWorkerSupported: true,
      pushManagerSupported: source.pushManagerSupported,
      activeRegistration,
      registrationPushManagerAvailable,
      subscriptionChecked: false,
      subscriptionFound: null,
    };
  }

  const subscription = await pushManager.getSubscription();
  return {
    serviceWorkerSupported: true,
    pushManagerSupported: source.pushManagerSupported,
    activeRegistration: true,
    registrationPushManagerAvailable: true,
    subscriptionChecked: true,
    subscriptionFound: subscription !== null,
  };
}
