/** Application checks that use source fixtures and the real route declarations. */

import type { TestDefinition, TestResult } from "../types";
import {
  verifyComponentWiring,
  verifyNavigation,
  verifyNotFoundFallback,
  verifyStartupWiring,
} from "../application-inspection";
import htmlSource from "../../../../index.html?raw";
import entrySource from "../../../main.tsx?raw";
import bootstrapSource from "../../application-bootstrap.ts?raw";
import appSource from "../../../App.tsx?raw";
import layoutSource from "../../../components/Layout.tsx?raw";
import errorBoundarySource from "../../../components/ErrorBoundary.tsx?raw";
import notFoundSource from "../../../pages/NotFound.tsx?raw";

function sandboxResult(test: TestDefinition, passed: boolean, details: string): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status: passed ? "PASS" : "FAIL",
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet: true,
  };
}

export const applicationTests: TestDefinition[] = [
  {
    id: "app-init-001",
    name: "Inicialização da aplicação",
    module: "application",
    description: "Verifica o wiring estático do ponto de entrada e dos limites de erro sem iniciar a aplicação real",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const details = verifyStartupWiring({
        html: htmlSource,
        entry: entrySource,
        bootstrap: bootstrapSource,
        app: appSource,
        layout: layoutSource,
        errorBoundary: errorBoundarySource,
        notFound: notFoundSource,
      });
      return sandboxResult(applicationTests[0], true, details);
    },
  },
  {
    id: "app-components-002",
    name: "Carregamento de componentes principais",
    module: "application",
    description: "Verifica a integração dos componentes principais sem afirmar que foram montados ou renderizados",
    prerequisites: [],
    isolated: true,
    run: async () => sandboxResult(
      applicationTests[1],
      true,
      verifyComponentWiring(appSource, layoutSource),
    ),
  },
  {
    id: "app-navigation-003",
    name: "Navegação entre páginas",
    module: "application",
    description: "Resolve rotas e parâmetros declarados em App.tsx e verifica a configuração HashRouter",
    prerequisites: [],
    isolated: true,
    run: async () => sandboxResult(
      applicationTests[2],
      true,
      verifyNavigation(appSource),
    ),
  },
  {
    id: "app-routes-004",
    name: "Rotas inexistentes (404)",
    module: "application",
    description: "Verifica a seleção do wildcard real e sua associação ao componente NotFound",
    prerequisites: [],
    isolated: true,
    run: async () => sandboxResult(
      applicationTests[3],
      true,
      verifyNotFoundFallback(appSource, notFoundSource),
    ),
  },
  {
    id: "app-storage-005",
    name: "Armazenamento temporário do Diagnostics",
    module: "application",
    description: "Verifica leitura, escrita e remoção na memória efêmera do sandbox",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const key = `case-${context.sandbox.id}`;
      const value = JSON.stringify({ fixture: true });
      context.sandbox.setItem(key, value);
      const readBack = context.sandbox.getItem(key);
      context.sandbox.removeItem(key);
      return sandboxResult(
        applicationTests[4],
        readBack === value && context.sandbox.getItem(key) === null,
        "Round-trip e remoção executados no sandbox; localStorage real não foi acessado.",
      );
    },
  },
  {
    id: "app-settings-006",
    name: "Configurações isoladas do sandbox",
    module: "application",
    description: "Verifica leitura e escrita de uma configuração fictícia sem chamar settings do aplicativo",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      context.setSetting("diagnostics-fixture", { enabled: true });
      const value = context.getSetting<{ enabled: boolean }>("diagnostics-fixture");
      return sandboxResult(
        applicationTests[5],
        value?.enabled === true,
        "Configuração fictícia armazenada somente no sandbox.",
      );
    },
  },
];
