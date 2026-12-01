import { precacheAndRoute, cleanupOutdatedCaches } from "workbox-precaching";
import { registerRoute, setDefaultHandler, setCatchHandler } from "workbox-routing";
import { CacheFirst, StaleWhileRevalidate, NetworkFirst, NetworkOnly } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { clientsClaim } from "workbox-core";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: ReadonlyArray<{ url: string; revision: string }>;
};

clientsClaim();
cleanupOutdatedCaches();

precacheAndRoute(self.__WB_MANIFEST);

const CACHE_NAME = "brewcraft-cache-v1";
const STATIC_ASSETS_CACHE = "brewcraft-static-v1";
const API_CACHE = "brewcraft-api-v1";

registerRoute(
  ({ url }) => url.origin === location.origin && url.pathname.startsWith("/assets/"),
  new CacheFirst({
    cacheName: STATIC_ASSETS_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

registerRoute(
  ({ url }) => url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com",
  new CacheFirst({
    cacheName: "google-fonts",
    plugins: [
      new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

registerRoute(
  ({ url }) => url.pathname.startsWith("/api/") || url.hostname.includes("brewfather"),
  new NetworkFirst({
    cacheName: API_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 7 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
    networkTimeoutSeconds: 10,
  })
);

registerRoute(
  ({ url }) => url.pathname.match(/\.(?:js|css|woff2?|png|jpg|jpeg|svg|ico|webp|avif)$/i),
  new StaleWhileRevalidate({
    cacheName: STATIC_ASSETS_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

setDefaultHandler(new NetworkFirst({
  cacheName: CACHE_NAME,
  plugins: [
    new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 7 }),
    new CacheableResponsePlugin({ statuses: [0, 200] }),
  ],
}));

setCatchHandler(async ({ event }) => {
  if (event.request.destination === "document") {
    return caches.match("/offline.html") || Response.error();
  }
  return Response.error();
});

self.addEventListener("push", (event) => {
  if (!event.data) return;
  
  const data = event.data.json();
  const options: NotificationOptions = {
    body: data.body || "Nova notificação do BrewCraft",
    icon: "/icons/icon-192x192.png",
    badge: "/icons/badge-72x72.png",
    vibrate: [200, 100, 200],
    tag: data.tag || "brewcraft-notification",
    requireInteraction: data.requireInteraction ?? true,
    actions: data.actions || [
      { action: "open", title: "Abrir" },
      { action: "dismiss", title: "Dispensar" },
    ],
    data: data.data || {},
  };

  event.waitUntil(
    self.registration.showNotification(data.title || "BrewCraft", options)
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  
  const action = event.action;
  const data = event.notification.data;
  
  if (action === "dismiss") return;
  
  const urlToOpen = data?.url || "/";
  
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(urlToOpen) && "focus" in client) {
          return client.focus();
        }
      }
      return clients.openWindow(urlToOpen);
    })
  );
});

self.addEventListener("notificationclose", (event) => {
  console.log("Notification closed:", event.notification.tag);
});

self.addEventListener("sync", (event) => {
  if (event.tag === "sync-recipes") {
    event.waitUntil(syncRecipes());
  } else if (event.tag === "sync-batches") {
    event.waitUntil(syncBatches());
  } else if (event.tag === "sync-inventory") {
    event.waitUntil(syncInventory());
  }
});

async function syncRecipes(): Promise<void> {
  try {
    const db = await openDB();
    const recipes = await db.getAll("pending-recipes");
    for (const recipe of recipes) {
      await fetch("/api/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(recipe),
      });
      await db.delete("pending-recipes", recipe.id);
    }
  } catch (error) {
    console.error("Failed to sync recipes:", error);
  }
}

async function syncBatches(): Promise<void> {
  try {
    const db = await openDB();
    const batches = await db.getAll("pending-batches");
    for (const batch of batches) {
      await fetch("/api/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      });
      await db.delete("pending-batches", batch.id);
    }
  } catch (error) {
    console.error("Failed to sync batches:", error);
  }
}

async function syncInventory(): Promise<void> {
  try {
    const db = await openDB();
    const items = await db.getAll("pending-inventory");
    for (const item of items) {
      await fetch("/api/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item),
      });
      await db.delete("pending-inventory", item.id);
    }
  } catch (error) {
    console.error("Failed to sync inventory:", error);
  }
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("brewcraft-offline", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("pending-recipes")) {
        db.createObjectStore("pending-recipes", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("pending-batches")) {
        db.createObjectStore("pending-batches", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("pending-inventory")) {
        db.createObjectStore("pending-inventory", { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "periodic-sync-data") {
    event.waitUntil(periodicSyncData());
  }
});

async function periodicSyncData(): Promise<void> {
  try {
    await Promise.all([
      fetch("/api/recipes/sync", { method: "GET" }),
      fetch("/api/batches/sync", { method: "GET" }),
      fetch("/api/inventory/sync", { method: "GET" }),
    ]);
  } catch (error) {
    console.error("Periodic sync failed:", error);
  }
}

self.addEventListener("message", (event) => {
  const { type, payload } = event.data || {};
  
  switch (type) {
    case "SKIP_WAITING":
      self.skipWaiting();
      break;
    case "GET_VERSION":
      event.ports[0]?.postMessage({ version: CACHE_NAME });
      break;
    case "CACHE_RECIPE":
      cacheRecipe(payload);
      break;
    case "CACHE_BATCH":
      cacheBatch(payload);
      break;
    case "CACHE_INVENTORY":
      cacheInventory(payload);
      break;
    case "CLEAR_CACHE":
      clearAllCaches();
      break;
  }
});

async function cacheRecipe(recipe: object): Promise<void> {
  const db = await openDB();
  const tx = db.transaction("pending-recipes", "readwrite");
  await tx.store.add({ ...recipe, id: crypto.randomUUID(), timestamp: Date.now() });
  await tx.done;
  await registerSync("sync-recipes");
}

async function cacheBatch(batch: object): Promise<void> {
  const db = await openDB();
  const tx = db.transaction("pending-batches", "readwrite");
  await tx.store.add({ ...batch, id: crypto.randomUUID(), timestamp: Date.now() });
  await tx.done;
  await registerSync("sync-batches");
}

async function cacheInventory(item: object): Promise<void> {
  const db = await openDB();
  const tx = db.transaction("pending-inventory", "readwrite");
  await tx.store.add({ ...item, id: crypto.randomUUID(), timestamp: Date.now() });
  await tx.done;
  await registerSync("sync-inventory");
}

async function registerSync(tag: string): Promise<void> {
  if ("serviceWorker" in navigator && "sync" in self.registration) {
    await (self.registration as ServiceWorkerRegistration & { sync: { register: (tag: string) => Promise<void> } }).sync.register(tag);
  }
}

async function clearAllCaches(): Promise<void> {
  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.map((name) => caches.delete(name)));
}

console.log("BrewCraft Service Worker loaded:", CACHE_NAME);
