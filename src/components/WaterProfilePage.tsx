import { useMemo, useState, useCallback, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Droplets,
  FlaskConical,
  Wand2,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Scale,
  Info,
  MapPin,
  Search,
  Download,
  Upload,
  Save,
  Trash2,
  Eye,
  Target,
  BarChart2,
  ChevronDown,
  ChevronUp,
  FileText,
  HelpCircle,
  Loader2,
  X,
} from "lucide-react";
import {
  ions,
  saltsCatalog,
  waterPresets,
  zeroProfile,
  applySalts,
  totalAlkalinity,
  residualAlkalinity,
  sulfateChlorideRatio,
  ratioDescription,
  optimizeSalts,
  estimateMashPh,
  type WaterProfile,
  type Ion,
  type OptimizerReport,
  type SaltDefinition,
  type GrainAddition,
  type AcidAddition,
  type MashPhEstimate,
} from "@/lib/water-calc";
import { fmt, readProfiles, write } from "@/lib/store";
import { bjcpStyles, type BjcpStyle } from "@/lib/catalog";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  ChartStyle,
} from "@/components/ui/chart";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Cell,
  Tooltip as RechartsTooltip,
  Legend,
} from "recharts";

const fromProfile = (v: Record<string, string>): WaterProfile => ({
  ca: Number(v.calcio) || 0,
  mg: Number(v.magnesio) || 0,
  na: Number(v.sodio) || 0,
  so4: Number(v.sulfato) || 0,
  cl: Number(v.cloreto) || 0,
  hco3: Number(v.bicarbonato) || 0,
});

const cityProfiles: Record<string, { profile: WaterProfile; country: string; notes: string }> = {
  "Pilsen (Plzeň) - República Tcheca": {
    profile: { ca: 7, mg: 3, na: 2, so4: 5, cl: 5, hco3: 15 },
    country: "CZ",
    notes: "Água extremamente mole, ideal para lagers claras e Pilsners clássicas",
  },
  "Munique - Alemanha": {
    profile: { ca: 76, mg: 17, na: 2, so4: 41, cl: 2, hco3: 152 },
    country: "DE",
    notes: "Alta alcalinidade natural, perfeita para estilos maltados escuros como Dunkel e Bock",
  },
  "Burton on Trent - Reino Unido": {
    profile: { ca: 275, mg: 40, na: 25, so4: 610, cl: 35, hco3: 270 },
    country: "UK",
    notes: "Perfil sulfatado lendário, base histórica das IPAs inglesas e Pale Ales",
  },
  "Dublin - Irlanda": {
    profile: { ca: 118, mg: 4, na: 12, so4: 54, cl: 19, hco3: 160 },
    country: "IE",
    notes: "Alta alcalinidade, ideal para Stouts e Porters (ex: Guinness)",
  },
  "Londres - Reino Unido": {
    profile: { ca: 90, mg: 4, na: 15, so4: 45, cl: 55, hco3: 125 },
    country: "UK",
    notes: "Equilibrada com bicarbonato moderado, clássica para Bitters e Porters londrinas",
  },
  "Edimburgo - Reino Unido": {
    profile: { ca: 120, mg: 25, na: 55, so4: 140, cl: 70, hco3: 155 },
    country: "UK",
    notes: "Perfil rico em minerais, histórico para Scottish Ales e Strong Ales",
  },
  "Viena - Áustria": {
    profile: { ca: 65, mg: 15, na: 8, so4: 30, cl: 15, hco3: 110 },
    country: "AT",
    notes: "Maltada e balanceada, referência para Vienna Lagers e Märzen",
  },
  "Dortmund - Alemanha": {
    profile: { ca: 235, mg: 38, na: 55, so4: 260, cl: 90, hco3: 220 },
    country: "DE",
    notes: "Muito mineralizada, originou as Export Lagers alemãs",
  },
  "Bruxelas - Bélgica": {
    profile: { ca: 85, mg: 12, na: 10, so4: 65, cl: 35, hco3: 120 },
    country: "BE",
    notes: "Equilibrada para ales belgas tradicionais e lambics",
  },
  "São Paulo - Brasil": {
    profile: { ca: 25, mg: 8, na: 12, so4: 18, cl: 22, hco3: 45 },
    country: "BR",
    notes: "Água de abastecimento típica da região metropolitana, mole e baixa alcalinidade",
  },
  "Rio de Janeiro - Brasil": {
    profile: { ca: 18, mg: 5, na: 10, so4: 12, cl: 15, hco3: 30 },
    country: "BR",
    notes: "Água muito mole, similar a Pilsen, boa base para qualquer estilo com ajustes",
  },
  "Curitiba - Brasil": {
    profile: { ca: 30, mg: 10, na: 8, so4: 20, cl: 18, hco3: 50 },
    country: "BR",
    notes: "Levemente mineralizada, adequada para maioria dos estilos com pequenos ajustes",
  },
  "Porto Alegre - Brasil": {
    profile: { ca: 22, mg: 7, na: 15, so4: 15, cl: 20, hco3: 40 },
    country: "BR",
    notes: "Água mole com cloreto ligeiramente elevado, boa para estilos maltados",
  },
  "Belo Horizonte - Brasil": {
    profile: { ca: 35, mg: 12, na: 10, so4: 25, cl: 15, hco3: 60 },
    country: "BR",
    notes: "Moderadamente mineralizada, versátil para ales e lagers brasileiras",
  },
  "Nova York - EUA": {
    profile: { ca: 18, mg: 2, na: 5, so4: 12, cl: 18, hco3: 35 },
    country: "US",
    notes: "Água muito mole de reservatório, famosa para bagels e cervejas delicadas",
  },
  "San Diego - EUA": {
    profile: { ca: 80, mg: 28, na: 55, so4: 150, cl: 85, hco3: 120 },
    country: "US",
    notes: "Água dura e alcalina, base para a explosão de IPAs da Costa Oeste",
  },
  "Denver - EUA": {
    profile: { ca: 35, mg: 8, na: 12, so4: 45, cl: 15, hco3: 60 },
    country: "US",
    notes: "Água de montanha moderadamente mineralizada, versátil para diversos estilos",
  },
};

const styleWaterTargets: Record<string, WaterProfile & { ratio: number; notes: string }> = {
  "American Light Lager": { ca: 50, mg: 5, na: 10, so4: 50, cl: 50, hco3: 0, ratio: 1.0, notes: "Água muito mole, baixa alcalinidade para cerveja limpa e refrescante" },
  "American Lager": { ca: 50, mg: 5, na: 10, so4: 50, cl: 50, hco3: 0, ratio: 1.0, notes: "Perfil neutro para lager americana padrão" },
  "Czech Premium Pale Lager": { ca: 50, mg: 5, na: 5, so4: 80, cl: 50, hco3: 15, ratio: 1.6, notes: "Leve sulfato para realçar amargor do Saaz, bicarbonato mínimo" },
  "German Pils": { ca: 50, mg: 5, na: 5, so4: 100, cl: 50, hco3: 0, ratio: 2.0, notes: "Sulfato elevado para amargor limpo e seco característico" },
  "Munich Helles": { ca: 60, mg: 5, na: 5, so4: 30, cl: 40, hco3: 20, ratio: 0.75, notes: "Mais cloreto para suavidade maltada, baixa alcalinidade" },
  "Märzen": { ca: 70, mg: 5, na: 10, so4: 40, cl: 50, hco3: 30, ratio: 0.8, notes: "Equilibrada com leve tendência maltada" },
  "Doppelbock": { ca: 80, mg: 10, na: 10, so4: 50, cl: 60, hco3: 60, ratio: 0.83, notes: "Alcalinidade moderada para suportar alta carga de malte" },
  "Schwarzbier": { ca: 80, mg: 10, na: 10, so4: 60, cl: 60, hco3: 80, ratio: 1.0, notes: "Bicarbonato para neutralizar acidez de maltes torrados" },
  "Vienna Lager": { ca: 70, mg: 10, na: 10, so4: 40, cl: 50, hco3: 40, ratio: 0.8, notes: "Perfil maltado clássico vienense" },
  "Weissbier": { ca: 60, mg: 8, na: 10, so4: 50, cl: 60, hco3: 30, ratio: 0.83, notes: "Cloreto ligeiramente maior para corpo e suavidade do trigo" },
  "American Wheat Beer": { ca: 50, mg: 5, na: 10, so4: 70, cl: 50, hco3: 0, ratio: 1.4, notes: "Sulfato moderado para realçar lúpulo americano" },
  "Belgian Witbier": { ca: 50, mg: 10, na: 10, so4: 60, cl: 70, hco3: 40, ratio: 0.86, notes: "Cloreto elevado para corpo e especiarias" },
  "Saison": { ca: 80, mg: 15, na: 15, so4: 150, cl: 80, hco3: 0, ratio: 1.88, notes: "Sulfato alto para secura e amargor, magnésio para levedura" },
  "Bière de Garde": { ca: 80, mg: 10, na: 10, so4: 80, cl: 70, hco3: 50, ratio: 1.14, notes: "Equilibrada com alcalinidade para maltes de Munique" },
  "American Pale Ale": { ca: 80, mg: 10, na: 10, so4: 200, cl: 80, hco3: 0, ratio: 2.5, notes: "Sulfato alto para amargor limpo de lúpulo americano" },
  "American IPA": { ca: 100, mg: 10, na: 10, so4: 300, cl: 80, hco3: 0, ratio: 3.75, notes: "Sulfato muito alto para IPAs agressivas" },
  "New England IPA": { ca: 100, mg: 10, na: 15, so4: 80, cl: 180, hco3: 0, ratio: 0.44, notes: "Cloreto muito alto para corpo, suavidade e 'juiciness'" },
  "West Coast IPA": { ca: 120, mg: 10, na: 10, so4: 350, cl: 60, hco3: 0, ratio: 5.83, notes: "Sulfato extremo para amargor seco e limpo" },
  "Double IPA": { ca: 120, mg: 10, na: 10, so4: 350, cl: 70, hco3: 0, ratio: 5.0, notes: "Sulfato máximo para suporte de alto amargor" },
  "English IPA": { ca: 150, mg: 20, na: 20, so4: 300, cl: 80, hco3: 100, ratio: 3.75, notes: "Perfil Burton clássico com alcalinidade" },
  "English Pale Ale / Bitter": { ca: 100, mg: 10, na: 15, so4: 150, cl: 100, hco3: 80, ratio: 1.5, notes: "Equilibrada estilo Burton suavizada" },
  "English Brown Ale": { ca: 80, mg: 10, na: 20, so4: 80, cl: 120, hco3: 100, ratio: 0.67, notes: "Cloreto elevado para doçura maltada" },
  "English Porter": { ca: 100, mg: 10, na: 20, so4: 100, cl: 150, hco3: 150, ratio: 0.67, notes: "Alcalinidade e cloreto para maltes torrados" },
  "Sweet Stout": { ca: 100, mg: 10, na: 20, so4: 80, cl: 200, hco3: 200, ratio: 0.4, notes: "Cloreto e bicarbonato muito altos para doçura e corpo" },
  "Oatmeal Stout": { ca: 100, mg: 10, na: 20, so4: 80, cl: 200, hco3: 200, ratio: 0.4, notes: "Similar a Sweet Stout, aveia adiciona corpo" },
  "Irish Stout": { ca: 120, mg: 5, na: 15, so4: 60, cl: 30, hco3: 180, ratio: 2.0, notes: "Perfil Dublin: bicarbonato alto para maltes torrados, sulfato moderado" },
  "Russian Imperial Stout": { ca: 150, mg: 15, na: 20, so4: 150, cl: 200, hco3: 250, ratio: 0.75, notes: "Alcalinidade muito alta para grist pesado de maltes escuros" },
  "American Stout": { ca: 100, mg: 10, na: 20, so4: 150, cl: 150, hco3: 150, ratio: 1.0, notes: "Equilibrada com sulfato para lúpulo americano" },
  "Porter": { ca: 100, mg: 10, na: 20, so4: 100, cl: 150, hco3: 150, ratio: 0.67, notes: "Cloreto e bicarbonato para maltes torrados" },
  "Altbier": { ca: 80, mg: 10, na: 10, so4: 100, cl: 80, hco3: 50, ratio: 1.25, notes: "Ale alemã com sulfato moderado" },
  "Kölsch": { ca: 50, mg: 5, na: 5, so4: 50, cl: 50, hco3: 20, ratio: 1.0, notes: "Muito equilibrada, água mole estilo Colônia" },
  "Berliner Weisse": { ca: 30, mg: 5, na: 5, so4: 30, cl: 30, hco3: 0, ratio: 1.0, notes: "Água muito mole para acidez lática limpa" },
  "Gose": { ca: 60, mg: 10, na: 150, so4: 100, cl: 150, hco3: 50, ratio: 0.67, notes: "Sódio muito alto (sal), cloreto elevado" },
  "Flanders Red Ale": { ca: 80, mg: 10, na: 15, so4: 80, cl: 100, hco3: 100, ratio: 0.8, notes: "Alcalinidade para envelhecimento em barril" },
  "Oud Bruin": { ca: 80, mg: 10, na: 15, so4: 80, cl: 100, hco3: 100, ratio: 0.8, notes: "Similar a Flanders Red" },
  "Lambic": { ca: 50, mg: 10, na: 10, so4: 40, cl: 50, hco3: 80, ratio: 0.8, notes: "Alcalinidade para fermentação espontânea longa" },
  "Gueuze": { ca: 50, mg: 10, na: 10, so4: 40, cl: 50, hco3: 80, ratio: 0.8, notes: "Mesmo perfil de Lambic base" },
  "Fruit Lambic": { ca: 50, mg: 10, na: 10, so4: 40, cl: 50, hco3: 80, ratio: 0.8, notes: "Base de Lambic/Gueuze" },
  "Tripel": { ca: 70, mg: 10, na: 10, so4: 100, cl: 80, hco3: 30, ratio: 1.25, notes: "Sulfato para secura em alta gravidade" },
  "Dubbel": { ca: 80, mg: 10, na: 15, so4: 80, cl: 100, hco3: 80, ratio: 0.8, notes: "Equilibrada para maltes escuros e caramelo" },
  "Belgian Golden Strong": { ca: 70, mg: 10, na: 10, so4: 120, cl: 80, hco3: 0, ratio: 1.5, notes: "Sulfato para secura e drinkability" },
  "Belgian Dark Strong": { ca: 100, mg: 15, na: 15, so4: 100, cl: 120, hco3: 120, ratio: 0.83, notes: "Alcalinidade e cloreto para complexidade maltada" },
  "Witbier": { ca: 50, mg: 10, na: 10, so4: 60, cl: 70, hco3: 40, ratio: 0.86, notes: "Cloreto para corpo, especiarias em destaque" },
  "Rauchbier": { ca: 80, mg: 10, na: 10, so4: 50, cl: 60, hco3: 80, ratio: 0.83, notes: "Alcalinidade para maltes defumados" },
  "Helles Bock": { ca: 80, mg: 10, na: 10, so4: 50, cl: 60, hco3: 60, ratio: 0.83, notes: "Alcalinidade moderada para malte de Munique" },
  "Traditional Bock": { ca: 80, mg: 10, na: 10, so4: 50, cl: 60, hco3: 80, ratio: 0.83, notes: "Mais bicarbonato que Helles Bock" },
  "Eisbock": { ca: 100, mg: 15, na: 15, so4: 60, cl: 80, hco3: 100, ratio: 0.75, notes: "Alta alcalinidade para concentração extrema" },
  "American Amber Ale": { ca: 80, mg: 10, na: 15, so4: 120, cl: 100, hco3: 30, ratio: 1.2, notes: "Leve tendência sulfatada para equilíbrio" },
  "California Common": { ca: 80, mg: 15, na: 15, so4: 100, cl: 80, hco3: 40, ratio: 1.25, notes: "Estilo único, água de San Francisco histórica" },
  "Cream Ale": { ca: 50, mg: 5, na: 10, so4: 50, cl: 60, hco3: 10, ratio: 0.83, notes: "Muito limpa, quase lager" },
  "Blonde Ale": { ca: 60, mg: 5, na: 10, so4: 80, cl: 60, hco3: 10, ratio: 1.33, notes: "Leve sulfato para limpidez" },
  "Scottish Light/Heavy/Export": { ca: 80, mg: 15, na: 15, so4: 80, cl: 100, hco3: 100, ratio: 0.8, notes: "Perfil Edimburgo: cloreto e bicarbonato elevados" },
  "Scotch Ale / Wee Heavy": { ca: 120, mg: 20, na: 20, so4: 100, cl: 150, hco3: 180, ratio: 0.67, notes: "Muito maltada, alcalinidade alta" },
  "Irish Red Ale": { ca: 100, mg: 10, na: 15, so4: 80, cl: 120, hco3: 120, ratio: 0.67, notes: "Cloreto para doçura maltada irlandesa" },
  "British Golden Ale": { ca: 80, mg: 10, na: 15, so4: 120, cl: 100, hco3: 50, ratio: 1.2, notes: "Moderna, mais sulfatada que Bitter clássica" },
  "Australian Sparkling Ale": { ca: 60, mg: 10, na: 15, so4: 100, cl: 80, hco3: 30, ratio: 1.25, notes: "Estilo único australiano, fermentação quente" },
};

const acidCatalog = [
  { id: "lactic85", name: "Ácido Lático 85%", unit: "mL", meqPerUnit: 11.3, notes: "Sabor limpo, mais comum" },
  { id: "phosphoric75", name: "Ácido Fosfórico 75%", unit: "mL", meqPerUnit: 11.5, notes: "Sabor neutro, ideal para lagers" },
  { id: "phosphoric10", name: "Ácido Fosfórico 10%", unit: "mL", meqPerUnit: 1.5, notes: "Diluído, mais seguro para dosar" },
  { id: "crs", name: "CRS (Carbonate Reducing Solution)", unit: "mL", meqPerUnit: 12.0, notes: "Mistura comercial, reduz alcalinidade" },
  { id: "acidulated", name: "Malte Acidulado (Sauermalz)", unit: "g", meqPerUnit: 0.28, notes: "~2,5% ácido lático, ~28 mEq/100g" },
];

export default function WaterProfilePage() {
  const savedWaterProfiles = useMemo(() => readProfiles("agua"), []);
  const customSources = useMemo(
    () => Object.fromEntries(savedWaterProfiles.map((p) => [`Meu perfil: ${p.name}`, fromProfile(p.values)])),
    [savedWaterProfiles]
  );
  const allSources = useMemo(() => ({ ...waterPresets, ...customSources }), [customSources]);
  const allTargets = useMemo(() => ({ ...waterPresets, ...customSources }), [customSources]);

  const [activeTab, setActiveTab] = useState("calculator");
  const [sourceName, setSourceName] = useState("Destilada / Osmose Reversa (RO)");
  const [targetName, setTargetName] = useState("Equilibrada - Uso Geral");
  const [source, setSource] = useState<WaterProfile>(waterPresets["Destilada / Osmose Reversa (RO)"]);
  const [target, setTarget] = useState<WaterProfile>(waterPresets["Equilibrada - Uso Geral"]);
  const [totalLiters, setTotalLiters] = useState(30);
  const [splitWater, setSplitWater] = useState(false);
  const [mashLiters, setMashLiters] = useState(18);
  const [spargeLiters, setSpargeLiters] = useState(12);
  const [splitMode, setSplitMode] = useState<"proportional" | "custom">("proportional");
  const [addTotal, setAddTotal] = useState<Record<string, number>>({});
  const [addMash, setAddMash] = useState<Record<string, number>>({});
  const [addSparge, setAddSparge] = useState<Record<string, number>>({});
  const [optimizerReport, setOptimizerReport] = useState<OptimizerReport | null>(null);
  const [showOptimizerWarnings, setShowOptimizerWarnings] = useState(true);
  const [autoOptimize, setAutoOptimize] = useState(false);

  const [baseMaltKg, setBaseMaltKg] = useState(4.5);
  const [crystalMaltKg, setCrystalMaltKg] = useState(0.5);
  const [roastedMaltKg, setRoastedMaltKg] = useState(0);
  const [acidMaltGrams, setAcidMaltGrams] = useState(0);
  const [lacticAcidMl, setLacticAcidMl] = useState(0);
  const [phosphoricAcidMl, setPhosphoricAcidMl] = useState(0);
  const [phosphoric10Ml, setPhosphoric10Ml] = useState(0);
  const [crsMl, setCrsMl] = useState(0);
  const [measuredPh, setMeasuredPh] = useState("");
  const [mashTempC, setMashTempC] = useState(66);
  const [mashPhEstimate, setMashPhEstimate] = useState<MashPhEstimate | null>(null);

  const [savedReports, setSavedReports] = useState<Array<{ id: string; name: string; data: string; date: string }>>(
    () => {
      try {
        return JSON.parse(localStorage.getItem("brewfather-water-reports") || "[]");
      } catch {
        return [];
      }
    }
  );

  const [epaInput, setEpaInput] = useState("");
  const [epaParsed, setEpaParsed] = useState<{ profile: WaterProfile; confidence: number; unmapped: string[] } | null>(null);
  const [searchCity, setSearchCity] = useState("");
  const [searchStyle, setSearchStyle] = useState("");
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState("");
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importText, setImportText] = useState("");

  const effectiveTotalL = splitWater ? Math.max(1, mashLiters + spargeLiters) : Math.max(1, totalLiters);
  const effectiveMashL = splitWater ? Math.max(1, mashLiters) : effectiveTotalL;

  let activeAdditions = addTotal;
  if (splitWater) {
    if (splitMode === "proportional") {
      activeAdditions = addTotal;
    } else {
      activeAdditions = {};
      for (const salt of saltsCatalog) {
        const m = addMash[salt.id] ?? 0;
        const s = addSparge[salt.id] ?? 0;
        if (m + s > 0) activeAdditions[salt.id] = Math.round((m + s) * 10) / 10;
      }
    }
  }

  const result = applySalts(source, activeAdditions, effectiveTotalL);
  const mashResult = splitWater && splitMode === "custom" ? applySalts(source, addMash, effectiveMashL) : result;
  const ratio = sulfateChlorideRatio(result);
  const alk = totalAlkalinity(result);
  const ra = residualAlkalinity(result);

  const sourceHardness = (source.ca * 2.5 + source.mg * 4.1);
  const sourceAlk = totalAlkalinity(source);
  const sourceRA = residualAlkalinity(source);
  const sourceRatio = sulfateChlorideRatio(source);

  const targetHardness = (target.ca * 2.5 + target.mg * 4.1);
  const targetAlk = totalAlkalinity(target);
  const targetRA = residualAlkalinity(target);
  const targetRatio = sulfateChlorideRatio(target);

  const grains: GrainAddition[] = useMemo(
    () => [
      { name: "Malte Base", kg: baseMaltKg, colorLovibond: 2, type: "base" },
      ...(crystalMaltKg > 0 ? [{ name: "Malte Crystal", kg: crystalMaltKg, colorLovibond: 40, type: "crystal" as const }] : []),
      ...(roastedMaltKg > 0 ? [{ name: "Malte Torrado", kg: roastedMaltKg, colorLovibond: 400, type: "roasted" as const }] : []),
      ...(acidMaltGrams > 0 ? [{ name: "Malte Acidificado", kg: acidMaltGrams / 1000, colorLovibond: 3, type: "acidulated" as const }] : []),
    ],
    [baseMaltKg, crystalMaltKg, roastedMaltKg, acidMaltGrams]
  );

  const acids: AcidAddition = useMemo(
    () => ({
      lactic85Ml: lacticAcidMl,
      phosphoric75Ml: phosphoricAcidMl,
      phosphoric10Ml: phosphoric10Ml,
      acidulatedMaltGrams: acidMaltGrams,
    }),
    [lacticAcidMl, phosphoricAcidMl, phosphoric10Ml, acidMaltGrams]
  );

  useEffect(() => {
    if (grains.length > 0 && effectiveMashL > 0) {
      const estimate = estimateMashPh(grains, effectiveMashL, mashResult, acids);
      setMashPhEstimate(estimate);
    }
  }, [grains, effectiveMashL, mashResult, acids]);

  const runOptimizer = useCallback(() => {
    setAutoOptimize(true);
    const report = optimizeSalts(source, target, effectiveTotalL, { allowChalk: false });
    setOptimizerReport(report);
    setAddTotal(report.additions);

    if (splitWater && splitMode === "custom") {
      const mashProp = effectiveMashL / effectiveTotalL;
      const spargeProp = 1 - mashProp;
      const nextMash: Record<string, number> = {};
      const nextSparge: Record<string, number> = {};
      for (const [k, val] of Object.entries(report.additions)) {
        if (k === "bicarb" || k === "chalk") {
          nextMash[k] = val;
          nextSparge[k] = 0;
        } else {
          nextMash[k] = Math.round(val * mashProp * 10) / 10;
          nextSparge[k] = Math.round(val * spargeProp * 10) / 10;
        }
      }
      setAddMash(nextMash);
      setAddSparge(nextSparge);
    }
    setAutoOptimize(false);
  }, [source, target, effectiveTotalL, effectiveMashL, splitWater, splitMode]);

  const resetAll = useCallback(() => {
    setAddTotal({});
    setAddMash({});
    setAddSparge({});
    setOptimizerReport(null);
    setLacticAcidMl(0);
    setPhosphoricAcidMl(0);
    setPhosphoric10Ml(0);
    setCrsMl(0);
    setAcidMaltGrams(0);
    setMeasuredPh("");
  }, []);

  const handleExport = useCallback(() => {
    const data = {
      version: "1.0",
      date: new Date().toISOString(),
      source: { name: sourceName, profile: source },
      target: { name: targetName, profile: target },
      volumes: { total: effectiveTotalL, mash: effectiveMashL, sparge: splitWater ? spargeLiters : 0, split: splitWater },
      salts: { total: addTotal, mash: addMash, sparge: addSparge, mode: splitMode },
      acids: { lactic85: lacticAcidMl, phosphoric75: phosphoricAcidMl, phosphoric10: phosphoric10Ml, crs: crsMl, acidulatedMalt: acidMaltGrams },
      grains: { base: baseMaltKg, crystal: crystalMaltKg, roasted: roastedMaltKg },
      result: { profile: result, ratio, alkalinity: alk, ra, mashPh: mashPhEstimate?.estimatedPh },
      optimizer: optimizerReport,
      measuredPh: measuredPh || null,
    };
    const json = JSON.stringify(data, null, 2);
    setExportData(json);
    setExportDialogOpen(true);
  }, [sourceName, source, targetName, target, effectiveTotalL, effectiveMashL, splitWater, spargeLiters, splitMode, addTotal, addMash, addSparge, lacticAcidMl, phosphoricAcidMl, phosphoric10Ml, crsMl, acidMaltGrams, baseMaltKg, crystalMaltKg, roastedMaltKg, result, ratio, alk, ra, mashPhEstimate, optimizerReport, measuredPh]);

  const handleImport = useCallback(() => {
    try {
      const data = JSON.parse(importText);
      if (data.source?.profile) setSource(data.source.profile);
      if (data.target?.profile) setTarget(data.target.profile);
      if (data.volumes?.total) setTotalLiters(data.volumes.total);
      if (data.volumes?.mash) setMashLiters(data.volumes.mash);
      if (data.volumes?.sparge) setSpargeLiters(data.volumes.sparge);
      if (data.volumes?.split !== undefined) setSplitWater(data.volumes.split);
      if (data.salts?.total) setAddTotal(data.salts.total);
      if (data.salts?.mash) setAddMash(data.salts.mash);
      if (data.salts?.sparge) setAddSparge(data.salts.sparge);
      if (data.salts?.mode) setSplitMode(data.salts.mode);
      if (data.acids?.lactic85) setLacticAcidMl(data.acids.lactic85);
      if (data.acids?.phosphoric75) setPhosphoricAcidMl(data.acids.phosphoric75);
      if (data.acids?.phosphoric10) setPhosphoric10Ml(data.acids.phosphoric10);
      if (data.acids?.crs) setCrsMl(data.acids.crs);
      if (data.acids?.acidulatedMalt) setAcidMaltGrams(data.acids.acidulatedMalt);
      if (data.grains?.base) setBaseMaltKg(data.grains.base);
      if (data.grains?.crystal) setCrystalMaltKg(data.grains.crystal);
      if (data.grains?.roasted) setRoastedMaltKg(data.grains.roasted);
      if (data.measuredPh) setMeasuredPh(data.measuredPh);
      setImportDialogOpen(false);
      setImportText("");
    } catch (e) {
      alert("Erro ao importar: formato inválido");
    }
  }, [importText]);

  const saveReport = useCallback((name: string) => {
    const data = {
      version: "1.0",
      date: new Date().toISOString(),
      source: { name: sourceName, profile: source },
      target: { name: targetName, profile: target },
      volumes: { total: effectiveTotalL, mash: effectiveMashL, sparge: splitWater ? spargeLiters : 0, split: splitWater },
      salts: { total: addTotal, mash: addMash, sparge: addSparge, mode: splitMode },
      acids: { lactic85: lacticAcidMl, phosphoric75: phosphoricAcidMl, phosphoric10: phosphoric10Ml, crs: crsMl, acidulatedMalt: acidMaltGrams },
      grains: { base: baseMaltKg, crystal: crystalMaltKg, roasted: roastedMaltKg },
      result: { profile: result, ratio, alkalinity: alk, ra, mashPh: mashPhEstimate?.estimatedPh },
      optimizer: optimizerReport,
      measuredPh: measuredPh || null,
    };
    const json = JSON.stringify(data);
    const newReport = { id: crypto.randomUUID(), name, data: json, date: new Date().toISOString() };
    const updated = [...savedReports, newReport];
    setSavedReports(updated);
    localStorage.setItem("brewfather-water-reports", JSON.stringify(updated));
  }, [sourceName, source, targetName, target, effectiveTotalL, effectiveMashL, splitWater, spargeLiters, splitMode, addTotal, addMash, addSparge, lacticAcidMl, phosphoricAcidMl, phosphoric10Ml, crsMl, acidMaltGrams, baseMaltKg, crystalMaltKg, roastedMaltKg, result, ratio, alk, ra, mashPhEstimate, optimizerReport, measuredPh, savedReports]);

  const deleteReport = useCallback((id: string) => {
    const updated = savedReports.filter((r) => r.id !== id);
    setSavedReports(updated);
    localStorage.setItem("brewfather-water-reports", JSON.stringify(updated));
  }, [savedReports]);

  const loadReport = useCallback((report: typeof savedReports[0]) => {
    handleImport(report.data);
  }, []);

  const parseEpaReport = useCallback(() => {
    const text = epaInput.trim();
    if (!text) return;

    const parsed: Partial<WaterProfile> = {};
    let confidence = 0;
    const unmapped: string[] = [];
    const lines = text.split("\n");

    const ionPatterns: Record<string, RegExp> = {
      ca: /(?:c[áa]lcio|ca\b|ca\+\+?)\s*[=:]\s*([\d.,]+)/i,
      mg: /(?:magn[ée]sio|mg\b|mg\+\+?)\s*[=:]\s*([\d.,]+)/i,
      na: /(?:s[óo]dio|na\b|na\+)\s*[=:]\s*([\d.,]+)/i,
      so4: /(?:sulfato|so4|sulfato\s*[:-])\s*[=:]\s*([\d.,]+)/i,
      cl: /(?:cloreto|cl\b|cl-)\s*[=:]\s*([\d.,]+)/i,
      hco3: /(?:bicarbonato|hco3|alcalinidade\s*[:-])\s*[=:]\s*([\d.,]+)/i,
    };

    for (const line of lines) {
      for (const [ion, pattern] of Object.entries(ionPatterns)) {
        const match = line.match(pattern);
        if (match) {
          const val = Number(match[1].replace(",", "."));
          if (!isNaN(val)) {
            parsed[ion as Ion] = val;
            confidence += 1;
          }
        }
      }
      const hasNumber = /\d/.test(line);
      const hasIonKeyword = /calcio|magn[ée]sio|s[óo]dio|sulfato|cloreto|bicarbonato|alcalinidade|ph/i.test(line);
      if (hasNumber && hasIonKeyword) {
        const mapped = Object.keys(ionPatterns).some((ion) => line.match(ionPatterns[ion]));
        if (!mapped) unmapped.push(line.trim());
      }
    }

    const profile: WaterProfile = {
      ca: parsed.ca ?? 0,
      mg: parsed.mg ?? 0,
      na: parsed.na ?? 0,
      so4: parsed.so4 ?? 0,
      cl: parsed.cl ?? 0,
      hco3: parsed.hco3 ?? 0,
    };

    setEpaParsed({ profile, confidence: Math.min(100, confidence * 15), unmapped: unmapped.slice(0, 10) });
  }, [epaInput]);

  const filteredCities = useMemo(() => {
    if (!searchCity) return Object.entries(cityProfiles);
    return Object.entries(cityProfiles).filter(([name]) =>
      name.toLowerCase().includes(searchCity.toLowerCase())
    );
  }, [searchCity]);

  const filteredStyles = useMemo(() => {
    if (!searchStyle) return Object.entries(styleWaterTargets);
    return Object.entries(styleWaterTargets).filter(([name]) =>
      name.toLowerCase().includes(searchStyle.toLowerCase())
    );
  }, [searchStyle]);

  const chartData = useMemo(() => {
    return ions.map((ion) => ({
      ion: ion.label,
      source: Math.round(source[ion.id]),
      target: Math.round(target[ion.id]),
      achieved: Math.round(result[ion.id]),
    }));
  }, [source, target, result]);

  const renderIonInput = (id: Ion, value: number, onChange: (val: number) => void, disabled = false) => {
    const ion = ions.find((i) => i.id === id)!;
    return (
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground font-mono">{ion.label}</Label>
        <Input
          type="number"
          step="1"
          min="0"
          value={value}
          onChange={(e) => onChange(Number(e.target.value) || 0)}
          disabled={disabled}
          className="font-mono text-center"
        />
      </div>
    );
  };

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <Droplets className="h-8 w-8 text-primary shrink-0" />
              <h1 className="text-3xl font-bold text-foreground">Perfil de Água Avançado</h1>
            </div>
            <p className="text-muted-foreground mt-1">
              Calculadora completa de ajuste mineral, perfis de cidade, metas por estilo BJCP, parser EPA e relatórios salvos
            </p>
          </div>
          <SectionInfoButton sectionId="water-profile" />
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={resetAll} className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4" /> Restaurar
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExport} className="flex items-center gap-2">
              <Download className="h-4 w-4" /> Exportar JSON
            </Button>
          </div>
        </header>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid grid-cols-5 max-w-full">
            <TabsTrigger value="calculator" className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4" /> Calculadora
            </TabsTrigger>
            <TabsTrigger value="cities" className="flex items-center gap-2">
              <MapPin className="h-4 w-4" /> Cidades
            </TabsTrigger>
            <TabsTrigger value="styles" className="flex items-center gap-2">
              <Target className="h-4 w-4" /> Estilos
            </TabsTrigger>
            <TabsTrigger value="epa" className="flex items-center gap-2">
              <FileText className="h-4 w-4" /> EPA
            </TabsTrigger>
            <TabsTrigger value="reports" className="flex items-center gap-2">
              <Save className="h-4 w-4" /> Relatórios
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: CALCULADORA DE AJUSTE */}
          <TabsContent value="calculator" className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
              <div className="space-y-6">
                {/* ÁGUA DE ORIGEM */}
                <Card className="shadow-card">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Droplets className="h-5 w-5 text-primary" /> 1. Água de Origem
                      </CardTitle>
                      <Badge variant="outline" className="text-xs">{sourceName}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Selecionar origem</Label>
                      <Select value={sourceName} onValueChange={(n) => { setSourceName(n); if (allSources[n]) setSource(allSources[n]); }}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Destilada / Osmose Reversa (RO)" disabled className="font-semibold text-muted-foreground">── Presets ──</SelectItem>
                          {Object.keys(waterPresets).map((n) => (
                            <SelectItem key={n} value={n}>{n}</SelectItem>
                          ))}
                          {Object.keys(customSources).length > 0 && (
                            <>
                              <SelectItem disabled className="font-semibold text-muted-foreground">── Meus Perfis Salvos ──</SelectItem>
                              {Object.keys(customSources).map((n) => (
                                <SelectItem key={n} value={n}>{n}</SelectItem>
                              ))}
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {ions.map((i) => renderIonInput(i.id, source[i.id], (v) => setSource({ ...source, [i.id]: v })))}
                    </div>

                    <div className="grid grid-cols-3 gap-4 text-xs text-muted-foreground border-t border-border pt-3">
                      <div>
                        Dureza: <b>{fmt(sourceHardness, 0)} ppm</b> CaCO₃
                        <Tooltip><TooltipTrigger className="cursor-help"><HelpCircle className="h-3 w-3 inline" /></TooltipTrigger><TooltipContent>Ca × 2.5 + Mg × 4.1</TooltipContent></Tooltip>
                      </div>
                      <div>
                        Alcalinidade: <b>{fmt(sourceAlk, 0)} ppm</b> CaCO₃
                      </div>
                      <div>
                        RA: <b>{fmt(sourceRA, 0)} ppm</b> CaCO₃
                        <Tooltip><TooltipTrigger className="cursor-help"><HelpCircle className="h-3 w-3 inline" /></TooltipTrigger><TooltipContent>Alcalinidade Residual (Kolbach) = Alcalinidade - (Ca/3.5 + Mg/7)</TooltipContent></Tooltip>
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Ratio SO₄/Cl: <b>{fmt(sourceRatio, 2)}</b> — {ratioDescription(sourceRatio)}
                    </div>
                  </CardContent>
                </Card>

                {/* VOLUME DA ÁGUA */}
                <Card className="shadow-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg flex items-center gap-2">
                      <Scale className="h-5 w-5 text-primary" /> Volume de Água
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <Switch
                      id="split-water"
                      checked={splitWater}
                      onCheckedChange={setSplitWater}
                      className="flex items-center gap-2"
                    >
                      <Label htmlFor="split-water" className="cursor-pointer font-medium">Separar mostura e lavagem</Label>
                    </Switch>

                    {!splitWater ? (
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Volume total (L)</Label>
                        <div className="flex items-center gap-3">
                          <Slider
                            value={[totalLiters]}
                            onValueChange={([v]) => setTotalLiters(v)}
                            min={1}
                            max={100}
                            step={0.5}
                            className="flex-1"
                          />
                          <Input
                            type="number"
                            step="0.5"
                            min="1"
                            max="100"
                            value={totalLiters}
                            onChange={(e) => setTotalLiters(Number(e.target.value) || 0)}
                            className="w-24 text-center font-mono"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-4">
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Mostura (L)</Label>
                          <Input type="number" step="0.5" min="1" value={mashLiters} onChange={(e) => setMashLiters(Number(e.target.value) || 0)} className="font-mono text-center" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Lavagem (L)</Label>
                          <Input type="number" step="0.5" min="0" value={spargeLiters} onChange={(e) => setSpargeLiters(Number(e.target.value) || 0)} className="font-mono text-center" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Total (L)</Label>
                          <div className="h-10 px-3 py-2 rounded-md border border-input bg-muted/40 font-semibold text-foreground flex items-center justify-center font-mono">
                            {effectiveTotalL} L
                          </div>
                        </div>
                      </div>
                    )}

                    {splitWater && (
                      <div className="flex items-center gap-4 border-t border-border pt-3">
                        <Label className="text-xs font-semibold text-muted-foreground uppercase">Aplicação dos sais:</Label>
                        <div className="flex gap-4 text-sm">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input type="radio" name="splitMode" checked={splitMode === "proportional"} onChange={() => setSplitMode("proportional")} />
                            <span>Proporcional</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input type="radio" name="splitMode" checked={splitMode === "custom"} onChange={() => setSplitMode("custom")} />
                            <span>Personalizado</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* PERFIL ALVO */}
                <Card className="shadow-card">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Target className="h-5 w-5 text-primary" /> 2. Perfil Alvo
                      </CardTitle>
                      <Button onClick={runOptimizer} className="shadow-sm flex items-center gap-2" disabled={autoOptimize}>
                        <Wand2 className="h-4 w-4" /> {autoOptimize ? "Otimizando..." : "Otimizar Sais"}
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Selecionar estilo ou preset</Label>
                      <Select value={targetName} onValueChange={(n) => { setTargetName(n); if (allTargets[n]) setTarget(allTargets[n]); }}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Equilibrada - Uso Geral" disabled className="font-semibold text-muted-foreground">── Presets ──</SelectItem>
                          {Object.keys(waterPresets).map((n) => (
                            <SelectItem key={n} value={n}>{n}</SelectItem>
                          ))}
                          {Object.keys(styleWaterTargets).length > 0 && (
                            <>
                              <SelectItem disabled className="font-semibold text-muted-foreground">── Metas por Estilo BJCP ──</SelectItem>
                              {Object.entries(styleWaterTargets).map(([name, profile]) => (
                                <SelectItem key={name} value={name}>
                                  {name} (SO₄/Cl: {fmt(profile.ratio, 2)})
                                </SelectItem>
                              ))}
                            </>
                          )}
                          {Object.keys(customSources).length > 0 && (
                            <>
                              <SelectItem disabled className="font-semibold text-muted-foreground">── Meus Perfis ──</SelectItem>
                              {Object.keys(customSources).map((n) => (
                                <SelectItem key={n} value={n}>{n}</SelectItem>
                              ))}
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {ions.map((i) => (
                        <div key={i.id} className="rounded-md border border-border bg-muted/30 p-2 text-center">
                          <div className="text-xs text-muted-foreground font-mono">{i.symbol}</div>
                          <div className="text-lg font-bold">{fmt(target[i.id], 0)}</div>
                          <div className="text-[10px] text-muted-foreground">ppm</div>
                        </div>
                      ))}
                    </div>

                    <p className="text-xs text-muted-foreground">
                      Ratio SO₄/Cl alvo: <b>{fmt(targetRatio, 2)}</b> — {ratioDescription(targetRatio)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Dureza alvo: <b>{fmt(targetHardness, 0)}</b> ppm · Alcalinidade: <b>{fmt(targetAlk, 0)}</b> ppm · RA: <b>{fmt(targetRA, 0)}</b> ppm
                    </p>
                  </CardContent>
                </Card>

                {/* GRÃOS DA MOSTURA */}
                <Card className="shadow-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg flex items-center gap-2">
                      <FlaskConical className="h-5 w-5 text-primary" /> 3. Grãos da Mostura (para pH)
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Malte Base (kg)</Label>
                        <Input type="number" step="0.1" min="0" value={baseMaltKg} onChange={(e) => setBaseMaltKg(Number(e.target.value) || 0)} className="font-mono text-center" />
                        <span className="text-[10px] text-muted-foreground">Pilsen/Pale (~2 °L)</span>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Crystal/Caramelo (kg)</Label>
                        <Input type="number" step="0.05" min="0" value={crystalMaltKg} onChange={(e) => setCrystalMaltKg(Number(e.target.value) || 0)} className="font-mono text-center" />
                        <span className="text-[10px] text-muted-foreground">Caramelo (~40 °L)</span>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Malte Torrado (kg)</Label>
                        <Input type="number" step="0.05" min="0" value={roastedMaltKg} onChange={(e) => setRoastedMaltKg(Number(e.target.value) || 0)} className="font-mono text-center" />
                        <span className="text-[10px] text-muted-foreground">Chocolate/Black (~400 °L)</span>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Malte Acidificado (g)</Label>
                        <Input type="number" step="10" min="0" value={acidMaltGrams} onChange={(e) => setAcidMaltGrams(Number(e.target.value) || 0)} className="font-mono text-center" />
                        <span className="text-[10px] text-muted-foreground">Sauermalz (~2-3% lático)</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-border pt-3">
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Ácido Lático 85% (mL)</Label>
                        <Input type="number" step="0.5" min="0" value={lacticAcidMl} onChange={(e) => setLacticAcidMl(Number(e.target.value) || 0)} className="font-mono text-center" />
                        <span className="text-[10px] text-muted-foreground">~11,3 mEq H⁺/mL</span>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Fosfórico 75% (mL)</Label>
                        <Input type="number" step="0.5" min="0" value={phosphoricAcidMl} onChange={(e) => setPhosphoricAcidMl(Number(e.target.value) || 0)} className="font-mono text-center" />
                        <span className="text-[10px] text-muted-foreground">Sabor neutro, lagers</span>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Fosfórico 10% (mL)</Label>
                        <Input type="number" step="0.5" min="0" value={phosphoric10Ml} onChange={(e) => setPhosphoric10Ml(Number(e.target.value) || 0)} className="font-mono text-center" />
                        <span className="text-[10px] text-muted-foreground">Mais seguro para dosar</span>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">CRS (mL)</Label>
                        <Input type="number" step="0.5" min="0" value={crsMl} onChange={(e) => setCrsMl(Number(e.target.value) || 0)} className="font-mono text-center" />
                        <span className="text-[10px] text-muted-foreground">Redutor de carbonatos</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Temp. Mostura (°C)</Label>
                      <Input type="number" step="0.5" min="30" max="80" value={mashTempC} onChange={(e) => setMashTempC(Number(e.target.value) || 66)} className="font-mono text-center w-24" />
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-6">
                {/* SAIS - ADIÇÕES */}
                <Card className="shadow-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg flex items-center justify-between">
                      <span>4. Sais de Ajuste (g)</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {splitWater && splitMode === "custom" ? "Mostura / Lavagem" : `Total: ${effectiveTotalL} L`}
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="divide-y divide-border">
                      {saltsCatalog.map((s) => {
                        const totalG = activeAdditions[s.id] ?? 0;
                        return (
                          <div key={s.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-medium text-sm text-foreground">{s.name}</span>
                                <span className="text-xs font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{s.chemicalFormula}</span>
                                {s.insolubleInColdWater && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span className="text-[10px] bg-warning/20 text-warning px-1.5 py-0.5 rounded font-semibold cursor-help">Solubilidade Limitada</span>
                                    </TooltipTrigger>
                                    <TooltipContent>Muito pouco solúvel em água fria. Prefira bicarbonato de sódio para alcalinidade.</TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                              {s.notes && <p className="text-xs text-muted-foreground mt-0.5">{s.notes}</p>}
                            </div>

                            {!splitWater || splitMode === "proportional" ? (
                              <div className="flex items-center gap-2 shrink-0">
                                <Input
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  className="w-24 text-right font-mono"
                                  value={addTotal[s.id] ?? 0}
                                  onChange={(e) => setAddTotal({ ...addTotal, [s.id]: Number(e.target.value) || 0 })}
                                />
                                <span className="text-xs text-muted-foreground w-4">g</span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-3 shrink-0">
                                <div className="flex items-center gap-1.5">
                                  <Label className="text-[11px] text-muted-foreground">M:</Label>
                                  <Input type="number" step="0.1" min="0" className="w-16 text-right font-mono" value={addMash[s.id] ?? 0} onChange={(e) => setAddMash({ ...addMash, [s.id]: Number(e.target.value) || 0 })} />
                                  <span className="text-[10px] text-muted-foreground">g</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Label className="text-[11px] text-muted-foreground">L:</Label>
                                  <Input type="number" step="0.1" min="0" className="w-16 text-right font-mono" value={addSparge[s.id] ?? 0} onChange={(e) => setAddSparge({ ...addSparge, [s.id]: Number(e.target.value) || 0 })} />
                                  <span className="text-[10px] text-muted-foreground">g</span>
                                </div>
                                <div className="text-xs font-semibold text-muted-foreground w-16 text-right">= {totalG} g</div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>

                {/* OTIMIZADOR - WARNINGS */}
                {optimizerReport && showOptimizerWarnings && (
                  <Alert className={optimizerReport.success ? "border-success/50 bg-success/10" : "border-warning/50 bg-warning/10"}>
                    <div className="flex items-start gap-3">
                      {optimizerReport.success ? (
                        <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-1.5 flex-1">
                        <AlertTitle className="text-sm font-semibold">
                          {optimizerReport.success ? "Otimização Concluída" : "Otimização com Desvios"}
                        </AlertTitle>
                        <AlertDescription className="text-xs leading-relaxed space-y-1">
                          <p>Sais calculados para <b>{effectiveTotalL} L</b>.</p>
                          {optimizerReport.warnings.map((w, idx) => (
                            <p key={idx} className="text-foreground/90 font-medium">⚠️ {w}</p>
                          ))}
                        </AlertDescription>
                      </div>
                      <Button variant="ghost" size="icon" onClick={() => setShowOptimizerWarnings(false)}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </Alert>
                )}

                {/* RESULTADOS - GRÁFICO DE BARRAS */}
                <Card className="shadow-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg flex items-center gap-2">
                      <BarChart2 className="h-5 w-5 text-primary" /> Comparação: Origem vs Alvo vs Alcançado
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="h-64">
                      <ChartContainer config={{
                        source: { label: "Origem", color: "hsl(var(--muted-foreground))" },
                        target: { label: "Alvo", color: "hsl(var(--primary))" },
                        achieved: { label: "Alcançado", color: "hsl(var(--success))" },
                      }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={chartData} layout="vertical" margin={{ top: 10, right: 10, left: 60, bottom: 20 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                            <XAxis type="number" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                            <YAxis dataKey="ion" type="category" width={80} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                            <Tooltip content={<ChartTooltipContent formatter={(value) => `${value} ppm`} />} />
                            <Legend />
                            <Bar dataKey="source" name="Origem" fill="hsl(var(--muted-foreground))" radius={[0, 4, 4, 0]} maxBarSize={24}>
                              {chartData.map((_, i) => <Cell key={`source-${i}`} fill="hsl(var(--muted-foreground))" />)}
                            </Bar>
                            <Bar dataKey="target" name="Alvo" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} maxBarSize={24}>
                              {chartData.map((_, i) => <Cell key={`target-${i}`} fill="hsl(var(--primary))" />)}
                            </Bar>
                            <Bar dataKey="achieved" name="Alcançado" fill="hsl(var(--success))" radius={[0, 4, 4, 0]} maxBarSize={24}>
                              {chartData.map((_, i) => <Cell key={`achieved-${i}`} fill="hsl(var(--success))" />)}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </ChartContainer>
                    </div>
                  </CardContent>
                </Card>

                {/* RESULTADO NUMÉRICO */}
                <Tabs defaultValue="mineral" className="space-y-4">
                  <TabsList className="grid grid-cols-3 max-w-md">
                    <TabsTrigger value="mineral" className="flex items-center gap-2"><Droplets className="h-4 w-4" /> Minerais</TabsTrigger>
                    <TabsTrigger value="mashph" className="flex items-center gap-2"><FlaskConical className="h-4 w-4" /> pH Mostura</TabsTrigger>
                    <TabsTrigger value="summary" className="flex items-center gap-2"><Info className="h-4 w-4" /> Resumo</TabsTrigger>
                  </TabsList>

                  <TabsContent value="mineral" className="space-y-4">
                    <Card className="shadow-card">
                      <CardHeader className="pb-3"><CardTitle className="text-lg">Perfil Mineral Final (ppm)</CardTitle></CardHeader>
                      <CardContent>
                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                          {ions.map((i) => {
                            const finalVal = result[i.id];
                            const targetVal = target[i.id];
                            const diff = finalVal - targetVal;
                            const absDiff = Math.abs(diff);
                            const statusClass =
                              absDiff <= Math.max(10, targetVal * 0.15)
                                ? "text-success border-success/30 bg-success/5"
                                : absDiff <= Math.max(25, targetVal * 0.35)
                                  ? "text-warning border-warning/30 bg-warning/5"
                                  : "text-destructive border-destructive/30 bg-destructive/5";

                            return (
                              <div key={i.id} className={`rounded-lg border p-3 ${statusClass}`}>
                                <div className="text-xs font-semibold text-muted-foreground font-mono">{i.label}</div>
                                <div className="text-2xl font-bold text-foreground my-1">{fmt(finalVal, 0)}</div>
                                <div className="text-[11px] font-medium">alvo {fmt(targetVal, 0)} ({diff >= 0 ? "+" : ""}{fmt(diff, 0)})</div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-border pt-4 mt-5">
                          <div className="rounded-md bg-muted/40 p-3">
                            <div className="text-xs text-muted-foreground font-semibold">SO₄/Cl</div>
                            <div className="text-2xl font-bold text-primary my-1">{fmt(ratio, 2)}</div>
                            <div className="text-xs text-muted-foreground">{ratioDescription(ratio)}</div>
                          </div>
                          <div className="rounded-md bg-muted/40 p-3">
                            <div className="text-xs text-muted-foreground font-semibold">Alcalinidade Total</div>
                            <div className="text-2xl font-bold text-foreground my-1">{fmt(alk, 0)} <span className="text-sm font-normal text-muted-foreground">ppm CaCO₃</span></div>
                            <div className="text-xs text-muted-foreground">HCO₃⁻: {fmt(result.hco3, 0)} ppm</div>
                          </div>
                          <div className="rounded-md bg-muted/40 p-3">
                            <div className="text-xs text-muted-foreground font-semibold">RA (Kolbach)</div>
                            <div className="text-2xl font-bold text-foreground my-1">{fmt(ra, 0)} <span className="text-sm font-normal text-muted-foreground">ppm CaCO₃</span></div>
                            <div className="text-xs text-muted-foreground">{ra < 0 ? "Acidificante" : ra > 80 ? "Alta (exige ácido)" : "Moderada"}</div>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  <TabsContent value="mashph" className="space-y-4">
                    <Card className="shadow-card">
                      <CardHeader className="pb-3">
                        <CardTitle className="text-lg flex items-center justify-between">
                          <span>Estimativa de pH da Mostura (Kai Troester / Palmer)</span>
                          <span className="text-xs font-normal text-muted-foreground">Ideal: 5,2 a 5,6 (temp. ambiente)</span>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-6">
                        {mashPhEstimate && (
                          <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
                            <div className="space-y-4">
                              <h3 className="text-sm font-semibold text-muted-foreground uppercase">Detalhamento do Cálculo</h3>
                              <div className="space-y-2 text-sm">
                                <div className="flex justify-between py-1 border-b border-border/50"><span>pH base dos grãos:</span><span className="font-mono">{fmt(mashPhEstimate.baseMaltPh, 2)}</span></div>
                                <div className="flex justify-between py-1 border-b border-border/50"><span>Efeito alcalinidade água:</span><span className="font-mono text-warning">+{fmt(mashPhEstimate.waterAlkalinityEffect, 2)}</span></div>
                                <div className="flex justify-between py-1 border-b border-border/50"><span>Efeito Ca/Mg (Kolbach):</span><span className="font-mono text-success">{fmt(mashPhEstimate.calciumMagnesiumEffect, 2)}</span></div>
                                <div className="flex justify-between py-1 border-b border-border/50"><span>Efeito cor dos maltes:</span><span className="font-mono">{fmt(mashPhEstimate.grainColorEffect, 2)}</span></div>
                                {mashPhEstimate.acidEffect < 0 && (
                                  <div className="flex justify-between py-1 border-b border-border/50"><span>Efeito ácidos adicionados:</span><span className="font-mono text-success">{fmt(mashPhEstimate.acidEffect, 2)}</span></div>
                                )}
                                <div className="flex justify-between py-1 font-semibold"><span>pH ESTIMADO:</span><span className="font-mono text-lg">{fmt(mashPhEstimate.estimatedPh, 2)}</span></div>
                              </div>

                              {mashPhEstimate.notes.map((note, i) => (
                                <Alert key={i} variant={note.includes("ideal") ? "default" : "destructive"} className="text-xs">
                                  <AlertDescription>{note}</AlertDescription>
                                </Alert>
                              ))}
                            </div>

                            <div className="rounded-xl border border-border bg-card p-5 space-y-4 flex flex-col justify-between">
                              <div>
                                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">pH ESTIMADO</span>
                                <div className="text-5xl font-extrabold text-primary my-2 tabular-nums">{fmt(mashPhEstimate.estimatedPh, 2)}</div>
                                <div className={`text-xs font-semibold px-3 py-1 rounded inline-block ${mashPhEstimate.estimatedPh >= 5.2 && mashPhEstimate.estimatedPh <= 5.6 ? "bg-success/20 text-success" : "bg-warning/20 text-warning"}`}>
                                  {mashPhEstimate.estimatedPh >= 5.2 && mashPhEstimate.estimatedPh <= 5.6 ? "FAIXA IDEAL (5,2 - 5,6)" : mashPhEstimate.estimatedPh < 5.2 ? "MUITO ÁCIDO (< 5,2)" : "MUITO ALCALINO (> 5,6)"}
                                </div>
                              </div>

                              <div className="pt-3 border-t border-border space-y-1.5">
                                <Label className="text-xs text-muted-foreground">pH Real Medido:</Label>
                                <div className="flex items-center gap-2">
                                  <Input type="number" step="0.01" placeholder="Ex: 5.35" className="font-mono w-28" value={measuredPh} onChange={(e) => setMeasuredPh(e.target.value)} />
                                  {measuredPh && !isNaN(Number(measuredPh)) && (
                                    <span className="text-xs text-muted-foreground font-mono shrink-0">
                                      Δ {Number(measuredPh) - mashPhEstimate.estimatedPh >= 0 ? "+" : ""}{fmt(Number(measuredPh) - mashPhEstimate.estimatedPh, 2)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                        {!mashPhEstimate && <p className="text-muted-foreground text-center py-8">Configure os grãos e volume para estimar o pH</p>}
                        <div className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/30 p-3 rounded-lg border border-border">
                          <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                          <p><b>Nota:</b> Medir pH à temperatura ambiente (20-25°C) 10-15 min após arriar o malte. Amostras quentes leem ~0,2-0,3 unidades abaixo.</p>
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>

                  <TabsContent value="summary" className="space-y-4">
                    <Card className="shadow-card">
                      <CardHeader className="pb-3"><CardTitle className="text-lg">Resumo Completo do Ajuste</CardTitle></CardHeader>
                      <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="rounded-lg border border-border p-4">
                            <h4 className="font-semibold text-sm text-muted-foreground mb-2">Água de Origem</h4>
                            <div className="space-y-1 text-sm font-mono">
                              <div className="flex justify-between"><span>Ca²⁺:</span><span>{fmt(source.ca, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Mg²⁺:</span><span>{fmt(source.mg, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Na⁺:</span><span>{fmt(source.na, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>SO₄²⁻:</span><span>{fmt(source.so4, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Cl⁻:</span><span>{fmt(source.cl, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>HCO₃⁻:</span><span>{fmt(source.hco3, 0)} ppm</span></div>
                              <div className="flex justify-between border-t border-border pt-1"><span>Dureza:</span><span>{fmt(sourceHardness, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Alcalinidade:</span><span>{fmt(sourceAlk, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>RA:</span><span>{fmt(sourceRA, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>SO₄/Cl:</span><span>{fmt(sourceRatio, 2)}</span></div>
                            </div>
                          </div>
                          <div className="rounded-lg border border-border p-4">
                            <h4 className="font-semibold text-sm text-muted-foreground mb-2">Perfil Alcançado</h4>
                            <div className="space-y-1 text-sm font-mono">
                              <div className="flex justify-between"><span>Ca²⁺:</span><span>{fmt(result.ca, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Mg²⁺:</span><span>{fmt(result.mg, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Na⁺:</span><span>{fmt(result.na, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>SO₄²⁻:</span><span>{fmt(result.so4, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Cl⁻:</span><span>{fmt(result.cl, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>HCO₃⁻:</span><span>{fmt(result.hco3, 0)} ppm</span></div>
                              <div className="flex justify-between border-t border-border pt-1"><span>Dureza:</span><span>{fmt((result.ca * 2.5 + result.mg * 4.1), 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Alcalinidade:</span><span>{fmt(alk, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>RA:</span><span>{fmt(ra, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>SO₄/Cl:</span><span>{fmt(ratio, 2)}</span></div>
                            </div>
                          </div>
                          <div className="rounded-lg border border-border p-4">
                            <h4 className="font-semibold text-sm text-muted-foreground mb-2">Perfil Alvo</h4>
                            <div className="space-y-1 text-sm font-mono">
                              <div className="flex justify-between"><span>Ca²⁺:</span><span>{fmt(target.ca, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Mg²⁺:</span><span>{fmt(target.mg, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Na⁺:</span><span>{fmt(target.na, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>SO₄²⁻:</span><span>{fmt(target.so4, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Cl⁻:</span><span>{fmt(target.cl, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>HCO₃⁻:</span><span>{fmt(target.hco3, 0)} ppm</span></div>
                              <div className="flex justify-between border-t border-border pt-1"><span>Dureza:</span><span>{fmt(targetHardness, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>Alcalinidade:</span><span>{fmt(targetAlk, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>RA:</span><span>{fmt(targetRA, 0)} ppm</span></div>
                              <div className="flex justify-between"><span>SO₄/Cl:</span><span>{fmt(targetRatio, 2)}</span></div>
                            </div>
                          </div>
                          <div className="rounded-lg border border-border p-4">
                            <h4 className="font-semibold text-sm text-muted-foreground mb-2">Sais Adicionados (Total)</h4>
                            <div className="space-y-1 text-sm font-mono">
                              {Object.entries(activeAdditions).filter(([, v]) => v > 0).map(([id, val]) => {
                                const salt = saltsCatalog.find((s) => s.id === id);
                                return <div key={id} className="flex justify-between"><span>{salt?.name || id}:</span><span>{fmt(val, 1)} g</span></div>;
                              })}
                              {Object.keys(activeAdditions).filter((k) => (activeAdditions[k] ?? 0) > 0).length === 0 && (
                                <div className="text-muted-foreground text-center py-2">Nenhum sal adicionado</div>
                              )}
                            </div>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </TabsContent>
                </Tabs>
              </div>
            </div>
          </TabsContent>

          {/* TAB 2: PERFIS DE CIDADE */}
          <TabsContent value="cities" className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">17 Perfis de Cidades Cervejeiras</h2>
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-muted-foreground" />
                <Input placeholder="Buscar cidade..." value={searchCity} onChange={(e) => setSearchCity(e.target.value)} className="w-64" />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredCities.map(([name, data]) => (
                <Card key={name} className="shadow-card hover:shadow-lg transition-shadow cursor-pointer" onClick={() => { setSourceName(name); setSource(data.profile); setActiveTab("calculator"); }}>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base font-semibold">{name}</CardTitle>
                      <Badge variant="secondary" className="text-xs">{data.country}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <p className="text-xs text-muted-foreground line-clamp-2">{data.notes}</p>
                    <Separator />
                    <div className="grid grid-cols-3 gap-1 text-[10px]">
                      {ions.map((i) => (
                        <div key={i.id} className="flex justify-between">
                          <span className="text-muted-foreground font-mono">{i.symbol}</span>
                          <span className="font-mono">{data.profile[i.id]}</span>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px] text-muted-foreground border-t border-border pt-2">
                      <div><span>Dureza:</span> <span className="font-mono ml-1">{fmt((data.profile.ca * 2.5 + data.profile.mg * 4.1), 0)}</span></div>
                      <div><span>Alcalinidade:</span> <span className="font-mono ml-1">{fmt(totalAlkalinity(data.profile), 0)}</span></div>
                      <div><span>RA:</span> <span className="font-mono ml-1">{fmt(residualAlkalinity(data.profile), 0)}</span></div>
                      <div><span>SO₄/Cl:</span> <span className="font-mono ml-1">{fmt(sulfateChlorideRatio(data.profile), 2)}</span></div>
                    </div>
                    <Button className="w-full mt-2 text-xs" variant="outline" onClick={(e) => { e.stopPropagation(); setSourceName(name); setSource(data.profile); setActiveTab("calculator"); }}>
                      Usar como Origem
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>

          {/* TAB 3: METAS POR ESTILO */}
          <TabsContent value="styles" className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">Metas de Água por Estilo BJCP ({Object.keys(styleWaterTargets).length} estilos)</h2>
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-muted-foreground" />
                <Input placeholder="Buscar estilo (ex: IPA, Stout, Lager)..." value={searchStyle} onChange={(e) => setSearchStyle(e.target.value)} className="w-72" />
              </div>
            </div>
            <ScrollArea className="h-[600px]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">#</TableHead>
                    <TableHead>Estilo</TableHead>
                    <TableHead className="text-right">Ca</TableHead>
                    <TableHead className="text-right">Mg</TableHead>
                    <TableHead className="text-right">Na</TableHead>
                    <TableHead className="text-right">SO₄</TableHead>
                    <TableHead className="text-right">Cl</TableHead>
                    <TableHead className="text-right">HCO₃</TableHead>
                    <TableHead className="text-right">SO₄/Cl</TableHead>
                    <TableHead className="w-32"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredStyles.map(([name, profile], idx) => (
                    <TableRow key={name} className="hover:bg-muted/50 cursor-pointer" onClick={() => { setTargetName(name); setTarget(profile); setActiveTab("calculator"); }}>
                      <TableCell className="text-muted-foreground text-xs">{idx + 1}</TableCell>
                      <TableCell className="font-medium text-sm">{name}</TableCell>
                      <TableCell className="text-right font-mono text-sm">{profile.ca}</TableCell>
                      <TableCell className="text-right font-mono text-sm">{profile.mg}</TableCell>
                      <TableCell className="text-right font-mono text-sm">{profile.na}</TableCell>
                      <TableCell className="text-right font-mono text-sm">{profile.so4}</TableCell>
                      <TableCell className="text-right font-mono text-sm">{profile.cl}</TableCell>
                      <TableCell className="text-right font-mono text-sm">{profile.hco3}</TableCell>
                      <TableCell className="text-right font-mono text-sm font-semibold">{fmt(profile.ratio, 2)}</TableCell>
                      <TableCell>
                        <Button size="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); setTargetName(name); setTarget(profile); setActiveTab("calculator"); }}><Target className="h-4 w-4" /></Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollArea>
          </TabsContent>

          {/* TAB 4: RELATÓRIO EPA */}
          <TabsContent value="epa" className="space-y-6">
            <Card className="shadow-card">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2"><FileText className="h-5 w-5 text-primary" /> Parser de Relatório EPA / Análise de Água</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">Cole o relatório de análise de água (formato texto/JSON). O parser extrai íons automaticamente.</p>
                <Textarea
                  placeholder="Exemplo:
Cálcio (Ca): 45 mg/L
Magnésio (Mg): 12 mg/L
Sódio (Na): 18 mg/L
Sulfato (SO4): 85 mg/L
Cloreto (Cl): 42 mg/L
Bicarbonato (HCO3): 120 mg/L
pH: 7.4"
                  value={epaInput}
                  onChange={(e) => setEpaInput(e.target.value)}
                  className="min-h-[150px] font-mono text-sm"
                  rows={10}
                />
                <div className="flex gap-2">
                  <Button onClick={parseEpaReport} className="flex items-center gap-2"><Loader2 className="h-4 w-4" /> Analisar</Button>
                  <Button variant="outline" onClick={() => setEpaInput("")} className="flex items-center gap-2"><RotateCcw className="h-4 w-4" /> Limpar</Button>
                </div>

                {epaParsed && (
                  <div className="space-y-4 border-t border-border pt-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold">Resultado da Análise</h3>
                      <Badge variant={epaParsed.confidence > 70 ? "default" : "secondary"}>Confiança: {epaParsed.confidence}%</Badge>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {ions.map((i) => (
                        <div key={i.id} className="rounded-md border border-border bg-muted/30 p-2 text-center">
                          <div className="text-xs text-muted-foreground font-mono">{i.label}</div>
                          <div className="text-lg font-bold">{epaParsed.profile[i.id]}</div>
                          <div className="text-[10px] text-muted-foreground">ppm</div>
                        </div>
                      ))}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Dureza: {fmt((epaParsed.profile.ca * 2.5 + epaParsed.profile.mg * 4.1), 0)} ppm · Alcalinidade: {fmt(totalAlkalinity(epaParsed.profile), 0)} ppm · RA: {fmt(residualAlkalinity(epaParsed.profile), 0)} ppm · SO₄/Cl: {fmt(sulfateChlorideRatio(epaParsed.profile), 2)}
                    </div>
                    <Button className="w-full" onClick={() => { setSourceName("Relatório EPA"); setSource(epaParsed!.profile); setActiveTab("calculator"); }}>Usar como Água de Origem</Button>
                    {epaParsed.unmapped.length > 0 && (
                      <Collapsible>
                        <CollapsibleTrigger className="text-xs text-muted-foreground flex items-center gap-1">
                          <ChevronDown className="h-3 w-3" /> Linhas não mapeadas ({epaParsed.unmapped.length})
                        </CollapsibleTrigger>
                        <CollapsibleContent className="text-xs text-muted-foreground mt-1 space-y-1">
                          {epaParsed.unmapped.map((line, i) => <div key={i} className="font-mono bg-muted p-1 rounded">{line}</div>)}
                        </CollapsibleContent>
                      </Collapsible>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 5: RELATÓRIOS SALVOS */}
          <TabsContent value="reports" className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">Relatórios de Água Salvos ({savedReports.length})</h2>
            </div>
            {savedReports.length === 0 ? (
              <Card className="shadow-card border-dashed">
                <CardContent className="py-12 text-center">
                  <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground">Nenhum relatório salvo ainda.</p>
                  <p className="text-xs text-muted-foreground mt-1">Configure a calculadora e exporte para salvar.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {savedReports.map((report) => (
                  <Card key={report.id} className="shadow-card">
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-base font-semibold">{report.name}</CardTitle>
                        <Badge variant="outline" className="text-xs">{new Date(report.date).toLocaleDateString("pt-BR")}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div><span className="text-muted-foreground">Origem:</span> <span className="ml-1 font-mono">{report.data.length > 100 ? "..." : report.name}</span></div>
                        <div><span className="text-muted-foreground">Data:</span> <span className="ml-1">{new Date(report.date).toLocaleString("pt-BR")}</span></div>
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" className="flex-1" onClick={() => loadReport(report)}><Eye className="h-3 w-3 mr-1" /> Carregar</Button>
                        <Button variant="outline" size="sm" className="flex-1" onClick={() => { const data = JSON.parse(report.data); setExportData(JSON.stringify(data, null, 2)); setExportDialogOpen(true); }}><Download className="h-3 w-3 mr-1" /> Exportar</Button>
                        <Button variant="destructive" size="sm" className="flex-1" onClick={() => deleteReport(report.id)}><Trash2 className="h-3 w-3 mr-1" /> Excluir</Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* EXPORT DIALOG */}
        <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
          <DialogContent className="max-w-3xl max-h-[80vh]">
            <DialogHeader>
              <DialogTitle>Exportar Relatório Completo (JSON)</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <Textarea value={exportData} readOnly className="font-mono text-xs min-h-[400px] max-h-[60vh]" />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => navigator.clipboard.writeText(exportData)}><CheckCircle2 className="h-4 w-4 mr-1" /> Copiar</Button>
                <Button onClick={() => { const blob = new Blob([exportData], { type: "application/json" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `water-report-${new Date().toISOString().split("T")[0]}.json`; a.click(); URL.revokeObjectURL(url); setExportDialogOpen(false); }}><Download className="h-4 w-4 mr-1" /> Baixar .json</Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* IMPORT DIALOG */}
        <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Importar Relatório</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <Textarea placeholder="Cole o JSON do relatório aqui..." value={importText} onChange={(e) => setImportText(e.target.value)} className="font-mono text-xs min-h-[300px]" />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => { setImportText(""); setImportDialogOpen(false); }}>Cancelar</Button>
                <Button onClick={handleImport}>Importar</Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}
