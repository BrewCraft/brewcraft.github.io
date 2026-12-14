import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
import Layout from "./components/Layout";
import Dashboard from "./components/Dashboard";
import RecipesPage from "./components/RecipesPage";
import RecipeFormPage from "./components/RecipeFormPage";
import BatchesPage from "./components/BatchesPage";
import InventoryPage from "./components/InventoryPage";
import CalculatorsPage from "./components/CalculatorsPage";
import ProfilesPage from "./components/ProfilesPage";
import BatchDetailPage from "./components/BatchDetailPage";
import WaterPage from "./components/WaterPage";
import ReportsPage from "./components/ReportsPage";
import StylesPage from "./components/StylesPage";
import StyleDetailPage from "./components/StyleDetailPage";
import BrewDayPage from "./components/BrewDayPage";
import SettingsPage from "./components/SettingsPage";
import CloudSyncPage from "./components/CloudSyncPage";
import DevicesPage from "./components/DevicesPage";
import TimersPage from "./components/TimersPage";
import WebhooksPage from "./components/WebhooksPage";
import OrganizationsPage from "./components/OrganizationsPage";
import AiAssistant from "./components/AiAssistant";
import FermentationSimulator from "./components/FermentationSimulator";
import SharingPage from "./components/SharingPage";
import WaterProfilePage from "./components/WaterProfilePage";
import DiagnosticsPage from "./components/DiagnosticsPage";
import NotFound from "./pages/NotFound";
import { SettingsTheme } from "./lib/settings";

const queryClient = new QueryClient();

function RecipeFormRoute() {
  const { id } = useParams();
  return <RecipeFormPage key={id ?? "new"} />;
}

// Em hospedagens estáticas como GitHub Pages e em arquivos abertos direto do disco,
// o BrowserRouter pode quebrar por causa de rotas sem fallback do servidor.
// Usamos HashRouter nesses cenários para manter a navegação estável.
const Router = typeof window !== "undefined" &&
  (window.location.protocol === "file:" || window.location.hostname.endsWith("github.io"))
  ? HashRouter
  : BrowserRouter;

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <SettingsTheme />
      <Toaster />
      <Sonner />
      <Router>
        <Layout>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/recipes" element={<RecipesPage />} />
            <Route path="/recipes/new" element={<RecipeFormRoute />} />
            <Route path="/recipes/:id" element={<RecipeFormRoute />} />
            <Route path="/batches" element={<BatchesPage />} />
            <Route path="/batches/:id" element={<BatchDetailPage />} />
            <Route path="/devices" element={<DevicesPage />} />
            <Route path="/webhooks" element={<WebhooksPage />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/calculators" element={<CalculatorsPage />} />
            <Route path="/brew-day" element={<BrewDayPage />} />
            <Route path="/brewday" element={<BrewDayPage />} />
            <Route path="/profiles" element={<ProfilesPage />} />
            <Route path="/profiles/:type" element={<ProfilesPage />} />
            <Route path="/water" element={<WaterPage />} />
            <Route path="/styles" element={<StylesPage />} />
            <Route path="/styles/:code" element={<StyleDetailPage />} />
            <Route path="/estilos" element={<StylesPage />} />
            <Route path="/estilos/:code" element={<StyleDetailPage />} />
            <Route path="/fermentation" element={<Navigate to="/profiles/fermentacao" replace />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/cloud-sync" element={<CloudSyncPage />} />
            <Route path="/ai-assistant" element={<AiAssistant />} />
            <Route path="/timers" element={<TimersPage />} />
            <Route path="/fermentation-simulator" element={<FermentationSimulator />} />
            <Route path="/water-profile" element={<WaterProfilePage />} />
            <Route path="/organizations" element={<OrganizationsPage />} />
            <Route path="/sharing" element={<SharingPage />} />
            <Route path="/diagnostics" element={<DiagnosticsPage />} />
            <Route path="/share/recipe/:token" element={<div>Public Recipe Share</div>} />
            <Route path="/share/batch/:token" element={<div>Public Batch Share</div>} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Layout>
      </Router>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
