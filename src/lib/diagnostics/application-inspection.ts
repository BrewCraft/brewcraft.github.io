import { matchRoutes } from "react-router-dom";
import { bootstrapApplication } from "../application-bootstrap";

export interface ApplicationSources {
  html: string;
  entry: string;
  bootstrap: string;
  app: string;
  layout: string;
  errorBoundary: string;
  notFound: string;
}

interface RouteDefinition {
  path: string;
  element: string;
}

function requireSource(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function getRoutes(appSource: string): RouteDefinition[] {
  const routePattern =
    /<Route\b[^>]*?\bpath="([^"]+)"[^>]*?\belement=\{([\s\S]*?)\}\s*\/>/g;
  const routes = Array.from(appSource.matchAll(routePattern), (match) => ({
    path: match[1],
    element: match[2],
  }));
  requireSource(routes.length > 0, "Nenhuma rota real foi encontrada em App.tsx.");
  return routes;
}

function routeObjects(routes: RouteDefinition[]) {
  return routes.map(({ path }, index) => ({ id: String(index), path }));
}

export function verifyStartupWiring(sources: ApplicationSources): string {
  requireSource(/<div\s+id="root"\s*>\s*<\/div>/.test(sources.html), "index.html não contém o elemento root.");
  requireSource(
    /<script\s+type="module"\s+src="\/src\/main\.tsx"><\/script>/.test(sources.html),
    "index.html não aponta para o ponto de entrada main.tsx.",
  );
  requireSource(
    sources.entry.includes('import { bootstrapApplication } from "./lib/application-bootstrap";') &&
      sources.entry.includes("bootstrapApplication({") &&
      sources.entry.includes('document.getElementById("root")') &&
      sources.entry.includes("createRoot(container)") &&
      sources.entry.includes("createElement: () => <App />") &&
      sources.entry.includes("root.render(element)"),
    "main.tsx não delega a montagem à função compartilhada com os adaptadores reais.",
  );
  requireSource(
    sources.bootstrap.includes("export function bootstrapApplication") &&
      sources.bootstrap.includes("dependencies.getContainer()") &&
      sources.bootstrap.includes("dependencies.createRoot(container)") &&
      sources.bootstrap.includes("dependencies.createElement()") &&
      sources.bootstrap.includes("dependencies.mount(root, element)"),
    "O módulo de bootstrap não contém o fluxo usado pelo ponto de entrada.",
  );
  requireSource(
    sources.app.includes("<QueryClientProvider") &&
      sources.app.includes("<TooltipProvider") &&
      sources.app.includes("<Router>"),
    "App.tsx não compõe os provedores essenciais e o roteador.",
  );
  requireSource(
    sources.layout.includes("initAutoCloudSync()") &&
      sources.layout.includes("initDeviceBridges()") &&
      sources.layout.includes("registerBrewCraftDeviceBridge()"),
    "Layout.tsx não contém a inicialização dos serviços essenciais.",
  );
  requireSource(
    sources.layout.includes('location.pathname === "/diagnostics"') &&
      sources.layout.includes("<ErrorBoundary"),
    "Layout.tsx não isola Diagnostics dos serviços ou do boundary de renderização.",
  );
  requireSource(
    sources.errorBoundary.includes("getDerivedStateFromError") &&
      sources.errorBoundary.includes("componentDidCatch"),
    "ErrorBoundary não declara tratamento de erros de renderização.",
  );

  const container = {};
  const root = {};
  const element = {};
  const sequence: string[] = [];
  const mountedRoot = bootstrapApplication({
    getContainer: () => {
      sequence.push("container");
      return container;
    },
    createRoot: (receivedContainer) => {
      sequence.push("root");
      requireSource(receivedContainer === container, "O container incorreto foi entregue ao adaptador de root.");
      return root;
    },
    createElement: () => {
      sequence.push("element");
      return element;
    },
    mount: (receivedRoot, receivedElement) => {
      sequence.push("mount");
      requireSource(receivedRoot === root && receivedElement === element, "O adaptador recebeu dependências incorretas.");
    },
  });
  requireSource(
    mountedRoot === root && sequence.join(",") === "container,root,element,mount",
    "A sequência real de bootstrap não foi executada na ordem esperada.",
  );

  const missingRootCalls: string[] = [];
  let missingRootError: unknown;
  try {
    bootstrapApplication({
      getContainer: () => {
        missingRootCalls.push("container");
        return null;
      },
      createRoot: () => {
        missingRootCalls.push("root");
        return root;
      },
      createElement: () => {
        missingRootCalls.push("element");
        return element;
      },
      mount: () => missingRootCalls.push("mount"),
    });
  } catch (error) {
    missingRootError = error;
  }
  requireSource(
    missingRootError instanceof Error &&
      missingRootError.message === "Application root element '#root' was not found." &&
      missingRootCalls.join(",") === "container",
    "A ausência do container não foi identificada ou permitiu etapas posteriores.",
  );

  const failureStages = ["container", "root", "element", "mount"] as const;
  for (const failedStage of failureStages) {
    const marker = new Error(`fixture failure: ${failedStage}`);
    const calls: string[] = [];
    let propagatedError: unknown;
    try {
      bootstrapApplication({
        getContainer: () => {
          calls.push("container");
          if (failedStage === "container") throw marker;
          return container;
        },
        createRoot: () => {
          calls.push("root");
          if (failedStage === "root") throw marker;
          return root;
        },
        createElement: () => {
          calls.push("element");
          if (failedStage === "element") throw marker;
          return element;
        },
        mount: () => {
          calls.push("mount");
          if (failedStage === "mount") throw marker;
        },
      });
    } catch (error) {
      propagatedError = error;
    }

    const expectedCalls = failureStages.slice(0, failureStages.indexOf(failedStage) + 1);
    requireSource(
      propagatedError === marker && calls.join(",") === expectedCalls.join(","),
      `A falha em '${failedStage}' não foi propagada ou executou uma etapa posterior.`,
    );
  }

  return "A função compartilhada por main.tsx executou container → root → elemento → montagem; ausência de root e falhas em cada etapa foram verificadas com adaptadores fictícios, sem iniciar App ou serviços.";
}

export function verifyComponentWiring(appSource: string, layoutSource: string): string {
  requireSource(
    appSource.includes('import Dashboard from "./components/Dashboard";') &&
      appSource.includes('<Route path="/" element={<Dashboard />} />'),
    "Dashboard não está ligado à rota principal.",
  );
  requireSource(
    appSource.includes('import Layout from "./components/Layout";') &&
      appSource.includes("<Layout>") &&
      appSource.includes("</Layout>"),
    "Layout não envolve as rotas da aplicação.",
  );
  requireSource(
    layoutSource.includes('import { AppSidebar } from "@/components/AppSidebar";') &&
      layoutSource.includes("<AppSidebar />") &&
      layoutSource.includes("<ErrorBoundary"),
    "Layout não contém o sidebar e o boundary principais.",
  );
  return "Wiring de Dashboard, Layout, AppSidebar e ErrorBoundary confirmado por inspeção de fonte; nenhum componente foi montado ou declarado renderizado.";
}

export function verifyNavigation(appSource: string): string {
  const routes = getRoutes(appSource);
  const paths = new Set(routes.map(({ path }) => path));
  const requiredPaths = [
    "/",
    "/recipes",
    "/recipes/new",
    "/recipes/:id",
    "/batches",
    "/batches/:id",
    "/inventory",
    "/calculators",
    "/settings",
    "/diagnostics",
    "/profiles/:type",
    "/styles/:code",
  ];
  for (const path of requiredPaths) {
    requireSource(paths.has(path), `A rota real '${path}' não foi encontrada em App.tsx.`);
  }

  const router = routeObjects(routes);
  const cases: Array<{ url: string; expectedPath: string; parameter?: [string, string] }> = [
    { url: "/", expectedPath: "/" },
    { url: "/recipes", expectedPath: "/recipes" },
    { url: "/recipes/new", expectedPath: "/recipes/new" },
    { url: "/recipes/fixture-recipe", expectedPath: "/recipes/:id", parameter: ["id", "fixture-recipe"] },
    { url: "/batches/fixture-batch", expectedPath: "/batches/:id", parameter: ["id", "fixture-batch"] },
    { url: "/profiles/fixture-type", expectedPath: "/profiles/:type", parameter: ["type", "fixture-type"] },
    { url: "/styles/fixture-style", expectedPath: "/styles/:code", parameter: ["code", "fixture-style"] },
    { url: "/diagnostics", expectedPath: "/diagnostics" },
  ];
  for (const routeCase of cases) {
    const match = matchRoutes(router, routeCase.url)?.at(-1);
    requireSource(
      match?.route.path === routeCase.expectedPath,
      `A navegação '${routeCase.url}' não selecionou a rota real '${routeCase.expectedPath}'.`,
    );
    if (routeCase.parameter) {
      requireSource(
        match.params[routeCase.parameter[0]] === routeCase.parameter[1],
        `O parâmetro '${routeCase.parameter[0]}' não foi extraído de '${routeCase.url}'.`,
      );
    }
  }

  requireSource(
    /window\.location\.protocol\s*===\s*"file:"/.test(appSource) &&
      /window\.location\.hostname\.endsWith\("github\.io"\)/.test(appSource) &&
      /\?\s*HashRouter\s*:\s*BrowserRouter/.test(appSource),
    "App.tsx não seleciona HashRouter para file:// e GitHub Pages.",
  );
  return "matchRoutes resolveu rotas estáticas e parâmetros extraídos de App.tsx; a seleção HashRouter para file:// e GitHub Pages está configurada. Nenhum histórico do navegador foi alterado.";
}

export function verifyNotFoundFallback(appSource: string, notFoundSource: string): string {
  const routes = getRoutes(appSource);
  const fallback = routes.find(({ path }) => path === "*");
  requireSource(fallback?.element.includes("NotFound"), "A rota wildcard não aponta para NotFound.");
  requireSource(
    appSource.includes('import NotFound from "./pages/NotFound";') &&
      notFoundSource.includes(">404</h1>") &&
      notFoundSource.includes("Page not found"),
    "O componente NotFound não declara a página de fallback.",
  );

  const router = routeObjects(routes);
  const invalidPath = "/__brewcraft_diagnostics_missing_route__";
  const invalidMatch = matchRoutes(router, invalidPath)?.at(-1);
  const knownMatch = matchRoutes(router, "/recipes")?.at(-1);
  requireSource(
    invalidMatch?.route.path === "*" && knownMatch?.route.path === "/recipes",
    "A rota inválida não selecionou o wildcard ou uma rota válida foi desviada ao fallback.",
  );
  return "React Router selecionou o wildcard real ligado a NotFound para uma URL inválida; o componente não foi montado.";
}
