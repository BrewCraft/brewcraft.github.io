/** PWA diagnostics inspect existing browser state without changing its lifecycle. */

import {
  createBrowserServiceWorkerDiagnosticsSource,
  extractExplicitServiceWorkerVersion,
  hasBrewCraftCacheAvailable,
  hasInstallPrompt,
  inspectPushSubscription,
  inspectServiceWorkerState,
} from "../../pwa-diagnostics";
import { isOnline, isPWA } from "../../pwa";
import type { TestDefinition, TestResult } from "../types";

function result(test: TestDefinition, status: TestResult["status"], details: string): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status,
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet: status !== "BLOCKED",
  };
}

function blocked(test: TestDefinition, details: string): TestResult {
  return result(test, "BLOCKED", details);
}

export const pwaOfflineTests: TestDefinition[] = [
  {
    id: "pwa-sw-register-001",
    name: "Registro do Service Worker",
    module: "pwa-offline",
    description: "Inspeciona somente suporte, controller e registros existentes do Service Worker",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const state = await inspectServiceWorkerState(createBrowserServiceWorkerDiagnosticsSource());
      if (!state.supported) {
        return blocked(
          pwaOfflineTests[0],
          "Service Worker não suportado neste ambiente; nenhum registro foi consultado ou alterado.",
        );
      }

      const registrations = state.registrations.length
        ? state.registrations.map((registration) =>
          `${registration.scope} (active=${registration.activeState ?? "none"}, installing=${registration.installingState ?? "none"}, waiting=${registration.waitingState ?? "none"})`,
        ).join("; ")
        : "nenhum registro existente";
      return result(
        pwaOfflineTests[0],
        "PASS",
        `Inspeção somente leitura concluída; controller=${state.controllerState ?? "none"}; registros=${registrations}. Nenhum ciclo de vida foi alterado.`,
      );
    },
  },
  {
    id: "pwa-cache-002",
    name: "Identificação segura de cache PWA",
    module: "pwa-offline",
    description: "Aplica a classificação de cache a nomes fictícios, sem consultar caches do navegador",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const fixtureCacheNames = ["vite-precache-fixture", "brewcraft-assets-fixture-v2"];
      const fixtureCacheStorage = { keys: async () => fixtureCacheNames };
      const found = await hasBrewCraftCacheAvailable(fixtureCacheStorage);
      return result(pwaOfflineTests[1], found ? "PASS" : "FAIL", "Classificador reconheceu o cache fictício sem consultar CacheStorage.");
    },
  },
  {
    id: "pwa-offline-003",
    name: "Detecção de conectividade e modo PWA",
    module: "pwa-offline",
    description: "Lê os estados atuais de conectividade e modo de exibição sem chamadas de rede",
    prerequisites: [],
    isolated: true,
    run: async () => result(pwaOfflineTests[2], "PASS", `Detecção disponível; online=${isOnline()}, PWA=${isPWA()}. Nenhuma chamada de rede foi feita.`),
  },
  {
    id: "pwa-installable-004",
    name: "Metadado de disponibilidade de instalação",
    module: "pwa-offline",
    description: "Valida o predicado de disponibilidade usando um evento de instalação fictício",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const fixtureEvent = new Event("beforeinstallprompt");
      const available = hasInstallPrompt(fixtureEvent);
      const absent = hasInstallPrompt(null);
      return result(pwaOfflineTests[3], available && !absent ? "PASS" : "FAIL", "Predicado validado com e sem evento fictício; nenhum prompt foi acionado.");
    },
  },
  {
    id: "pwa-sw-version-005",
    name: "Versão do Service Worker",
    module: "pwa-offline",
    description: "Lê somente uma versão explícita do Service Worker que controla a página ou do registro atual",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const state = await inspectServiceWorkerState(createBrowserServiceWorkerDiagnosticsSource());
      if (!state.supported) {
        return blocked(pwaOfflineTests[4], "Service Worker não suportado; não há metadados de versão que possam ser lidos.");
      }

      const registrationVersion =
        state.currentRegistration?.activeState === "activated"
          ? state.currentRegistration.activeVersion
          : null;
      const version = state.controllerVersion ?? registrationVersion;
      return version
        ? result(pwaOfflineTests[4], "PASS", `Versão explícita disponível: ${version}. A URL completa do worker foi omitida.`)
        : blocked(
          pwaOfflineTests[4],
          state.currentRegistration?.activeState === "activated"
            ? "O worker ativo não expõe parâmetro explícito ?v= na URL; versão não inferida."
            : "Não há registro ativo atual com metadado explícito de versão; nenhuma versão foi inferida.",
        );
    },
  },
  {
    id: "pwa-notifications-006",
    name: "Permissão de notificações",
    module: "pwa-offline",
    description: "Lê a permissão sem solicitar autorização ou exibir notificação",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const supported = typeof Notification !== "undefined";
      if (!supported) return result(pwaOfflineTests[5], "BLOCKED", "Notification API não suportada.");
      const permission = Notification.permission;
      return result(pwaOfflineTests[5], "PASS", `Estado de permissão legível (${permission}); nenhuma solicitação foi feita.`);
    },
  },
  {
    id: "pwa-push-subscription-007",
    name: "Inscrição em Push Notifications",
    module: "pwa-offline",
    description: "Consulta apenas uma subscription existente no registro ativo; não expõe endpoints ou chaves",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const state = await inspectPushSubscription(createBrowserServiceWorkerDiagnosticsSource());
      if (!state.serviceWorkerSupported) {
        return blocked(
          pwaOfflineTests[6],
          "Service Worker não suportado; não há registro ativo no qual consultar uma subscription.",
        );
      }
      if (!state.activeRegistration) {
        return result(
          pwaOfflineTests[6],
          "PASS",
          `Nenhum registro ativo para esta página; PushManager=${state.pushManagerSupported ? "suportado" : "não suportado"}. Ausência informativa, sem consulta de subscription.`,
        );
      }
      if (!state.pushManagerSupported) {
        return blocked(pwaOfflineTests[6], "PushManager não suportado; nenhuma subscription foi consultada.");
      }
      if (!state.registrationPushManagerAvailable) {
        return blocked(
          pwaOfflineTests[6],
          "O registro ativo não disponibiliza PushManager; nenhuma subscription foi consultada.",
        );
      }

      return result(
        pwaOfflineTests[6],
        "PASS",
        state.subscriptionFound
          ? "Subscription existente confirmada; endpoint e chaves não foram lidos ou exibidos."
          : "Nenhuma subscription existente; nenhuma foi criada ou alterada.",
      );
    },
  },
];
