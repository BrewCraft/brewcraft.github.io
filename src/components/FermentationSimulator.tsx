"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
} from "recharts";
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Plus,
  Minus,
  Play,
  Download,
  Upload,
  Save,
  FileJson,
  Image,
  Settings,
  AlertTriangle,
  Info,
  HelpCircle,
  Loader2,
  FlaskConical,
  Thermometer,
  Droplets,
  Wind,
  Target,
  TrendingUp,
  TrendingDown,
  RotateCcw,
  Copy,
  Check,
  X,
  Search,
  Filter,
  Layers,
  Eye,
  EyeOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectGroup,
  SelectLabel,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip as TooltipUI,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Tooltip as RechartsTooltip } from "recharts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useSettings } from "@/lib/settings";
import { useRecipes, useBatches } from "@/lib/store";
import {
  simulateFermentation,
  compareScenarios,
  type FermentationParams,
  type SimulationResult,
  type SimulationPoint,
  type YeastProfile,
  type TemperatureProfile,
  type ScenarioVariation,
  yeastDatabase,
  getYeastProfile,
  estimateFG,
  calculateABV,
} from "@/lib/fermentation-simulator";

const fmt = (v: number, d = 2) => Number(v).toLocaleString("pt-BR", {
  minimumFractionDigits: d,
  maximumFractionDigits: d,
});

const fmtSg = (v: number) => v.toFixed(4);
const fmtPct = (v: number) => `${v.toFixed(1)}%`;
const fmtHours = (v: number) => `${v.toFixed(1)}h`;
const fmtDays = (v: number) => `${(v / 24).toFixed(1)}d`;

const YEAST_TYPES = ["Ale", "Lager", "Hybrid", "Wild", "Bacteria"] as const;
type YeastType = (typeof YEAST_TYPES)[number];

const FLOCCULATION_ORDER = ["Low", "Medium", "Medium-High", "High", "Very High"];

function yeastSort(a: YeastProfile, b: YeastProfile) {
  const typeOrder = YEAST_TYPES.indexOf(a.type) - YEAST_TYPES.indexOf(b.type);
  if (typeOrder !== 0) return typeOrder;
  return a.name.localeCompare(b.name, "pt-BR");
}

function getInitialTempProfile(): TemperatureProfile {
  return { kind: "constant", temperatureC: 20 };
}

function getDefaultParams(): FermentationParams {
  return {
    originalGravity: 1.050,
    yeast: "SafAle US-05",
    volumeL: 20,
    temperatureProfile: getInitialTempProfile(),
    simulationHours: 336,
    timeStepHours: 0.5,
    pitchRateMillionPerMlPerPlato: 0.75,
    viabilityPercent: 100,
  };
}

interface Scenario {
  id: string;
  label: string;
  params: FermentationParams;
  result: SimulationResult | null;
  color: string;
  visible: boolean;
}

const SCENARIO_COLORS = [
  "hsl(217, 91%, 60%)",
  "hsl(142, 76%, 36%)",
  "hsl(346, 87%, 59%)",
  "hsl(262, 83%, 58%)",
  "hsl(43, 96%, 56%)",
  "hsl(12, 88%, 59%)",
];

function generateScenarioId() {
  return `scenario-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function FermentationSimulator() {
  const { language: locale } = useSettings();
  const [recipes] = useRecipes();
  const [batches, saveBatches] = useBatches();

  const [params, setParams] = useState<FermentationParams>(getDefaultParams());
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [activeTab, setActiveTab] = useState<"results" | "comparison" | "export">("results");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showCellCount, setShowCellCount] = useState(false);
  const [tempProfileType, setTempProfileType] = useState<"constant" | "ramp" | "steps">("constant");
  const [stepList, setStepList] = useState<Array<{ timeHours: number; temperatureC: number }>>([
    { timeHours: 0, temperatureC: 20 },
    { timeHours: 72, temperatureC: 22 },
    { timeHours: 168, temperatureC: 18 },
  ]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [saveToBatchDialogOpen, setSaveToBatchDialogOpen] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [batchNote, setBatchNote] = useState("");

  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const profile = params.temperatureProfile;
    if (profile.kind === "constant") setTempProfileType("constant");
    else if (profile.kind === "ramp") setTempProfileType("ramp");
    else setTempProfileType("steps");
  }, [params.temperatureProfile]);

  useEffect(() => {
    if (tempProfileType === "steps" && stepList.length === 0) {
      setStepList([{ timeHours: 0, temperatureC: 20 }]);
    }
  }, [tempProfileType, stepList.length]);

  const runSimulation = useCallback(async () => {
    setIsSimulating(true);
    setWarnings([]);
    try {
      const simResult = simulateFermentation(params);
      setResult(simResult);
      setWarnings(simResult.warnings);
      if (scenarios.length > 0) {
        const baseParams = { ...params };
        const variations: ScenarioVariation[] = scenarios.map(s => ({
          label: s.label,
          temperatureProfile: s.params.temperatureProfile,
          yeast: s.params.yeast,
          originalGravity: s.params.originalGravity,
          pitchRateMillionPerMlPerPlato: s.params.pitchRateMillionPerMlPerPlato,
          viabilityPercent: s.params.viabilityPercent,
        }));
        const comparisons = compareScenarios(baseParams, variations);
        setScenarios(prev => prev.map((s, i) => ({
          ...s,
          result: comparisons[i].result,
        })));
      }
    } catch (e) {
      setWarnings([e instanceof Error ? e.message : "Erro na simulação"]);
    } finally {
      setIsSimulating(false);
    }
  }, [params, scenarios]);

  useEffect(() => {
    runSimulation();
  }, [runSimulation]);

  const handleParamChange = useCallback(<K extends keyof FermentationParams>(
    key: K,
    value: FermentationParams[K]
  ) => {
    setParams(prev => ({ ...prev, [key]: value }));
  }, []);

  const updateTemperatureProfile = useCallback((profile: TemperatureProfile) => {
    setParams(prev => ({ ...prev, temperatureProfile: profile }));
  }, []);

  const addScenario = useCallback(() => {
    const newScenario: Scenario = {
      id: generateScenarioId(),
      label: `Cenário ${scenarios.length + 1}`,
      params: { ...params },
      result: null,
      color: SCENARIO_COLORS[scenarios.length % SCENARIO_COLORS.length],
      visible: true,
    };
    setScenarios(prev => [...prev, newScenario]);
  }, [params, scenarios.length]);

  const removeScenario = useCallback((id: string) => {
    setScenarios(prev => prev.filter(s => s.id !== id));
  }, []);

  const updateScenario = useCallback((id: string, updates: Partial<Scenario>) => {
    setScenarios(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
  }, []);

  const loadCurrentRecipe = useCallback(() => {
    if (recipes.length === 0) return;
    const recipe = recipes[0];
    const yeast = recipe.yeasts[0]?.name || "SafAle US-05";
    const og = recipe.fermentables.reduce((sum, f) => sum + (f.kg * (f.potential - 1) * 1000), 0) / 1000 + 1;
    const volume = recipe.equipment.batchL - recipe.equipment.trubLossL - recipe.equipment.fermenterLossL;
    setParams(prev => ({
      ...prev,
      originalGravity: Math.max(1.001, og),
      volumeL: Math.max(0.1, volume),
      yeast,
      temperatureProfile: { kind: "constant", temperatureC: recipe.fermentationTempC || 20 },
      simulationHours: (recipe.fermentationDays || 14) * 24,
    }));
  }, [recipes]);

  const saveToBatch = useCallback(() => {
    if (!selectedBatchId || !result) return;
    const batch = batches.find(b => b.id === selectedBatchId);
    if (!batch) return;
    const updatedBatches = batches.map(b =>
      b.id === selectedBatchId
        ? {
            ...b,
            notes: (b.notes || "") + `\n\n--- Simulação de Fermentação ---\n${batchNote}\nOG: ${fmtSg(params.originalGravity)}\nFG: ${fmtSg(result.finalGravity)}\nABV: ${result.finalAbv}%\nAtenuação: ${fmtPct(estimateFG(params.originalGravity, getYeastProfile(params.yeast).attenuationTypical))}\nTempo para FG: ${fmtHours(result.timeToFgHours)}\nCO₂ Total: ${fmt(result.totalCo2ProducedG, 1)}g\nLevedura: ${typeof params.yeast === "string" ? params.yeast : params.yeast.name}\nPerfil Temp: ${JSON.stringify(params.temperatureProfile)}`,
            updatedAt: new Date().toISOString(),
          }
        : b
    );
    saveBatches(updatedBatches);
    setSaveToBatchDialogOpen(false);
  }, [selectedBatchId, result, batches, saveBatches, params, batchNote]);

  const exportSimulation = useCallback(() => {
    const data = {
      version: "1.0",
      timestamp: new Date().toISOString(),
      params,
      result,
      scenarios: scenarios.map(s => ({
        label: s.label,
        params: s.params,
        result: s.result,
      })),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fermentacao-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [params, result, scenarios]);

  const handleImport = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);
        if (data.params) {
          setParams(data.params);
          if (data.result) setResult(data.result);
          if (data.scenarios) {
            setScenarios(data.scenarios.map((s: { id?: string; label: string; params: FermentationParams; result?: SimulationResult }, i: number) => ({
              id: s.id || generateScenarioId(),
              label: s.label,
              params: s.params,
              result: s.result,
              color: SCENARIO_COLORS[i % SCENARIO_COLORS.length],
              visible: true,
            })));
          }
          setImportDialogOpen(false);
        }
      } catch {
        setWarnings(["Arquivo inválido"]);
      }
    };
    reader.readAsText(file);
  }, []);

  const exportChartPng = useCallback(() => {
    if (!chartRef.current) return;
    import("html2canvas").then(({ default: html2canvas }) => {
      html2canvas(chartRef.current!).then(canvas => {
        const link = document.createElement("a");
        link.download = `grafico-fermentacao-${Date.now()}.png`;
        link.href = canvas.toDataURL("image/png");
        link.click();
      });
    }).catch(() => {
      setWarnings(["Falha ao exportar gráfico. Instale html2canvas."]);
    });
  }, []);

  const yeast = useMemo(() => getYeastProfile(params.yeast), [params.yeast]);
  const estimatedFG = useMemo(() => estimateFG(params.originalGravity, yeast.attenuationTypical), [params.originalGravity, yeast.attenuationTypical]);
  const estimatedABV = useMemo(() => calculateABV(params.originalGravity, estimatedFG), [params.originalGravity, estimatedFG]);

  const chartData = useMemo(() => {
    if (!result) return [];
    return result.points.map(p => ({
      time: p.timeHours,
      timeDays: p.timeHours / 24,
      sg: p.sg,
      temp: p.temperatureC,
      abv: p.abv,
      co2Rate: p.co2RateGPerHour,
      attenuation: p.apparentAttenuationPct,
      realAttenuation: p.realAttenuationPct,
      cells: p.cellsBillionsPerMl,
    }));
  }, [result]);

  const keyPoints = useMemo(() => {
    if (!result || result.points.length === 0) return [];
    const points = result.points;
    const len = points.length;
    const indices = [
      0,
      Math.floor(len * 0.25),
      Math.floor(len * 0.5),
      Math.floor(len * 0.75),
      len - 1,
    ].filter((v, i, a) => a.indexOf(v) === i);
    return indices.map(i => points[i]);
  }, [result]);

  const comparisonChartData = useMemo(() => {
    if (scenarios.length === 0) return chartData.map(d => ({ ...d, scenario: "Base" }));
    const allData: Array<{ time: number; timeDays: number; sg: number; scenario: string; color: string }> = [];
    scenarios.filter(s => s.visible && s.result).forEach(s => {
      s.result!.points.forEach(p => {
        allData.push({
          time: p.timeHours,
          timeDays: p.timeHours / 24,
          sg: p.sg,
          scenario: s.label,
          color: s.color,
        });
      });
    });
    if (result) {
      result.points.forEach(p => {
        allData.push({
          time: p.timeHours,
          timeDays: p.timeHours / 24,
          sg: p.sg,
          scenario: "Base",
          color: "hsl(217, 91%, 60%)",
        });
      });
    }
    return allData;
  }, [scenarios, result, chartData]);

  return (
    <TooltipProvider>
      <div className="flex h-screen overflow-hidden bg-background">
        <aside
          className={`${sidebarOpen ? "w-96" : "w-16"} lg:w-96 transition-all duration-300 flex flex-col border-r border-border bg-card`}
        >
          <div className="flex items-center justify-between p-4 border-b border-border">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-primary" />
              <span className={sidebarOpen ? "font-semibold text-lg" : "hidden"}>
                Simulador
              </span>
            </div>
            <SectionInfoButton sectionId="fermentation-simulator" />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              aria-label={sidebarOpen ? "Colapsar painel" : "Expandir painel"}
            >
              {sidebarOpen ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </Button>
          </div>

          <ScrollArea className="flex-1 overflow-y-auto p-4 space-y-6">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Droplets className="h-4 w-4" /> Receita Base
                </CardTitle>
                <CardDescription className="text-xs">
                  OG, volume e estilo da receita
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="og" className="flex items-center gap-1">
                    OG
                    <TooltipUI>
                      <TooltipTrigger asChild>
                        <HelpCircle className="h-3 w-3 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs">
                        Gravidade original do mosto (ex: 1.050)
                      </TooltipContent>
                    </TooltipUI>
                  </Label>
                  <Input
                    id="og"
                    type="number"
                    step="0.001"
                    inputMode="decimal"
                    value={params.originalGravity}
                    onChange={e => handleParamChange("originalGravity", Number(e.target.value) || 1.050)}
                    min="1.001"
                    max="1.200"
                    className="text-right font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="volume" className="flex items-center gap-1">
                    Volume (L)
                    <TooltipUI>
                      <TooltipTrigger asChild>
                        <HelpCircle className="h-3 w-3 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs">
                        Volume do fermentador em litros
                      </TooltipContent>
                    </TooltipUI>
                  </Label>
                  <Input
                    id="volume"
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    value={params.volumeL}
                    onChange={e => handleParamChange("volumeL", Number(e.target.value) || 20)}
                    min="0.1"
                    max="10000"
                    className="text-right font-mono"
                  />
                </div>
                <Button
                  variant="outline"
                  className="w-full justify-start gap-2"
                  onClick={loadCurrentRecipe}
                  disabled={recipes.length === 0}
                >
                  <RotateCcw className="h-4 w-4" />
                  <span className={sidebarOpen ? "" : "hidden"}>Usar Receita Atual</span>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Settings className="h-4 w-4" /> Levedura
                </CardTitle>
                <CardDescription className="text-xs">
                  Seleção das 23 cepas do banco
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="yeast-select">Cepa</Label>
                  <Select
                    value={typeof params.yeast === "string" ? params.yeast : params.yeast.name}
                    onValueChange={value => handleParamChange("yeast", value)}
                  >
                    <SelectTrigger id="yeast-select" className="w-full">
                      <SelectValue placeholder="Selecione a levedura" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectGroup>
                        <SelectLabel>Ale</SelectLabel>
                        {yeastDatabase.filter(y => y.type === "Ale").sort(yeastSort).map(y => (
                          <SelectItem key={y.name} value={y.name}>
                            <div className="flex flex-col gap-1">
                              <span className="font-medium">{y.name}</span>
                              <span className="text-xs text-muted-foreground">
                                {y.lab} · Atenuação: {y.attenuationTypical}% · {y.tempMin}-{y.tempMax}°C
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel>Lager</SelectLabel>
                        {yeastDatabase.filter(y => y.type === "Lager").sort(yeastSort).map(y => (
                          <SelectItem key={y.name} value={y.name}>
                            <div className="flex flex-col gap-1">
                              <span className="font-medium">{y.name}</span>
                              <span className="text-xs text-muted-foreground">
                                {y.lab} · Atenuação: {y.attenuationTypical}% · {y.tempMin}-{y.tempMax}°C
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel>Hybrid / Wild / Bacteria</SelectLabel>
                        {yeastDatabase.filter(y => y.type !== "Ale" && y.type !== "Lager").sort(yeastSort).map(y => (
                          <SelectItem key={y.name} value={y.name}>
                            <div className="flex flex-col gap-1">
                              <span className="font-medium">{y.name}</span>
                              <span className="text-xs text-muted-foreground">
                                {y.lab} · {y.type} · Atenuação: {y.attenuationTypical}% · {y.tempMin}-{y.tempMax}°C
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                  <div>Tipo: <span className="text-foreground">{yeast.type}</span></div>
                  <div>Floculação: <span className="text-foreground">{yeast.flocculation}</span></div>
                  <div>Tol. Álcool: <span className="text-foreground">{yeast.alcoholTolerance}%</span></div>
                  <div>μmax: <span className="text-foreground">{yeast.muMaxOpt}/h</span></div>
                  <div>Fase Lag: <span className="text-foreground">{yeast.lagPhaseOpt}h</span></div>
                  <div>Ass. A: <span className="text-foreground">{yeast.asymptoticA}</span></div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Target className="h-4 w-4" /> Inoculação
                </CardTitle>
                <CardDescription className="text-xs">
                  Taxa de inoculação e viabilidade
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="pitch-rate" className="flex items-center gap-1">
                    Taxa (milhões células/mL/°P)
                    <TooltipUI>
                      <TooltipTrigger asChild>
                        <HelpCircle className="h-3 w-3 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs">
                        Padrão: 0.75 para ales, 1.5-2.0 para lagers
                      </TooltipContent>
                    </TooltipUI>
                  </Label>
                  <Slider
                    id="pitch-rate"
                    value={[params.pitchRateMillionPerMlPerPlato ?? 0.75]}
                    onValueChange={([v]) => handleParamChange("pitchRateMillionPerMlPerPlato", v)}
                    min={0.1}
                    max={3}
                    step={0.05}
                    className="w-full"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>0.1</span>
                    <span className="font-mono font-medium">
                      {fmt(params.pitchRateMillionPerMlPerPlato ?? 0.75, 2)} M/mL/°P
                    </span>
                    <span>3.0</span>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="viability" className="flex items-center gap-1">
                    Viabilidade (%)
                    <TooltipUI>
                      <TooltipTrigger asChild>
                        <HelpCircle className="h-3 w-3 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs">
                        Viabilidade da levedura (padrão 100% para fresca)
                      </TooltipContent>
                    </TooltipUI>
                  </Label>
                  <Slider
                    id="viability"
                    value={[params.viabilityPercent ?? 100]}
                    onValueChange={([v]) => handleParamChange("viabilityPercent", v)}
                    min={10}
                    max={100}
                    step={5}
                    className="w-full"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>10%</span>
                    <span className="font-mono font-medium">{params.viabilityPercent ?? 100}%</span>
                    <span>100%</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Thermometer className="h-4 w-4" /> Perfil de Temperatura
                </CardTitle>
                <CardDescription className="text-xs">
                  Constante, rampa ou degraus
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Tabs value={tempProfileType} onValueChange={setTempProfileType} className="w-full">
                  <TabsList className="grid w-full grid-cols-3">
                    <TabsTrigger value="constant">Constante</TabsTrigger>
                    <TabsTrigger value="ramp">Rampa</TabsTrigger>
                    <TabsTrigger value="steps">Degraus</TabsTrigger>
                  </TabsList>

                  <TabsContent value="constant" className="space-y-4 mt-4">
                    <div className="space-y-2">
                      <Label htmlFor="const-temp" className="flex items-center gap-1">
                        Temperatura (°C)
                        <TooltipUI>
                          <TooltipTrigger asChild>
                            <HelpCircle className="h-3 w-3 text-muted-foreground" />
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            Temperatura constante durante toda a fermentação
                          </TooltipContent>
                        </TooltipUI>
                      </Label>
                      <Slider
                        id="const-temp"
                        value={[
                          params.temperatureProfile.kind === "constant"
                            ? params.temperatureProfile.temperatureC
                            : 20,
                        ]}
                        onValueChange={([v]) =>
                          updateTemperatureProfile({ kind: "constant", temperatureC: v })
                        }
                        min={0}
                        max={50}
                        step={0.5}
                        className="w-full"
                      />
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>0°C</span>
                        <span className="font-mono font-medium">
                          {params.temperatureProfile.kind === "constant"
                            ? fmt(params.temperatureProfile.temperatureC, 1)
                            : "20.0"}°C
                        </span>
                        <span>50°C</span>
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="ramp" className="space-y-4 mt-4">
                    <div className="space-y-2">
                      <Label htmlFor="ramp-start" className="flex items-center gap-1">
                        Temp. Inicial (°C)
                        <TooltipUI>
                          <TooltipTrigger asChild>
                            <HelpCircle className="h-3 w-3 text-muted-foreground" />
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            Temperatura no início da fermentação
                          </TooltipContent>
                        </TooltipUI>
                      </Label>
                      <Slider
                        id="ramp-start"
                        value={[
                          params.temperatureProfile.kind === "ramp"
                            ? params.temperatureProfile.startTempC
                            : 18,
                        ]}
                        onValueChange={([v]) =>
                          updateTemperatureProfile({
                            kind: "ramp",
                            startTempC: v,
                            endTempC:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.endTempC
                                : 22,
                            rampStartHour:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.rampStartHour
                                : 24,
                            rampDurationHours:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.rampDurationHours
                                : 72,
                          })
                        }
                        min={0}
                        max={50}
                        step={0.5}
                        className="w-full"
                      />
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>0°C</span>
                        <span className="font-mono font-medium">
                          {params.temperatureProfile.kind === "ramp"
                            ? fmt(params.temperatureProfile.startTempC, 1)
                            : "18.0"}°C
                        </span>
                        <span>50°C</span>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="ramp-end" className="flex items-center gap-1">
                        Temp. Final (°C)
                        <TooltipUI>
                          <TooltipTrigger asChild>
                            <HelpCircle className="h-3 w-3 text-muted-foreground" />
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            Temperatura alvo ao final da rampa
                          </TooltipContent>
                        </TooltipUI>
                      </Label>
                      <Slider
                        id="ramp-end"
                        value={[
                          params.temperatureProfile.kind === "ramp"
                            ? params.temperatureProfile.endTempC
                            : 22,
                        ]}
                        onValueChange={([v]) =>
                          updateTemperatureProfile({
                            kind: "ramp",
                            startTempC:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.startTempC
                                : 18,
                            endTempC: v,
                            rampStartHour:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.rampStartHour
                                : 24,
                            rampDurationHours:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.rampDurationHours
                                : 72,
                          })
                        }
                        min={0}
                        max={50}
                        step={0.5}
                        className="w-full"
                      />
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>0°C</span>
                        <span className="font-mono font-medium">
                          {params.temperatureProfile.kind === "ramp"
                            ? fmt(params.temperatureProfile.endTempC, 1)
                            : "22.0"}°C
                        </span>
                        <span>50°C</span>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="ramp-duration" className="flex items-center gap-1">
                        Duração da Rampa (h)
                        <TooltipUI>
                          <TooltipTrigger asChild>
                            <HelpCircle className="h-3 w-3 text-muted-foreground" />
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            Tempo para transição da inicial para final
                          </TooltipContent>
                        </TooltipUI>
                      </Label>
                      <Slider
                        id="ramp-duration"
                        value={[
                          params.temperatureProfile.kind === "ramp"
                            ? params.temperatureProfile.rampDurationHours
                            : 72,
                        ]}
                        onValueChange={([v]) =>
                          updateTemperatureProfile({
                            kind: "ramp",
                            startTempC:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.startTempC
                                : 18,
                            endTempC:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.endTempC
                                : 22,
                            rampStartHour:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.rampStartHour
                                : 24,
                            rampDurationHours: v,
                          })
                        }
                        min={1}
                        max={336}
                        step={1}
                        className="w-full"
                      />
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>1h</span>
                        <span className="font-mono font-medium">
                          {params.temperatureProfile.kind === "ramp"
                            ? fmt(params.temperatureProfile.rampDurationHours, 0)
                            : "72"}h
                        </span>
                        <span>336h</span>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="ramp-start-hour" className="flex items-center gap-1">
                        Início da Rampa (h)
                        <TooltipUI>
                          <TooltipTrigger asChild>
                            <HelpCircle className="h-3 w-3 text-muted-foreground" />
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            Hora em que a rampa começa (pode manter temp inicial antes)
                          </TooltipContent>
                        </TooltipUI>
                      </Label>
                      <Slider
                        id="ramp-start-hour"
                        value={[
                          params.temperatureProfile.kind === "ramp"
                            ? params.temperatureProfile.rampStartHour
                            : 24,
                        ]}
                        onValueChange={([v]) =>
                          updateTemperatureProfile({
                            kind: "ramp",
                            startTempC:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.startTempC
                                : 18,
                            endTempC:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.endTempC
                                : 22,
                            rampStartHour: v,
                            rampDurationHours:
                              params.temperatureProfile.kind === "ramp"
                                ? params.temperatureProfile.rampDurationHours
                                : 72,
                          })
                        }
                        min={0}
                        max={168}
                        step={1}
                        className="w-full"
                      />
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>0h</span>
                        <span className="font-mono font-medium">
                          {params.temperatureProfile.kind === "ramp"
                            ? fmt(params.temperatureProfile.rampStartHour, 0)
                            : "24"}h
                        </span>
                        <span>168h</span>
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="steps" className="space-y-4 mt-4">
                    <div className="space-y-3">
                      {stepList.map((step, idx) => (
                        <div key={idx} className="flex items-center gap-2 p-3 bg-muted/50 rounded-lg">
                          <span className="text-xs font-mono text-muted-foreground w-6">#{idx + 1}</span>
                          <div className="flex-1 space-y-1">
                            <Label htmlFor={`step-time-${idx}`} className="text-xs">
                              Tempo (h)
                            </Label>
                            <Input
                              id={`step-time-${idx}`}
                              type="number"
                              step="0.5"
                              inputMode="decimal"
                              value={step.timeHours}
                              onChange={e => {
                                const newSteps = [...stepList];
                                newSteps[idx] = { ...newSteps[idx], timeHours: Number(e.target.value) || 0 };
                                setStepList(newSteps);
                                updateTemperatureProfile({ kind: "steps", steps: newSteps });
                              }}
                              min="0"
                              max={params.simulationHours}
                              className="w-24 text-right font-mono text-sm"
                            />
                          </div>
                          <div className="flex-1 space-y-1">
                            <Label htmlFor={`step-temp-${idx}`} className="text-xs">
                              Temp (°C)
                            </Label>
                            <Input
                              id={`step-temp-${idx}`}
                              type="number"
                              step="0.5"
                              inputMode="decimal"
                              value={step.temperatureC}
                              onChange={e => {
                                const newSteps = [...stepList];
                                newSteps[idx] = { ...newSteps[idx], temperatureC: Number(e.target.value) || 20 };
                                setStepList(newSteps);
                                updateTemperatureProfile({ kind: "steps", steps: newSteps });
                              }}
                              min="-10"
                              max="50"
                              className="w-24 text-right font-mono text-sm"
                            />
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              if (stepList.length <= 1) return;
                              const newSteps = stepList.filter((_, i) => i !== idx);
                              setStepList(newSteps);
                              updateTemperatureProfile({ kind: "steps", steps: newSteps });
                            }}
                            disabled={stepList.length <= 1}
                            className="text-destructive hover:text-destructive"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full"
                        onClick={() => {
                          const lastStep = stepList[stepList.length - 1];
                          const newSteps = [
                            ...stepList,
                            { timeHours: lastStep.timeHours + 24, temperatureC: lastStep.temperatureC },
                          ];
                          setStepList(newSteps);
                          updateTemperatureProfile({ kind: "steps", steps: newSteps });
                        }}
                      >
                        <Plus className="h-4 w-4 mr-2" />
                        Adicionar Degrau
                      </Button>
                    </div>
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Wind className="h-4 w-4" /> Simulação
                </CardTitle>
                <CardDescription className="text-xs">
                  Duração e passo de tempo
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="sim-hours" className="flex items-center gap-1">
                    Duração (h)
                    <TooltipUI>
                      <TooltipTrigger asChild>
                        <HelpCircle className="h-3 w-3 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs">
                        Tempo total de simulação em horas
                      </TooltipContent>
                    </TooltipUI>
                  </Label>
                  <Slider
                    id="sim-hours"
                    value={[params.simulationHours]}
                    onValueChange={([v]) => handleParamChange("simulationHours", v)}
                    min={24}
                    max={720}
                    step={12}
                    className="w-full"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>24h</span>
                    <span className="font-mono font-medium">{params.simulationHours}h ({fmtDays(params.simulationHours)})</span>
                    <span>720h</span>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="time-step" className="flex items-center gap-1">
                    Passo de Tempo (h)
                    <TooltipUI>
                      <TooltipTrigger asChild>
                        <HelpCircle className="h-3 w-3 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-xs">
                        Resolução temporal da simulação (menor = mais preciso)
                      </TooltipContent>
                    </TooltipUI>
                  </Label>
                  <Slider
                    id="time-step"
                    value={[params.timeStepHours ?? 0.5]}
                    onValueChange={([v]) => handleParamChange("timeStepHours", v)}
                    min={0.1}
                    max={4}
                    step={0.1}
                    className="w-full"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>0.1h</span>
                    <span className="font-mono font-medium">{fmt(params.timeStepHours ?? 0.5, 1)}h</span>
                    <span>4h</span>
                  </div>
                </div>
                <Button
                  className="w-full h-12 text-lg"
                  onClick={runSimulation}
                  disabled={isSimulating}
                >
                  {isSimulating ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin mr-2" />
                      Simulando...
                    </>
                  ) : (
                    <>
                      <Play className="h-5 w-5 mr-2" />
                      Simular
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            {warnings.length > 0 && (
              <Card className="border-destructive/50 bg-destructive/5">
                <CardContent className="space-y-2">
                  {warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2 text-sm text-destructive">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </ScrollArea>

          <div className="p-4 border-t border-border">
            <Button
              variant="outline"
              className="w-full justify-start gap-2"
              onClick={() => setExportDialogOpen(true)}
            >
              <Download className="h-4 w-4" />
              <span className={sidebarOpen ? "" : "hidden"}>Exportar JSON</span>
            </Button>
          </div>
        </aside>

        <main className="flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-border bg-card">
            <div className="flex items-center gap-4">
              <Tabs value={activeTab} onValueChange={setActiveTab} className="hidden sm:flex">
                <TabsList className="bg-transparent p-0">
                  <TabsTrigger value="results" className="px-4 py-2">
                    <TrendingUp className="h-4 w-4 mr-2" />
                    Resultados
                  </TabsTrigger>
                  <TabsTrigger value="comparison" className="px-4 py-2">
                    <Layers className="h-4 w-4 mr-2" />
                    Comparação
                  </TabsTrigger>
                  <TabsTrigger value="export" className="px-4 py-2">
                    <Download className="h-4 w-4 mr-2" />
                    Exportar
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <Select value={activeTab} onValueChange={setActiveTab} className="sm:hidden w-48">
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="results">Resultados</SelectItem>
                  <SelectItem value="comparison">Comparação</SelectItem>
                  <SelectItem value="export">Exportar</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="show-cells"
                checked={showCellCount}
                onCheckedChange={setShowCellCount}
                aria-label="Mostrar contagem de células"
              />
              <Label htmlFor="show-cells" className="text-sm cursor-pointer">
                Células
              </Label>
              <Button variant="outline" size="icon" onClick={exportChartPng} title="Exportar gráfico PNG">
                <Image className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" onClick={() => setImportDialogOpen(true)} title="Importar simulação">
                <Upload className="h-4 w-4" />
              </Button>
              <Dialog open={saveToBatchDialogOpen} onOpenChange={setSaveToBatchDialogOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" size="icon" title="Salvar no lote">
                    <Save className="h-4 w-4" />
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Salvar Simulação no Lote</DialogTitle>
                    <DialogDescription>
                      Associa os resultados da simulação a um lote existente
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="batch-select">Lote</Label>
                      <Select value={selectedBatchId} onValueChange={setSelectedBatchId}>
                        <SelectTrigger id="batch-select">
                          <SelectValue placeholder="Selecione um lote" />
                        </SelectTrigger>
                        <SelectContent>
                          {batches.map(b => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name} ({b.recipeName || "sem receita"})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="batch-note">Observação</Label>
                      <Input
                        id="batch-note"
                        value={batchNote}
                        onChange={e => setBatchNote(e.target.value)}
                        placeholder="Nota opcional..."
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setSaveToBatchDialogOpen(false)}>
                      Cancelar
                    </Button>
                    <Button onClick={saveToBatch} disabled={!selectedBatchId || !result}>
                      Salvar
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-4 space-y-6">
            {activeTab === "results" && result && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <SummaryCard
                    title="FG Prevista"
                    value={fmtSg(result.finalGravity)}
                    icon={FlaskConical}
                    description={`Estimada: ${fmtSg(estimatedFG)}`}
                  />
                  <SummaryCard
                    title="ABV"
                    value={`${result.finalAbv}%`}
                    icon={Wind}
                    description={`Estimado: ${fmt(estimatedABV, 1)}%`}
                  />
                  <SummaryCard
                    title="Tempo p/ FG"
                    value={fmtHours(result.timeToFgHours)}
                    icon={Target}
                    description={result.timeToFgHours < params.simulationHours ? "Alcançado" : "Não alcançado"}
                  />
                  <SummaryCard
                    title="Atenuação"
                    value={
                      result.points.length > 0
                        ? fmtPct(result.points[result.points.length - 1].apparentAttenuationPct)
                        : "—"
                    }
                    icon={TrendingDown}
                    description="Aparente final"
                  />
                  <SummaryCard
                    title="CO₂ Total"
                    value={`${fmt(result.totalCo2ProducedG, 1)}g`}
                    icon={Droplets}
                    description={`Pico: ${fmt(result.maxCo2RateGPerHour, 1)}g/h`}
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <ChartCard
                    title="Gravidade vs Tempo"
                    description="SG ao longo da fermentação"
                    ref={chartRef}
                  >
                    <ResponsiveContainer width="100%" height={300}>
                      <LineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis
                          dataKey="timeDays"
                          label={{ value: "Tempo (dias)", position: "bottom", offset: 10 }}
                          tickFormatter={v => fmt(v, 1)}
                        />
                        <YAxis
                          label={{ value: "SG", angle: -90, position: "left", offset: 10 }}
                          tickFormatter={v => v.toFixed(3)}
                          domain={[
                            Math.max(0.99, Math.min(...chartData.map(d => d.sg)) - 0.01),
                            Math.max(...chartData.map(d => d.sg)) + 0.005,
                          ]}
                        />
                        <Tooltip
                          content={<CustomTooltip
                            formatter={(value: number) => value.toFixed(4)}
                            label="SG"
                          />}
                        />
                        <Legend />
                        <Line
                          type="monotone"
                          dataKey="sg"
                          stroke="hsl(var(--primary))"
                          strokeWidth={2}
                          dot={false}
                          name="SG"
                        />
                        <Line
                          type="monotone"
                          dataKey="temp"
                          stroke="hsl(var(--destructive))"
                          strokeWidth={1.5}
                          strokeDasharray="5 5"
                          dot={false}
                          name="Temp (°C)"
                          yAxisId="right"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </ChartCard>

                  <ChartCard
                    title="Taxa de CO₂ vs Tempo"
                    description="Produção de CO₂ por hora"
                  >
                    <ResponsiveContainer width="100%" height={300}>
                      <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis
                          dataKey="timeDays"
                          label={{ value: "Tempo (dias)", position: "bottom", offset: 10 }}
                          tickFormatter={v => fmt(v, 1)}
                        />
                        <YAxis
                          label={{ value: "g/h", angle: -90, position: "left", offset: 10 }}
                          tickFormatter={v => fmt(v, 1)}
                        />
                        <Tooltip
                          content={<CustomTooltip
                            formatter={(value: number) => `${fmt(value, 1)} g/h`}
                            label="CO₂ Rate"
                          />}
                        />
                        <Area
                          type="monotone"
                          dataKey="co2Rate"
                          stroke="hsl(142, 76%, 36%)"
                          fill="hsl(142, 76%, 36%)"
                          fillOpacity={0.3}
                          name="CO₂ Rate"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </ChartCard>

                  <ChartCard
                    title="Atenuação vs Tempo"
                    description="Atenuação aparente ao longo do tempo"
                  >
                    <ResponsiveContainer width="100%" height={300}>
                      <LineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis
                          dataKey="timeDays"
                          label={{ value: "Tempo (dias)", position: "bottom", offset: 10 }}
                          tickFormatter={v => fmt(v, 1)}
                        />
                        <YAxis
                          label={{ value: "%", angle: -90, position: "left", offset: 10 }}
                          tickFormatter={v => fmtPct(v)}
                          domain={[0, 100]}
                        />
                        <Tooltip
                          content={<CustomTooltip
                            formatter={(value: number) => fmtPct(value)}
                            label="Atenuação"
                          />}
                        />
                        <Line
                          type="monotone"
                          dataKey="attenuation"
                          stroke="hsl(262, 83%, 58%)"
                          strokeWidth={2}
                          dot={false}
                          name="Aparente"
                        />
                        <Line
                          type="monotone"
                          dataKey="realAttenuation"
                          stroke="hsl(262, 83%, 58%)"
                          strokeWidth={1.5}
                          strokeDasharray="5 5"
                          dot={false}
                          name="Real"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </ChartCard>

                  {showCellCount && (
                    <ChartCard
                      title="Contagem de Células vs Tempo"
                      description="Células viáveis por mL (bilhões)"
                    >
                      <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                          <XAxis
                            dataKey="timeDays"
                            label={{ value: "Tempo (dias)", position: "bottom", offset: 10 }}
                            tickFormatter={v => fmt(v, 1)}
                          />
                          <YAxis
                            label={{ value: "Bilhões/mL", angle: -90, position: "left", offset: 10 }}
                            tickFormatter={v => fmt(v, 1)}
                          />
                          <Tooltip
                            content={<CustomTooltip
                              formatter={(value: number) => `${fmt(value, 1)} Bi/mL`}
                              label="Células"
                            />}
                          />
                          <Line
                            type="monotone"
                            dataKey="cells"
                            stroke="hsl(43, 96%, 56%)"
                            strokeWidth={2}
                            dot={false}
                            name="Células"
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </ChartCard>
                  )}
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Pontos-Chave da Fermentação</CardTitle>
                    <CardDescription className="text-xs">Tempo 0, 25%, 50%, 75%, 100%</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Tempo</TableHead>
                          <TableHead>SG</TableHead>
                          <TableHead>Temp (°C)</TableHead>
                          <TableHead>ABV (%)</TableHead>
                          <TableHead>CO₂ (g/h)</TableHead>
                          <TableHead>Aten. Apar. (%)</TableHead>
                          <TableHead>Aten. Real (%)</TableHead>
                          {showCellCount && <TableHead>Células (Bi/mL)</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {keyPoints.map((p, i) => (
                          <TableRow key={i}>
                            <TableCell className="font-mono">
                              {fmt(p.timeHours, 1)}h ({fmt(p.timeHours / 24, 1)}d)
                            </TableCell>
                            <TableCell className="font-mono">{fmtSg(p.sg)}</TableCell>
                            <TableCell className="font-mono">{fmt(p.temperatureC, 1)}</TableCell>
                            <TableCell className="font-mono">{fmt(p.abv, 2)}</TableCell>
                            <TableCell className="font-mono">{fmt(p.co2RateGPerHour, 1)}</TableCell>
                            <TableCell className="font-mono">{fmtPct(p.apparentAttenuationPct)}</TableCell>
                            <TableCell className="font-mono">{fmtPct(p.realAttenuationPct)}</TableCell>
                            {showCellCount && (
                              <TableCell className="font-mono">{fmt(p.cellsBillionsPerMl, 1)}</TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </>
            )}

            {activeTab === "comparison" && (
              <>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-base">Comparação de Cenários</CardTitle>
                      <CardDescription className="text-xs">
                        Varie levedura, temperatura, OG ou taxa de inoculação
                      </CardDescription>
                    </div>
                    <Button onClick={addScenario} disabled={scenarios.length >= 6}>
                      <Plus className="h-4 w-4 mr-2" />
                      Adicionar Cenário
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {scenarios.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground">
                        <Layers className="h-12 w-12 mx-auto mb-4 opacity-50" />
                        <p>Nenhum cenário adicionado. Clique em "Adicionar Cenário" para começar.</p>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-3">
                          {scenarios.map((scenario, idx) => (
                            <ScenarioRow
                              key={scenario.id}
                              scenario={scenario}
                              index={idx}
                              baseParams={params}
                              onUpdate={updateScenario}
                              onRemove={removeScenario}
                              yeastDatabase={yeastDatabase}
                            />
                          ))}
                        </div>
                        <ChartCard
                          title="Comparação SG vs Tempo"
                          description="Múltiplos cenários sobrepostos"
                          className="h-[400px]"
                        >
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={comparisonChartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                              <XAxis
                                dataKey="timeDays"
                                label={{ value: "Tempo (dias)", position: "bottom", offset: 10 }}
                                tickFormatter={v => fmt(v, 1)}
                              />
                              <YAxis
                                label={{ value: "SG", angle: -90, position: "left", offset: 10 }}
                                tickFormatter={v => v.toFixed(3)}
                                domain={[
                                  Math.max(0.99, Math.min(...comparisonChartData.map(d => d.sg)) - 0.01),
                                  Math.max(...comparisonChartData.map(d => d.sg)) + 0.005,
                                ]}
                              />
                              <Tooltip
                                content={<CustomTooltip
                                  formatter={(value: number) => value.toFixed(4)}
                                  label="SG"
                                />}
                              />
                              <Legend />
                              {comparisonChartData.length > 0 &&
                                [...new Set(comparisonChartData.map(d => d.scenario))].map((scenarioName, i) => {
                                  const scenarioData = comparisonChartData.filter(d => d.scenario === scenarioName);
                                  const color = scenarioData[0]?.color || SCENARIO_COLORS[i % SCENARIO_COLORS.length];
                                  return (
                                    <Line
                                      key={scenarioName}
                                      type="monotone"
                                      dataKey="sg"
                                      data={scenarioData}
                                      stroke={color}
                                      strokeWidth={scenarioName === "Base" ? 2.5 : 2}
                                      strokeDasharray={scenarioName === "Base" ? undefined : "5 5"}
                                      dot={false}
                                      name={scenarioName}
                                    />
                                  );
                                })}
                            </LineChart>
                          </ResponsiveContainer>
                        </ChartCard>
                        {scenarios.some(s => s.result) && (
                          <Card>
                            <CardHeader>
                              <CardTitle className="text-base">Métricas Finais Comparativas</CardTitle>
                            </CardHeader>
                            <CardContent>
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>Cenário</TableHead>
                                    <TableHead>FG</TableHead>
                                    <TableHead>ABV (%)</TableHead>
                                    <TableHead>Tempo FG (h)</TableHead>
                                    <TableHead>CO₂ Total (g)</TableHead>
                                    <TableHead>Δ FG</TableHead>
                                    <TableHead>Δ ABV</TableHead>
                                    <TableHead>Δ Tempo (h)</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {result && (
                                    <TableRow className="font-medium bg-muted/50">
                                      <TableCell>Base</TableCell>
                                      <TableCell className="font-mono">{fmtSg(result.finalGravity)}</TableCell>
                                      <TableCell className="font-mono">{fmt(result.finalAbv, 2)}</TableCell>
                                      <TableCell className="font-mono">{fmt(result.timeToFgHours, 1)}</TableCell>
                                      <TableCell className="font-mono">{fmt(result.totalCo2ProducedG, 1)}</TableCell>
                                      <TableCell className="font-mono text-muted-foreground">—</TableCell>
                                      <TableCell className="font-mono text-muted-foreground">—</TableCell>
                                      <TableCell className="font-mono text-muted-foreground">—</TableCell>
                                    </TableRow>
                                  )}
                                  {scenarios
                                    .filter(s => s.result)
                                    .map((s, i) => (
                                      <TableRow key={s.id}>
                                        <TableCell className="flex items-center gap-2">
                                          <div
                                            className="w-3 h-3 rounded-full"
                                            style={{ backgroundColor: s.color }}
                                          />
                                          {s.label}
                                        </TableCell>
                                        <TableCell className="font-mono">{fmtSg(s.result!.finalGravity)}</TableCell>
                                        <TableCell className="font-mono">{fmt(s.result!.finalAbv, 2)}</TableCell>
                                        <TableCell className="font-mono">{fmt(s.result!.timeToFgHours, 1)}</TableCell>
                                        <TableCell className="font-mono">{fmt(s.result!.totalCo2ProducedG, 1)}</TableCell>
                                        <TableCell className="font-mono">
                                          {s.result!.finalGravity >= result!.finalGravity ? (
                                            <TrendingUp className="h-4 w-4 text-destructive inline" />
                                          ) : (
                                            <TrendingDown className="h-4 w-4 text-green-600 inline" />
                                          )}
                                          {fmt(Math.abs(s.result!.finalGravity - result!.finalGravity), 4)}
                                        </TableCell>
                                        <TableCell className="font-mono">
                                          {s.result!.finalAbv >= result!.finalAbv ? (
                                            <TrendingUp className="h-4 w-4 text-destructive inline" />
                                          ) : (
                                            <TrendingDown className="h-4 w-4 text-green-600 inline" />
                                          )}
                                          {fmt(Math.abs(s.result!.finalAbv - result!.finalAbv), 2)}
                                        </TableCell>
                                        <TableCell className="font-mono">
                                          {s.result!.timeToFgHours >= result!.timeToFgHours ? (
                                            <TrendingUp className="h-4 w-4 text-destructive inline" />
                                          ) : (
                                            <TrendingDown className="h-4 w-4 text-green-600 inline" />
                                          )}
                                          {fmt(Math.abs(s.result!.timeToFgHours - result!.timeToFgHours), 1)}
                                        </TableCell>
                                      </TableRow>
                                    ))}
                                </TableBody>
                              </Table>
                            </CardContent>
                          </Card>
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>
              </>
            )}

            {activeTab === "export" && (
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Exportar Simulação</CardTitle>
                    <CardDescription className="text-xs">
                      Salve a configuração e resultados como JSON
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex gap-4 flex-wrap">
                      <Button onClick={exportSimulation}>
                        <FileJson className="h-4 w-4 mr-2" />
                        Exportar JSON
                      </Button>
                      <Button variant="outline" onClick={exportChartPng}>
                        <Image className="h-4 w-4 mr-2" />
                        Exportar Gráfico (PNG)
                      </Button>
                    </div>
                    <Separator />
                    <div className="space-y-2">
                      <Label>Prévia do JSON</Label>
                      <ScrollArea className="h-64 bg-muted/50 rounded p-4 font-mono text-xs overflow-auto">
                        <pre>{JSON.stringify(
                          {
                            version: "1.0",
                            timestamp: new Date().toISOString(),
                            params,
                            result,
                            scenarios: scenarios.map(s => ({
                              label: s.label,
                              params: s.params,
                              result: s.result,
                            })),
                          },
                          null,
                          2
                        )}</pre>
                      </ScrollArea>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Importar Simulação</CardTitle>
                    <CardDescription className="text-xs">
                      Carregue um arquivo JSON exportado anteriormente
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="border-2 border-dashed border-border rounded-lg p-8 text-center">
                      <Upload className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                      <p className="text-muted-foreground mb-4">Arraste um arquivo JSON aqui ou clique para selecionar</p>
                      <Input
                        type="file"
                        accept=".json"
                        className="hidden"
                        id="import-file"
                        onChange={e => e.target.files?.[0] && handleImport(e.target.files[0])}
                      />
                      <Button variant="outline" onClick={() => document.getElementById("import-file")?.click()}>
                        Selecionar Arquivo
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </main>

        <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Exportar Simulação</DialogTitle>
              <DialogDescription>
                O arquivo JSON conterá todos os parâmetros, resultados e cenários
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <Button className="w-full" onClick={exportSimulation}>
                <FileJson className="h-4 w-4 mr-2" />
                Confirmar Exportação
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Importar Simulação</DialogTitle>
              <DialogDescription>
                Selecione um arquivo JSON exportado anteriormente
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <Input
                type="file"
                accept=".json"
                id="import-file-dialog"
                onChange={e => e.target.files?.[0] && handleImport(e.target.files[0])}
                className="mb-4"
              />
              <Label htmlFor="import-file-dialog" className="cursor-pointer">
                <Button variant="outline" className="w-full">
                  <Upload className="h-4 w-4 mr-2" />
                  Selecionar Arquivo
                </Button>
              </Label>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}

interface SummaryCardProps {
  title: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  description?: string;
}

function SummaryCard({ title, value, icon: Icon, description }: SummaryCardProps) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Icon className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{title}</p>
              <p className="text-2xl font-bold font-mono tabular-nums">{value}</p>
            </div>
          </div>
        </div>
        {description && (
          <p className="text-xs text-muted-foreground mt-2">{description}</p>
        )}
      </CardContent>
    </Card>
  );
}

interface ChartCardProps {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  ref?: React.Ref<HTMLDivElement>;
}

function ChartCard({ title, description, children, className, ref }: ChartCardProps) {
  return (
    <Card ref={ref} className={className}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription className="text-xs">{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

interface ScenarioRowProps {
  scenario: Scenario;
  index: number;
  baseParams: FermentationParams;
  onUpdate: (id: string, updates: Partial<Scenario>) => void;
  onRemove: (id: string) => void;
  yeastDatabase: YeastProfile[];
}

function ScenarioRow({
  scenario,
  index,
  baseParams,
  onUpdate,
  onRemove,
  yeastDatabase,
}: ScenarioRowProps) {
  const [expanded, setExpanded] = useState(false);
  const [localParams, setLocalParams] = useState<FermentationParams>(scenario.params);
  const [variationType, setVariationType] = useState<"yeast" | "temp" | "og" | "pitch">("yeast");

  const handleVariationChange = (type: "yeast" | "temp" | "og" | "pitch") => {
    setVariationType(type);
    const newParams = { ...baseParams };
    switch (type) {
      case "yeast":
        newParams.yeast = scenario.params.yeast;
        break;
      case "temp":
        newParams.temperatureProfile = scenario.params.temperatureProfile;
        break;
      case "og":
        newParams.originalGravity = scenario.params.originalGravity;
        break;
      case "pitch":
        newParams.pitchRateMillionPerMlPerPlato = scenario.params.pitchRateMillionPerMlPerPlato;
        newParams.viabilityPercent = scenario.params.viabilityPercent;
        break;
    }
    setLocalParams(newParams);
  };

  const applyVariation = () => {
    onUpdate(scenario.id, { params: localParams });
    setExpanded(false);
  };

  return (
    <Card className="overflow-hidden">
      <div className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white"
              style={{ backgroundColor: scenario.color }}
            >
              {index + 1}
            </div>
            <div>
              <Input
                value={scenario.label}
                onChange={e => onUpdate(scenario.id, { label: e.target.value })}
                className="w-48 bg-transparent border-none focus:ring-0 text-sm font-medium"
                placeholder="Nome do cenário"
              />
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline" className="text-xs">
                  {variationType === "yeast" ? "Levedura" : variationType === "temp" ? "Temp" : variationType === "og" ? "OG" : "Inoculação"}
                </Badge>
                <Checkbox
                  checked={scenario.visible}
                  onCheckedChange={v => onUpdate(scenario.id, { visible: v })}
                  aria-label="Mostrar no gráfico"
                />
                <Label className="text-xs cursor-pointer">Visível</Label>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => setExpanded(!expanded)}>
              {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>
            {scenarios.length > 1 && (
              <Button variant="ghost" size="icon" onClick={() => onRemove(scenario.id)} className="text-destructive hover:text-destructive">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
      <Collapsible open={expanded} onOpenChange={setExpanded}>
        <CollapsibleContent className="pb-4 px-4 space-y-4">
          <div className="flex gap-2 flex-wrap">
            {(["yeast", "temp", "og", "pitch"] as const).map(type => (
              <Button
                key={type}
                variant={variationType === type ? "default" : "outline"}
                size="sm"
                onClick={() => handleVariationChange(type)}
              >
                {type === "yeast" && <FlaskConical className="h-3 w-3 mr-1" />}
                {type === "temp" && <Thermometer className="h-3 w-3 mr-1" />}
                {type === "og" && <Target className="h-3 w-3 mr-1" />}
                {type === "pitch" && <Droplets className="h-3 w-3 mr-1" />}
                {type === "yeast" && "Levedura"}
                {type === "temp" && "Temperatura"}
                {type === "og" && "OG"}
                {type === "pitch" && "Inoculação"}
              </Button>
            ))}
          </div>

          {variationType === "yeast" && (
            <div className="space-y-2">
              <Label>Cepa de Levedura</Label>
              <Select
                value={typeof localParams.yeast === "string" ? localParams.yeast : localParams.yeast.name}
                onValueChange={value => setLocalParams(prev => ({ ...prev, yeast: value }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {yeastDatabase.map(y => (
                    <SelectItem key={y.name} value={y.name}>
                      {y.name} ({y.lab}, {y.attenuationTypical}%, {y.tempMin}-{y.tempMax}°C)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {variationType === "temp" && (
            <div className="space-y-4">
              <Label>Tipo de Perfil</Label>
              <Select
                value={localParams.temperatureProfile.kind}
                onValueChange={value => {
                  let newProfile: TemperatureProfile;
                  if (value === "constant") newProfile = { kind: "constant", temperatureC: 20 };
                  else if (value === "ramp") newProfile = { kind: "ramp", startTempC: 18, endTempC: 22, rampStartHour: 24, rampDurationHours: 72 };
                  else newProfile = { kind: "steps", steps: [{ timeHours: 0, temperatureC: 20 }] };
                  setLocalParams(prev => ({ ...prev, temperatureProfile: newProfile }));
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="constant">Constante</SelectItem>
                  <SelectItem value="ramp">Rampa</SelectItem>
                  <SelectItem value="steps">Degraus</SelectItem>
                </SelectContent>
              </Select>

              {localParams.temperatureProfile.kind === "constant" && (
                <div className="space-y-2">
                  <Label className="flex items-center gap-1">
                    Temperatura (°C)
                    <Input
                      type="number"
                      step="0.5"
                      inputMode="decimal"
                      value={localParams.temperatureProfile.temperatureC}
                      onChange={e => setLocalParams(prev => ({
                        ...prev,
                        temperatureProfile: { ...prev.temperatureProfile, kind: "constant", temperatureC: Number(e.target.value) || 20 },
                      }))}
                      className="w-24 ml-auto text-right font-mono"
                    />
                  </Label>
                </div>
              )}

              {localParams.temperatureProfile.kind === "ramp" && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1">
                      Inicial (°C)
                      <Input
                        type="number"
                        step="0.5"
                        inputMode="decimal"
                        value={localParams.temperatureProfile.startTempC}
                        onChange={e => setLocalParams(prev => ({
                          ...prev,
                          temperatureProfile: { ...prev.temperatureProfile, kind: "ramp", startTempC: Number(e.target.value) || 18 },
                        }))}
                        className="w-full text-right font-mono"
                      />
                    </Label>
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1">
                      Final (°C)
                      <Input
                        type="number"
                        step="0.5"
                        inputMode="decimal"
                        value={localParams.temperatureProfile.endTempC}
                        onChange={e => setLocalParams(prev => ({
                          ...prev,
                          temperatureProfile: { ...prev.temperatureProfile, kind: "ramp", endTempC: Number(e.target.value) || 22 },
                        }))}
                        className="w-full text-right font-mono"
                      />
                    </Label>
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1">
                      Início Rampa (h)
                      <Input
                        type="number"
                        step="1"
                        inputMode="decimal"
                        value={localParams.temperatureProfile.rampStartHour}
                        onChange={e => setLocalParams(prev => ({
                          ...prev,
                          temperatureProfile: { ...prev.temperatureProfile, kind: "ramp", rampStartHour: Number(e.target.value) || 24 },
                        }))}
                        className="w-full text-right font-mono"
                      />
                    </Label>
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1">
                      Duração (h)
                      <Input
                        type="number"
                        step="1"
                        inputMode="decimal"
                        value={localParams.temperatureProfile.rampDurationHours}
                        onChange={e => setLocalParams(prev => ({
                          ...prev,
                          temperatureProfile: { ...prev.temperatureProfile, kind: "ramp", rampDurationHours: Number(e.target.value) || 72 },
                        }))}
                        className="w-full text-right font-mono"
                      />
                    </Label>
                  </div>
                </div>
              )}

              {localParams.temperatureProfile.kind === "steps" && (
                <div className="space-y-3">
                  {localParams.temperatureProfile.steps.map((step, idx) => (
                    <div key={idx} className="flex items-center gap-2 p-2 bg-muted/50 rounded-lg">
                      <span className="text-xs font-mono text-muted-foreground w-6">#{idx + 1}</span>
                      <div className="flex-1">
                        <Label className="text-xs">Tempo (h)</Label>
                        <Input
                          type="number"
                          step="0.5"
                          inputMode="decimal"
                          value={step.timeHours}
                          onChange={e => {
                            const newSteps = [...localParams.temperatureProfile.steps];
                            newSteps[idx] = { ...newSteps[idx], timeHours: Number(e.target.value) || 0 };
                            setLocalParams(prev => ({
                              ...prev,
                              temperatureProfile: { kind: "steps", steps: newSteps },
                            }));
                          }}
                          className="w-24 text-right font-mono text-sm"
                        />
                      </div>
                      <div className="flex-1">
                        <Label className="text-xs">Temp (°C)</Label>
                        <Input
                          type="number"
                          step="0.5"
                          inputMode="decimal"
                          value={step.temperatureC}
                          onChange={e => {
                            const newSteps = [...localParams.temperatureProfile.steps];
                            newSteps[idx] = { ...newSteps[idx], temperatureC: Number(e.target.value) || 20 };
                            setLocalParams(prev => ({
                              ...prev,
                              temperatureProfile: { kind: "steps", steps: newSteps },
                            }));
                          }}
                          className="w-24 text-right font-mono text-sm"
                        />
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          if (localParams.temperatureProfile.steps.length <= 1) return;
                          const newSteps = localParams.temperatureProfile.steps.filter((_, i) => i !== idx);
                          setLocalParams(prev => ({
                            ...prev,
                            temperatureProfile: { kind: "steps", steps: newSteps },
                          }));
                        }}
                        disabled={localParams.temperatureProfile.steps.length <= 1}
                        className="text-destructive"
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      const lastStep = localParams.temperatureProfile.steps[localParams.temperatureProfile.steps.length - 1];
                      const newSteps = [
                        ...localParams.temperatureProfile.steps,
                        { timeHours: lastStep.timeHours + 24, temperatureC: lastStep.temperatureC },
                      ];
                      setLocalParams(prev => ({
                        ...prev,
                        temperatureProfile: { kind: "steps", steps: newSteps },
                      }));
                    }}
                  >
                    <Plus className="h-3 w-3 mr-1" />
                    Adicionar Degrau
                  </Button>
                </div>
              )}
            </div>
          )}

          {variationType === "og" && (
            <div className="space-y-2">
              <Label className="flex items-center gap-1">
                OG
                <Input
                  type="number"
                  step="0.001"
                  inputMode="decimal"
                  value={localParams.originalGravity}
                  onChange={e => setLocalParams(prev => ({ ...prev, originalGravity: Number(e.target.value) || 1.050 }))}
                  className="w-32 ml-auto text-right font-mono"
                  min="1.001"
                  max="1.200"
                />
              </Label>
            </div>
          )}

          {variationType === "pitch" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-1">
                  Taxa (M/mL/°P)
                  <Input
                    type="number"
                    step="0.05"
                    inputMode="decimal"
                    value={localParams.pitchRateMillionPerMlPerPlato ?? 0.75}
                    onChange={e => setLocalParams(prev => ({ ...prev, pitchRateMillionPerMlPerPlato: Number(e.target.value) || 0.75 }))}
                    className="w-32 ml-auto text-right font-mono"
                    min="0.1"
                    max="3"
                  />
                </Label>
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-1">
                  Viabilidade (%)
                  <Input
                    type="number"
                    step="5"
                    inputMode="decimal"
                    value={localParams.viabilityPercent ?? 100}
                    onChange={e => setLocalParams(prev => ({ ...prev, viabilityPercent: Number(e.target.value) || 100 }))}
                    className="w-32 ml-auto text-right font-mono"
                    min="10"
                    max="100"
                  />
                </Label>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-4 border-t">
            <Button onClick={applyVariation}>Aplicar</Button>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number; name: string; color: string }>; label?: string }) {
  if (!active || !payload?.length) return null;

  return (
    <div className="bg-background border border-border rounded-lg shadow-lg p-3 min-w-[180px]">
      {payload.map((item, index) => (
        <div key={index} className="flex items-center gap-2 text-sm">
          <div
            className="w-3 h-3 rounded-full"
            style={{ backgroundColor: item.color }}
          />
          <span className="text-muted-foreground">{item.name}</span>
          <span className="font-mono font-medium ml-auto">{item.value}</span>
        </div>
      ))}
    </div>
  );
}
