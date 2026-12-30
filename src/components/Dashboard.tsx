import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Beaker, FileText, Package, TrendingUp, Calculator, Droplets, Clock3, ChevronDown, ChevronRight, Radio, Globe, Zap, Shield, GitBranch, Cloud, Download, BarChart2, LineChart, PieChart } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { batchStatuses, reportSummary, recipeStats, recipeCost, type Batch, type Recipe } from "@/lib/recipe-calc";
import { fmt, money, useBatches, useInventory, useRecipes } from "@/lib/store";
import {
  LineChart as RechartsLineChart,
  Line,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";

export type TimeRange = "6m" | "1y" | "all";

interface ChartDataPoint {
  date: string;
  label: string;
  efficiency?: number;
  costPerLiter?: number;
}

interface ABVRange {
  range: string;
  count: number;
}

interface FermentationByStyle {
  style: string;
  avgDays: number;
  count: number;
}

interface IngredientCostData {
  batch: string;
  fermentables: number;
  hops: number;
  yeasts: number;
  miscs: number;
}

interface PeriodStats {
  totalBatches: number;
  finishedBatches: number;
  totalLiters: number;
  totalCost: number;
  avgEfficiency: number;
  avgCostPerLiter: number;
  avgABV: number;
  avgFermentationDays: number;
}

const TIME_RANGES: { value: TimeRange; label: string }[] = [
  { value: "6m", label: "Últimos 6 meses" },
  { value: "1y", label: "Último ano" },
  { value: "all", label: "Todo o período" },
];

const ABV_RANGES = [
  { min: 0, max: 3.5, label: "0-3.5%" },
  { min: 3.5, max: 5, label: "3.5-5%" },
  { min: 5, max: 7, label: "5-7%" },
  { min: 7, max: 10, label: "7-10%" },
  { min: 10, max: 100, label: "10%+" },
];

const CHART_COLORS = {
  primary: "#3b82f6",
  secondary: "#10b981",
  accent: "#f59e0b",
  danger: "#ef4444",
  purple: "#8b5cf6",
  pink: "#ec4899",
  cyan: "#06b6d4",
  orange: "#f97316",
};

export default function Dashboard() {
  const navigate = useNavigate();
  const [recipes] = useRecipes();
  const [batches] = useBatches();
  const [inventory] = useInventory();
  const [timeRange, setTimeRange] = useState<TimeRange>("6m");
  const [exportFormat, setExportFormat] = useState<"png" | "pdf">("png");
  const [isExporting, setIsExporting] = useState(false);

  const active = batches.filter(b => b.status !== "concluido" && b.status !== "planejamento");
  const low = inventory.filter(i => i.amount <= i.minAmount);
  const rep = reportSummary(batches);

  const filteredBatches = useMemo(() => {
    const now = new Date();
    let cutoff: Date;
    switch (timeRange) {
      case "6m":
        cutoff = new Date(now.getFullYear(), now.getMonth() - 6, 1);
        break;
      case "1y":
        cutoff = new Date(now.getFullYear() - 1, now.getMonth(), 1);
        break;
      default:
        return batches;
    }
    return batches.filter(b => new Date(b.brewDate) >= cutoff);
  }, [batches, timeRange]);

  const completedBatches = useMemo(() => 
    filteredBatches.filter(b => b.status === "concluido" || b.status === "condicionamento"),
    [filteredBatches]
  );

  const chartData = useMemo((): ChartDataPoint[] => {
    return [...completedBatches]
      .sort((a, b) => new Date(a.brewDate).getTime() - new Date(b.brewDate).getTime())
      .map((b, idx) => {
        const stats = recipeStats(b.recipe);
        const measuredOg = b.measuredOg ?? stats.og;
        const measuredFg = b.measuredFg ?? b.measurements.sort((a, c) => a.date.localeCompare(c.date)).at(-1)?.sg ?? stats.fg;
        const actualEfficiency = b.measuredOg && b.measuredVolumeL
          ? Math.round((b.measuredOg - 1) * 1000 * b.measuredVolumeL / 
              (b.recipe.fermentables.reduce((sum, f) => sum + (f.potential - 1) * 1000 * 8.3454 * f.kg, 0)) * 100)
          : stats.volumes.packaged > 0 ? b.recipe.equipment.efficiency : undefined;
        
        return {
          date: b.brewDate.slice(0, 10),
          label: `#${b.number}`,
          efficiency: actualEfficiency ? Math.min(100, Math.max(0, actualEfficiency)) : undefined,
          costPerLiter: stats.costPerLiter > 0 ? stats.costPerLiter : undefined,
        };
      });
  }, [completedBatches]);

  const abvDistribution = useMemo((): ABVRange[] => {
    return ABV_RANGES.map(range => ({
      range: range.label,
      count: completedBatches.filter(b => {
        const stats = recipeStats(b.recipe);
        const abv = stats.abv;
        return abv >= range.min && abv < range.max;
      }).length,
    }));
  }, [completedBatches]);

  const fermentationByStyle = useMemo((): FermentationByStyle[] => {
    const styleMap = new Map<string, { totalDays: number; count: number }>();
    completedBatches.forEach(b => {
      const style = b.recipe.styleCode || "Sem estilo";
      const days = b.recipe.fermentationDays || 0;
      const existing = styleMap.get(style) || { totalDays: 0, count: 0 };
      styleMap.set(style, { totalDays: existing.totalDays + days, count: existing.count + 1 });
    });
    return [...styleMap.entries()]
      .map(([style, data]) => ({
        style: style.length > 15 ? style.slice(0, 12) + "..." : style,
        avgDays: Math.round(data.totalDays / data.count * 10) / 10,
        count: data.count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [completedBatches]);

  const ingredientCostData = useMemo((): IngredientCostData[] => {
    return [...completedBatches]
      .sort((a, b) => new Date(a.brewDate).getTime() - new Date(b.brewDate).getTime())
      .slice(-10)
      .map(b => {
        const cost = recipeCost(b.recipe);
        return {
          batch: `#${b.number}`,
          fermentables: cost.fermentables,
          hops: cost.hops,
          yeasts: cost.yeasts,
          miscs: cost.miscs,
        };
      });
  }, [completedBatches]);

  const periodStats = useMemo((): PeriodStats => {
    const done = completedBatches;
    const liters = done.reduce((s, b) => s + (b.measuredVolumeL ?? b.recipe.equipment.batchL), 0);
    const cost = done.reduce((s, b) => s + recipeCost(b.recipe).total, 0);
    const efficiencies = done
      .map(b => {
        const stats = recipeStats(b.recipe);
        return b.measuredOg && b.measuredVolumeL
          ? Math.round((b.measuredOg - 1) * 1000 * b.measuredVolumeL / 
              (b.recipe.fermentables.reduce((sum, f) => sum + (f.potential - 1) * 1000 * 8.3454 * f.kg, 0)) * 100)
          : stats.volumes.packaged > 0 ? b.recipe.equipment.efficiency : undefined;
      })
      .filter((e): e is number => e !== undefined && e > 0 && e <= 100);
    const abvs = done.map(b => recipeStats(b.recipe).abv).filter(a => a > 0);
    const fermDays = done.map(b => b.recipe.fermentationDays).filter(d => d > 0);
    
    return {
      totalBatches: filteredBatches.length,
      finishedBatches: done.length,
      totalLiters: liters,
      totalCost: cost,
      avgEfficiency: efficiencies.length ? Math.round(efficiencies.reduce((a, b) => a + b, 0) / efficiencies.length) : 0,
      avgCostPerLiter: liters > 0 ? cost / liters : 0,
      avgABV: abvs.length ? Math.round(abvs.reduce((a, b) => a + b, 0) / abvs.length * 10) / 10 : 0,
      avgFermentationDays: fermDays.length ? Math.round(fermDays.reduce((a, b) => a + b, 0) / fermDays.length * 10) / 10 : 0,
    };
  }, [filteredBatches, completedBatches]);

  const stats = [
    { title: "Receitas", value: String(recipes.length), icon: FileText, change: "no seu caderno", to: "/recipes" },
    { title: "Lotes em andamento", value: String(active.length), icon: Beaker, change: `${batches.length} lotes no total`, to: "/batches" },
    { title: "Itens em estoque", value: String(inventory.length), icon: Package, change: `${low.length} com estoque baixo`, to: "/inventory" },
    { title: "Litros produzidos", value: `${fmt(rep.liters, 0)} L`, icon: TrendingUp, change: "lotes já brassados", to: "/reports" },
  ];

  const recent = [...batches].sort((a, b) => b.number - a.number).slice(0, 5);

  const capabilities = [
    { theme: "Receitas", items: ["Criação e edição com versionamento", "Importação/exportação BeerXML e BeerJSON", "Cálculo de stats (OG/FG/ABV/IBU/EBC)", "Lista de compras e desconto de inventário", "Prévia e confirmação via IA"] },
    { theme: "Calculadoras", items: ["OG/FG, ABV, IBU, EBC/SRM, eficiência, atenuação", "Correção de densidade por temperatura", "Brix→densidade, diluição, ajuste de volume", "Priming/carbonatação, sais minerais, água", "Mosturação, evaporação, inoculação, conversões"] },
    { theme: "Estoque", items: ["CRUD de ingredientes", "Verificação de disponibilidade", "Alertas de estoque baixo", "Persistência e backup"] },
    { theme: "Dispositivos", items: ["Tilt Hydrometer (BLE iBeacon + bridge local)", "iSpindel (HTTP POST + UDP bridge local)", "RAPT Pill (OAuth2 API proxy + polling)", "Central de Dispositivos: pareamento, calibração, status", "Leituras automáticas → medições de lote"] },
    { theme: "Brassagem", items: ["Lotes e etapas com snapshot da receita", "Temporizadores sincronizados (timestamp-based)", "Medições de densidade/temperatura", "Recuperação após reload/fechamento de aba"] },
    { theme: "Fermentação", items: ["Monitoramento e alertas automáticos", "Histórico de medições (manual + automático)", "Avaliação de tendências e estabilidade", "Atenuação aparente e estimativa ABV em tempo real", "Ausência prolongada e variação anormal de gravidade"] },
    { theme: "Temporizadores", items: ["Baseados em timestamps UTC (não contadores)", "Início, pausa, retomada, cancelamento, conclusão", "Sincronização multi-dispositivo (LWW + clock drift 2s)", "Persistência em nuvem (Google Drive/Dropbox)", "API REST + Webhooks (started/paused/completed)"] },
    { theme: "IA (BrewCraft AI)", items: ["Contexto sob demanda", "Propostas de criação/edição com confirmação", "Análise técnica e sensorial (parcial)", "Integração com calculadoras reais"] },
    { theme: "API REST", items: ["Recursos: Receitas, Lotes, Inventário, Perfis, Temporizadores", "Autenticação JWT, rate limiting, audit logs", "Validação Zod, códigos HTTP semânticos", "Documentação OpenAPI/Swagger"] },
    { theme: "Webhooks", items: ["10 eventos: receita, lote, inventário, fermentação, timer", "Assinatura HMAC-SHA256, validação de assinatura", "Retry queue com backoff exponencial", "Proteção anti-SSRF (IPs privados, metadata)", "Idempotência, histórico de entregas"] },
    { theme: "Backup/Sync", items: ["Exportação/importação de backup (13 coleções)", "Sincronização em nuvem (Google Drive/Dropbox)", "Auto-sync ao abrir/focar/online", "Resolução de conflitos por timestamp UTC", "Modo standalone 100% offline (file://)"] },
    { theme: "Analytics Avançado", items: ["Eficiência histórica por lote", "Custo por litro (R$/L) com breakdown", "Distribuição de ABV nos lotes", "Tempo de fermentação por estilo", "Breakdown de custos (fermentáveis/lúpulos/leveduras/diversos)", "Exportação PNG/PDF dos gráficos"] },
    { theme: "Comparativo de Receitas", items: ["Diff visual lado a lado", "Delta de stats (OG, FG, ABV, IBU, EBC, custo)", "Ingredientes adicionados/removidos/modificados", "Exportação PDF/JSON do comparativo"] },
    { theme: "QR Code no Brew Day", items: ["QR code com link direto para roteiro no celular", "Download do QR code", "Cópia do link para área de transferência"] },
    { theme: "App Nativo (Capacitor)", items: ["Android/iOS nativo via Capacitor", "Bluetooth LE direto (Tilt Hydrometer)", "Widgets na tela inicial"] },
    { theme: "Widgets Mobile", items: ["Timer de fervura na tela inicial", "Temperatura de fermentação na tela inicial"] },
    { theme: "MQTT + Home Assistant", items: ["Descoberta automática (auto-discovery)", "Sensores: gravidade, temperatura, bateria", "Integração nativa com Home Assistant"] },
    { theme: "BrewPi/BrewBlox", items: ["Controle automático de geladeira/resistência", "Integração via MQTT", "Perfis de temperatura programáveis"] },
  ];

  const [openThemes, setOpenThemes] = useState<Record<string, boolean>>({});
  const toggle = (t: string) => setOpenThemes(p => ({ ...p, [t]: !p[t] }));

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const element = document.getElementById("dashboard-content");
      if (!element) return;

      const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        backgroundColor: getComputedStyle(document.body).backgroundColor,
      });

      const imgData = canvas.toDataURL("image/png");

      if (exportFormat === "png") {
        const link = document.createElement("a");
        link.download = `brewcraft-dashboard-${new Date().toISOString().slice(0, 10)}.png`;
        link.href = imgData;
        link.click();
      } else {
        const pdf = new jsPDF({
          orientation: "landscape",
          unit: "px",
          format: [canvas.width, canvas.height],
        });
        pdf.addImage(imgData, "PNG", 0, 0, canvas.width, canvas.height);
        pdf.save(`brewcraft-dashboard-${new Date().toISOString().slice(0, 10)}.pdf`);
      }
    } catch (error) {
      console.error("Export failed:", error);
    } finally {
      setIsExporting(false);
    }
  };

  const StatCard = ({ title, value, icon: Icon, change, subIcon }: { title: string; value: string; icon: React.ComponentType<{ className?: string }>; change: string; subIcon?: React.ComponentType<{ className?: string }> }) => (
    <Card className="shadow-card">
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <p className="text-2xl font-bold mt-1">{value}</p>
            <p className="text-xs text-muted-foreground mt-1">{change}</p>
          </div>
          <div className="p-3 bg-primary/10 rounded-lg">
            <Icon className="h-6 w-6 text-primary" />
          </div>
        </div>
        {subIcon && <subIcon className="h-4 w-4 text-muted-foreground mt-2" />}
      </CardContent>
    </Card>
  );

  const ChartCard = ({ title, children, subtitle, icon: Icon }: { title: string; children: React.ReactNode; subtitle?: string; icon?: React.ComponentType<{ className?: string }> }) => (
    <Card className="shadow-card">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              {Icon && <Icon className="h-4 w-4 text-primary" />}
              {title}
            </CardTitle>
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );

  const NoDataMessage = () => (
    <div className="flex items-center justify-center h-64 text-muted-foreground">
      <div className="text-center">
        <BarChart2 className="h-12 w-12 mx-auto mb-2 opacity-50" />
        <p>Nenhum dado disponível para o período selecionado</p>
        <p className="text-sm">Complete alguns lotes para ver os gráficos</p>
      </div>
    </div>
  );

  return (
    <div className="space-y-6" id="dashboard-content">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Dashboard</h1>
          <p className="text-muted-foreground">Visão geral da sua cervejaria e análises avançadas.</p>
        </div>
        <SectionInfoButton sectionId="dashboard" />
        <div className="flex items-center gap-3">
          <Select value={timeRange} onValueChange={setTimeRange}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Período" />
            </SelectTrigger>
            <SelectContent>
              {TIME_RANGES.map(r => (
                <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={exportFormat} onValueChange={setExportFormat}>
            <SelectTrigger className="w-[120px]">
              <SelectValue placeholder="Formato" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="png">PNG</SelectItem>
              <SelectItem value="pdf">PDF</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={handleExport} disabled={isExporting} className="gap-2">
            <Download className="h-4 w-4" />
            {isExporting ? "Exportando..." : "Exportar"}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        {stats.map(s => (
          <Card key={s.title} className="shadow-card cursor-pointer hover:shadow-brew" onClick={() => navigate(s.to)}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{s.title}</CardTitle>
              <s.icon className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{s.value}</div>
              <p className="text-xs text-muted-foreground">{s.change}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Lotes no período"
          value={String(periodStats.totalBatches)}
          icon={FileText}
          change={`${periodStats.finishedBatches} concluídos`}
        />
        <StatCard
          title="Litros produzidos"
          value={`${fmt(periodStats.totalLiters, 0)} L`}
          icon={Droplets}
          change={money(periodStats.totalCost)}
        />
        <StatCard
          title="Eficiência média"
          value={`${periodStats.avgEfficiency}%`}
          icon={TrendingUp}
          change={`Custo médio: ${money(periodStats.avgCostPerLiter)}/L`}
        />
        <StatCard
          title="ABV médio"
          value={`${periodStats.avgABV}%`}
          icon={Beaker}
          change={`Fermentação: ${periodStats.avgFermentationDays} dias`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard
          title="Eficiência por lote"
          subtitle="Eficiência real da brassagem (%)"
          icon={LineChart}
        >
          {chartData.length > 0 && chartData.some(d => d.efficiency !== undefined) ? (
            <ResponsiveContainer width="100%" height={300}>
              <RechartsLineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  label={{ value: "%", angle: -90, position: "insideLeft", offset: 10, fontSize: 11 }}
                />
                <Tooltip
                  formatter={(value: number) => [`${value}%`, "Eficiência"]}
                  labelFormatter={(label: string) => `Lote ${label}`}
                  contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="efficiency"
                  stroke={CHART_COLORS.primary}
                  strokeWidth={2}
                  dot={{ r: 4, strokeWidth: 2 }}
                  activeDot={{ r: 6, strokeWidth: 2 }}
                  name="Eficiência (%)"
                  connectNulls
                />
              </RechartsLineChart>
            </ResponsiveContainer>
          ) : (
            <NoDataMessage />
          )}
        </ChartCard>

        <ChartCard
          title="Custo por litro"
          subtitle="Custo total / volume embalado (R$/L)"
          icon={BarChart2}
        >
          {chartData.length > 0 && chartData.some(d => d.costPerLiter !== undefined) ? (
            <ResponsiveContainer width="100%" height={300}>
              <RechartsLineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value) => money(value as number)}
                  label={{ value: "R$/L", angle: -90, position: "insideLeft", offset: 10, fontSize: 11 }}
                />
                <Tooltip
                  formatter={(value: number) => [money(value), "Custo/L"]}
                  labelFormatter={(label: string) => `Lote ${label}`}
                  contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="costPerLiter"
                  stroke={CHART_COLORS.secondary}
                  strokeWidth={2}
                  dot={{ r: 4, strokeWidth: 2 }}
                  activeDot={{ r: 6, strokeWidth: 2 }}
                  name="Custo/L (R$)"
                  connectNulls
                />
              </RechartsLineChart>
            </ResponsiveContainer>
          ) : (
            <NoDataMessage />
          )}
        </ChartCard>

        <ChartCard
          title="Distribuição de ABV"
          subtitle="Faixas de teor alcoólico nos lotes"
          icon={BarChart2}
        >
          {abvDistribution.some(d => d.count > 0) ? (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={abvDistribution} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} vertical={false} />
                <XAxis dataKey="range" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip
                  formatter={(value: number) => [`${value} lotes`, "Quantidade"]}
                  contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
                />
                <Bar
                  dataKey="count"
                  radius={[4, 4, 0, 0]}
                  name="Lotes"
                >
                  {abvDistribution.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={
                      index === 0 ? CHART_COLORS.primary :
                      index === 1 ? CHART_COLORS.secondary :
                      index === 2 ? CHART_COLORS.accent :
                      index === 3 ? CHART_COLORS.danger :
                      CHART_COLORS.purple
                    } />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <NoDataMessage />
          )}
        </ChartCard>

        <ChartCard
          title="Duração da fermentação por estilo"
          subtitle="Média de dias de fermentação"
          icon={Clock3}
        >
          {fermentationByStyle.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={fermentationByStyle} margin={{ top: 10, right: 10, left: 0, bottom: 0 }} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="style" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={120} />
                <Tooltip
                  formatter={(value: number) => [`${value} dias`, "Média"]}
                  labelFormatter={(label: string) => label}
                  contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
                />
                <Bar
                  dataKey="avgDays"
                  radius={[0, 4, 4, 0]}
                  name="Dias médios"
                  fill={CHART_COLORS.accent}
                >
                  {fermentationByStyle.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={CHART_COLORS.accent} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <NoDataMessage />
          )}
        </ChartCard>

        <ChartCard
          title="Custo de ingredientes por lote"
          subtitle="Últimos 10 lotes concluídos (empilhado)"
          icon={PieChart}
        >
          {ingredientCostData.length > 0 ? (
            <ResponsiveContainer width="100%" height={350}>
              <BarChart data={ingredientCostData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} vertical={false} />
                <XAxis dataKey="batch" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value) => money(value as number)}
                />
                <Tooltip
                  formatter={(value: number, name: string) => [money(value), name]}
                  labelFormatter={(label: string) => `Lote ${label}`}
                  contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
                />
                <Legend />
                <Bar dataKey="fermentables" stackId="a" name="Fermentáveis" fill={CHART_COLORS.primary} radius={[4, 4, 0, 0]} />
                <Bar dataKey="hops" stackId="a" name="Lúpulos" fill={CHART_COLORS.secondary} />
                <Bar dataKey="yeasts" stackId="a" name="Leveduras" fill={CHART_COLORS.accent} />
                <Bar dataKey="miscs" stackId="a" name="Diversos" fill={CHART_COLORS.purple} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <NoDataMessage />
          )}
        </ChartCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="shadow-card">
          <CardHeader><CardTitle>Lotes recentes</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {recent.length === 0 && <p className="text-sm text-muted-foreground">Nenhum lote ainda.</p>}
            {recent.map(b => (
              <button key={b.id} onClick={() => navigate(`/batches/${b.id}`)} className="w-full flex justify-between items-center rounded-md p-2 hover:bg-muted text-left">
                <span className="font-medium">#{b.number} {b.name}</span>
                <Badge variant="secondary">{batchStatuses.find(s => s.id === b.status)?.label}</Badge>
              </button>
            ))}
          </CardContent>
        </Card>
        <Card className="shadow-card">
          <CardHeader><CardTitle>Ações rápidas</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Button onClick={() => navigate("/recipes/new")} className="bg-gradient-primary text-primary-foreground"><Plus className="h-4 w-4 mr-2" />Nova receita</Button>
            <Button variant="outline" onClick={() => navigate("/batches")}><Beaker className="h-4 w-4 mr-2" />Novo lote</Button>
            <Button variant="outline" onClick={() => navigate("/calculators")}><Calculator className="h-4 w-4 mr-2" />Calculadoras</Button>
            <Button variant="outline" onClick={() => navigate("/brew-day")}><Clock3 className="h-4 w-4 mr-2" />Brew Day</Button>
            <Button variant="outline" onClick={() => navigate("/water")}><Droplets className="h-4 w-4 mr-2" />Química da água</Button>
          </CardContent>
        </Card>
      </div>

      <Card className="shadow-card">
        <CardHeader><CardTitle>Capacidades do BrewCraft</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {capabilities.map(c => (
            <div key={c.theme} className="border rounded-md">
              <button onClick={() => toggle(c.theme)} className="w-full flex items-center justify-between p-2 font-medium">
                <span>{c.theme}</span>
                {openThemes[c.theme] ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
              {openThemes[c.theme] && (
                <ul className="px-4 pb-2 list-disc text-sm text-muted-foreground">
                  {c.items.map(i => <li key={i}>{i}</li>)}
                </ul>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
