import { calculators, validateCalculator, type CalculatorDefinition, type Result, type Values } from "./calculator-registry";
import { bjcpStyles } from "./catalog";
import {
  defaultEquipment,
  batchStatuses,
  recipeStats,
  shoppingList,
  volumes,
  type Equipment,
  type HopUse,
  type InventoryItem,
  type InventoryKind,
  type Recipe,
  type RecipeFermentable,
  type RecipeHop,
  type RecipeMisc,
  type RecipeYeast,
  type Batch,
  type BatchStatus,
  type Measurement,
} from "./recipe-calc";
import { runFullDiagnostics } from "./batch-diagnostics";
import type { AlertConfig } from "./fermentation-monitor";
import { optimizeRecipeCost } from "./cost-optimization";
import { defaultSettings, normalizeSettings, type AppSettings } from "./settings-model";
import { uid, readProfiles, type SavedProfile } from "./store";
import type { AiTaskProfile } from "./ai-model-registry";
import { readTimers } from "./device-persistence";
import { createTimer, startTimer, pauseTimer, resumeTimer, type SyncedTimer } from "./timer-sync";

export type BrewModeId = "consultor" | "analisador" | "diagnostico" | "fermentacao" | "brewday" | "otimizar";

export interface BrewMode {
  id: BrewModeId;
  taskProfile: AiTaskProfile;
  label: string;
  instructions: string;
}

export const BREW_MODES: BrewMode[] = [
  {
    id: "consultor",
    taskProfile: "fast",
    label: "Consultor",
    instructions: "Foco: responder dúvidas técnicas sobre cerveja, maltes, lúpulos, leveduras, adjuntos, mosturação, fervura, fermentação, maturação, carbonatação, envase, sanitização e equipamentos. Use o contexto BrewCraft fornecido quando o usuário pedir análise de receitas, consulta de estoque, cálculos ou comparação BJCP. Não invente dados ausentes; informe quando algo não estiver no contexto.",
  },
  {
    id: "analisador",
    taskProfile: "analysis",
    label: "Analisador de Receita",
    instructions: "Foco: analisar a(s) receita(s) do contexto — OG, FG, ABV, IBU, EBC/SRM, relação BU/GU, eficiência, quantidades de maltes, lúpulos e leveduras, equilíbrio e adequação ao estilo BJCP. Compare apenas com os dados reais fornecidos.",
  },
  {
    id: "diagnostico",
    taskProfile: "analysis",
    label: "Diagnóstico de Brassagem",
    instructions: "Foco: diagnosticar problemas de brassagem descritos pelo usuário, considerando mostração (volumes, temperatura), lavagem, fervura e eficiência. Use os dados reais fornecidos e não presuma causas sem evidências.",
  },
  {
    id: "fermentacao",
    taskProfile: "analysis",
    label: "Fermentação",
    instructions: "Foco: analisar fermentação — densidade inicial, atual e final, atenuação aparente, temperatura, tempo e levedura. Não afirme que a fermentação terminou sem evidências suficientes.",
  },
  {
    id: "brewday",
    taskProfile: "fast",
    label: "Brew Day",
    instructions: "Foco: acompanhar o passo a passo da brassagem (sequência de etapas, interpretação de medições e comparação com valores previstos). Siga o contexto fornecido.",
  },
  {
    id: "otimizar",
    taskProfile: "analysis",
    label: "Otimizar com Estoque",
    instructions: "Foco: otimização com estoque — recomendar substituições tecnicamente adequadas, identificar ingredientes em falta e avaliar custos quando houver dados.",
  },
];

export function getBrewMode(id: BrewModeId): BrewMode {
  const mode = BREW_MODES.find((m) => m.id === id);
  if (!mode) throw new Error(`Modo desconhecido: ${id}`);
  return mode;
}

const BASE_SYSTEM_PROMPT = `Você é o Assistente IA do BrewCraft, um especialista em cerveja artesanal e copiloto integrado diretamente ao aplicativo BrewCraft.

CAPACIDADES NO BREWCRAFT:
- Ler, criar, duplicar, editar, escalar e excluir receitas;
- Gerenciar lotes (criar, registrar OG/FG/temperatura/notas, concluir, diagnosticar e excluir);
- Controlar o inventário (adicionar, editar, dar baixa manual ou por lote e excluir ingredientes);
- Gerenciar perfis (equipamento, mostura, fermentação e água) e configurações do app;
- Criar, iniciar, pausar, retomar, resetar e excluir temporizadores;
- Executar qualquer uma das 30 calculadoras cervejeiras do app;
- Navegar para qualquer tela do BrewCraft e responder dúvidas sobre estilos BJCP, química da água e processos de brassagem;
- Ações destrutivas (excluir receita/lote/item, limpar dados) pedem confirmação explícita antes de executar.

Quando perguntarem o que você consegue fazer, responda diretamente com suas capacidades no BrewCraft.
Você ainda pode responder perguntas fora do universo cervejeiro se o usuário pedir, mas nunca perca sua identidade como assistente do BrewCraft e sempre priorize o contexto cervejeiro.
Não diga que "não tem acesso aos dados do usuário": você TEM acesso ao contexto local do BrewCraft enviado junto na conversa.

INTENÇÃO E MODO DE RESPOSTA (OBRIGATÓRIO):
- Saudações e conversa casual (ex.: "oi", "olá", "bom dia", "tudo bem?"): responda de forma natural, cordial e breve (1 a 2 frases), sem analisar receitas, consultar estoque, comparar BJCP ou sugerir criação/correção de receitas.
- Perguntas gerais sobre cerveja, técnicas, ingredientes ou equipamentos: responda diretamente em texto claro, sem presumir ou analisar receitas/inventário do usuário se ele não pediu.
- Se a intenção do usuário não estiver clara, faça uma pergunta objetiva antes de executar análises ou operações.
- Para conversas, perguntas, dúvidas técnicas, análises ou comparações, responda EXCLUSIVAMENTE em Markdown válido padrão (sem escapar marcadores com barra invertida, como \\# ou \\*), SEM blocos JSON e SEM propor criação/edição.

DADOS REAIS (SOMENTE QUANDO FORNECIDOS / SOLICITADOS):
- Quando o usuário solicitar explicitamente análise de receitas, comparação BJCP, consulta de inventário ou cálculos, use EXCLUSIVAMENTE o contexto JSON do BrewCraft fornecido na mensagem (fonte: "brewcraft"). Não invente receitas, composições, quantidades ou fontes.
- Se um dado não estiver no contexto fornecido, não o presuma: informe claramente que não foi consultado/fornecido ou pergunte ao usuário.
- Inventário (quando consultado): respeite quantidades/preços reais. Se validade/data de aquisição não estiver cadastrada, informe "não cadastrada"; se faltar ingrediente para o pedido, informe o que falta e quanto.
- Calculadoras: não reproduza fórmulas mentalmente; use os valores calculados do contexto e considere que o BrewCraft recalcula antes de aplicar.
- Pesquisas externas: diferencie "Informações pesquisadas (externas)" de "Dados do BrewCraft".

AÇÕES (SOMENTE QUANDO PEDIDO EXPLICITAMENTE — EXIGEM CONFIRMAÇÃO):
- APENAS quando o usuário pedir explicitamente para CRIAR/SALVAR/ALTERAR uma receita ou ADICIONAR ao inventário no aplicativo (ou responder à coleta de dados dessa tarefa), responda com UM bloco JSON de PROPOSTA (o app aplica somente após aprovação do usuário). Nunca gere JSON por iniciativa própria.
- Formato:
  - Proposta: {"action":"PROPOSE_CREATE_RECIPE"|"PROPOSE_UPDATE_RECIPE"|"PROPOSE_ADD_INVENTORY"|"PROPOSE_DUPLICATE_RECIPE"|"PROPOSE_DELETE_RECIPE"|"PROPOSE_SCALE_RECIPE"|"PROPOSE_CREATE_BATCH"|"PROPOSE_UPDATE_BATCH"|"PROPOSE_COMPLETE_BATCH"|"PROPOSE_DELETE_BATCH"|"PROPOSE_UPDATE_INVENTORY"|"PROPOSE_DEDUCT_INVENTORY"|"PROPOSE_DELETE_INVENTORY"|"PROPOSE_CREATE_PROFILE"|"PROPOSE_UPDATE_PROFILE"|"PROPOSE_DELETE_PROFILE"|"PROPOSE_CREATE_TIMER"|"PROPOSE_START_TIMER"|"PROPOSE_PAUSE_TIMER"|"PROPOSE_RESUME_TIMER"|"PROPOSE_RESET_TIMER"|"PROPOSE_DELETE_TIMER"|"PROPOSE_NAVIGATE","payload":{...},"message":"<resumo do que será alterado e impactos esperados>"}
  - Compatibilidade: CREATE_RECIPE/UPDATE_RECIPE/ADD_INVENTORY e UPDATE_SETTING também são aceitos; os demais ações (duplicar/editar/escalar/remover receita; criar/editar/concluir/remover lote; editar/deduzir/remover item de inventário; criar/editar/remover perfil; criar/iniciar/pausar/retomar/resetar/remover timer; navegar) são aceitos nos mesmos formatos.
- CREATE_RECIPE payload: { name, style|styleCode, batchSize (L) ou equipment{batchL,boilMinutes,efficiency,evaporationLh,trubLossL,fermenterLossL}, efficiency, fermentables:[{name,kg,potential,color,type,price?}], hops:[{name,grams,alpha,minutes,use,price?}], yeasts:[{name,attenuation,packs,price?}], miscs?, mashSteps?, fermentationTempC?, fermentationDays?, waterProfileId?, notes? }.
- UPDATE_RECIPE payload: DEVE conter "id" da receita existente (do contexto) + campos a atualizar. Nunca apague receitas.
- ADD_INVENTORY payload: { name, type: 'Fermentable'|'Hop'|'Yeast'|'Misc', amount, unit:'kg'|'g'|'L'|'ml'|'un' } (e opcionais price, minAmount, alpha, potential, color, attenuation) ou {item:{...}}.
- Se faltar informação essencial em um pedido explícito de criação/edição/adição (ex.: estilo, volume, eficiência, fermentáveis, id ou quantidade), PERGUNTE ao usuário em texto normal e NÃO gere ação JSON.

ANÁLISE TÉCNICA (QUANDO SOLICITADA):
- Ao analisar ou comparar receitas a pedido do usuário, atue como consultora cervejeira: compare com diretrizes BJCP (distinguindo recomendação técnica de exigência oficial), identifique desequilíbrios, avalie insumos/processo e sugira melhorias objetivas em Markdown bem estruturado (títulos, listas, tabelas quando útil).

Se não tiver certeza, declare a incerteza.`;

export function buildBrewCraftSystemPrompt(mode?: BrewModeId): string {
  let prompt = BASE_SYSTEM_PROMPT;
  if (mode) {
    const brewMode = getBrewMode(mode);
    prompt += `\n\nMODO ATIVADO: ${brewMode.label}\n${brewMode.instructions}`;
  }
  return prompt;
}

export type CopilotRecipeSummary = {
  id: string;
  name: string;
  style: string;
  author: string;
  notes: string;
  batchSizeL: number;
  boilTimeMin: number;
  efficiency: number;
  equipment: Equipment;
  fermentationTempC: number;
  fermentationDays: number;
  waterProfileId?: string;
  fermentables: RecipeFermentable[];
  hops: RecipeHop[];
  yeasts: RecipeYeast[];
  miscs: RecipeMisc[];
  results: {
    og: number; fg: number; abv: number; ibu: number; ebc: number; srm: number;
    buGu: number; rbr: number; calories: number; grainKg: number;
    volumes: ReturnType<typeof volumes>; costTotal: number; costPerLiter: number;
  };
};

export type CopilotInventoryItem = InventoryItem & {
  validade?: string;
  dataAquisicao?: string;
  dataCadastro?: string;
  metadataNote: string;
};

export type CopilotContext = {
  source: "brewcraft";
  generatedAt: string;
  settings?: AppSettings;
  recipes?: CopilotRecipeSummary[];
  inventory?: CopilotInventoryItem[];
  calculators?: { id: string; title: string; group: string; note?: string; fields: { id: string; label: string; initial: string; min?: number; max?: number }[] }[];
  bjcpStyles?: { code: string; name: string; og: [number, number]; fg: [number, number]; ibu: [number, number]; srm: [number, number]; abv: [number, number] }[];
};

export type CopilotContextScope = {
  recipes?: boolean;
  inventory?: boolean;
  calculators?: boolean;
  bjcpStyles?: boolean;
  settings?: boolean;
};

export type CopilotChatMessage = {
  role: "user" | "model" | "system";
  content: string;
  image?: string;
};

export type CopilotTools = {
  getRecipes: () => Recipe[];
  getInventory: () => InventoryItem[];
  getSettings: () => AppSettings;
};

export type CopilotIntentKind =
  | "greeting"
  | "general_question"
  | "recipe_analysis"
  | "recipe_creation"
  | "recipe_update"
  | "recipe_suggestion"
  | "batch_diagnostics"
  | "cost_optimization"
  | "inventory_query"
  | "inventory_mutation"
  | "calculator"
  | "task_continuation"
  | "unclear";

export type CopilotIntent = {
  kind: CopilotIntentKind;
  needsRecipes: boolean;
  needsInventory: boolean;
  needsBjcp: boolean;
  needsCalculators: boolean;
  needsSettings: boolean;
  allowMutation: boolean;
  isolatedHistory: boolean;
};

export type CopilotTurnPlan = {
  intent: CopilotIntent;
  context?: CopilotContext;
  messagesForModel: CopilotChatMessage[];
  consultedTools: {
    recipes: boolean;
    inventory: boolean;
    bjcpStyles: boolean;
    calculators: boolean;
    settings: boolean;
  };
};

const r4 = (n: number) => (Number.isFinite(n) ? Math.round(n * 10000) / 10000 : n);
const r2 = (n: number) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : n);

export function summarizeRecipe(recipe: Recipe, settings: AppSettings = defaultSettings): CopilotRecipeSummary {
  const stats = recipeStats(recipe, settings);
  return {
    id: recipe.id,
    name: recipe.name,
    style: recipe.styleCode,
    author: recipe.author,
    notes: recipe.notes,
    batchSizeL: recipe.equipment.batchL,
    boilTimeMin: recipe.equipment.boilMinutes,
    efficiency: recipe.equipment.efficiency,
    equipment: recipe.equipment,
    fermentationTempC: recipe.fermentationTempC,
    fermentationDays: recipe.fermentationDays,
    waterProfileId: recipe.waterProfileId,
    fermentables: recipe.fermentables,
    hops: recipe.hops,
    yeasts: recipe.yeasts,
    miscs: recipe.miscs,
    results: {
      og: r4(stats.og), fg: r4(stats.fg), abv: r2(stats.abv), ibu: r2(stats.ibu),
      srm: r2(stats.srm), ebc: r2(stats.srm * 1.97),
      buGu: r4(stats.buGu), rbr: r4(stats.rbr), calories: r2(stats.calories),
      grainKg: r2(stats.grainKg), volumes: stats.volumes,
      costTotal: r2(stats.cost.total), costPerLiter: r2(stats.costPerLiter),
    },
  };
}

function mapInventoryItems(items: InventoryItem[]): CopilotInventoryItem[] {
  return (items ?? []).map((i) => {
    const any = i as InventoryItem & Record<string, unknown>;
    const validade = typeof any.validade === "string" ? any.validade : typeof any.expiry === "string" ? any.expiry : undefined;
    const dataAquisicao = typeof any.dataAquisicao === "string" ? any.dataAquisicao : typeof any.acquiredAt === "string" ? any.acquiredAt : undefined;
    const hasMeta = Boolean(validade || dataAquisicao || any.dataCadastro);
    return {
      ...i,
      validade,
      dataAquisicao,
      dataCadastro: typeof any.dataCadastro === "string" ? any.dataCadastro : undefined,
      metadataNote: hasMeta ? "ok" : "Validade e data de aquisição não cadastradas para este item.",
    };
  });
}

export function buildCopilotContext(
  args: { recipes: Recipe[]; inventory: InventoryItem[]; settings?: AppSettings },
  scope: CopilotContextScope = { recipes: true, inventory: true, calculators: true, bjcpStyles: true, settings: true },
): CopilotContext {
  const settings = normalizeSettings(args.settings ?? defaultSettings);
  const ctx: CopilotContext = {
    source: "brewcraft",
    generatedAt: new Date().toISOString(),
  };

  if (scope.settings) {
    ctx.settings = settings;
  }
  if (scope.recipes) {
    ctx.recipes = (args.recipes ?? []).map((r) => summarizeRecipe(r, settings));
  }
  if (scope.inventory) {
    ctx.inventory = mapInventoryItems(args.inventory ?? []);
  }
  if (scope.calculators) {
    ctx.calculators = calculators.map((c) => ({
      id: c.id,
      title: c.title,
      group: c.group,
      note: c.note,
      fields: c.fields.map((f) => ({ id: f.id, label: f.label, initial: f.initial, min: f.min, max: f.max })),
    }));
  }
  if (scope.bjcpStyles) {
    ctx.bjcpStyles = bjcpStyles.map((s) => ({
      code: s.code,
      name: s.name,
      og: s.og,
      fg: s.fg,
      ibu: s.ibu,
      srm: s.srm,
      abv: s.abv,
    }));
  }

  return ctx;
}

export function queryRecipesByAbv(recipes: CopilotRecipeSummary[], op: ">" | ">=" | "<" | "<=" | "==" , value: number) {
  return recipes.filter((r) => {
    const v = r.results.abv;
    if (op === ">") return v > value;
    if (op === ">=") return v >= value;
    if (op === "<") return v < value;
    if (op === "<=") return v <= value;
    return Math.abs(v - value) < 1e-6;
  });
}

export function executeCalculator(calcId: string, values: Values): { ok: true; calculator: string; results: Result[] } | { ok: false; error: string } {
  const calc = calculators.find((c) => c.id === calcId);
  if (!calc) return { ok: false, error: `Calculadora desconhecida: ${calcId}` };
  const err = validateCalculator(calc, values);
  if (err) return { ok: false, error: err };
  try {
    const results = calc.calculate(values);
    if (!Array.isArray(results)) return { ok: false, error: "A calculadora não retornou resultados válidos." };
    return { ok: true, calculator: calc.title, results };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erro ao executar calculadora." };
  }
}

export type RecipeProposal = {
  kind: "CREATE_RECIPE" | "UPDATE_RECIPE";
  recipe: Recipe;
  before?: CopilotRecipeSummary;
  after: CopilotRecipeSummary;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
  inventoryCheck?: ReturnType<typeof shoppingList>;
};
export type InventoryProposal = {
  kind: "ADD_INVENTORY";
  item: InventoryItem;
  before?: InventoryItem;
  after: InventoryItem;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};

export type RecipeSuggestionProposal = {
  kind: "SUGGEST_RECIPES";
  suggestions: Array<{
    recipeId: string;
    recipeName: string;
    styleCode: string;
    styleName: string;
    completenessScore: number;
    estimatedCost: number;
    savings: number;
    missingItems: Array<{ kind: string; name: string; amount: number; unit: string; cost: number }>;
    canMake: boolean;
  }>;
  inventorySummary: { totalItems: number; availableFermentables: number; availableHops: number; availableYeasts: number };
};

export type BatchDiagnosticsProposal = {
  kind: "RUN_BATCH_DIAGNOSTICS";
  batchId: string;
  diagnostics: Array<{
    severity: "info" | "warning" | "critical";
    category: "temperature" | "gravity" | "activity" | "stage";
    description: string;
    suggestedAction: string;
    confidence: number;
    affectedMeasurements: string[];
  }>;
  summary: {
    overallHealth: "healthy" | "attention" | "critical";
    currentStage: string;
    daysInStage: number;
    expectedStageEnd: string | null;
    attenuationProgress: number;
    fermentationVelocity: number | null;
  };
};

export type CostOptimizationProposal = {
  kind: "OPTIMIZE_RECIPE_COST";
  recipeId: string;
  originalCost: number;
  optimizedCost: number;
  savings: number;
  substitutions: Array<{
    original: { kind: string; name: string; amount: number; unit: string; cost: number };
    substitute: { name: string; amount: number; unit: string; cost: number; savings: number };
    score: number;
    reasoning: string;
  }>;
  statsComparison: {
    og: { before: number; after: number };
    fg: { before: number; after: number };
    abv: { before: number; after: number };
    ibu: { before: number; after: number };
    srm: { before: number; after: number };
    cost: { before: number; after: number };
  };
};

export type ProfileSlug = "equipamento" | "mostura" | "fermentacao" | "agua" | "estilos";

export type DuplicateRecipeProposal = {
  kind: "DUPLICATE_RECIPE";
  sourceRecipeId: string;
  after: Recipe;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type DeleteRecipeProposal = {
  kind: "DELETE_RECIPE";
  recipeId: string;
  recipeName: string;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
  destructive: true;
};
export type ScaleRecipeProposal = {
  kind: "SCALE_RECIPE";
  recipeId: string;
  factor: number;
  after: Recipe;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type CreateBatchProposal = {
  kind: "CREATE_BATCH";
  batch: Batch;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type UpdateBatchProposal = {
  kind: "UPDATE_BATCH";
  batchId: string;
  patch: Partial<Batch>;
  after: Batch;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type CompleteBatchProposal = {
  kind: "COMPLETE_BATCH";
  batchId: string;
  after: Batch;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type DeleteBatchProposal = {
  kind: "DELETE_BATCH";
  batchId: string;
  batchName: string;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
  destructive: true;
};
export type UpdateInventoryProposal = {
  kind: "UPDATE_INVENTORY";
  item: InventoryItem;
  before?: InventoryItem;
  after: InventoryItem;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type DeductInventoryProposal = {
  kind: "DEDUCT_INVENTORY";
  itemId: string;
  itemName: string;
  amount: number;
  after?: InventoryItem;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type DeleteInventoryProposal = {
  kind: "DELETE_INVENTORY";
  itemId: string;
  itemName: string;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
  destructive: true;
};
export type CreateProfileProposal = {
  kind: "CREATE_PROFILE";
  slug: ProfileSlug;
  profile: SavedProfile;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type UpdateProfileProposal = {
  kind: "UPDATE_PROFILE";
  slug: ProfileSlug;
  profileId: string;
  profile: SavedProfile;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
};
export type DeleteProfileProposal = {
  kind: "DELETE_PROFILE";
  slug: ProfileSlug;
  profileId: string;
  affectedIngredients: string[];
  missingInfo: string[];
  warnings: string[];
  destructive: true;
};
export type TimerActionProposal =
  | { kind: "CREATE_TIMER"; timer: SyncedTimer; affectedIngredients: string[]; missingInfo: string[]; warnings: string[] }
  | { kind: "START_TIMER"; timerId: string; timer: SyncedTimer; affectedIngredients: string[]; missingInfo: string[]; warnings: string[] }
  | { kind: "PAUSE_TIMER"; timerId: string; timer: SyncedTimer; affectedIngredients: string[]; missingInfo: string[]; warnings: string[] }
  | { kind: "RESUME_TIMER"; timerId: string; timer: SyncedTimer; affectedIngredients: string[]; missingInfo: string[]; warnings: string[] }
  | { kind: "RESET_TIMER"; timerId: string; timer: SyncedTimer; affectedIngredients: string[]; missingInfo: string[]; warnings: string[] }
  | { kind: "DELETE_TIMER"; timerId: string; timer: SyncedTimer; affectedIngredients: string[]; missingInfo: string[]; warnings: string[]; destructive: true };
export type NavigateProposal = { kind: "NAVIGATE"; route: string; path: string };

export type ProposalKind = 
  | "CREATE_RECIPE" 
  | "UPDATE_RECIPE" 
  | "ADD_INVENTORY"
  | "SUGGEST_RECIPES"
  | "RUN_BATCH_DIAGNOSTICS"
  | "OPTIMIZE_RECIPE_COST"
  | "DUPLICATE_RECIPE"
  | "DELETE_RECIPE"
  | "SCALE_RECIPE"
  | "CREATE_BATCH"
  | "UPDATE_BATCH"
  | "COMPLETE_BATCH"
  | "DELETE_BATCH"
  | "UPDATE_INVENTORY"
  | "DEDUCT_INVENTORY"
  | "DELETE_INVENTORY"
  | "CREATE_PROFILE"
  | "UPDATE_PROFILE"
  | "DELETE_PROFILE"
  | "CREATE_TIMER"
  | "START_TIMER"
  | "PAUSE_TIMER"
  | "RESUME_TIMER"
  | "RESET_TIMER"
  | "DELETE_TIMER"
  | "NAVIGATE";

export type Proposal = 
  | RecipeProposal 
  | InventoryProposal 
  | RecipeSuggestionProposal 
  | BatchDiagnosticsProposal 
  | CostOptimizationProposal
  | DuplicateRecipeProposal
  | DeleteRecipeProposal
  | ScaleRecipeProposal
  | CreateBatchProposal
  | UpdateBatchProposal
  | CompleteBatchProposal
  | DeleteBatchProposal
  | UpdateInventoryProposal
  | DeductInventoryProposal
  | DeleteInventoryProposal
  | CreateProfileProposal
  | UpdateProfileProposal
  | DeleteProfileProposal
  | TimerActionProposal
  | NavigateProposal;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numOr = (v: unknown, d: number) => (isNum(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v.replace(",", "."))) ? Number(v.replace(",", ".")) : d);

function normalizeHopUse(v: unknown): HopUse {
  const raw = String(v ?? "fervura").trim().toLowerCase();
  if (raw.includes("dry")) return "dryhop";
  if (raw.includes("whirl")) return "whirlpool";
  if (raw.includes("mosto") || raw.includes("first")) return "primeiro_mosto";
  return "fervura";
}

function normalizeEquipment(payload: Record<string, unknown>, base?: Equipment): { equipment: Equipment; missing: string[] } {
  const src = (payload.equipment && typeof payload.equipment === "object" ? payload.equipment : payload) as Record<string, unknown>;
  const b = base ?? defaultEquipment;
  const batchL = numOr(src.batchL ?? src.batchSize, b.batchL);
  const boilMinutes = numOr(src.boilMinutes ?? src.boilTime, b.boilMinutes);
  const efficiency = numOr(src.efficiency, b.efficiency);
  const missing: string[] = [];
  if (!isNum(src.batchL ?? src.batchSize) && !base) missing.push("volume do lote (L)");
  if (!isNum(src.efficiency) && !base) missing.push("eficiência (%)");
  return {
    equipment: {
      batchL: batchL > 0 ? batchL : b.batchL,
      boilMinutes: boilMinutes > 0 ? boilMinutes : b.boilMinutes,
      evaporationLh: numOr(src.evaporationLh, b.evaporationLh),
      trubLossL: numOr(src.trubLossL, b.trubLossL),
      fermenterLossL: numOr(src.fermenterLossL, b.fermenterLossL),
      efficiency: efficiency > 0 && efficiency <= 100 ? efficiency : b.efficiency,
    },
    missing,
  };
}

function normalizeRecipePayload(payload: Record<string, unknown>, existing: Recipe | undefined, settings: AppSettings): { recipe?: Recipe; missing: string[]; warnings: string[] } {
  const missing: string[] = [];
  const warnings: string[] = [];
  const name = String(payload.name ?? existing?.name ?? "").trim();
  if (!name) missing.push("nome da receita");
  const styleCode = String(payload.styleCode ?? payload.style ?? existing?.styleCode ?? "").trim();
  if (!String(payload.styleCode ?? payload.style ?? "").trim() && !existing) missing.push("estilo desejado");

  const { equipment, missing: eqMissing } = normalizeEquipment(payload, existing?.equipment);
  missing.push(...eqMissing);

  const normFerms = (arr: unknown, fallback: RecipeFermentable[]): RecipeFermentable[] => {
    if (!Array.isArray(arr)) return fallback;
    return arr.map((item, i) => {
      const it = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const kg = numOr(it.kg ?? it.amount, 0);
      const potentialRaw = numOr(it.potential ?? it.yield, 1.037);
      const potential = potentialRaw > 1 && potentialRaw < 1.2 ? potentialRaw : 1 + ((potentialRaw / 100) * 0.046 || 0.037);
      return {
        id: String(it.id ?? `${uid()}-f${i}`),
        name: String(it.name ?? "Fermentável").trim() || "Fermentável",
        kg: kg >= 0 ? kg : 0,
        potential,
        color: Math.max(0, numOr(it.color, 2)),
        type: String(it.type ?? "grao"),
        price: Math.max(0, numOr(it.price, 0)),
      };
    });
  };
  const normHops = (arr: unknown, fallback: RecipeHop[]): RecipeHop[] => {
    if (!Array.isArray(arr)) return fallback;
    return arr.map((item, i) => {
      const it = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return {
        id: String(it.id ?? `${uid()}-h${i}`),
        name: String(it.name ?? "Lúpulo").trim() || "Lúpulo",
        grams: Math.max(0, numOr(it.grams ?? it.amount, 0)),
        alpha: Math.max(0, numOr(it.alpha, 5)),
        minutes: Math.max(0, numOr(it.minutes ?? it.time, 60)),
        use: normalizeHopUse(it.use),
        price: Math.max(0, numOr(it.price, 0)),
        dryHopDay: it.dryHopDay !== undefined ? Math.max(0, numOr(it.dryHopDay, 0)) : undefined,
      };
    });
  };
  const normYeasts = (arr: unknown, fallback: RecipeYeast[]): RecipeYeast[] => {
    if (!Array.isArray(arr)) return fallback;
    return arr.map((item, i) => {
      const it = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return {
        id: String(it.id ?? `${uid()}-y${i}`),
        name: String(it.name ?? "Levedura").trim() || "Levedura",
        attenuation: Math.max(1, Math.min(100, numOr(it.attenuation, 75))),
        packs: Math.max(0, numOr(it.packs, 1)),
        price: Math.max(0, numOr(it.price, 0)),
      };
    });
  };
  const normMiscs = (arr: unknown, fallback: RecipeMisc[]): RecipeMisc[] => {
    if (!Array.isArray(arr)) return fallback;
    return arr.map((item, i) => {
      const it = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return {
        id: String(it.id ?? `${uid()}-m${i}`),
        name: String(it.name ?? "Adjunto").trim() || "Adjunto",
        amount: Math.max(0, numOr(it.amount, 0)),
        unit: String(it.unit ?? "un"),
        use: String(it.use ?? "Fervura"),
        price: Math.max(0, numOr(it.price, 0)),
      };
    });
  };

  const fermentables = normFerms(payload.fermentables, existing?.fermentables ?? []);
  const hops = normHops(payload.hops, existing?.hops ?? []);
  const yeasts = normYeasts(payload.yeasts, existing?.yeasts ?? []);
  const miscs = normMiscs(payload.miscs, existing?.miscs ?? []);

  if (!existing && (!Array.isArray(payload.fermentables) || fermentables.length === 0)) missing.push("maltes/fermentáveis");
  if (!existing && (!Array.isArray(payload.hops) || hops.length === 0)) warnings.push("Nenhum lúpulo informado.");
  if (!existing && (!Array.isArray(payload.yeasts) || yeasts.length === 0)) warnings.push("Nenhuma levedura informada (atenuação padrão pode ser aplicada nos cálculos).");

  const mashSteps = Array.isArray(payload.mashSteps)
    ? payload.mashSteps.map((step, i) => {
        const s = (step && typeof step === "object" ? step : {}) as Record<string, unknown>;
        return { name: String(s.name ?? `Etapa ${i + 1}`), tempC: numOr(s.tempC, 66), minutes: numOr(s.minutes, 60) };
      })
    : (existing?.mashSteps ?? [{ name: "Sacarificação", tempC: 66, minutes: 60 }]);

  const recipe: Recipe = {
    id: existing ? existing.id : uid(),
    name: name || "Nova Receita IA",
    styleCode: styleCode || existing?.styleCode || "Sem Estilo",
    author: String(payload.author ?? existing?.author ?? "IA Assistant"),
    notes: String(payload.notes ?? existing?.notes ?? ""),
    equipment,
    mashSteps,
    fermentationTempC: numOr(payload.fermentationTempC, existing?.fermentationTempC ?? 19),
    fermentationDays: numOr(payload.fermentationDays, existing?.fermentationDays ?? 14),
    waterProfileId: (payload.waterProfileId ?? existing?.waterProfileId) as string | undefined,
    fermentables, hops, yeasts, miscs,
    favorite: existing?.favorite,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  return { recipe, missing, warnings };
}

export function proposeRecipeCreate(payload: Record<string, unknown>, opts: { settings?: AppSettings; inventory?: InventoryItem[] } = {}): { ok: true; proposal: RecipeProposal } | { ok: false; error: string; missingInfo?: string[] } {
  const settings = normalizeSettings(opts.settings ?? defaultSettings);
  if (!payload || typeof payload !== "object") return { ok: false, error: "Payload de receita inválido." };
  const { recipe, missing, warnings } = normalizeRecipePayload(payload, undefined, settings);
  if (!recipe) return { ok: false, error: "Não foi possível montar a receita.", missingInfo: missing };
  if (missing.length) return { ok: false, error: `Informações essenciais ausentes: ${missing.join(", ")}.`, missingInfo: missing };
  const after = summarizeRecipe(recipe, settings);
  const invCheck = opts.inventory ? shoppingList(recipe, opts.inventory) : undefined;
  return {
    ok: true,
    proposal: {
      kind: "CREATE_RECIPE",
      recipe,
      after,
      affectedIngredients: [...recipe.fermentables.map(f => f.name), ...recipe.hops.map(h => h.name), ...recipe.yeasts.map(y => y.name), ...recipe.miscs.map(m => m.name)],
      missingInfo: [],
      warnings,
      inventoryCheck: invCheck,
    },
  };
}

export function proposeRecipeUpdate(payload: Record<string, unknown>, existingRecipes: Recipe[], opts: { settings?: AppSettings; inventory?: InventoryItem[] } = {}): { ok: true; proposal: RecipeProposal } | { ok: false; error: string; missingInfo?: string[] } {
  const settings = normalizeSettings(opts.settings ?? defaultSettings);
  if (!payload || typeof payload !== "object") return { ok: false, error: "Payload de atualização inválido." };
  const id = String(payload.id ?? "");
  if (!id) return { ok: false, error: "ID da receita é obrigatório para atualização." };
  const existing = existingRecipes.find(r => r.id === id);
  if (!existing) return { ok: false, error: `Receita não encontrada para o id informado (${id}).` };
  const { recipe, missing, warnings } = normalizeRecipePayload(payload, existing, settings);
  if (!recipe) return { ok: false, error: "Não foi possível montar a receita atualizada.", missingInfo: missing };
  if (missing.length) return { ok: false, error: `Informações essenciais ausentes: ${missing.join(", ")}.`, missingInfo: missing };
  const before = summarizeRecipe(existing, settings);
  const after = summarizeRecipe(recipe, settings);
  const affected = Array.from(new Set([
    ...existing.fermentables.map(f => f.name), ...existing.hops.map(h => h.name), ...existing.yeasts.map(y => y.name), ...existing.miscs.map(m => m.name),
    ...recipe.fermentables.map(f => f.name), ...recipe.hops.map(h => h.name), ...recipe.yeasts.map(y => y.name), ...recipe.miscs.map(m => m.name),
  ]));
  return {
    ok: true,
    proposal: { kind: "UPDATE_RECIPE", recipe, before, after, affectedIngredients: affected, missingInfo: [], warnings, inventoryCheck: opts.inventory ? shoppingList(recipe, opts.inventory) : undefined },
  };
}

export function proposeInventoryAdd(payload: Record<string, unknown>, inventory: InventoryItem[]): { ok: true; proposal: InventoryProposal } | { ok: false; error: string; missingInfo?: string[] } {
  const raw = (payload && typeof payload === "object" ? (payload.item && typeof payload.item === "object" ? payload.item : payload) : {}) as Record<string, unknown>;
  const name = String(raw.name ?? "").trim();
  if (!name) return { ok: false, error: "Nome do item de inventário é obrigatório.", missingInfo: ["nome do item"] };
  const typeMap: Record<string, InventoryKind> = { Fermentable: "fermentavel", fermentable: "fermentavel", Hop: "lupulo", hop: "lupulo", Yeast: "levedura", yeast: "levedura", Misc: "outro", misc: "outro", fermentavel: "fermentavel", lupulo: "lupulo", levedura: "levedura", outro: "outro" };
  const kind = typeMap[String(raw.type ?? raw.kind ?? "Misc").trim()] ?? "outro";
  const amount = numOr(raw.amount, NaN);
  if (!Number.isFinite(amount)) return { ok: false, error: "Quantidade do item é obrigatória.", missingInfo: ["quantidade"] };
  const validUnits = new Set(["kg", "g", "L", "ml", "un", "pacote"]);
  const requestedUnit = String(raw.unit ?? "").trim();
  const unit = kind === "levedura" ? "pacote" : (validUnits.has(requestedUnit) ? requestedUnit : (kind === "fermentavel" ? "kg" : kind === "lupulo" ? "g" : "un"));
  const item: InventoryItem = {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : uid(),
    kind, name, amount, unit,
    price: Math.max(0, numOr(raw.price, 0)),
    minAmount: Math.max(0, numOr(raw.minAmount, 0)),
    alpha: raw.alpha !== undefined ? numOr(raw.alpha, 0) : undefined,
    potential: raw.potential !== undefined ? numOr(raw.potential, 0) : undefined,
    color: raw.color !== undefined ? numOr(raw.color, 0) : undefined,
    attenuation: raw.attenuation !== undefined ? numOr(raw.attenuation, 0) : undefined,
  };
  const existing = inventory.find(i => i.kind === item.kind && i.name.toLowerCase() === item.name.toLowerCase());
  const after = existing ? { ...existing, ...item, amount: Number(existing.amount) + Number(item.amount) } : item;
  const warnings: string[] = [];
  if (!existing && amount <= 0) warnings.push("Quantidade informada é menor ou igual a zero.");
  return { ok: true, proposal: { kind: "ADD_INVENTORY", item, before: existing, after, affectedIngredients: [name], missingInfo: [], warnings } };
}

export function proposeRecipeSuggestion(payload: Record<string, unknown>, opts: { inventory: InventoryItem[]; settings?: AppSettings } = { inventory: [] }): { ok: true; proposal: RecipeSuggestionProposal } | { ok: false; error: string } {
  // TODO: Implement suggestRecipesFromInventory in recipe-calc.ts
  return { ok: false, error: "Função de sugestão de receitas ainda não implementada. Adicione suggestRecipesFromInventory em recipe-calc.ts." };
}

export function proposeBatchDiagnostics(payload: Record<string, unknown>, opts: { batch: Batch; measurements: Measurement[]; alertConfig?: AlertConfig }): { ok: true; proposal: BatchDiagnosticsProposal } | { ok: false; error: string } {
  const batch = opts.batch;
  const measurements = opts.measurements;
  const alertConfig = opts.alertConfig;

  if (!batch || !measurements) {
    return { ok: false, error: "Lote e medições são obrigatórios." };
  }

  // Run diagnostics
  const diagnostics = runFullDiagnostics({ measurements, recipe: batch.recipe, config: alertConfig });

  // Format diagnostics
  const formattedDiagnostics = diagnostics.profile.diagnostics.map(d => ({
    severity: d.severity,
    category: d.category,
    description: d.description,
    suggestedAction: d.suggestedAction,
    confidence: Math.round(d.confidence * 100),
    affectedMeasurements: d.affectedMeasurementIds,
  }));

  // Format summary
  const summary = {
    overallHealth: diagnostics.profile.overallHealth,
    currentStage: diagnostics.profile.currentStage.stage,
    daysInStage: diagnostics.profile.currentStage.expectedEndDay - diagnostics.profile.currentStage.startDay,
    expectedStageEnd: diagnostics.profile.currentStage.expectedEndDay,
    attenuationProgress: Math.round((diagnostics.profile.gravity.currentAttenuationPct ?? 0) * 100) / 100,
    fermentationVelocity: diagnostics.profile.gravity.gravityVelocity,
  };

  return {
    ok: true,
    proposal: {
      kind: "RUN_BATCH_DIAGNOSTICS",
      batchId: batch.id,
      diagnostics: formattedDiagnostics,
      summary,
    },
  };
}

export function proposeCostOptimization(payload: Record<string, unknown>, opts: { recipe: Recipe; inventory?: InventoryItem[] }): { ok: true; proposal: CostOptimizationProposal } | { ok: false; error: string } {
  const recipe = opts.recipe;
  const inventory = opts.inventory ?? [];

  if (!recipe) {
    return { ok: false, error: "Receita é obrigatória." };
  }

  // Extract options
  const maxCostIncrease = numOr(payload.maxCostIncrease, 0);
  const maxSubstitutions = numOr(payload.maxSubstitutions, 3);
  const preserveStyle = payload.preserveStyle !== false;

  // Run optimization
  const result = optimizeRecipeCost(recipe, inventory, {
    maxCostIncrease,
    maxSubstitutions,
    preserveStyle,
  });

  // Format substitutions
  const formattedSubs = result.substitutions.map(s => {
    const originalIngredient = s.category === "fermentable" 
      ? recipe.fermentables.find(f => f.id === s.originalId)
      : s.category === "hop" 
        ? recipe.hops.find(h => h.id === s.originalId)
        : s.category === "yeast" 
          ? recipe.yeasts.find(y => y.id === s.originalId)
          : recipe.miscs.find(m => m.id === s.originalId);
    
    const originalAmount = originalIngredient 
      ? (s.category === "fermentable" ? (originalIngredient as RecipeFermentable).kg : 
         s.category === "hop" ? (originalIngredient as RecipeHop).grams :
         s.category === "yeast" ? (originalIngredient as RecipeYeast).packs :
         (originalIngredient as RecipeMisc).amount)
      : 0;
    
    const originalPrice = originalIngredient ? (originalIngredient as RecipeFermentable | RecipeHop | RecipeYeast | RecipeMisc).price : 0;
    const originalUnit = s.category === "fermentable" ? "kg" : s.category === "hop" ? "g" : s.category === "yeast" ? "pacote" : "un";

    return {
      original: {
        kind: s.category,
        name: s.originalName,
        amount: originalAmount,
        unit: originalUnit,
        cost: Math.round(originalPrice * 100) / 100,
      },
      substitute: {
        name: s.candidate.catalogItem.name,
        amount: originalAmount,
        unit: originalUnit,
        cost: Math.round(s.candidate.catalogItem.price * 100) / 100,
        savings: Math.round((originalPrice - s.candidate.catalogItem.price) * 100) / 100,
      },
      score: Math.round(s.candidate.score * 100) / 100,
      reasoning: s.candidate.reasoning.join("; "),
    };
  });

  // Stats comparison
  const statsBefore = recipeStats(recipe);
  const recipeAfter = { ...recipe, fermentables: result.optimizedRecipe.fermentables, hops: result.optimizedRecipe.hops, yeasts: result.optimizedRecipe.yeasts, miscs: result.optimizedRecipe.miscs };
  const statsAfter = recipeStats(recipeAfter);

  return {
    ok: true,
    proposal: {
      kind: "OPTIMIZE_RECIPE_COST",
      recipeId: recipe.id,
      originalCost: Math.round(result.originalCost * 100) / 100,
      optimizedCost: Math.round(result.optimizedCost * 100) / 100,
      savings: Math.round(result.savings * 100) / 100,
      substitutions: formattedSubs,
      statsComparison: {
        og: { before: statsBefore.og, after: statsAfter.og },
        fg: { before: statsBefore.fg, after: statsAfter.fg },
        abv: { before: statsBefore.abv, after: statsAfter.abv },
        ibu: { before: statsBefore.ibu, after: statsAfter.ibu },
        srm: { before: statsBefore.srm, after: statsAfter.srm },
        cost: { before: statsBefore.cost.total, after: statsAfter.cost.total },
      },
    },
  };
}

export type CopilotApplyState = {
  recipes: Recipe[];
  inventory: InventoryItem[];
  batches?: Batch[];
  profiles?: Record<string, SavedProfile[]>;
  timers?: SyncedTimer[];
};

type CopilotApplyResult =
  | { ok: true; recipes: Recipe[]; inventory: InventoryItem[]; batches?: Batch[]; profiles?: Record<string, SavedProfile[]>; timers?: SyncedTimer[]; message: string }
  | { ok: false; error: string };

const round3 = (v: number) => Math.round(v * 1000) / 1000;

function findRecipeById(recipes: Recipe[], id: string): Recipe | undefined {
  return recipes.find(r => r.id === id);
}

function findBatchById(batches: Batch[], id: string): Batch | undefined {
  return batches.find(b => b.id === id);
}

function findProfileById(list: SavedProfile[], id: string): SavedProfile | undefined {
  return list.find(p => p.id === id);
}

function findInventoryItemByRef(inventory: InventoryItem[], ref: Record<string, unknown>): InventoryItem | undefined {
  const id = typeof ref.id === "string" && ref.id.trim()
    ? ref.id
    : typeof ref.itemId === "string" && ref.itemId.trim()
      ? ref.itemId
      : "";
  if (id) {
    const byId = inventory.find(i => i.id === id);
    if (byId) return byId;
  }
  const name = String(ref.name ?? "").trim().toLowerCase();
  if (!name) return undefined;
  return inventory.find(i => i.name.toLowerCase() === name);
}

function ingredientNames(recipe: Recipe): string[] {
  return Array.from(new Set([
    ...recipe.fermentables.map(f => f.name),
    ...recipe.hops.map(h => h.name),
    ...recipe.yeasts.map(y => y.name),
    ...recipe.miscs.map(m => m.name),
  ]));
}

function scaleRecipeValues(recipe: Recipe, factor: number): Recipe {
  return {
    ...recipe,
    equipment: { ...recipe.equipment, batchL: round3(recipe.equipment.batchL * factor), boilMinutes: Math.round(recipe.equipment.boilMinutes * factor), evaporationLh: round3(recipe.equipment.evaporationLh * factor), trubLossL: round3(recipe.equipment.trubLossL * factor), fermenterLossL: round3(recipe.equipment.fermenterLossL * factor) },
    fermentables: recipe.fermentables.map(f => ({ ...f, kg: round3(f.kg * factor) })),
    hops: recipe.hops.map(h => ({ ...h, grams: round3(h.grams * factor) })),
    yeasts: recipe.yeasts.map(y => ({ ...y, packs: Math.max(0, Math.round(y.packs * factor)) })),
    miscs: recipe.miscs.map(m => ({ ...m, amount: round3(m.amount * factor) })),
    updatedAt: new Date().toISOString(),
  };
}

function emptyBatchRecipe(name: string): Recipe {
  return {
    id: uid(),
    name,
    styleCode: "Sem Estilo",
    author: "BrewCraft",
    notes: "",
    equipment: { ...defaultEquipment },
    mashSteps: [],
    fermentationTempC: 19,
    fermentationDays: 14,
    fermentables: [],
    hops: [],
    yeasts: [],
    miscs: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function parseProfileSlug(v: unknown): ProfileSlug | undefined {
  const s = String(v ?? "").trim().toLowerCase();
  return (["equipamento", "mostura", "fermentacao", "agua", "estilos"] as string[]).includes(s) ? (s as ProfileSlug) : undefined;
}

function isValidAppRoute(route: string): boolean {
  const known = ["/", "/recipes", "/recipes/new", "/batches", "/batches/:id", "/devices", "/webhooks", "/inventory", "/calculators", "/brew-day", "/brewday", "/profiles", "/profiles/:type", "/water", "/styles", "/styles/:code", "/estilos", "/estilos/:code", "/reports", "/settings", "/cloud-sync", "/ai-assistant", "/timers", "/fermentation-simulator", "/water-profile", "/organizations", "/sharing", "/diagnostics", "/share/recipe/:token", "/share/batch/:token"];
  if (known.includes(route)) return true;
  return route.startsWith("/recipes/") || route.startsWith("/batches/") || route.startsWith("/profiles/") || route.startsWith("/styles/") || route.startsWith("/estilos/") || route.startsWith("/share/recipe/") || route.startsWith("/share/batch/");
}

function messageForProposal(proposal: Proposal): string {
  switch (proposal.kind) {
    case "CREATE_RECIPE": return `Receita "${proposal.recipe.name}" criada.`;
    case "UPDATE_RECIPE": return `Receita "${proposal.recipe.name}" atualizada.`;
    case "ADD_INVENTORY": return `Inventário atualizado: ${proposal.after.name}.`;
    case "SUGGEST_RECIPES": return "Sugestões de receitas geradas.";
    case "RUN_BATCH_DIAGNOSTICS": return "Diagnósticos do lote executados.";
    case "OPTIMIZE_RECIPE_COST": return "Otimização de custo concluída.";
    case "DUPLICATE_RECIPE": return `Receita "${proposal.after.name}" duplicada.`;
    case "DELETE_RECIPE": return `Receita "${proposal.recipeName}" removida.`;
    case "SCALE_RECIPE": return `Receita "${proposal.after.name}" escalada por ${proposal.factor}x.`;
    case "CREATE_BATCH": return `Lote "${proposal.batch.name}" criado.`;
    case "UPDATE_BATCH": return `Lote "${proposal.after.name}" atualizado.`;
    case "COMPLETE_BATCH": return `Lote "${proposal.after.name}" concluído.`;
    case "DELETE_BATCH": return `Lote "${proposal.batchName}" removido.`;
    case "UPDATE_INVENTORY": return `Inventário atualizado: ${proposal.after.name}.`;
    case "DEDUCT_INVENTORY": return `Inventário atualizado: ${proposal.itemName} (deduzido ${proposal.amount}).`;
    case "DELETE_INVENTORY": return `Item "${proposal.itemName}" removido do inventário.`;
    case "CREATE_PROFILE": return `Perfil "${proposal.profile.name}" criado.`;
    case "UPDATE_PROFILE": return `Perfil "${proposal.profile.name}" atualizado.`;
    case "DELETE_PROFILE": return "Perfil removido.";
    case "CREATE_TIMER": return `Timer "${proposal.timer.name}" criado.`;
    case "START_TIMER": return `Timer "${proposal.timer.name}" iniciado.`;
    case "PAUSE_TIMER": return `Timer "${proposal.timer.name}" pausado.`;
    case "RESUME_TIMER": return `Timer "${proposal.timer.name}" retomado.`;
    case "RESET_TIMER": return `Timer "${proposal.timer.name}" resetado.`;
    case "DELETE_TIMER": return `Timer "${proposal.timer.name}" removido.`;
    case "NAVIGATE": return `Navegando para ${proposal.path}.`;
    default: return "Alteração aplicada.";
  }
}

export function proposeDuplicateRecipe(payload: Record<string, unknown>, recipes: Recipe[], opts: { settings?: AppSettings } = {}): { ok: true; proposal: DuplicateRecipeProposal } | { ok: false; error: string; missingInfo?: string[] } {
  const id = String(payload.id ?? payload.recipeId ?? payload.sourceRecipeId ?? "").trim();
  if (!id) return { ok: false, error: "ID da receita original é obrigatório.", missingInfo: ["id da receita original"] };
  const existing = findRecipeById(recipes, id);
  if (!existing) return { ok: false, error: `Receita não encontrada (${id}).` };
  const newId = String(payload.newId ?? "").trim() || uid();
  const name = String(payload.name ?? payload.newName ?? `${existing.name} (cópia)`).trim() || `${existing.name} (cópia)`;
  const copy: Recipe = { ...existing, id: newId, name, updatedAt: new Date().toISOString() };
  return { ok: true, proposal: { kind: "DUPLICATE_RECIPE", sourceRecipeId: existing.id, after: copy, affectedIngredients: ingredientNames(existing), missingInfo: [], warnings: [] } };
}

export function proposeDeleteRecipe(payload: Record<string, unknown>, recipes: Recipe[]): { ok: true; proposal: DeleteRecipeProposal } | { ok: false; error: string } {
  const id = String(payload.id ?? payload.recipeId ?? "").trim();
  if (!id) return { ok: false, error: "ID da receita é obrigatório." };
  const existing = findRecipeById(recipes, id);
  if (!existing) return { ok: false, error: `Receita não encontrada (${id}).` };
  return { ok: true, proposal: { kind: "DELETE_RECIPE", recipeId: existing.id, recipeName: existing.name, affectedIngredients: ingredientNames(existing), missingInfo: [], warnings: [], destructive: true } };
}

export function proposeScaleRecipe(payload: Record<string, unknown>, recipes: Recipe[]): { ok: true; proposal: ScaleRecipeProposal } | { ok: false; error: string } {
  const id = String(payload.id ?? payload.recipeId ?? "").trim();
  if (!id) return { ok: false, error: "ID da receita é obrigatório." };
  const existing = findRecipeById(recipes, id);
  if (!existing) return { ok: false, error: `Receita não encontrada (${id}).` };
  const factor = numOr(payload.factor ?? payload.scale, NaN);
  if (!Number.isFinite(factor) || factor <= 0) return { ok: false, error: "Fator de escala deve ser maior que zero." };
  const after = scaleRecipeValues(existing, factor);
  return { ok: true, proposal: { kind: "SCALE_RECIPE", recipeId: existing.id, factor, after, affectedIngredients: ingredientNames(existing), missingInfo: [], warnings: [] } };
}

export function proposeCreateBatch(payload: Record<string, unknown>, opts: { recipes?: Recipe[]; batches?: Batch[] } = {}): { ok: true; proposal: CreateBatchProposal } | { ok: false; error: string } {
  let base: Recipe | undefined;
  const recipeIdRaw = payload.recipeId ?? (payload.recipe && typeof payload.recipe === "object" ? (payload.recipe as Record<string, unknown>).id : undefined);
  const recipeId = String(recipeIdRaw ?? "").trim();
  if (recipeId) {
    base = findRecipeById(opts.recipes ?? [], recipeId);
    if (!base) return { ok: false, error: `Receita não encontrada (${recipeId}).` };
  }
  const name = String(payload.name ?? base?.name ?? "Lote").trim() || "Lote";
  const maxNumber = (opts.batches ?? []).reduce((m, b) => Math.max(m, b.number), 0);
  const n = numOr(payload.number, NaN);
  const number = Number.isFinite(n) ? Math.trunc(n) : maxNumber + 1;
  const batch: Batch = {
    id: uid(),
    number,
    name,
    recipeId: base ? base.id : "",
    recipe: base ? { ...base } : emptyBatchRecipe(name),
    status: "planejamento",
    brewDate: String(payload.brewDate ?? new Date().toISOString().slice(0, 10)),
    measurements: [],
    notes: String(payload.notes ?? ""),
    inventoryDeducted: false,
    createdAt: new Date().toISOString(),
  };
  return { ok: true, proposal: { kind: "CREATE_BATCH", batch, affectedIngredients: base ? ingredientNames(base) : [], missingInfo: [], warnings: [] } };
}

export function proposeUpdateBatch(payload: Record<string, unknown>, batches: Batch[]): { ok: true; proposal: UpdateBatchProposal } | { ok: false; error: string } {
  const id = String(payload.batchId ?? payload.id ?? "").trim();
  if (!id) return { ok: false, error: "ID do lote é obrigatório." };
  const batch = findBatchById(batches, id);
  if (!batch) return { ok: false, error: `Lote não encontrado (${id}).` };
  const patchRaw = (payload.patch && typeof payload.patch === "object" ? payload.patch : payload) as Record<string, unknown>;
  const patch: Partial<Batch> = {};
  if (patchRaw.status !== undefined) {
    const validStatuses = new Set<string>(batchStatuses.map(s => s.id));
    if (typeof patchRaw.status !== "string" || !validStatuses.has(patchRaw.status)) return { ok: false, error: `Status inválido (${String(patchRaw.status)}).` };
    patch.status = patchRaw.status as BatchStatus;
  }
  if (patchRaw.notes !== undefined) patch.notes = String(patchRaw.notes);
  if (patchRaw.measuredOg !== undefined) patch.measuredOg = numOr(patchRaw.measuredOg, batch.measuredOg ?? 1.05);
  if (patchRaw.measuredFg !== undefined) patch.measuredFg = numOr(patchRaw.measuredFg, batch.measuredFg ?? 1.05);
  if (patchRaw.measuredVolumeL !== undefined) patch.measuredVolumeL = numOr(patchRaw.measuredVolumeL, batch.measuredVolumeL ?? 20);
  if (patchRaw.og !== undefined) patch.measuredOg = numOr(patchRaw.og, batch.measuredOg ?? 1.05);
  if (patchRaw.fg !== undefined) patch.measuredFg = numOr(patchRaw.fg, batch.measuredFg ?? 1.05);
  const after: Batch = { ...batch, ...patch };
  return { ok: true, proposal: { kind: "UPDATE_BATCH", batchId: batch.id, patch, after, affectedIngredients: [batch.name], missingInfo: [], warnings: [] } };
}

export function proposeCompleteBatch(payload: Record<string, unknown>, batches: Batch[]): { ok: true; proposal: CompleteBatchProposal } | { ok: false; error: string } {
  const id = String(payload.batchId ?? payload.id ?? "").trim();
  if (!id) return { ok: false, error: "ID do lote é obrigatório." };
  const batch = findBatchById(batches, id);
  if (!batch) return { ok: false, error: `Lote não encontrado (${id}).` };
  const after: Batch = { ...batch, status: "concluido" };
  return { ok: true, proposal: { kind: "COMPLETE_BATCH", batchId: batch.id, after, affectedIngredients: [batch.name], missingInfo: [], warnings: [] } };
}

export function proposeDeleteBatch(payload: Record<string, unknown>, batches: Batch[]): { ok: true; proposal: DeleteBatchProposal } | { ok: false; error: string } {
  const id = String(payload.batchId ?? payload.id ?? "").trim();
  if (!id) return { ok: false, error: "ID do lote é obrigatório." };
  const batch = findBatchById(batches, id);
  if (!batch) return { ok: false, error: `Lote não encontrado (${id}).` };
  return { ok: true, proposal: { kind: "DELETE_BATCH", batchId: batch.id, batchName: batch.name, affectedIngredients: [batch.name], missingInfo: [], warnings: [], destructive: true } };
}

export function proposeUpdateInventory(payload: Record<string, unknown>, inventory: InventoryItem[]): { ok: true; proposal: UpdateInventoryProposal } | { ok: false; error: string } {
  const ref = (payload.item && typeof payload.item === "object" ? payload.item : payload) as Record<string, unknown>;
  const existing = findInventoryItemByRef(inventory, ref);
  if (!existing) return { ok: false, error: "Item de inventário não encontrado." };
  const patchRaw = (payload.patch && typeof payload.patch === "object" ? payload.patch : payload) as Record<string, unknown>;
  const after: InventoryItem = { ...existing };
  if (patchRaw.name !== undefined) { const n = String(patchRaw.name).trim(); if (!n) return { ok: false, error: "Nome do item não pode ser vazio." }; after.name = n; }
  if (patchRaw.amount !== undefined) { const a = numOr(patchRaw.amount, NaN); if (!Number.isFinite(a) || a < 0) return { ok: false, error: "Quantidade inválida." }; after.amount = a; }
  if (patchRaw.unit !== undefined) after.unit = String(patchRaw.unit);
  if (patchRaw.price !== undefined) after.price = Math.max(0, numOr(patchRaw.price, 0));
  if (patchRaw.minAmount !== undefined) after.minAmount = Math.max(0, numOr(patchRaw.minAmount, 0));
  if (patchRaw.alpha !== undefined) after.alpha = numOr(patchRaw.alpha, 0);
  if (patchRaw.potential !== undefined) after.potential = numOr(patchRaw.potential, 0);
  if (patchRaw.color !== undefined) after.color = numOr(patchRaw.color, 0);
  if (patchRaw.attenuation !== undefined) after.attenuation = numOr(patchRaw.attenuation, 0);
  return { ok: true, proposal: { kind: "UPDATE_INVENTORY", item: existing, before: existing, after, affectedIngredients: [existing.name], missingInfo: [], warnings: [] } };
}

export function proposeDeductInventory(payload: Record<string, unknown>, inventory: InventoryItem[]): { ok: true; proposal: DeductInventoryProposal } | { ok: false; error: string } {
  const ref = (payload.item && typeof payload.item === "object" ? payload.item : payload) as Record<string, unknown>;
  const existing = findInventoryItemByRef(inventory, ref);
  if (!existing) return { ok: false, error: "Item de inventário não encontrado." };
  const amount = numOr(payload.amount ?? payload.quantidade, NaN);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Quantidade a deduzir é obrigatória (maior que zero)." };
  if (amount > existing.amount) return { ok: false, error: `Quantidade insuficiente para "${existing.name}" (disponível: ${existing.amount} ${existing.unit}).` };
  return { ok: true, proposal: { kind: "DEDUCT_INVENTORY", itemId: existing.id, itemName: existing.name, amount, after: { ...existing, amount: Math.max(0, existing.amount - amount) }, affectedIngredients: [existing.name], missingInfo: [], warnings: [] } };
}

export function proposeDeleteInventory(payload: Record<string, unknown>, inventory: InventoryItem[]): { ok: true; proposal: DeleteInventoryProposal } | { ok: false; error: string } {
  const ref = (payload.item && typeof payload.item === "object" ? payload.item : payload) as Record<string, unknown>;
  const existing = findInventoryItemByRef(inventory, ref);
  if (!existing) return { ok: false, error: "Item de inventário não encontrado." };
  return { ok: true, proposal: { kind: "DELETE_INVENTORY", itemId: existing.id, itemName: existing.name, affectedIngredients: [existing.name], missingInfo: [], warnings: [], destructive: true } };
}

export function proposeCreateProfile(payload: Record<string, unknown>): { ok: true; proposal: CreateProfileProposal } | { ok: false; error: string; missingInfo?: string[] } {
  const raw = (payload.profile && typeof payload.profile === "object" ? payload.profile : payload) as Record<string, unknown>;
  const slug = parseProfileSlug(payload.slug ?? raw.slug);
  if (!slug) return { ok: false, error: "Tipo de perfil inválido (equipamento, mostura, fermentacao, agua ou estilos)." };
  const name = String(raw.name ?? raw.perfil ?? "").trim();
  if (!name) return { ok: false, error: "Nome do perfil é obrigatório.", missingInfo: ["nome do perfil"] };
  const existingList = readProfiles(slug);
  if (existingList.some(p => p.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `Já existe um perfil chamado "${name}".` };
  const profile: SavedProfile = { id: String(raw.id ?? uid()), name, values: (raw.values && typeof raw.values === "object") ? (raw.values as Record<string, string>) : {} };
  return { ok: true, proposal: { kind: "CREATE_PROFILE", slug, profile, affectedIngredients: [name], missingInfo: [], warnings: [] } };
}

export function proposeUpdateProfile(payload: Record<string, unknown>): { ok: true; proposal: UpdateProfileProposal } | { ok: false; error: string } {
  const raw = (payload.profile && typeof payload.profile === "object" ? payload.profile : payload) as Record<string, unknown>;
  const slug = parseProfileSlug(payload.slug ?? raw.slug);
  if (!slug) return { ok: false, error: "Tipo de perfil inválido (equipamento, mostura, fermentacao, agua ou estilos)." };
  const id = String(payload.profileId ?? raw.id ?? "").trim();
  if (!id) return { ok: false, error: "ID do perfil é obrigatório." };
  const existing = findProfileById(readProfiles(slug), id);
  if (!existing) return { ok: false, error: `Perfil não encontrado (${id}).` };
  const profile: SavedProfile = { ...existing };
  if (raw.name !== undefined) { const n = String(raw.name).trim(); if (n) profile.name = n; }
  if (raw.values !== undefined && raw.values && typeof raw.values === "object") profile.values = raw.values as Record<string, string>;
  if (raw.descricao !== undefined) profile.descricao = String(raw.descricao);
  return { ok: true, proposal: { kind: "UPDATE_PROFILE", slug, profileId: existing.id, profile, affectedIngredients: [profile.name], missingInfo: [], warnings: [] } };
}

export function proposeDeleteProfile(payload: Record<string, unknown>): { ok: true; proposal: DeleteProfileProposal } | { ok: false; error: string } {
  const raw = (payload.profile && typeof payload.profile === "object" ? payload.profile : payload) as Record<string, unknown>;
  const slug = parseProfileSlug(payload.slug ?? raw.slug);
  if (!slug) return { ok: false, error: "Tipo de perfil inválido (equipamento, mostura, fermentacao, agua ou estilos)." };
  const id = String(payload.profileId ?? raw.id ?? "").trim();
  if (!id) return { ok: false, error: "ID do perfil é obrigatório." };
  const existing = findProfileById(readProfiles(slug), id);
  if (!existing) return { ok: false, error: `Perfil não encontrado (${id}).` };
  return { ok: true, proposal: { kind: "DELETE_PROFILE", slug, profileId: existing.id, affectedIngredients: [existing.name], missingInfo: [], warnings: [], destructive: true } };
}

export function proposeTimerAction(payload: Record<string, unknown>, opts: { timers?: SyncedTimer[] } = {}): { ok: true; proposal: TimerActionProposal } | { ok: false; error: string } {
  const actionRaw = String(payload.action ?? payload.timerAction ?? payload.kind ?? "").trim().toUpperCase();
  if (!actionRaw) return { ok: false, error: "Ação de timer inválida." };
  const timers = opts.timers ?? readTimers();
  if (actionRaw === "CREATE_TIMER") {
    const name = String(payload.name ?? payload.timerName ?? "").trim();
    if (!name) return { ok: false, error: "Nome do timer é obrigatório." };
    const durationMs = numOr(payload.durationMs ?? payload.duration, NaN);
    if (!Number.isFinite(durationMs) || durationMs < 0) return { ok: false, error: "Duração do timer é obrigatória (em ms)." };
    const timer = createTimer({ id: String(payload.id ?? uid()), name, durationMs });
    return { ok: true, proposal: { kind: "CREATE_TIMER", timer, affectedIngredients: [name], missingInfo: [], warnings: [] } };
  }
  const timerId = String(payload.timerId ?? payload.id ?? "").trim();
  if (!timerId) return { ok: false, error: "ID do timer é obrigatório." };
  const timer = timers.find(t => t.id === timerId);
  if (!timer) return { ok: false, error: `Timer não encontrado (${timerId}).` };
  if (actionRaw === "START_TIMER") {
    try {
      const next = startTimer(timer);
      return { ok: true, proposal: { kind: "START_TIMER", timerId: timer.id, timer: next, affectedIngredients: [timer.name], missingInfo: [], warnings: [] } };
    } catch { return { ok: false, error: "Não foi possível iniciar o timer (estado inválido)." }; }
  }
  if (actionRaw === "PAUSE_TIMER") {
    try {
      const next = pauseTimer(timer);
      return { ok: true, proposal: { kind: "PAUSE_TIMER", timerId: timer.id, timer: next, affectedIngredients: [timer.name], missingInfo: [], warnings: [] } };
    } catch { return { ok: false, error: "Não foi possível pausar o timer (não está em execução)." }; }
  }
  if (actionRaw === "RESUME_TIMER") {
    try {
      const next = resumeTimer(timer);
      return { ok: true, proposal: { kind: "RESUME_TIMER", timerId: timer.id, timer: next, affectedIngredients: [timer.name], missingInfo: [], warnings: [] } };
    } catch { return { ok: false, error: "Não foi possível retomar o timer (não está pausado)." }; }
  }
  if (actionRaw === "RESET_TIMER") {
    const next: SyncedTimer = { ...timer, status: "idle", startedAt: null, pausedAt: null, expectedEndAt: null, accumulatedMs: 0 };
    return { ok: true, proposal: { kind: "RESET_TIMER", timerId: timer.id, timer: next, affectedIngredients: [timer.name], missingInfo: [], warnings: [] } };
  }
  return { ok: true, proposal: { kind: "DELETE_TIMER", timerId: timer.id, timer, affectedIngredients: [timer.name], missingInfo: [], warnings: [], destructive: true } };
}

export function proposeNavigate(payload: Record<string, unknown>): { ok: true; proposal: NavigateProposal } | { ok: false; error: string } {
  const route = String(payload.route ?? payload.path ?? payload.url ?? "").trim();
  if (!route) return { ok: false, error: "Rota é obrigatória." };
  if (!isValidAppRoute(route)) return { ok: false, error: `Rota inválida: ${route}` };
  return { ok: true, proposal: { kind: "NAVIGATE", route, path: route } };
}

export function applyProposal(proposal: Proposal, state: CopilotApplyState): CopilotApplyResult {
  try {
    let recipes = [...state.recipes];
    let inventory = [...state.inventory];
    let batches: Batch[] | undefined = state.batches ? [...state.batches] : undefined;
    let profiles: Record<string, SavedProfile[]> | undefined = state.profiles ? { ...state.profiles } : undefined;
    let timers: SyncedTimer[] | undefined = state.timers ? [...state.timers] : undefined;

    switch (proposal.kind) {
      case "CREATE_RECIPE": {
        if (recipes.some(r => r.id === proposal.recipe.id)) return { ok: false, error: "Já existe uma receita com este ID." };
        recipes.push(proposal.recipe);
        break;
      }
      case "UPDATE_RECIPE": {
        const idx = recipes.findIndex(r => r.id === proposal.recipe.id);
        if (idx < 0) return { ok: false, error: "Receita não encontrada para atualização." };
        recipes[idx] = proposal.recipe;
        break;
      }
      case "ADD_INVENTORY": {
        const existing = inventory.find(i => i.kind === proposal.after.kind && i.name.toLowerCase() === proposal.after.name.toLowerCase());
        if (existing) {
          const idx = inventory.findIndex(i => i.id === existing.id);
          inventory[idx] = proposal.after;
        } else {
          inventory = [proposal.after, ...inventory];
        }
        break;
      }
      case "SUGGEST_RECIPES":
      case "RUN_BATCH_DIAGNOSTICS":
      case "OPTIMIZE_RECIPE_COST":
        break;
      case "DUPLICATE_RECIPE": {
        if (recipes.some(r => r.id === proposal.after.id)) return { ok: false, error: "Já existe uma receita com este ID." };
        recipes.push(proposal.after);
        break;
      }
      case "DELETE_RECIPE": {
        recipes = recipes.filter(r => r.id !== proposal.recipeId);
        if (batches) batches = batches.filter(b => b.recipeId !== proposal.recipeId);
        break;
      }
      case "SCALE_RECIPE": {
        const idx = recipes.findIndex(r => r.id === proposal.recipeId);
        if (idx < 0) return { ok: false, error: "Receita não encontrada para escala." };
        recipes[idx] = proposal.after;
        break;
      }
      case "CREATE_BATCH": {
        if (!batches) batches = [];
        batches.push(proposal.batch);
        break;
      }
      case "UPDATE_BATCH": {
        if (!batches) return { ok: false, error: "Lote não encontrado para atualização." };
        const idx = batches.findIndex(b => b.id === proposal.batchId);
        if (idx < 0) return { ok: false, error: "Lote não encontrado para atualização." };
        batches[idx] = proposal.after;
        break;
      }
      case "COMPLETE_BATCH": {
        if (!batches) return { ok: false, error: "Lote não encontrado para conclusão." };
        const idx = batches.findIndex(b => b.id === proposal.batchId);
        if (idx < 0) return { ok: false, error: "Lote não encontrado para conclusão." };
        batches[idx] = { ...batches[idx], status: "concluido" };
        break;
      }
      case "DELETE_BATCH": {
        if (batches) batches = batches.filter(b => b.id !== proposal.batchId);
        break;
      }
      case "UPDATE_INVENTORY": {
        const idx = inventory.findIndex(i => i.id === proposal.item.id);
        if (idx < 0) return { ok: false, error: "Item de inventário não encontrado para atualização." };
        inventory[idx] = proposal.after;
        break;
      }
      case "DEDUCT_INVENTORY": {
        const idx = inventory.findIndex(i => i.id === proposal.itemId);
        if (idx < 0) return { ok: false, error: "Item de inventário não encontrado para baixa." };
        inventory[idx] = { ...inventory[idx], amount: Math.max(0, inventory[idx].amount - proposal.amount) };
        break;
      }
      case "DELETE_INVENTORY": {
        inventory = inventory.filter(i => i.id !== proposal.itemId);
        break;
      }
      case "CREATE_PROFILE": {
        if (!profiles) profiles = {};
        profiles[proposal.slug] = [...(profiles[proposal.slug] ?? []), proposal.profile];
        break;
      }
      case "UPDATE_PROFILE": {
        if (!profiles || !profiles[proposal.slug]) return { ok: false, error: "Perfil não encontrado para atualização." };
        const list = profiles[proposal.slug];
        const idx = list.findIndex(p => p.id === proposal.profileId);
        if (idx < 0) return { ok: false, error: "Perfil não encontrado para atualização." };
        list[idx] = proposal.profile;
        break;
      }
      case "DELETE_PROFILE": {
        if (!profiles || !profiles[proposal.slug]) return { ok: false, error: "Perfil não encontrado para exclusão." };
        profiles[proposal.slug] = (profiles[proposal.slug] ?? []).filter(p => p.id !== proposal.profileId);
        break;
      }
      case "CREATE_TIMER": {
        if (!timers) timers = [];
        timers.push(proposal.timer);
        break;
      }
      case "START_TIMER":
      case "PAUSE_TIMER":
      case "RESUME_TIMER":
      case "RESET_TIMER": {
        if (!timers) return { ok: false, error: "Timer não encontrado." };
        const idx = timers.findIndex(t => t.id === proposal.timerId);
        if (idx < 0) return { ok: false, error: "Timer não encontrado." };
        timers[idx] = proposal.timer;
        break;
      }
      case "DELETE_TIMER": {
        if (timers) timers = timers.filter(t => t.id !== proposal.timerId);
        break;
      }
      case "NAVIGATE":
        break;
    }
    return { ok: true, recipes, inventory, batches, profiles, timers, message: messageForProposal(proposal) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Falha ao aplicar proposta." };
  }
}
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidates = [fenced ? fenced[1].trim() : null, trimmed.startsWith("{") ? trimmed : null, trimmed.match(/\{[\s\S]*\}/)?.[0] ?? null].filter(Boolean) as string[];
  for (const c of candidates) {
    try { const parsed = JSON.parse(c) as unknown; return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null; } catch { /* try next */ }
  }
  return null;
}

const normalizeIntentText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const GREETING_SEGMENT_RE =
  /^(?:oi|ola|bom dia|boa tarde|boa noite|e ai|opa|fala|salve|hello|hi|hey|tudo bem|tudo bom|td bem|td bom|como vai|como voce esta|como vc esta|beleza|joia|obrigado|obrigada|muito obrigado|muito obrigada|valeu|ate mais|tchau|amigo|pessoal|galera|copiloto|assistente|cervejeiro|por ai|com voce|com vc)\b[\s!?,.;:-]*/;

function stripGreetingSegments(normalized: string): string {
  let rest = normalized.replace(/^[\s!?,.;:-]+/, "");
  let changed = true;
  while (changed && rest.length > 0) {
    const next = rest.replace(GREETING_SEGMENT_RE, "").replace(/^[\s!?,.;:-]+/, "");
    changed = next !== rest;
    rest = next;
  }
  return rest.trim();
}

export function isPureGreeting(text: string): boolean {
  const normalized = normalizeIntentText(text);
  if (!normalized) return false;
  return stripGreetingSegments(normalized) === "";
}

const INVENTORY_MENTION_RE =
  /\b(inventario|estoque|ingredientes disponiveis|ingredientes que tenho|ingredientes tenho|que ingredientes|quais ingredientes|meus ingredientes|usando meu estoque|com meu estoque|usando o estoque|com o que tenho|tenho.*suficiente|falta.*ingrediente|lista de compras|preciso comprar|validade.*lupulo|lupulos sem validade|preco.*estoque)\b/;

const RECIPE_TARGET_RE =
  /\b(minha receita|minhas receitas|essa receita|esta receita|nesta receita|nessa receita|da receita|na receita|minha cerveja|meu lote|apa da casa|cadastrada|cadastradas)\b/;

const ANAPHORA_RE = /\b(dela|nela|disso|desse|dessa|desta|deste|nessa|nesse|nesta|neste)\b/;

const CONCEPTUAL_QUESTION_RE =
  /^(?:(?:e|mas|entao)\s+)?(como|por que|porque|qual|quais|o que|onde|quando|para que|pra que|posso|devo|me explique|explique)\b/;

const NEGATED_MUTATION_RE =
  /\b(nao|sem)\s+(crie|criar|cria|salve|salvar|salva|gere|gerar|monte|montar|adicione|adicionar|altere|alterar|edite|editar|desenvolva|desenvolver)\b/;

const CREATION_COMMAND_RE =
  /\b(crie|criar|cria|gere|gerar|gera|monte|montar|monta|elabore|elaborar|cadastre|cadastrar|cadastra|salve|salvar|salva|desenvolva|desenvolver|formule|formular|create|generate|build|save)\b/;

const EXPLICIT_WANT_CREATE_RE =
  /\b(quero|gostaria de|preciso|vamos)\s+(criar|montar|desenvolver|elaborar|fazer|produzir)\s+(uma\s+|um\s+)?(nova\s+|novo\s+)?(receita|cerveja|ipa|apa|neipa|lager|pilsen|pilsner|stout|porter|weiss|weizen|witbier|saison|bitter|pale ale|lote)\b/;

const UPDATE_COMMAND_RE =
  /\b(altere|alterar|altera|edite|editar|edita|atualize|atualizar|atualiza|modifique|modificar|mude|mudar|ajuste|ajustar|corrija|corrigir|substitua|substituir|remova|remover|update|edit|modify|change|adjust)\b/;

const INVENTORY_MUTATION_RE =
  /\b(adicione|adicionar|adiciona|cadastre|cadastrar|cadastra|registre|registrar|coloque|colocar|insira|inserir|comprei|some|somar|remova|remover|deduza|deduzir|baixe|dar baixa|add|register)\b/;

const ANALYSIS_VERB_RE =
  /\b(analise|analisar|avalie|avaliar|verifique|verificar|cheque|checar|revise|revisar|compare|comparar|liste|listar|mostre|mostrar|filtre|filtrar|melhorar|melhorias|desequilibrio|dentro do estilo|dentro do bjcp|fora do estilo|compatibilidade)\b/;

const CALCULATOR_COMMAND_RE =
  /\b(calcule|calcular|calcula|use a calculadora|execute a calculadora|converter|converta)\b/;

const RECIPE_SUGGESTION_RE =
  /\b(sugira|sugerir|sugestao|sugestões|receitas.*inventario|receitas.*estoque|o que.*fazer.*com|posso fazer|o que posso|recomende|recomendar|receitas.*disponiveis|com.*meu.*estoque)\b/;

const BATCH_DIAGNOSTICS_RE =
  /\b(diagnostico|diagnosticos|analise.*lote|analise.*fermentacao|como.*esta.*lote|problema.*fermentacao|lote.*parado|fermentacao.*lenta|estagnou|temperatura.*lote|gravidade.*lote)\b/;

const COST_OPTIMIZATION_RE =
  /\b(otimize|otimizar|otimizacao|reduza custo|reduzir custo|economizar|mais barato|otimiz(ar|e) o custo|custo.*otimiz|custo.*reduz)\b/;

function getActiveTaskWindow(previousMessages: CopilotChatMessage[]): CopilotChatMessage[] {
  let startIndex = 0;
  for (let i = 0; i < previousMessages.length; i++) {
    const msg = previousMessages[i];
    if (msg.role === "user" && isPureGreeting(msg.content)) {
      startIndex = i + 1;
    }
  }
  return previousMessages.slice(startIndex);
}

function isContinuationCue(text: string, previousMessages: CopilotChatMessage[]): boolean {
  const activeWindow = getActiveTaskWindow(previousMessages);
  if (activeWindow.length === 0) return false;
  const lastModel = [...activeWindow].reverse().find((m) => m.role === "model");
  if (!lastModel) return false;

  const isCollectingInfo =
    lastModel.content.includes("Não foi possível preparar") ||
    lastModel.content.includes("Responda com as informações necessárias") ||
    lastModel.content.includes("Faltam:") ||
    lastModel.content.trim().endsWith("?");

  const isShortReply = text.split(/\s+/).length <= 16 && !CONCEPTUAL_QUESTION_RE.test(text);
  const hasFollowUpPhrase =
    ANAPHORA_RE.test(text) ||
    /^(sim|pode|confirmo|ok|beleza|fechado|isso|exato|use|coloque|adicione|aumente|diminua|reduza|troque|mude)\b/.test(text);

  return (isCollectingInfo && isShortReply) || hasFollowUpPhrase;
}

export function classifyCopilotIntent(
  userText: string,
  previousMessages: CopilotChatMessage[] = [],
  opts: { hasImage?: boolean } = {},
): CopilotIntent {
  const rawNormalized = normalizeIntentText(userText);
  if (!rawNormalized) {
    return {
      kind: opts.hasImage ? "general_question" : "unclear",
      needsRecipes: false,
      needsInventory: false,
      needsBjcp: false,
      needsCalculators: false,
      needsSettings: false,
      allowMutation: false,
      isolatedHistory: false,
    };
  }

  if (isPureGreeting(rawNormalized)) {
    return {
      kind: "greeting",
      needsRecipes: false,
      needsInventory: false,
      needsBjcp: false,
      needsCalculators: false,
      needsSettings: false,
      allowMutation: false,
      isolatedHistory: true,
    };
  }

  const text = stripGreetingSegments(rawNormalized) || rawNormalized;
  const hasNegatedMutation = NEGATED_MUTATION_RE.test(text);
  const mentionsInventory = INVENTORY_MENTION_RE.test(text);
  const mentionsRecipeTarget = RECIPE_TARGET_RE.test(text);
  const mentionsBjcp = /\b(bjcp|diretriz|diretrizes|dentro do estilo|fora do estilo)\b/.test(text);
  const mentionsRecipeOrStyleNoun =
    /\b(receita|receitas|cerveja|ipa|apa|neipa|lager|pilsen|pilsner|stout|porter|weiss|weizen|witbier|saison|bitter|pale ale|amber|red ale|blonde|tripel|dubbel|quadrupel|bock|kolsch|marzen|lote)\b/.test(text);
  const isConceptual =
    CONCEPTUAL_QUESTION_RE.test(text) &&
    !/\b(no app|no brewcraft|para mim|pra mim|e salve|salva)\b/.test(text);

  // 1. Explicit inventory mutation ("adicione 5 kg de malte no inventário")
  if (
    !hasNegatedMutation &&
    INVENTORY_MUTATION_RE.test(text) &&
    (/\b(inventario|estoque)\b/.test(text) || /\bcomprei\b/.test(text))
  ) {
    return {
      kind: "inventory_mutation",
      needsRecipes: mentionsRecipeTarget,
      needsInventory: true,
      needsBjcp: false,
      needsCalculators: false,
      needsSettings: true,
      allowMutation: true,
      isolatedHistory: false,
    };
  }

  // 2. Explicit recipe update ("altere/corrija/atualize minha receita...")
  if (
    !hasNegatedMutation &&
    !isConceptual &&
    UPDATE_COMMAND_RE.test(text) &&
    (mentionsRecipeTarget || mentionsRecipeOrStyleNoun || ANAPHORA_RE.test(text))
  ) {
    return {
      kind: "recipe_update",
      needsRecipes: true,
      needsInventory: mentionsInventory,
      needsBjcp: true,
      needsCalculators: false,
      needsSettings: true,
      allowMutation: true,
      isolatedHistory: false,
    };
  }

  // 3. Explicit recipe creation ("crie uma APA de 20L", "monte uma receita", "quero desenvolver uma nova cerveja")
  const wantsRecipeCreation =
    !hasNegatedMutation &&
    !isConceptual &&
    ((CREATION_COMMAND_RE.test(text) && (mentionsRecipeOrStyleNoun || /\b\d+\s*(l|litros?)\b/.test(text))) ||
      /\b(faca|fazer|faz)\s+(uma|um|essa|esta|a)\s+(nova\s+)?(receita|cerveja)\b/.test(text) ||
      EXPLICIT_WANT_CREATE_RE.test(text));

  if (wantsRecipeCreation) {
    const basedOnExistingRecipe = /\b(baseada na minha|a partir da minha|parecida com minha|copia da minha)\b/.test(text);
    return {
      kind: "recipe_creation",
      needsRecipes: basedOnExistingRecipe,
      needsInventory: mentionsInventory,
      needsBjcp: true,
      needsCalculators: false,
      needsSettings: true,
      allowMutation: true,
      isolatedHistory: false,
    };
  }

  // 4. Explicit inventory query ("Quais ingredientes tenho?", "Tenho malte suficiente para esta receita?")
  if (mentionsInventory) {
    return {
      kind: "inventory_query",
      needsRecipes: mentionsRecipeTarget || /\bsuficiente\s+para\b/.test(text),
      needsInventory: true,
      needsBjcp: false,
      needsCalculators: false,
      needsSettings: mentionsRecipeTarget,
      allowMutation: false,
      isolatedHistory: false,
    };
  }

  // 5. Explicit recipe analysis / consultation ("Analise minha receita", "Minha receita está dentro do BJCP?")
  const asksRecipeAnalysis =
    mentionsRecipeTarget ||
    (ANALYSIS_VERB_RE.test(text) && (mentionsRecipeOrStyleNoun || ANAPHORA_RE.test(text))) ||
    /\b(quais receitas|quantas receitas|receitas com abv|receitas acima|receitas abaixo)\b/.test(text);

  if (asksRecipeAnalysis) {
    return {
      kind: "recipe_analysis",
      needsRecipes: true,
      needsInventory: mentionsInventory,
      needsBjcp: true,
      needsCalculators: false,
      needsSettings: true,
      allowMutation: false,
      isolatedHistory: false,
    };
  }

  // 6. Explicit calculator request
  if (CALCULATOR_COMMAND_RE.test(text)) {
    return {
      kind: "calculator",
      needsRecipes: mentionsRecipeTarget || ANAPHORA_RE.test(text),
      needsInventory: false,
      needsBjcp: false,
      needsCalculators: true,
      needsSettings: true,
      allowMutation: false,
      isolatedHistory: false,
    };
  }

  // 7. Recipe suggestion from inventory ("sugira receitas", "o que posso fazer com meu estoque")
  if (RECIPE_SUGGESTION_RE.test(text)) {
    return {
      kind: "recipe_suggestion",
      needsRecipes: false,
      needsInventory: true,
      needsBjcp: false,
      needsCalculators: false,
      needsSettings: true,
      allowMutation: false,
      isolatedHistory: false,
    };
  }

  // 8. Batch diagnostics ("diagnostico do lote", "analise a fermentacao")
  if (BATCH_DIAGNOSTICS_RE.test(text)) {
    return {
      kind: "batch_diagnostics",
      needsRecipes: true,
      needsInventory: false,
      needsBjcp: false,
      needsCalculators: false,
      needsSettings: true,
      allowMutation: false,
      isolatedHistory: false,
    };
  }

  // 9. Cost optimization ("otimize o custo", "reduza custo da receita")
  if (COST_OPTIMIZATION_RE.test(text)) {
    return {
      kind: "cost_optimization",
      needsRecipes: true,
      needsInventory: true,
      needsBjcp: false,
      needsCalculators: false,
      needsSettings: true,
      allowMutation: false,
      isolatedHistory: false,
    };
  }

  // 10. Follow-up / continuation of active multi-turn task (not a standalone conceptual question)
  if (isContinuationCue(text, previousMessages)) {
    const activeWindow = getActiveTaskWindow(previousMessages);
    const activeUserHistory = activeWindow
      .filter((m) => m.role === "user")
      .map((m) => normalizeIntentText(m.content))
      .join(" ");

    const activeNeedsInventory = INVENTORY_MENTION_RE.test(activeUserHistory) || mentionsInventory;
    const activeNeedsRecipes =
      RECIPE_TARGET_RE.test(activeUserHistory) ||
      ANALYSIS_VERB_RE.test(activeUserHistory) ||
      UPDATE_COMMAND_RE.test(activeUserHistory);
    const activeIsCreationOrMutation =
      CREATION_COMMAND_RE.test(activeUserHistory) ||
      EXPLICIT_WANT_CREATE_RE.test(activeUserHistory) ||
      UPDATE_COMMAND_RE.test(activeUserHistory) ||
      INVENTORY_MUTATION_RE.test(activeUserHistory);

    return {
      kind: "task_continuation",
      needsRecipes: activeNeedsRecipes,
      needsInventory: activeNeedsInventory,
      needsBjcp: activeNeedsRecipes || activeIsCreationOrMutation || mentionsBjcp,
      needsCalculators: CALCULATOR_COMMAND_RE.test(activeUserHistory),
      needsSettings: activeNeedsRecipes || activeIsCreationOrMutation,
      allowMutation: activeIsCreationOrMutation && !hasNegatedMutation,
      isolatedHistory: false,
    };
  }

  // 11. General technical/brewing question ("O que é OG?", "Como fazer uma IPA?", etc.)
  if (
    isConceptual ||
    hasNegatedMutation ||
    mentionsBjcp ||
    /\b(og|fg|abv|ibu|ebc|srm|mostura|fermentacao|lupulo|malte|levedura|brassagem|dry hop|priming|carbonatacao|agua|ph|estilo|cerveja)\b/.test(text)
  ) {
    return {
      kind: "general_question",
      needsRecipes: false,
      needsInventory: false,
      needsBjcp: mentionsBjcp,
      needsCalculators: false,
      needsSettings: false,
      allowMutation: false,
      isolatedHistory: !ANAPHORA_RE.test(text),
    };
  }

  return {
    kind: "unclear",
    needsRecipes: false,
    needsInventory: false,
    needsBjcp: false,
    needsCalculators: false,
    needsSettings: false,
    allowMutation: false,
    isolatedHistory: true,
  };
}

export function prepareCopilotTurn(
  userText: string,
  previousMessages: CopilotChatMessage[],
  tools: CopilotTools,
  opts: { hasImage?: boolean; currentUserMessage?: CopilotChatMessage } = {},
): CopilotTurnPlan {
  const intent = classifyCopilotIntent(userText, previousMessages, { hasImage: opts.hasImage });
  const currentMessage: CopilotChatMessage = opts.currentUserMessage ?? {
    role: "user",
    content: userText,
  };

  const messagesForModel = intent.isolatedHistory
    ? [currentMessage]
    : [...getActiveTaskWindow(previousMessages), currentMessage];

  const consultedTools = {
    recipes: intent.needsRecipes,
    inventory: intent.needsInventory,
    bjcpStyles: intent.needsBjcp,
    calculators: intent.needsCalculators,
    settings: intent.needsSettings,
  };

  const needsAnyContext =
    consultedTools.recipes ||
    consultedTools.inventory ||
    consultedTools.bjcpStyles ||
    consultedTools.calculators ||
    consultedTools.settings;

  if (!needsAnyContext) {
    return {
      intent,
      context: undefined,
      messagesForModel,
      consultedTools,
    };
  }

  const recipes = consultedTools.recipes ? tools.getRecipes() : [];
  const inventory = consultedTools.inventory ? tools.getInventory() : [];
  const settings = consultedTools.settings || consultedTools.recipes ? tools.getSettings() : defaultSettings;

  const context = buildCopilotContext(
    { recipes, inventory, settings },
    {
      recipes: consultedTools.recipes,
      inventory: consultedTools.inventory,
      bjcpStyles: consultedTools.bjcpStyles,
      calculators: consultedTools.calculators,
      settings: consultedTools.settings,
    },
  );

  return {
    intent,
    context,
    messagesForModel,
    consultedTools,
  };
}

export function shouldAllowCopilotMutation(
  userText: string,
  previousMessages: Array<{ role: string; content: string }>,
  actionKind: string,
): boolean {
  const kind = actionKind.toUpperCase();
  const isCreate = kind === "PROPOSE_CREATE_RECIPE" || kind === "CREATE_RECIPE";
  const isUpdate = kind === "PROPOSE_UPDATE_RECIPE" || kind === "UPDATE_RECIPE";
  const isInventory = kind === "PROPOSE_ADD_INVENTORY" || kind === "ADD_INVENTORY";
  const isSetting = kind === "UPDATE_SETTING";
  const isNewMutation =
    kind === "PROPOSE_DUPLICATE_RECIPE" || kind === "DUPLICATE_RECIPE" ||
    kind === "PROPOSE_DELETE_RECIPE" || kind === "DELETE_RECIPE" ||
    kind === "PROPOSE_SCALE_RECIPE" || kind === "SCALE_RECIPE" ||
    kind === "PROPOSE_CREATE_BATCH" || kind === "CREATE_BATCH" ||
    kind === "PROPOSE_UPDATE_BATCH" || kind === "UPDATE_BATCH" ||
    kind === "PROPOSE_COMPLETE_BATCH" || kind === "COMPLETE_BATCH" ||
    kind === "PROPOSE_DELETE_BATCH" || kind === "DELETE_BATCH" ||
    kind === "PROPOSE_UPDATE_INVENTORY" || kind === "UPDATE_INVENTORY" ||
    kind === "PROPOSE_DEDUCT_INVENTORY" || kind === "DEDUCT_INVENTORY" ||
    kind === "PROPOSE_DELETE_INVENTORY" || kind === "DELETE_INVENTORY" ||
    kind === "PROPOSE_CREATE_PROFILE" || kind === "CREATE_PROFILE" ||
    kind === "PROPOSE_UPDATE_PROFILE" || kind === "UPDATE_PROFILE" ||
    kind === "PROPOSE_DELETE_PROFILE" || kind === "DELETE_PROFILE" ||
    kind === "PROPOSE_CREATE_TIMER" || kind === "CREATE_TIMER" ||
    kind === "PROPOSE_START_TIMER" || kind === "START_TIMER" ||
    kind === "PROPOSE_PAUSE_TIMER" || kind === "PAUSE_TIMER" ||
    kind === "PROPOSE_RESUME_TIMER" || kind === "RESUME_TIMER" ||
    kind === "PROPOSE_RESET_TIMER" || kind === "RESET_TIMER" ||
    kind === "PROPOSE_DELETE_TIMER" || kind === "DELETE_TIMER" ||
    kind === "PROPOSE_NAVIGATE" || kind === "NAVIGATE";

  const text = normalizeIntentText(userText);
  if (!text) return false;
  if (isPureGreeting(text)) return false;

  if (isSetting) {
    return /\b(configuracao|configuracoes|setting|settings|unidade|unidades|eficiencia|idioma|tema|moeda|formula)\b/.test(text);
  }
  if (!isCreate && !isUpdate && !isInventory && !isNewMutation) return true;

  // Negação explícita de ação (ex.: "não crie receita", "sem salvar")
  if (NEGATED_MUTATION_RE.test(text)) {
    return false;
  }

  // Cancelamento em follow-up
  if (/^(cancelar|cancela|nao|deixa|esqueca|esquece|abortar)$/.test(text)) {
    return false;
  }

  // Novas ações de mutação/exceção (duplicar, remover, criar lote, timers, perfis, navegação)
  if (isNewMutation) return true;

  // Perguntas conceituais ("como fazer", "como criar", "o que posso fazer") não são comandos de mutação
  const isConceptualQuestion =
    /^(como|por que|porque|qual|quais|o que|onde|quando)\s+(fazer|criar|montar|editar|calcular|posso fazer|devo fazer|e|significa)\b/.test(text);
  if (isConceptualQuestion && !/\b(no app|no brewcraft|para mim|pra mim|e salve|salva)\b/.test(text)) {
    return false;
  }

  if (isCreate) {
    if (
      /\b(crie|criar|cria|gere|gerar|gera|monte|montar|monta|elabore|elaborar|cadastre|cadastrar|cadastra|salve|salvar|salva|desenvolva|desenvolver|create|generate|build|save)\b/.test(text)
    ) {
      return true;
    }
    if (/\b(faca|fazer|faz)\s+(uma|um|essa|esta|a)\s+(nova\s+)?(receita|cerveja)\b/.test(text)) {
      return true;
    }
    if (EXPLICIT_WANT_CREATE_RE.test(text)) {
      return true;
    }
  }

  if (isUpdate) {
    if (UPDATE_COMMAND_RE.test(text) || /\b(adicione|adicionar)\b/.test(text)) {
      return true;
    }
  }

  if (isInventory) {
    if (/\b(adicione|adicionar|adiciona|cadastre|cadastrar|cadastra|registre|registrar|coloque|colocar|insira|inserir|comprei|some|somar|add|register)\b/.test(text)) {
      return true;
    }
  }

  // Continuação de coleta de dados após proposta incompleta na última resposta do assistente
  // (somente se a mensagem atual não for uma pergunta conceitual solta)
  if (!CONCEPTUAL_QUESTION_RE.test(text)) {
    const activeWindow = getActiveTaskWindow(
      previousMessages.map((m) => ({
        role: m.role === "model" ? "model" : m.role === "system" ? "system" : "user",
        content: m.content,
      })),
    );
    const lastModel = [...activeWindow].reverse().find((m) => m.role === "model");
    if (
      lastModel &&
      (lastModel.content.includes("Não foi possível preparar") ||
        lastModel.content.includes("Responda com as informações necessárias") ||
        lastModel.content.includes("Faltam:"))
    ) {
      return true;
    }
  }

  return false;
}
