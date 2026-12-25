import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Beaker, Check, ChevronDown, ChevronUp, Copy, Download, FileText, Plus, Save, Search, Trash2, Upload, X, AlertTriangle, Zap, Sparkles, Calculator, ShoppingCart, RotateCcw, ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { ScrollArea } from "@/components/ui/scroll-area";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

import { fermentables as catFerm, hops as catHops, yeasts as catYeasts, miscs as catMiscs, bjcpStyles, type CatalogFermentable, type CatalogHop, type CatalogYeast, type BjcpStyle } from "@/lib/catalog";
import {
  defaultEquipment,
  type Recipe,
  type RecipeFermentable,
  type RecipeHop,
  type RecipeYeast,
  type RecipeMisc,
  type Equipment,
  type MashStep,
  type HopUse,
  recipeStats,
  styleCheck,
  srmToHex,
  volumes,
  originalGravity,
  finalGravity,
  recipeIbu,
  recipeSrm,
  recipeCost,
  shoppingList,
  type StyleStatus,
  optimizeSalts,
} from "@/lib/recipe-calc";
import { optimizeRecipe, type OptimizerInput } from "@/lib/brewing-tools";
import { useRecipes, useInventory, readProfiles, uid, allStyles, fmt, money, profileNumber as pn } from "@/lib/store";
import { useSettings } from "@/lib/settings";
import { useToast } from "@/hooks/use-toast";
import { readSettings, type AppSettings } from "@/lib/settings";
import { setNavigationGuard } from "@/lib/navigation-guard";

type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;
const STEP_LABELS: Record<WizardStep, string> = {
  1: "Estilo e Volume",
  2: "Fermentáveis",
  3: "Lúpulos",
  4: "Levedura",
  5: "Mostura",
  6: "Revisão",
};

const HOP_USES: { id: HopUse; label: string }[] = [
  { id: "fervura", label: "Fervura" },
  { id: "primeiro_mosto", label: "1º Mosto" },
  { id: "whirlpool", label: "Whirlpool" },
  { id: "dryhop", label: "Dry Hop" },
];

const FERMENTABLE_TYPES = ["grao", "extrato", "acucar", "adjunto"] as const;

interface WizardState {
  name: string;
  styleCode: string;
  author: string;
  notes: string;
  equipment: Equipment;
  equipmentProfileId?: string;
  mashProfileId?: string;
  fermProfileId?: string;
  waterProfileId?: string;
  fermentationTempC: number;
  fermentationDays: number;
  fermentables: RecipeFermentable[];
  hops: RecipeHop[];
  yeasts: RecipeYeast[];
  miscs: RecipeMisc[];
  mashSteps: MashStep[];
}

const emptyWizardState = (): WizardState => ({
  name: "",
  styleCode: "18B",
  author: "",
  notes: "",
  equipment: { ...defaultEquipment },
  fermentationTempC: 19,
  fermentationDays: 14,
  fermentables: [],
  hops: [],
  yeasts: [],
  miscs: [],
  mashSteps: [{ name: "Sacarificação", tempC: 66, minutes: 60 }],
});

interface StyleCompliance {
  og: StyleStatus;
  fg: StyleStatus;
  ibu: StyleStatus;
  srm: StyleStatus;
  abv: StyleStatus;
}

function getStatusColor(status: StyleStatus): string {
  switch (status) {
    case "ok": return "bg-success text-success-foreground border-success/30";
    case "alto": return "bg-destructive/20 text-destructive border-destructive/30";
    case "baixo": return "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 border-amber/30";
  }
}

function getStatusLabel(status: StyleStatus): string {
  switch (status) {
    case "ok": return "OK";
    case "alto": return "Acima";
    case "baixo": return "Abaixo";
  }
}

export function RecipeBuilderWizard({ initialRecipe, onClose, onSave }: { initialRecipe?: Recipe; onClose?: () => void; onSave?: (recipe: Recipe) => void }) {
  const [recipes, saveRecipes] = useRecipes();
  const [inventory] = useInventory();
  const [settings] = useSettings();
  const { toast } = useToast();
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  const [wizardState, setWizardState] = useState<WizardState>(() => {
    if (initialRecipe) {
      return {
        name: initialRecipe.name,
        styleCode: initialRecipe.styleCode,
        author: initialRecipe.author,
        notes: initialRecipe.notes,
        equipment: { ...initialRecipe.equipment },
        equipmentProfileId: initialRecipe.equipmentProfileId,
        mashProfileId: initialRecipe.mashProfileId,
        fermProfileId: initialRecipe.fermentationProfileId,
        waterProfileId: initialRecipe.waterProfileId,
        fermentationTempC: initialRecipe.fermentationTempC,
        fermentationDays: initialRecipe.fermentationDays,
        fermentables: [...initialRecipe.fermentables],
        hops: [...initialRecipe.hops],
        yeasts: [...initialRecipe.yeasts],
        miscs: [...initialRecipe.miscs],
        mashSteps: [...initialRecipe.mashSteps],
      };
    }
    return emptyWizardState();
  });
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [importJson, setImportJson] = useState("");
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [exportJson, setExportJson] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const initialStateRef = useRef<WizardState>(wizardState);
  const [showOptimizerDialog, setShowOptimizerDialog] = useState(false);
  const [optimizerResult, setOptimizerResult] = useState<ReturnType<typeof optimizeRecipe> | null>(null);
  const [optimizerLoading, setOptimizerLoading] = useState(false);

  useEffect(() => {
    const hasChanges = JSON.stringify(wizardState) !== JSON.stringify(initialStateRef.current);
    setIsDirty(hasChanges);
  }, [wizardState]);

  useEffect(() => {
    if (isDirty) {
      setNavigationGuard(() => window.confirm("Existem alterações não salvas. Deseja sair sem salvar?"));
    } else {
      setNavigationGuard(null);
    }
    return () => setNavigationGuard(null);
  }, [isDirty]);

  const styles = useMemo(() => allStyles(), []);
  const style = styles.find(s => s.code === wizardState.styleCode);

  const recipeForStats: Recipe = useMemo(() => ({
    id: "wizard",
    name: wizardState.name || "Receita do Assistente",
    styleCode: wizardState.styleCode,
    author: wizardState.author,
    notes: wizardState.notes,
    equipment: wizardState.equipment,
    mashSteps: wizardState.mashSteps,
    fermentationTempC: wizardState.fermentationTempC,
    fermentationDays: wizardState.fermentationDays,
    fermentables: wizardState.fermentables,
    hops: wizardState.hops,
    yeasts: wizardState.yeasts,
    miscs: wizardState.miscs,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: "1.0",
    versionHistory: [],
  }), [wizardState]);

  const stats = recipeStats(recipeForStats, settings);
  const check = style ? styleCheck(stats, style) : undefined;

  const set = useCallback((patch: Partial<WizardState>) => {
    setWizardState(prev => ({ ...prev, ...patch }));
  }, []);

  const setEq = useCallback((k: keyof Equipment, v: number) => {
    setWizardState(prev => ({ ...prev, equipment: { ...prev.equipment, [k]: v } }));
  }, []);

  const updateFermentable = useCallback((idx: number, patch: Partial<RecipeFermentable>) => {
    setWizardState(prev => ({
      ...prev,
      fermentables: prev.fermentables.map((f, i) => i === idx ? { ...f, ...patch } : f)
    }));
  }, []);

  const removeFermentable = useCallback((idx: number) => {
    setWizardState(prev => ({
      ...prev,
      fermentables: prev.fermentables.filter((_, i) => i !== idx)
    }));
  }, []);

  const updateHop = useCallback((idx: number, patch: Partial<RecipeHop>) => {
    setWizardState(prev => ({
      ...prev,
      hops: prev.hops.map((h, i) => i === idx ? { ...h, ...patch } : h)
    }));
  }, []);

  const removeHop = useCallback((idx: number) => {
    setWizardState(prev => ({
      ...prev,
      hops: prev.hops.filter((_, i) => i !== idx)
    }));
  }, []);

  const updateYeast = useCallback((idx: number, patch: Partial<RecipeYeast>) => {
    setWizardState(prev => ({
      ...prev,
      yeasts: prev.yeasts.map((y, i) => i === idx ? { ...y, ...patch } : y)
    }));
  }, []);

  const removeYeast = useCallback((idx: number) => {
    setWizardState(prev => ({
      ...prev,
      yeasts: prev.yeasts.filter((_, i) => i !== idx)
    }));
  }, []);

  const updateMisc = useCallback((idx: number, patch: Partial<RecipeMisc>) => {
    setWizardState(prev => ({
      ...prev,
      miscs: prev.miscs.map((m, i) => i === idx ? { ...m, ...patch } : m)
    }));
  }, []);

  const removeMisc = useCallback((idx: number) => {
    setWizardState(prev => ({
      ...prev,
      miscs: prev.miscs.filter((_, i) => i !== idx)
    }));
  }, []);

  const updateMashStep = useCallback((idx: number, patch: Partial<MashStep>) => {
    setWizardState(prev => ({
      ...prev,
      mashSteps: prev.mashSteps.map((s, i) => i === idx ? { ...s, ...patch } : s)
    }));
  }, []);

  const removeMashStep = useCallback((idx: number) => {
    setWizardState(prev => ({
      ...prev,
      mashSteps: prev.mashSteps.filter((_, i) => i !== idx)
    }));
  }, []);

  const addMashStep = useCallback(() => {
    setWizardState(prev => ({
      ...prev,
      mashSteps: [...prev.mashSteps, { name: "Novo passo", tempC: 72, minutes: 15 }]
    }));
  }, []);

  const applyEquipmentProfile = useCallback((pid: string) => {
    const profiles = readProfiles("equipamento");
    const p = profiles.find(x => x.id === pid);
    if (!p) return;
    const v = p.values;
    const batchL = pn(v.volumeLote, wizardState.equipment.batchL);
    const boil = pn(v.volumeFervura, 0);
    const evapPct = pn(v.evaporacao, 0);
    set({
      equipmentProfileId: pid,
      equipment: {
        ...wizardState.equipment,
        batchL,
        trubLossL: pn(v.perdasTrub, wizardState.equipment.trubLossL),
        fermenterLossL: pn(v.perdasFermentador, wizardState.equipment.fermenterLossL),
        efficiency: pn(v.eficiencia, wizardState.equipment.efficiency),
        evaporationLh: evapPct && boil ? boil * evapPct / 100 : wizardState.equipment.evaporationLh
      }
    });
  }, [wizardState.equipment, set]);

  const applyMashProfile = useCallback((pid: string) => {
    const profiles = readProfiles("mostura");
    const p = profiles.find(x => x.id === pid);
    if (!p) return;
    set({
      mashProfileId: pid,
      mashSteps: [{ name: p.values.tipo || p.name, tempC: pn(p.values.tempAlvo, 66), minutes: pn(p.values.tempoTotal, 60) }]
    });
  }, [set]);

  const applyFermProfile = useCallback((pid: string) => {
    const profiles = readProfiles("fermentacao");
    const p = profiles.find(x => x.id === pid);
    if (!p) return;
    const min = pn(p.values.tempMin, 18), max = pn(p.values.tempMax, min);
    set({
      fermProfileId: pid,
      fermentationTempC: (min + max) / 2,
      fermentationDays: pn(p.values.duracao, wizardState.fermentationDays)
    });
  }, [wizardState.fermentationDays, set]);

  const handleStyleChange = useCallback((code: string) => {
    const newStyle = styles.find(s => s.code === code);
    if (!newStyle) return;

    const smartDefaults = {
      styleCode: code,
      equipment: {
        ...wizardState.equipment,
        batchL: wizardState.equipment.batchL || 20,
      },
      fermentationTempC: /lager|pils|bock|märzen|helles|schwarz|vienna lager/i.test(newStyle.name) ? 12 : 19,
      fermentationDays: /lager|pils|bock|märzen|helles|schwarz|vienna lager/i.test(newStyle.name) ? 21 : 14,
      mashSteps: wizardState.mashSteps.length === 0 ? [{ name: "Sacarificação", tempC: 66, minutes: 60 }] : wizardState.mashSteps,
    };

    if (wizardState.fermentables.length === 0) {
      const ogTarget = (newStyle.og[0] + newStyle.og[1]) / 2;
      const ibuTarget = (newStyle.ibu[0] + newStyle.ibu[1]) / 2;
      const ebcTarget = ((newStyle.srm[0] + newStyle.srm[1]) / 2) * 1.97;
      const opt = optimizeRecipe({
        styleCode: code,
        batchL: wizardState.equipment.batchL,
        efficiency: wizardState.equipment.efficiency,
        targetOg: ogTarget,
        targetIbu: ibuTarget,
        targetEbc: ebcTarget,
      });
      smartDefaults.fermentables = opt.fermentables.map(f => ({
        id: uid(),
        name: f.name,
        kg: f.kg,
        potential: f.potential,
        color: f.color,
        type: f.type,
        price: catFerm.find(c => c.name === f.name)?.price || 20,
      }));
      smartDefaults.hops = opt.hops.map((h, i) => ({
        id: uid(),
        name: h.name,
        grams: h.grams,
        alpha: h.alpha,
        minutes: h.minutes,
        use: h.use as HopUse,
        price: catHops.find(c => c.name === h.name)?.price || 250,
      }));
      if (opt.yeast) {
        smartDefaults.yeasts = [{
          id: uid(),
          name: opt.yeast.name,
          attenuation: opt.yeast.attenuation,
          packs: 1,
          price: catYeasts.find(c => c.name === opt.yeast.name)?.price || 35,
        }];
      }
    }

    set(smartDefaults);
  }, [styles, wizardState.equipment, wizardState.mashSteps, wizardState.fermentables.length, set]);

  const generateFromInventory = useCallback(async () => {
    setOptimizerLoading(true);
    try {
      const availableFermentables = inventory
        .filter(i => i.kind === "fermentavel" && i.amount > 0)
        .map(i => i.name);
      const availableHops = inventory
        .filter(i => i.kind === "lupulo" && i.amount > 0)
        .map(i => i.name);
      const availableYeasts = inventory
        .filter(i => i.kind === "levedura" && i.amount > 0)
        .map(i => i.name);

      if (availableFermentables.length === 0) {
        toast({ description: "Nenhum fermentável disponível no inventário" });
        return;
      }

      const style = styles.find(s => s.code === wizardState.styleCode) || styles[0];
      const ogTarget = (style.og[0] + style.og[1]) / 2;
      const ibuTarget = (style.ibu[0] + style.ibu[1]) / 2;
      const ebcTarget = ((style.srm[0] + style.srm[1]) / 2) * 1.97;

      const opt = optimizeRecipe({
        styleCode: wizardState.styleCode,
        batchL: wizardState.equipment.batchL,
        efficiency: wizardState.equipment.efficiency,
        targetOg: ogTarget,
        targetIbu: ibuTarget,
        targetEbc: ebcTarget,
        availableFermentables,
        availableHops,
        availableYeasts,
      });

      setOptimizerResult(opt);
      setShowOptimizerDialog(true);
      toast({ description: "Sugestão gerada a partir do inventário!" });
    } catch (error) {
      toast({ description: "Erro ao gerar sugestão do inventário" });
    } finally {
      setOptimizerLoading(false);
    }
  }, [inventory, styles, wizardState.styleCode, wizardState.equipment.batchL, wizardState.equipment.efficiency]);

  const applyOptimizerResult = useCallback((opt: ReturnType<typeof optimizeRecipe>) => {
    set({
      fermentables: opt.fermentables.map(f => ({
        id: uid(),
        name: f.name,
        kg: f.kg,
        potential: f.potential,
        color: f.color,
        type: f.type,
        price: catFerm.find(c => c.name === f.name)?.price || 20,
      })),
      hops: opt.hops.map(h => ({
        id: uid(),
        name: h.name,
        grams: h.grams,
        alpha: h.alpha,
        minutes: h.minutes,
        use: h.use as HopUse,
        price: catHops.find(c => c.name === h.name)?.price || 250,
      })),
      yeasts: opt.yeast ? [{
        id: uid(),
        name: opt.yeast.name,
        attenuation: opt.yeast.attenuation,
        packs: 1,
        price: catYeasts.find(c => c.name === opt.yeast.name)?.price || 35,
      }] : wizardState.yeasts,
    });
    setShowOptimizerDialog(false);
    toast({ description: "Sugestão aplicada à receita" });
  }, [wizardState.yeasts, set]);

  const optimizeCosts = useCallback(() => {
    const style = styles.find(s => s.code === wizardState.styleCode) || styles[0];
    const ogTarget = (style.og[0] + style.og[1]) / 2;
    const ibuTarget = (style.ibu[0] + style.ibu[1]) / 2;
    const ebcTarget = ((style.srm[0] + style.srm[1]) / 2) * 1.97;

    const opt = optimizeRecipe({
      styleCode: wizardState.styleCode,
      batchL: wizardState.equipment.batchL,
      efficiency: wizardState.equipment.efficiency,
      targetOg: ogTarget,
      targetIbu: ibuTarget,
      targetEbc: ebcTarget,
    });

    setOptimizerResult(opt);
    setShowOptimizerDialog(true);
    toast.info("Otimização de custos calculada. Revise e aplique se desejar.");
  }, [styles, wizardState.styleCode, wizardState.equipment.batchL, wizardState.equipment.efficiency]);

  const handleImport = useCallback(() => {
    try {
      const parsed = JSON.parse(importJson);
      if (!parsed.fermentables || !parsed.hops || !parsed.yeasts) {
        toast({ description: "JSON inválido: estrutura de receita incompleta" });
        return;
      }
      set({
        name: parsed.name || "",
        styleCode: parsed.styleCode || "18B",
        author: parsed.author || "",
        notes: parsed.notes || "",
        equipment: { ...defaultEquipment, ...parsed.equipment },
        fermentationTempC: parsed.fermentationTempC || 19,
        fermentationDays: parsed.fermentationDays || 14,
        fermentables: (parsed.fermentables || []).map((f: Record<string, unknown>, i: number) => ({
          id: f.id || uid(),
          name: f.name,
          kg: f.kg,
          potential: f.potential,
          color: f.color,
          type: f.type,
          price: f.price,
        })),
        hops: (parsed.hops || []).map((h: Record<string, unknown>, i: number) => ({
          id: h.id || uid(),
          name: h.name,
          grams: h.grams,
          alpha: h.alpha,
          minutes: h.minutes,
          use: h.use,
          price: h.price,
          dryHopDay: h.dryHopDay,
        })),
        yeasts: (parsed.yeasts || []).map((y: Record<string, unknown>, i: number) => ({
          id: y.id || uid(),
          name: y.name,
          attenuation: y.attenuation,
          packs: y.packs,
          price: y.price,
        })),
        miscs: (parsed.miscs || []).map((m: Record<string, unknown>, i: number) => ({
          id: m.id || uid(),
          name: m.name,
          amount: m.amount,
          unit: m.unit,
          use: m.use,
          price: m.price,
        })),
        mashSteps: (parsed.mashSteps || []).map((s: Record<string, unknown>, i: number) => ({
          name: s.name,
          tempC: s.tempC,
          minutes: s.minutes,
        })),
      });
      setShowImportDialog(false);
      setImportJson("");
      toast({ description: "Receita importada com sucesso" });
    } catch (error) {
      toast({ description: "Erro ao importar: JSON inválido" });
    }
  }, [importJson, set]);

  const handleExport = useCallback(() => {
    const exportData = {
      name: wizardState.name,
      styleCode: wizardState.styleCode,
      author: wizardState.author,
      notes: wizardState.notes,
      equipment: wizardState.equipment,
      fermentationTempC: wizardState.fermentationTempC,
      fermentationDays: wizardState.fermentationDays,
      fermentables: wizardState.fermentables,
      hops: wizardState.hops,
      yeasts: wizardState.yeasts,
      miscs: wizardState.miscs,
      mashSteps: wizardState.mashSteps,
    };
    setExportJson(JSON.stringify(exportData, null, 2));
    setShowExportDialog(true);
  }, [wizardState]);

  const handleSave = useCallback(() => {
    if (!wizardState.name.trim()) {
      toast({ description: "Dê um nome à receita" });
      return;
    }
    if (wizardState.fermentables.length === 0) {
      toast({ description: "Adicione pelo menos um fermentável" });
      return;
    }
    if (wizardState.yeasts.length === 0) {
      toast({ description: "Selecione pelo menos uma levedura" });
      return;
    }

    const recipe: Recipe = {
      id: initialRecipe?.id || uid(),
      name: wizardState.name,
      styleCode: wizardState.styleCode,
      author: wizardState.author,
      notes: wizardState.notes,
      equipment: wizardState.equipment,
      mashSteps: wizardState.mashSteps,
      fermentationTempC: wizardState.fermentationTempC,
      fermentationDays: wizardState.fermentationDays,
      equipmentProfileId: wizardState.equipmentProfileId,
      mashProfileId: wizardState.mashProfileId,
      fermentationProfileId: wizardState.fermProfileId,
      waterProfileId: wizardState.waterProfileId,
      fermentables: wizardState.fermentables,
      hops: wizardState.hops,
      yeasts: wizardState.yeasts,
      miscs: wizardState.miscs,
      createdAt: initialRecipe?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: initialRecipe?.version || "1.0",
      versionHistory: initialRecipe?.versionHistory || [],
    };

    const freshRecipes = recipes;
    const existingIdx = freshRecipes.findIndex(r => r.id === recipe.id);
    const updatedRecipes = existingIdx >= 0
      ? freshRecipes.map((r, i) => i === existingIdx ? recipe : r)
      : [...freshRecipes, recipe];

    saveRecipes(updatedRecipes);
    initialStateRef.current = { ...wizardState };
    setIsDirty(false);

    if (onSave) {
      onSave(recipe);
    } else {
      toast({ description: "Receita salva" });
      if (onClose) onClose();
    }
  }, [wizardState, recipes, saveRecipes, initialRecipe, onSave, onClose]);

  const canGoNext = useCallback(() => {
    switch (currentStep) {
      case 1: return wizardState.name.trim().length > 0 && wizardState.styleCode;
      case 2: return wizardState.fermentables.length > 0;
      case 3: return true;
      case 4: return wizardState.yeasts.length > 0;
      case 5: return wizardState.mashSteps.length > 0;
      case 6: return true;
      default: return true;
    }
  }, [currentStep, wizardState]);

  const goNext = useCallback(() => {
    if (currentStep < 6 && canGoNext()) {
      setCurrentStep(s => s + 1 as WizardStep);
    }
  }, [currentStep, canGoNext]);

  const goPrev = useCallback(() => {
    if (currentStep > 1) {
      setCurrentStep(s => s - 1 as WizardStep);
    }
  }, [currentStep]);

  const progress = (currentStep / 6) * 100;

  return (
    <TooltipProvider>
      <div className="w-full max-w-6xl mx-auto space-y-4 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" size="icon" onClick={() => { if (onClose) onClose(); }} aria-label="Fechar">
              <X className="h-4 w-4" />
            </Button>
            <h1 className="text-2xl font-bold text-foreground">Assistente de Receita</h1>
            <Badge variant="secondary" className="gap-1">
              <Beaker className="h-3 w-3" /> Passo {currentStep} de 6
            </Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={handleExport}><Download className="h-4 w-4 mr-2" />Exportar</Button>
            <Button variant="outline" onClick={() => setShowImportDialog(true)}><Upload className="h-4 w-4 mr-2" />Importar</Button>
            {isDirty && <Button variant="outline" onClick={handleSave} className="bg-gradient-primary text-primary-foreground shadow-brew"><Save className="h-4 w-4 mr-2" />Salvar</Button>}
          </div>
        </div>

        <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
          <div className="h-full bg-gradient-primary transition-all duration-300" style={{ width: `${progress}%` }} />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Passos do assistente">
          {(Object.entries(STEP_LABELS) as [WizardStep, string][]).map(([step, label]) => (
            <button
              key={step}
              role="tab"
              aria-selected={step === currentStep}
              aria-label={`Passo ${step}: ${label}`}
              onClick={() => setCurrentStep(step)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-all ${
                step === currentStep
                  ? "bg-primary text-primary-foreground shadow-brew"
                  : step < currentStep
                  ? "bg-success/20 text-success hover:bg-success/30"
                  : "bg-muted text-muted-foreground hover:bg-muted/80"
              }`}
              disabled={step > currentStep && !canGoNext()}
            >
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs ${step <= currentStep ? "bg-current text-current" : "bg-transparent border border-current"}`}>
                {step <= currentStep ? <Check className="h-3 w-3" /> : step}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        <Card className="shadow-card">
          <CardContent className="p-6">
            {currentStep === 1 && <Step1StyleVolume
              wizardState={wizardState}
              styles={styles}
              style={style}
              stats={stats}
              check={check}
              handleStyleChange={handleStyleChange}
              applyEquipmentProfile={applyEquipmentProfile}
              set={set}
              setEq={setEq}
            />}
            {currentStep === 2 && <Step2Fermentables
              wizardState={wizardState}
              stats={stats}
              check={check}
              catFerm={catFerm}
              updateFermentable={updateFermentable}
              removeFermentable={removeFermentable}
              set={set}
            />}
            {currentStep === 3 && <Step3Hops
              wizardState={wizardState}
              stats={stats}
              check={check}
              catHops={catHops}
              updateHop={updateHop}
              removeHop={removeHop}
              set={set}
            />}
            {currentStep === 4 && <Step4Yeast
              wizardState={wizardState}
              catYeasts={catYeasts}
              updateYeast={updateYeast}
              removeYeast={removeYeast}
              set={set}
            />}
            {currentStep === 5 && <Step5Mash
              wizardState={wizardState}
              updateMashStep={updateMashStep}
              removeMashStep={removeMashStep}
              addMashStep={addMashStep}
              applyMashProfile={applyMashProfile}
              applyFermProfile={applyFermProfile}
              set={set}
            />}
            {currentStep === 6 && <Step6Review
              wizardState={wizardState}
              stats={stats}
              check={check}
              style={style}
              generateFromInventory={generateFromInventory}
              optimizeCosts={optimizeCosts}
              optimizerLoading={optimizerLoading}
            />}
          </CardContent>
        </Card>

        <div className="flex justify-between">
          <Button variant="outline" onClick={goPrev} disabled={currentStep === 1}>
            <ArrowLeft className="h-4 w-4 mr-2" />Voltar
          </Button>
          <div className="flex gap-2">
            {currentStep < 6 ? (
              <Button onClick={goNext} disabled={!canGoNext()}>
                Próximo <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            ) : (
              <Button onClick={handleSave} className="bg-gradient-primary text-primary-foreground shadow-brew" disabled={!wizardState.name || wizardState.fermentables.length === 0 || wizardState.yeasts.length === 0}>
                <Save className="h-4 w-4 mr-2" />Salvar Receita
              </Button>
            )}
          </div>
        </div>

        <ImportDialog open={showImportDialog} onClose={() => setShowImportDialog(false)} onImport={handleImport} importJson={importJson} setImportJson={setImportJson} />
        <ExportDialog open={showExportDialog} onClose={() => setShowExportDialog(false)} exportJson={exportJson} />
        <OptimizerDialog
          open={showOptimizerDialog}
          onClose={() => setShowOptimizerDialog(false)}
          result={optimizerResult}
          onApply={applyOptimizerResult}
        />
      </div>
    </TooltipProvider>
  );
}

function Step1StyleVolume({
  wizardState,
  styles,
  style,
  stats,
  check,
  handleStyleChange,
  applyEquipmentProfile,
  set,
  setEq,
}: {
  wizardState: WizardState;
  styles: BjcpStyle[];
  style: BjcpStyle | undefined;
  stats: ReturnType<typeof recipeStats>;
  check: StyleCompliance | undefined;
  handleStyleChange: (code: string) => void;
  applyEquipmentProfile: (pid: string) => void;
  set: (patch: Partial<WizardState>) => void;
  setEq: (k: keyof Equipment, v: number) => void;
}) {
  const equipmentProfiles = readProfiles("equipamento");

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="shadow-sm border-primary/30">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Beaker className="h-4 w-4 text-primary" />Estilo BJCP</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select value={wizardState.styleCode} onValueChange={handleStyleChange}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Selecionar estilo" /></SelectTrigger>
              <SelectContent>
                {styles.map(s => (
                  <SelectItem key={s.code} value={s.code}>
                    {s.code.startsWith("custom") ? "" : `${s.code} · `}{s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {style && (
              <div className="text-xs text-muted-foreground space-y-1 p-3 rounded bg-muted/50">
                <p><b>OG:</b> {fmt(style.og[0], 3)} – {fmt(style.og[1], 3)}</p>
                <p><b>FG:</b> {fmt(style.fg[0], 3)} – {fmt(style.fg[1], 3)}</p>
                <p><b>IBU:</b> {fmt(style.ibu[0], 0)} – {fmt(style.ibu[1], 0)}</p>
                <p><b>SRM:</b> {fmt(style.srm[0], 0)} – {fmt(style.srm[1], 0)}</p>
                <p><b>ABV:</b> {fmt(style.abv[0])} – {fmt(style.abv[1])}%</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Beaker className="h-4 w-4" />Volume e Equipamento</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Perfil de equipamento</Label>
              {equipmentProfiles.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum perfil salvo. Configure em Perfis.</p>
              ) : (
                <Select value={wizardState.equipmentProfileId ?? ""} onValueChange={applyEquipmentProfile}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Escolher perfil" /></SelectTrigger>
                  <SelectContent>{equipmentProfiles.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
                </Select>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <NumField label="Volume do lote (L)" value={wizardState.equipment.batchL} onChange={v => setEq("batchL", v)} />
              <NumField label="Fervura (min)" value={wizardState.equipment.boilMinutes} onChange={v => setEq("boilMinutes", v)} step="1" />
              <NumField label="Eficiência (%)" value={wizardState.equipment.efficiency} onChange={v => setEq("efficiency", v)} step="1" />
              <NumField label="Evaporação (L/h)" value={wizardState.equipment.evaporationLh} onChange={v => setEq("evaporationLh", v)} />
              <NumField label="Perda trub (L)" value={wizardState.equipment.trubLossL} onChange={v => setEq("trubLossL", v)} />
              <NumField label="Perda fermentador (L)" value={wizardState.equipment.fermenterLossL} onChange={v => setEq("fermenterLossL", v)} />
            </div>
            <p className="text-sm text-muted-foreground">
              Pré-fervura {fmt(stats.volumes.preBoil)} L · Pós-fervura {fmt(stats.volumes.postBoil)} L · Envase {fmt(stats.volumes.packaged)} L
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Beaker className="h-4 w-4" />Informações Básicas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1"><Label>Nome da receita</Label><Input value={wizardState.name} onChange={e => set({ name: e.target.value })} placeholder="Ex: IPA Tropical da Casa" /></div>
            <div className="space-y-1"><Label>Autor</Label><Input value={wizardState.author} onChange={e => set({ author: e.target.value })} /></div>
            <div className="space-y-1"><Label>Notas</Label><Textarea value={wizardState.notes} onChange={e => set({ notes: e.target.value })} rows={3} placeholder="Observações sobre a receita..." /></div>
          </CardContent>
        </Card>
      </div>

      {style && (
        <Card className="shadow-sm border-amber-200/50">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="h-4 w-4 text-amber-500" />Pré-visualização de Conformidade com o Estilo</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <StyleBadge label="OG" value={fmt(stats.og, 3)} target={`${fmt(style.og[0], 3)}–${fmt(style.og[1], 3)}`} status={check?.og} />
              <StyleBadge label="FG" value={fmt(stats.fg, 3)} target={`${fmt(style.fg[0], 3)}–${fmt(style.fg[1], 3)}`} status={check?.fg} />
              <StyleBadge label="IBU" value={fmt(stats.ibu, 0)} target={`${fmt(style.ibu[0], 0)}–${fmt(style.ibu[1], 0)}`} status={check?.ibu} />
              <StyleBadge label="SRM" value={fmt(stats.srm, 1)} target={`${fmt(style.srm[0], 0)}–${fmt(style.srm[1], 0)}`} status={check?.srm} />
              <StyleBadge label="ABV" value={`${fmt(stats.abv)}%`} target={`${fmt(style.abv[0])}–${fmt(style.abv[1])}%`} status={check?.abv} />
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Step2Fermentables({
  wizardState,
  stats,
  check,
  catFerm,
  updateFermentable,
  removeFermentable,
  set,
}: {
  wizardState: WizardState;
  stats: ReturnType<typeof recipeStats>;
  check: StyleCompliance | undefined;
  catFerm: CatalogFermentable[];
  updateFermentable: (idx: number, patch: Partial<RecipeFermentable>) => void;
  removeFermentable: (idx: number) => void;
  set: (patch: Partial<WizardState>) => void;
}) {
  const [searchFermentable, setSearchFermentable] = useState("");
  const [showFermentablePicker, setShowFermentablePicker] = useState(false);

  const filteredFermentables = useMemo(() =>
    catFerm.filter(f =>
      f.name.toLowerCase().includes(searchFermentable.toLowerCase()) ||
      (f.manufacturer && f.manufacturer.toLowerCase().includes(searchFermentable.toLowerCase()))
    ).slice(0, 50),
    [catFerm, searchFermentable]
  );

  const addFermentable = useCallback((ferm: CatalogFermentable) => {
    set(prev => ({
      ...prev,
      fermentables: [...prev.fermentables, {
        id: uid(),
        name: ferm.name,
        kg: 1,
        potential: ferm.potential,
        color: ferm.color,
        type: ferm.type,
        price: ferm.price,
      }]
    }));
    setSearchFermentable("");
    setShowFermentablePicker(false);
  }, [set]);

  const totalGrainKg = wizardState.fermentables.reduce((s, f) => s + f.kg, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2"><Beaker className="h-5 w-5" />Fermentáveis</CardTitle>
        <Popover open={showFermentablePicker} onOpenChange={setShowFermentablePicker}>
          <PopoverTrigger asChild>
            <Button variant="outline"><Plus className="h-4 w-4 mr-2" />Adicionar fermentável</Button>
          </PopoverTrigger>
          <PopoverContent className="w-96 p-0">
            <Command>
              <CommandInput placeholder="Buscar fermentável..." value={searchFermentable} onValueChange={setSearchFermentable} />
              <CommandList>
                <CommandEmpty>Nenhum fermentável encontrado</CommandEmpty>
                <CommandGroup heading="Fermentáveis">
                  {filteredFermentables.map(f => (
                    <CommandItem key={f.name} onSelect={() => addFermentable(f)} className="flex flex-col items-start gap-1 px-3 py-3">
                      <span className="font-medium">{f.name}</span>
                      <span className="text-xs text-muted-foreground flex items-center gap-2">
                        <span>{f.manufacturer || "Genérico"}</span>
                        <span>·</span>
                        <span>{f.color}°L</span>
                        <span>·</span>
                        <span>Potencial: {f.potential}</span>
                        <span>·</span>
                        <span>{money(f.price)}/kg</span>
                        <span>·</span>
                        <span>{f.type}</span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>

      {wizardState.fermentables.length === 0 && (
        <Card className="shadow-sm border-dashed">
          <CardContent className="py-8 text-center text-muted-foreground">
            <Beaker className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p>Nenhum fermentável adicionado. Clique em "Adicionar fermentável" para começar.</p>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {wizardState.fermentables.map((f, i) => (
          <Card key={f.id} className="shadow-sm">
            <CardContent className="p-4">
              <div className="grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] gap-3 items-end">
                <div className="sm:col-span-1">
                  <Label className="text-xs text-muted-foreground">Nome</Label>
                  <Input value={f.name} onChange={e => updateFermentable(i, { name: e.target.value })} />
                  {totalGrainKg > 0 && <span className="text-xs text-muted-foreground">{fmt(f.kg / totalGrainKg * 100, 0)}% do grão</span>}
                </div>
                <NumField label="kg" value={f.kg} step="0.01" onChange={v => updateFermentable(i, { kg: v })} />
                <NumField label="Cor (°L)" value={f.color} onChange={v => updateFermentable(i, { color: v })} />
                <NumField label="Potencial (SG)" value={f.potential} step="0.001" onChange={v => updateFermentable(i, { potential: v })} />
                <NumField label="R$/kg" value={f.price} onChange={v => updateFermentable(i, { price: v })} />
                <Button variant="ghost" size="icon" onClick={() => removeFermentable(i)} aria-label="Remover"><Trash2 className="h-4 w-4" /></Button>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <Label className="text-xs text-muted-foreground">Tipo</Label>
                <Select value={f.type} onValueChange={v => updateFermentable(i, { type: v })} style={{ width: "140px" }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FERMENTABLE_TYPES.map(t => <SelectItem key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="shadow-sm border-primary/30">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base"><Calculator className="h-4 w-4" />Pré-visualização ao Vivo</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatPreview label="OG" value={fmt(stats.og, 3)} status={check?.og} />
            <StatPreview label="SRM" value={fmt(stats.srm, 1)} status={check?.srm} color={srmToHex(stats.srm)} />
            <StatPreview label="IBU" value={fmt(stats.ibu, 0)} status={check?.ibu} />
            <StatPreview label="Custo Total" value={money(stats.cost.total)} />
          </div>
          <div className="mt-3 text-sm text-muted-foreground">
            Grão total: {fmt(totalGrainKg, 2)} kg · {fmt(stats.grainKg, 2)} kg calculados
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Step3Hops({
  wizardState,
  stats,
  check,
  catHops,
  updateHop,
  removeHop,
  set,
}: {
  wizardState: WizardState;
  stats: ReturnType<typeof recipeStats>;
  check: StyleCompliance | undefined;
  catHops: CatalogHop[];
  updateHop: (idx: number, patch: Partial<RecipeHop>) => void;
  removeHop: (idx: number) => void;
  set: (patch: Partial<WizardState>) => void;
}) {
  const [searchHop, setSearchHop] = useState("");
  const [showHopPicker, setShowHopPicker] = useState(false);

  const filteredHops = useMemo(() =>
    catHops.filter(h =>
      h.name.toLowerCase().includes(searchHop.toLowerCase()) ||
      (h.origin && h.origin.toLowerCase().includes(searchHop.toLowerCase()))
    ).slice(0, 50),
    [catHops, searchHop]
  );

  const addHop = useCallback((hop: CatalogHop) => {
    set(prev => ({
      ...prev,
      hops: [...prev.hops, {
        id: uid(),
        name: hop.name,
        grams: 20,
        alpha: hop.alpha,
        minutes: 60,
        use: "fervura",
        price: hop.price,
      }]
    }));
    setSearchHop("");
    setShowHopPicker(false);
  }, [set]);

  const totalHopGrams = wizardState.hops.reduce((s, h) => s + h.grams, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2"><Beaker className="h-5 w-5" />Lúpulos</CardTitle>
        <Popover open={showHopPicker} onOpenChange={setShowHopPicker}>
          <PopoverTrigger asChild>
            <Button variant="outline"><Plus className="h-4 w-4 mr-2" />Adicionar lúpulo</Button>
          </PopoverTrigger>
          <PopoverContent className="w-96 p-0">
            <Command>
              <CommandInput placeholder="Buscar lúpulo..." value={searchHop} onValueChange={setSearchHop} />
              <CommandList>
                <CommandEmpty>Nenhum lúpulo encontrado</CommandEmpty>
                <CommandGroup heading="Lúpulos">
                  {filteredHops.map(h => (
                    <CommandItem key={h.name} onSelect={() => addHop(h)} className="flex flex-col items-start gap-1 px-3 py-3">
                      <span className="font-medium">{h.name}</span>
                      <span className="text-xs text-muted-foreground flex items-center gap-2">
                        <span>{h.alpha}% AA</span>
                        <span>·</span>
                        <span>{h.origin || "Desconhecido"}</span>
                        <span>·</span>
                        <span>{money(h.price)}/kg</span>
                        <span>·</span>
                        <span>{h.usage}</span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>

      {wizardState.hops.length === 0 && (
        <Card className="shadow-sm border-dashed">
          <CardContent className="py-8 text-center text-muted-foreground">
            <Beaker className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p>Nenhum lúpulo adicionado. Clique em "Adicionar lúpulo" para começar.</p>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {wizardState.hops.map((h, i) => {
          const cat = catHops.find(c => c.name === h.name);
          return (
            <Card key={h.id} className="shadow-sm">
              <CardContent className="p-4">
                <div className="grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr_1.2fr_1fr_1fr_auto] gap-3 items-end">
                  <div className="sm:col-span-1">
                    <Label className="text-xs text-muted-foreground">Nome</Label>
                    <Input value={h.name} onChange={e => updateHop(i, { name: e.target.value })} />
                  </div>
                  <NumField label="g" value={h.grams} step="1" onChange={v => updateHop(i, { grams: v })} />
                  <NumField label="Alfa (%)" value={h.alpha} onChange={v => updateHop(i, { alpha: v })} />
                  <div>
                    <Label className="text-xs text-muted-foreground">Uso</Label>
                    <Select value={h.use} onValueChange={v => updateHop(i, { use: v as HopUse })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {HOP_USES.map(u => <SelectItem key={u.id} value={u.id}>{u.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {h.use === "dryhop"
                    ? <NumField label="Dia" value={h.dryHopDay ?? 3} step="1" onChange={v => updateHop(i, { dryHopDay: v })} />
                    : <NumField label="Minutos" value={h.minutes} step="1" onChange={v => updateHop(i, { minutes: v })} />}
                  <NumField label="R$/kg" value={h.price} onChange={v => updateHop(i, { price: v })} />
                  <Button variant="ghost" size="icon" onClick={() => removeHop(i)} aria-label="Remover"><Trash2 className="h-4 w-4" /></Button>
                </div>
                {cat && (
                  <div className="mt-3 text-xs text-muted-foreground flex flex-wrap gap-4">
                    <span><b>Substitutos:</b> {(cat.substitutes ?? []).join(", ") || "desconhecidos"}</span>
                    <span><b>Perfil:</b> {cat.profile}</span>
                    {cat.beta !== undefined && <span><b>β:</b> {cat.beta}%</span>}
                    {cat.source && <span><b>Fonte:</b> {cat.source === "official" ? "oficial" : cat.source === "estimate" ? "estimativa" : cat.source}</span>}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className="shadow-sm border-primary/30">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base"><Calculator className="h-4 w-4" />Pré-visualização ao Vivo</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatPreview label="IBU" value={fmt(stats.ibu, 0)} status={check?.ibu} />
            <StatPreview label="BU:GU" value={fmt(stats.buGu, 2)} />
            <StatPreview label="RBR" value={fmt(stats.rbr, 2)} />
            <StatPreview label="Lúpulo Total" value={`${fmt(totalHopGrams, 0)} g`} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Step4Yeast({
  wizardState,
  catYeasts,
  updateYeast,
  removeYeast,
  set,
}: {
  wizardState: WizardState;
  catYeasts: CatalogYeast[];
  updateYeast: (idx: number, patch: Partial<RecipeYeast>) => void;
  removeYeast: (idx: number) => void;
  set: (patch: Partial<WizardState>) => void;
}) {
  const [searchYeast, setSearchYeast] = useState("");
  const [showYeastPicker, setShowYeastPicker] = useState(false);

  const filteredYeasts = useMemo(() =>
    catYeasts.filter(y =>
      y.name.toLowerCase().includes(searchYeast.toLowerCase()) ||
      y.lab.toLowerCase().includes(searchYeast.toLowerCase())
    ).slice(0, 50),
    [catYeasts, searchYeast]
  );

  const addYeast = useCallback((yeast: CatalogYeast) => {
    set(prev => ({
      ...prev,
      yeasts: [...prev.yeasts, {
        id: uid(),
        name: yeast.name,
        attenuation: yeast.attenuation,
        packs: 1,
        price: yeast.price,
      }]
    }));
    setSearchYeast("");
    setShowYeastPicker(false);
  }, [set]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2"><Beaker className="h-5 w-5" />Levedura</CardTitle>
        <Popover open={showYeastPicker} onOpenChange={setShowYeastPicker}>
          <PopoverTrigger asChild>
            <Button variant="outline"><Plus className="h-4 w-4 mr-2" />Adicionar levedura</Button>
          </PopoverTrigger>
          <PopoverContent className="w-96 p-0">
            <Command>
              <CommandInput placeholder="Buscar levedura..." value={searchYeast} onValueChange={setSearchYeast} />
              <CommandList>
                <CommandEmpty>Nenhuma levedura encontrada</CommandEmpty>
                <CommandGroup heading="Leveduras">
                  {filteredYeasts.map(y => (
                    <CommandItem key={y.name} onSelect={() => addYeast(y)} className="flex flex-col items-start gap-1 px-3 py-3">
                      <span className="font-medium">{y.name}</span>
                      <span className="text-xs text-muted-foreground flex items-center gap-2">
                        <span>{y.lab}</span>
                        <span>·</span>
                        <span>{y.code || ""}</span>
                        <span>·</span>
                        <span>Atenuação: {y.attenuation}%</span>
                        <span>·</span>
                        <span>{y.tempMin}–{y.tempMax}°C</span>
                        <span>·</span>
                        <span>{money(y.price)}/pct</span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>

      {wizardState.yeasts.length === 0 && (
        <Card className="shadow-sm border-dashed">
          <CardContent className="py-8 text-center text-muted-foreground">
            <Beaker className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p>Nenhuma levedura selecionada. A atenuação padrão será 75%.</p>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {wizardState.yeasts.map((y, i) => (
          <Card key={y.id} className="shadow-sm">
            <CardContent className="p-4">
              <div className="grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] gap-3 items-end">
                <div>
                  <Label className="text-xs text-muted-foreground">Nome</Label>
                  <Input value={y.name} onChange={e => updateYeast(i, { name: e.target.value })} />
                </div>
                <NumField label="Aten. %" value={y.attenuation} step="1" onChange={v => updateYeast(i, { attenuation: v })} />
                <NumField label="Pacotes" value={y.packs} step="1" onChange={v => updateYeast(i, { packs: v })} />
                <NumField label="R$/pct" value={y.price} onChange={v => updateYeast(i, { price: v })} />
                <Button variant="ghost" size="icon" onClick={() => removeYeast(i)} aria-label="Remover"><Trash2 className="h-4 w-4" /></Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base"><Beaker className="h-4 w-4" />Fermentação</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <NumField label="Temperatura (°C)" value={wizardState.fermentationTempC} onChange={v => set({ fermentationTempC: v })} />
            <NumField label="Duração (dias)" value={wizardState.fermentationDays} step="1" onChange={v => set({ fermentationDays: v })} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Perfil de fermentação</Label>
            <Select value={wizardState.fermProfileId ?? ""} onValueChange={v => set({ fermProfileId: v || undefined })}>
              <SelectTrigger><SelectValue placeholder="Escolher perfil (opcional)" /></SelectTrigger>
              <SelectContent>
                {readProfiles("fermentacao").map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Step5Mash({
  wizardState,
  updateMashStep,
  removeMashStep,
  addMashStep,
  applyMashProfile,
  applyFermProfile,
  set,
}: {
  wizardState: WizardState;
  updateMashStep: (idx: number, patch: Partial<MashStep>) => void;
  removeMashStep: (idx: number) => void;
  addMashStep: () => void;
  applyMashProfile: (pid: string) => void;
  applyFermProfile: (pid: string) => void;
  set: (patch: Partial<WizardState>) => void;
}) {
  const mashProfiles = readProfiles("mostura");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2"><Beaker className="h-5 w-5" />Mostura</CardTitle>
      </div>

      <Card className="shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base"><Beaker className="h-4 w-4" />Perfil de Mostura</CardTitle>
        </CardHeader>
        <CardContent>
          {mashProfiles.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhum perfil salvo. Configure em Perfis.</p>
          ) : (
            <Select value={wizardState.mashProfileId ?? ""} onValueChange={applyMashProfile}>
              <SelectTrigger className="w-full sm:w-64"><SelectValue placeholder="Aplicar perfil salvo" /></SelectTrigger>
              <SelectContent>{mashProfiles.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base"><Beaker className="h-4 w-4" />Passos da Mostura</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {wizardState.mashSteps.map((s, i) => (
            <div key={i} className="grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr_auto] gap-3 items-end border-b border-border pb-3 last:border-0 last:pb-0">
              <div>
                <Label className="text-xs text-muted-foreground">Nome do passo</Label>
                <Input value={s.name} onChange={e => updateMashStep(i, { name: e.target.value })} />
              </div>
              <NumField label="Temperatura (°C)" value={s.tempC} onChange={v => updateMashStep(i, { tempC: v })} />
              <NumField label="Tempo (min)" value={s.minutes} step="1" onChange={v => updateMashStep(i, { minutes: v })} />
              <Button variant="ghost" size="icon" onClick={() => removeMashStep(i)} aria-label="Remover"><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={addMashStep}><Plus className="h-4 w-4 mr-1" />Adicionar passo</Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Beaker className="h-4 w-4" />Resumo da Mostura</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {wizardState.mashSteps.map((s, i) => (
              <div key={i} className="flex justify-between text-sm">
                <span>{s.name}</span>
                <span className="font-medium text-foreground">{s.tempC}°C × {s.minutes} min</span>
              </div>
            ))}
            <div className="border-t pt-2 flex justify-between font-medium">
              <span>Total</span>
              <span>{wizardState.mashSteps.reduce((a, s) => a + s.minutes, 0)} min</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Step6Review({
  wizardState,
  stats,
  check,
  style,
  generateFromInventory,
  optimizeCosts,
  optimizerLoading,
}: {
  wizardState: WizardState;
  stats: ReturnType<typeof recipeStats>;
  check: StyleCompliance | undefined;
  style: BjcpStyle | undefined;
  generateFromInventory: () => void;
  optimizeCosts: () => void;
  optimizerLoading: boolean;
}) {
  const shopping = shoppingList(
    {
      id: "wizard",
      name: wizardState.name,
      styleCode: wizardState.styleCode,
      author: wizardState.author,
      notes: wizardState.notes,
      equipment: wizardState.equipment,
      mashSteps: wizardState.mashSteps,
      fermentationTempC: wizardState.fermentationTempC,
      fermentationDays: wizardState.fermentationDays,
      fermentables: wizardState.fermentables,
      hops: wizardState.hops,
      yeasts: wizardState.yeasts,
      miscs: wizardState.miscs,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: "1.0",
      versionHistory: [],
    },
    []
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-7">
        <StatCard label="OG" value={fmt(stats.og, 3)} status={check?.og} target={style ? `${fmt(style.og[0], 3)}–${fmt(style.og[1], 3)}` : undefined} />
        <StatCard label="FG" value={fmt(stats.fg, 3)} status={check?.fg} target={style ? `${fmt(style.fg[0], 3)}–${fmt(style.fg[1], 3)}` : undefined} />
        <StatCard label="ABV" value={`${fmt(stats.abv)}%`} status={check?.abv} target={style ? `${fmt(style.abv[0])}–${fmt(style.abv[1])}%` : undefined} />
        <StatCard label="IBU" value={fmt(stats.ibu, 0)} status={check?.ibu} target={style ? `${fmt(style.ibu[0], 0)}–${fmt(style.ibu[1], 0)}` : undefined} />
        <StatCard label="SRM" value={fmt(stats.srm, 1)} status={check?.srm} target={style ? `${fmt(style.srm[0], 0)}–${fmt(style.srm[1], 0)}` : undefined} color={srmToHex(stats.srm)} />
        <StatCard label="Custo" value={money(stats.cost.total)} />
        <StatCard label="R$/L" value={money(stats.costPerLiter)} />
      </div>

      {style && check && (
        <Card className="shadow-sm border-amber-200/50">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="h-4 w-4 text-amber-500" />Conformidade com o Estilo ({style.code} · {style.name})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <ComplianceBadge label="OG" status={check.og} value={fmt(stats.og, 3)} range={`${fmt(style.og[0], 3)}–${fmt(style.og[1], 3)}`} />
              <ComplianceBadge label="FG" status={check.fg} value={fmt(stats.fg, 3)} range={`${fmt(style.fg[0], 3)}–${fmt(style.fg[1], 3)}`} />
              <ComplianceBadge label="IBU" status={check.ibu} value={fmt(stats.ibu, 0)} range={`${fmt(style.ibu[0], 0)}–${fmt(style.ibu[1], 0)}`} />
              <ComplianceBadge label="SRM" status={check.srm} value={fmt(stats.srm, 1)} range={`${fmt(style.srm[0], 0)}–${fmt(style.srm[1], 0)}`} />
              <ComplianceBadge label="ABV" status={check.abv} value={`${fmt(stats.abv)}%`} range={`${fmt(style.abv[0])}–${fmt(style.abv[1])}%`} />
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader><CardTitle>Ingredientes</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="font-medium mb-1">Fermentáveis ({fmt(wizardState.fermentables.reduce((s, f) => s + f.kg, 0), 2)} kg)</p>
              <ul className="space-y-1 ml-4">
                {wizardState.fermentables.map(f => (
                  <li key={f.id} className="flex justify-between">
                    <span>{f.name}</span>
                    <span className="text-muted-foreground">{fmt(f.kg, 2)} kg · {f.color}°L · {money(f.price)}/kg</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-medium mb-1">Lúpulos ({fmt(wizardState.hops.reduce((s, h) => s + h.grams, 0), 0)} g)</p>
              <ul className="space-y-1 ml-4">
                {wizardState.hops.map(h => (
                  <li key={h.id} className="flex justify-between">
                    <span>{h.name} ({HOP_USES.find(u => u.id === h.use)?.label || h.use})</span>
                    <span className="text-muted-foreground">{h.grams}g · {h.alpha}% AA · {h.use === "dryhop" ? `dia ${h.dryHopDay ?? 3}` : `${h.minutes}min`}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-medium mb-1">Leveduras</p>
              <ul className="space-y-1 ml-4">
                {wizardState.yeasts.map(y => (
                  <li key={y.id} className="flex justify-between">
                    <span>{y.name}</span>
                    <span className="text-muted-foreground">{y.packs} pct · {y.attenuation}% aten. · {money(y.price)}/pct</span>
                  </li>
                ))}
              </ul>
            </div>
            {wizardState.miscs.length > 0 && (
              <div>
                <p className="font-medium mb-1">Outros</p>
                <ul className="space-y-1 ml-4">
                  {wizardState.miscs.map(m => (
                    <li key={m.id} className="flex justify-between">
                      <span>{m.name}</span>
                      <span className="text-muted-foreground">{m.amount} {m.unit} · {m.use} · {money(m.price)}/{m.unit}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader><CardTitle>Detalhes e Custos</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2">
              <div><span className="text-muted-foreground">Volume do lote</span> <p className="font-medium">{fmt(stats.volumes.batchL)} L</p></div>
              <div><span className="text-muted-foreground">Pré-fervura</span> <p className="font-medium">{fmt(stats.volumes.preBoil)} L</p></div>
              <div><span className="text-muted-foreground">Pós-fervura</span> <p className="font-medium">{fmt(stats.volumes.postBoil)} L</p></div>
              <div><span className="text-muted-foreground">Envase</span> <p className="font-medium">{fmt(stats.volumes.packaged)} L</p></div>
              <div><span className="text-muted-foreground">BU:GU</span> <p className="font-medium">{fmt(stats.buGu, 2)}</p></div>
              <div><span className="text-muted-foreground">RBR</span> <p className="font-medium">{fmt(stats.rbr, 2)}</p></div>
              <div><span className="text-muted-foreground">Calorias/100ml</span> <p className="font-medium">{fmt(stats.calories, 0)}</p></div>
              <div><span className="text-muted-foreground">Eficiência</span> <p className="font-medium">{wizardState.equipment.efficiency}%</p></div>
            </div>
            <Separator />
            <div className="space-y-1">
              <p className="font-medium">Custo Detalhado</p>
              <div className="grid grid-cols-2 gap-1 text-xs">
                <div className="flex justify-between"><span>Fermentáveis</span> <span>{money(stats.cost.fermentables)}</span></div>
                <div className="flex justify-between"><span>Lúpulos</span> <span>{money(stats.cost.hops)}</span></div>
                <div className="flex justify-between"><span>Leveduras</span> <span>{money(stats.cost.yeasts)}</span></div>
                <div className="flex justify-between"><span>Outros</span> <span>{money(stats.cost.miscs)}</span></div>
                <div className="flex justify-between font-medium border-t pt-1"><span>Total</span> <span>{money(stats.cost.total)}</span></div>
                <div className="flex justify-between text-muted-foreground"><span>Por litro</span> <span>{money(stats.costPerLiter)}</span></div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Button variant="outline" onClick={generateFromInventory} disabled={optimizerLoading}><ShoppingCart className="h-4 w-4 mr-2" />Gerar do Inventário</Button>
        <Button variant="outline" onClick={optimizeCosts} disabled={optimizerLoading}><Calculator className="h-4 w-4 mr-2" />Otimizar Custos</Button>
<Button variant="secondary" onClick={() => {}}><RotateCcw className="h-4 w-4 mr-2" />Redefinir Assistente</Button>
      </div>
    </div>
  );
}

function NumField({ label, value, onChange, step = "0.1", disabled = false }: { label: string; value: number; onChange: (v: number) => void; step?: string; disabled?: boolean }) {
  const numIn = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) ? n : 0; };
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input type="number" step={step} value={value} disabled={disabled} onChange={e => onChange(numIn(e.target.value))} />
    </div>
  );
}

function StatPreview({ label, value, status, color }: { label: string; value: string; status?: StyleStatus; color?: string }) {
  return (
    <div className="rounded-md bg-muted/50 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-bold text-foreground flex items-center gap-2">
        {color && <div className="h-6 w-6 rounded-full border" style={{ background: color }} />}
        {value}
      </div>
      {status && <Badge className={`mt-1 text-[10px] ${getStatusColor(status)}`}>{getStatusLabel(status)}</Badge>}
    </div>
  );
}

function StatCard({ label, value, status, target, color }: { label: string; value: string; status?: StyleStatus; target?: string; color?: string }) {
  return (
    <Card className="shadow-sm">
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-2xl font-bold text-foreground flex items-center gap-2">
          {color && <div className="h-8 w-8 rounded-full border" style={{ background: color }} />}
          {value}
        </div>
        {target && <div className="text-xs text-muted-foreground mt-1">Meta: {target}</div>}
        {status && <Badge className={`mt-1 text-[10px] ${getStatusColor(status)}`}>{getStatusLabel(status)}</Badge>}
      </CardContent>
    </Card>
  );
}

function ComplianceBadge({ label, status, value, range }: { label: string; status: StyleStatus; value: string; range: string }) {
  return (
    <div className={`rounded-md p-3 text-center ${getStatusColor(status)}`}>
      <div className="text-xs font-medium uppercase">{label}</div>
      <div className="text-lg font-bold">{value}</div>
      <div className="text-xs opacity-80">{range}</div>
      <div className="text-xs font-medium mt-1">{getStatusLabel(status)}</div>
    </div>
  );
}

function StyleBadge({ label, value, target, status }: { label: string; value: string; target: string; status?: StyleStatus }) {
  return (
    <div className={`rounded-md p-3 text-center ${status ? getStatusColor(status) : "bg-muted/50"}`}>
      <div className="text-xs font-medium uppercase">{label}</div>
      <div className="text-lg font-bold">{value}</div>
      <div className="text-xs text-muted-foreground">Meta: {target}</div>
      {status && <div className="text-xs font-medium mt-1">{getStatusLabel(status)}</div>}
    </div>
  );
}

function ImportDialog({ open, onClose, onImport, importJson, setImportJson }: { open: boolean; onClose: () => void; onImport: () => void; importJson: string; setImportJson: (v: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle>Importar Receita (JSON)</DialogTitle>
          <DialogDescription>Cole o JSON de uma receita exportada anteriormente.</DialogDescription>
        </DialogHeader>
        <Textarea value={importJson} onChange={e => setImportJson(e.target.value)} className="font-mono text-sm min-h-[300px] mb-4" placeholder='{"name": "Minha Receita", "styleCode": "18B", ...}' />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={onImport}><Download className="h-4 w-4 mr-2" />Importar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ExportDialog({ open, onClose, exportJson }: { open: boolean; onClose: () => void; exportJson: string }) {
  const { toast } = useToast();
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle>Exportar Receita (JSON)</DialogTitle>
          <DialogDescription>Copie o JSON abaixo para salvar ou compartilhar a receita.</DialogDescription>
        </DialogHeader>
        <Textarea value={exportJson} readOnly className="font-mono text-sm min-h-[300px] mb-4" />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button onClick={() => { navigator.clipboard.writeText(exportJson); toast({ description: "Copiado para a área de transferência" }); }}><Copy className="h-4 w-4 mr-2" />Copiar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function OptimizerDialog({ open, onClose, result, onApply }: { open: boolean; onClose: () => void; result: ReturnType<typeof optimizeRecipe> | null; onApply: (opt: ReturnType<typeof optimizeRecipe>) => void }) {
  if (!result) return null;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5" />Sugestão do Otimizador</DialogTitle>
          <DialogDescription>Receita sugerida baseada no estilo, metas e ingredientes disponíveis.</DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[60vh] space-y-4">
          <div className="space-y-2">
            <p className="font-medium">Estilo: {result.style.name} ({result.style.code})</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
              <div className="p-2 rounded bg-muted/50"><div className="text-muted-foreground">OG</div><div className="font-bold">{fmt(result.estimates.og, 4)}</div></div>
              <div className="p-2 rounded bg-muted/50"><div className="text-muted-foreground">FG</div><div className="font-bold">{fmt(result.estimates.fg, 4)}</div></div>
              <div className="p-2 rounded bg-muted/50"><div className="text-muted-foreground">ABV</div><div className="font-bold">{fmt(result.estimates.abv)}%</div></div>
              <div className="p-2 rounded bg-muted/50"><div className="text-muted-foreground">IBU</div><div className="font-bold">{fmt(result.estimates.ibu, 1)}</div></div>
              <div className="p-2 rounded bg-muted/50"><div className="text-muted-foreground">Cor</div><div className="font-bold">{fmt(result.estimates.srm, 1)} SRM / {fmt(result.estimates.ebc, 1)} EBC</div></div>
              <div className="p-2 rounded bg-muted/50"><div className="text-muted-foreground">Grãos</div><div className="font-bold">{fmt(result.estimates.grainKg, 2)} kg</div></div>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="font-medium">Fermentáveis sugeridos</h4>
            <ul className="space-y-1 text-sm">
              {result.fermentables.map((f, i) => (
                <li key={i} className="flex justify-between border-b pb-1">
                  <span>{f.name}</span>
                  <span className="text-muted-foreground">{fmt(f.kg, 2)} kg · {f.color}°L · {f.type}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <h4 className="font-medium">Lúpulos sugeridos</h4>
            <ul className="space-y-1 text-sm">
              {result.hops.map((h, i) => (
                <li key={i} className="flex justify-between border-b pb-1">
                  <span>{h.name} ({h.minutes} min, {h.use})</span>
                  <span className="text-muted-foreground">{fmt(h.grams, 1)}g · {h.alpha}% AA</span>
                </li>
              ))}
            </ul>
          </div>

          {result.yeast && (
            <div className="space-y-2">
              <h4 className="font-medium">Levedura sugerida</h4>
              <p className="text-sm">{result.yeast.name} · {result.yeast.attenuation}% atenuação · {result.yeast.type}</p>
            </div>
          )}

          {result.notes.length > 0 && (
            <div className="space-y-1 text-sm text-muted-foreground border-l-2 border-amber-500 pl-3">
              {result.notes.map((n, i) => <p key={i} className="text-xs">• {n}</p>)}
            </div>
          )}
        </ScrollArea>
        <div className="flex justify-end gap-2 mt-4">
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => onApply(result)} className="bg-gradient-primary text-primary-foreground shadow-brew"><Check className="h-4 w-4 mr-2" />Aplicar Sugestão</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default RecipeBuilderWizard;
