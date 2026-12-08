import { defineConfig, type PluginOption } from "vite";
import react from "@vitejs/plugin-react-swc";
import fs from "fs";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { viteSingleFile } from "vite-plugin-singlefile";
import { VitePWA } from "vite-plugin-pwa";

function toDataUri(filePath: string, mimeType: string): string {
  const base64 = fs.readFileSync(filePath).toString("base64");
  return `data:${mimeType};base64,${base64}`;
}

function standaloneAssetsPlugin(): PluginOption {
  const faviconPath = path.resolve(__dirname, "public/favicon.svg");
  const logoPath = path.resolve(__dirname, "public/logo-transparent.png");
  const layoutPath = path.resolve(__dirname, "src/components/Layout.tsx").replace(/\\/g, "/");

  let faviconDataUri: string | null = null;
  let logoDataUri: string | null = null;

  return {
    name: "brewcraft-standalone-assets",
    enforce: "pre",
    buildStart() {
      faviconDataUri = toDataUri(faviconPath, "image/svg+xml");
      logoDataUri = toDataUri(logoPath, "image/png");
    },
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const uri = faviconDataUri ?? toDataUri(faviconPath, "image/svg+xml");
        return html.replace(
          /(<link\b[^>]*\bhref=)(["'])\.\/favicon\.svg\2/i,
          `$1$2${uri}$2`,
        );
      },
    },
    transform(code, id) {
      const normalizedId = id.split("?")[0].replace(/\\/g, "/");
      if (normalizedId !== layoutPath) return null;
      if (!code.includes("./logo-transparent.png")) return null;
      const uri = logoDataUri ?? toDataUri(logoPath, "image/png");
      return {
        code: code
          .replaceAll('"./logo-transparent.png"', JSON.stringify(uri))
          .replaceAll("'./logo-transparent.png'", JSON.stringify(uri)),
        map: null,
      };
    },
  };
}

export default defineConfig(({ mode }) => {
  const buildTimestamp = new Date().toISOString();
  // Use a short version based on timestamp for cache busting
  const appVersion = buildTimestamp.replace(/[-:.TZ]/g, "").slice(0, 14); // YYYYMMDDHHMMSS
  return {
    define: {
      __BUILD_TIMESTAMP__: JSON.stringify(buildTimestamp),
      __APP_VERSION__: JSON.stringify(appVersion),
      __BUILD_VERSION__: JSON.stringify(appVersion),
    },
    base: "./",
    server: {
      host: "::",
      port: 8080,
    },
    build: mode === "standalone" ? { copyPublicDir: false } : undefined,
    plugins: [
      react(),
      mode === "development" && componentTagger(),
      mode !== "standalone" && VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["favicon.svg", "logo-transparent.png", "offline.html", "placeholder.svg"],
        manifest: {
          name: "BrewCraft",
          short_name: "BrewCraft",
          description: "Sua cervejaria digital completa - receitas, lotes, fermentação, calculadoras e sincronização",
          theme_color: "#1e3a5f",
          background_color: "#eef3fb",
          display: "standalone",
          orientation: "portrait-primary",
          scope: "/",
          start_url: "/",
          icons: [
            {
              src: "/icons/icon-72x72.png",
              sizes: "72x72",
              type: "image/png",
              purpose: "maskable any"
            },
            {
              src: "/icons/icon-96x96.png",
              sizes: "96x96",
              type: "image/png",
              purpose: "maskable any"
            },
            {
              src: "/icons/icon-128x128.png",
              sizes: "128x128",
              type: "image/png",
              purpose: "maskable any"
            },
            {
              src: "/icons/icon-144x144.png",
              sizes: "144x144",
              type: "image/png",
              purpose: "maskable any"
            },
            {
              src: "/icons/icon-152x152.png",
              sizes: "152x152",
              type: "image/png",
              purpose: "maskable any"
            },
            {
              src: "/icons/icon-192x192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "maskable any"
            },
            {
              src: "/icons/icon-384x384.png",
              sizes: "384x384",
              type: "image/png",
              purpose: "maskable any"
            },
            {
              src: "/icons/icon-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable any"
            }
          ],
          categories: ["food", "lifestyle", "productivity"],
          shortcuts: [
            {
              name: "Nova Receita",
              short_name: "Nova Receita",
              description: "Criar nova receita",
              url: "/recipes/new",
              icons: [{ src: "/icons/shortcut-recipe.png", sizes: "192x192" }]
            },
            {
              name: "Novo Lote",
              short_name: "Novo Lote",
              description: "Iniciar nova brassagem",
              url: "/batches",
              icons: [{ src: "/icons/shortcut-batch.png", sizes: "192x192" }]
            },
            {
              name: "Temporizadores",
              short_name: "Timers",
              description: "Gerenciar temporizadores",
              url: "/timers",
              icons: [{ src: "/icons/shortcut-timer.png", sizes: "192x192" }]
            }
          ]
        },
        // Use generateSW instead of injectManifest for reliable precache manifest injection
        // injectManifest fails to inject manifest with Vite's build transformation
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigationPreload: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.origin === location.origin && url.pathname.startsWith("/assets/"),
              handler: "CacheFirst",
              options: {
                cacheName: "brewcraft-static",
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: ({ url }) => url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com",
              handler: "CacheFirst",
              options: {
                cacheName: "brewcraft-fonts",
                expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith("/api/") || url.hostname.includes("brewfather"),
              handler: "NetworkFirst",
              options: {
                cacheName: "brewcraft-api",
                expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 7 },
                cacheableResponse: { statuses: [0, 200] },
                networkTimeoutSeconds: 10,
              },
            },
            {
              urlPattern: ({ url }) => url.pathname.match(/\.(?:js|css|woff2?|png|jpg|jpeg|svg|ico|webp|avif)$/i),
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "brewcraft-static",
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: ({ request }) => request.destination === "document",
              handler: "NetworkFirst",
              options: {
                cacheName: "brewcraft-documents",
                expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 7 },
                cacheableResponse: { statuses: [0, 200] },
                networkTimeoutSeconds: 5,
              },
            },
          ],
        },
        // GenerateSW strategy - generates complete SW with manifest
        // InjectManifest was failing to inject manifest with Vite's build transformation
        strategies: "generateSW",
        // manifest is already defined above
        srcDir: "src",
        filename: "sw.ts", // used as entry for additional SW code if needed
      }),
      mode === "standalone" && standaloneAssetsPlugin(),
      mode === "standalone" && viteSingleFile(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
