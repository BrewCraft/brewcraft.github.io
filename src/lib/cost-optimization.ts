import type {
  CatalogFermentable,
  CatalogHop,
  CatalogYeast,
  CatalogMisc,
  fermentables,
  hops,
  yeasts,
  miscs,
} from "./catalog";
import type {
  Recipe,
  RecipeFermentable,
  RecipeHop,
  RecipeYeast,
  RecipeMisc,
  Equipment,
} from "./recipe-calc";
import {
  recipeStats,
  originalGravity,
  finalGravity,
  recipeIbu,
  recipeSrm,
  recipeCost,
  volumes,
} from "./recipe-calc";

export type IngredientCategory = "fermentable" | "hop" | "yeast" | "misc";

export type RecipeIngredient = RecipeFermentable | RecipeHop | RecipeYeast | RecipeMisc;

export interface SubstitutionCandidate {
  catalogItem: CatalogFermentable | CatalogHop | CatalogYeast | CatalogMisc;
  score: number;
  sensorySimilarity: number;
  costSavings: number;
  availability: number;
  processImpact: number;
  reasoning: string[];
}

export interface SubstitutionWeights {
  sensorySimilarity: number;
  costSavings: number;
  availability: number;
  processImpact: number;
}

export interface Substitution {
  originalId: string;
  originalName: string;
  category: IngredientCategory;
  candidate: SubstitutionCandidate;
  newAmount?: number;
  newUnit?: string;
}

export interface OptimizationOptions {
  maxCostIncrease?: number;
  maxSubstitutions?: number;
  preserveStyle?: boolean;
  allowedCategories?: IngredientCategory[];
  weights?: SubstitutionWeights;
}

export interface CostBreakdown {
  fermentables: number;
  hops: number;
  yeasts: number;
  miscs: number;
  total: number;
}

export interface CostAnalysisResult {
  totalCost: number;
  costPerLiter: number;
  costBreakdown: CostBreakdown;
  savingsFromInventory: number;
  potentialSavings: number;
  substitutionCandidates: SubstitutionCandidate[];
}

export interface SubstitutionPreview {
  recipe: Recipe;
  estimatedStats: {
    og: number;
    fg: number;
    abv: number;
    ibu: number;
    srm: number;
    cost: CostBreakdown;
    costPerLiter: number;
  };
  changes: Array<{
    type: "substituted" | "amount_changed";
    ingredientName: string;
    category: IngredientCategory;
    originalValue: string;
    newValue: string;
  }>;
}

export interface CostOptimizationResult {
  optimizedRecipe: Recipe;
  substitutions: Substitution[];
  savings: number;
  originalCost: number;
  optimizedCost: number;
  statsComparison: {
    og: { original: number; optimized: number };
    fg: { original: number; optimized: number };
    abv: { original: number; optimized: number };
    ibu: { original: number; optimized: number };
    srm: { original: number; optimized: number };
  };
}

const DEFAULT_WEIGHTS: SubstitutionWeights = {
  sensorySimilarity: 0.4,
  costSavings: 0.3,
  availability: 0.2,
  processImpact: 0.1,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalize(value: number, min: number, max: number): number {
  if (max === min) return 0.5;
  return clamp((value - min) / (max - min), 0, 1);
}

function getFermentableTypeCategory(type: string): "base" | "specialty" | "roasted" | "adjunct" | "extract" | "sugar" {
  const t = type.toLowerCase();
  if (t === "grao") {
    return "base";
  }
  if (t === "extrato") return "extract";
  if (t === "acucar") return "sugar";
  if (t === "adjunto") return "adjunct";
  return "specialty";
}

function getHopFlavorProfile(profile: string): string[] {
  const p = profile.toLowerCase();
  const profiles: string[] = [];
  if (p.includes("cítric") || p.includes("citrus") || p.includes("toranja") || p.includes("laranja") || p.includes("tangerina") || p.includes("limão") || p.includes("lima") || p.includes("grapefruit")) profiles.push("citrus");
  if (p.includes("pinho") || p.includes("pine") || p.includes("resinoso") || p.includes("resin") || p.includes("dank")) profiles.push("pine");
  if (p.includes("floral") || p.includes("flor")) profiles.push("floral");
  if (p.includes("herbal") || p.includes("herb") || p.includes("erva") || p.includes("menta") || p.includes("mint") || p.includes("dill") || p.includes("endro")) profiles.push("herbal");
  if (p.includes("terroso") || p.includes("earthy") || p.includes("amadeirado") || p.includes("wood") || p.includes("terra")) profiles.push("earthy");
  if (p.includes("frutas tropicais") || p.includes("tropical") || p.includes("manga") || p.includes("maracujá") || p.includes("abacaxi") || p.includes("pêssego") || p.includes("mirtilo") || p.includes("blueberry") || p.includes("lichia") || p.includes("melão") || p.includes("melancia") || p.includes("pera")) profiles.push("tropical");
  if (p.includes("uva") || p.includes("wine") || p.includes("vinho") || p.includes("sauvignon")) profiles.push("wine");
  if (p.includes("coco") || p.includes("coconut")) profiles.push("coconut");
  if (p.includes("picante") || p.includes("spicy") || p.includes("pimenta")) profiles.push("spicy");
  return profiles.length ? profiles : ["neutral"];
}

function getYeastTypeCategory(type: string | undefined): "ale" | "lager" | "wild" | "hybrid" | "bacteria" {
  if (!type) return "ale";
  const t = type.toLowerCase();
  if (t === "lager") return "lager";
  if (t === "selvagem" || t === "wild") return "wild";
  if (t === "híbrida" || t === "hybrid") return "hybrid";
  if (t === "bactéria" || t === "bacteria") return "bacteria";
  return "ale";
}

function parseFlocculation(flocculation: string | undefined): number {
  if (!flocculation) return 0.5;
  const f = flocculation.toLowerCase();
  if (f.includes("muito alta") || f === "very high") return 1;
  if (f.includes("alta") || f === "high") return 0.8;
  if (f.includes("média-alta") || f === "medium-high") return 0.7;
  if (f.includes("média") || f === "medium") return 0.5;
  if (f.includes("baixa") || f === "low") return 0.3;
  return 0.5;
}

function getIngredientId(ingredient: RecipeIngredient): string {
  return ingredient.id;
}

function getIngredientName(ingredient: RecipeIngredient): string {
  return ingredient.name;
}

export function findSubstitutes(
  ingredient: RecipeFermentable | RecipeHop | RecipeYeast,
  catalog: (CatalogFermentable | CatalogHop | CatalogYeast | CatalogMisc)[],
  maxResults: number = 5
): SubstitutionCandidate[] {
  const candidates: SubstitutionCandidate[] = [];

  if ("potential" in ingredient && "color" in ingredient && "type" in ingredient) {
    const ferm = ingredient as RecipeFermentable;
    const fermCatalog = catalog.filter((c): c is CatalogFermentable => "potential" in c && "color" in c && "type" in c);

    for (const cat of fermCatalog) {
      if (cat.name === ferm.name) continue;

      const originalTypeCat = getFermentableTypeCategory(ferm.type);
      const candidateTypeCat = getFermentableTypeCategory(cat.type);

      let sensoryScore = 0;
      const reasoning: string[] = [];

      if (originalTypeCat === candidateTypeCat) {
        sensoryScore += 0.3;
        reasoning.push(`Mesmo tipo (${originalTypeCat})`);
      } else if (
        (originalTypeCat === "base" && candidateTypeCat === "specialty") ||
        (originalTypeCat === "specialty" && candidateTypeCat === "base")
      ) {
        sensoryScore += 0.1;
        reasoning.push(`Tipo próximo (${originalTypeCat} ↔ ${candidateTypeCat})`);
      }

      const potentialDiff = Math.abs(cat.potential - ferm.potential);
      const potentialScore = 1 - clamp(potentialDiff / 0.02, 0, 1);
      sensoryScore += potentialScore * 0.3;
      if (potentialScore > 0.7) reasoning.push(`Potencial similar (${cat.potential.toFixed(3)} vs ${ferm.potential.toFixed(3)})`);

      const colorDiff = Math.abs(cat.color - ferm.color);
      const colorScore = 1 - clamp(colorDiff / 50, 0, 1);
      sensoryScore += colorScore * 0.2;
      if (colorScore > 0.7) reasoning.push(`Cor similar (${cat.color}°L vs ${ferm.color}°L)`);

      if (cat.diastaticPower !== undefined && cat.diastaticPower !== "desconhecido" &&
          ferm.potential > 1.030) {
        const dp = typeof cat.diastaticPower === "number" ? cat.diastaticPower : 0;
        if (dp > 100) {
          sensoryScore += 0.1;
          reasoning.push(`Poder diastático alto (${dp}°Lintner)`);
        }
      }

      const costSavings = ferm.price > 0 ? clamp((ferm.price - cat.price) / ferm.price, -1, 1) : 0;
      const availability = cat.source === "official" ? 1 : cat.source === "estimate" ? 0.7 : 0.5;
      const processImpact = originalTypeCat === candidateTypeCat ? 1 : 0.7;

      const weights = DEFAULT_WEIGHTS;
      const score = Math.round(
        (sensoryScore * weights.sensorySimilarity +
          Math.max(0, costSavings) * weights.costSavings +
          availability * weights.availability +
          processImpact * weights.processImpact) *
          100
      );

      candidates.push({
        catalogItem: cat,
        score,
        sensorySimilarity: Math.round(sensoryScore * 100),
        costSavings: Math.round(Math.max(0, costSavings) * 100),
        availability: Math.round(availability * 100),
        processImpact: Math.round(processImpact * 100),
        reasoning,
      });
    }
  } else if ("alpha" in ingredient && "grams" in ingredient) {
    const hop = ingredient as RecipeHop;
    const hopCatalog = catalog.filter((c): c is CatalogHop => "alpha" in c && "profile" in c);

    const originalProfiles = getHopFlavorProfile(hop.name);

    for (const cat of hopCatalog) {
      if (cat.name === hop.name) continue;

      let sensoryScore = 0;
      const reasoning: string[] = [];

      const candidateProfiles = getHopFlavorProfile(cat.profile);
      const commonProfiles = originalProfiles.filter((p) => candidateProfiles.includes(p));
      const profileScore = commonProfiles.length / Math.max(originalProfiles.length, candidateProfiles.length);
      sensoryScore += profileScore * 0.4;
      if (commonProfiles.length) reasoning.push(`Perfil comum: ${commonProfiles.join(", ")}`);

      const alphaDiff = Math.abs(cat.alpha - hop.alpha);
      const alphaScore = 1 - clamp(alphaDiff / 10, 0, 1);
      sensoryScore += alphaScore * 0.3;
      if (alphaScore > 0.7) reasoning.push(`Alpha ácido similar (${cat.alpha}% vs ${hop.alpha}%)`);

      if (cat.substitutes?.includes(hop.name)) {
        sensoryScore += 0.2;
        reasoning.push("Substituto oficial listado");
      }
      if (hop.name !== cat.name && cat.substitutes?.includes(hop.name)) {
        sensoryScore += 0.1;
        reasoning.push("Substituto bidirecional");
      }

      const costSavings = hop.price > 0 ? clamp((hop.price - cat.price) / hop.price, -1, 1) : 0;
      const availability = cat.source === "official" ? 1 : cat.source === "estimate" ? 0.7 : 0.5;
      const processImpact = 0.9;

      const weights = DEFAULT_WEIGHTS;
      const score = Math.round(
        (sensoryScore * weights.sensorySimilarity +
          Math.max(0, costSavings) * weights.costSavings +
          availability * weights.availability +
          processImpact * weights.processImpact) *
          100
      );

      candidates.push({
        catalogItem: cat,
        score,
        sensorySimilarity: Math.round(sensoryScore * 100),
        costSavings: Math.round(Math.max(0, costSavings) * 100),
        availability: Math.round(availability * 100),
        processImpact: Math.round(processImpact * 100),
        reasoning,
      });
    }
  } else if ("attenuation" in ingredient && "packs" in ingredient) {
    const yeast = ingredient as RecipeYeast;
    const yeastCatalog = catalog.filter((c): c is CatalogYeast => "attenuation" in c && "tempMin" in c);

    for (const cat of yeastCatalog) {
      if (cat.name === yeast.name) continue;

      let sensoryScore = 0;
      const reasoning: string[] = [];

      const originalType = getYeastTypeCategory(undefined);
      const candidateType = getYeastTypeCategory(cat.type);
      if (originalType === candidateType) {
        sensoryScore += 0.3;
        reasoning.push(`Mesmo tipo de levedura (${candidateType})`);
      }

      const attenDiff = Math.abs(cat.attenuation - yeast.attenuation);
      const attenScore = 1 - clamp(attenDiff / 20, 0, 1);
      sensoryScore += attenScore * 0.3;
      if (attenScore > 0.7) reasoning.push(`Atenuação similar (${cat.attenuation}% vs ${yeast.attenuation}%)`);

      const tempOverlap = Math.max(0, Math.min(cat.tempMax, 25) - Math.max(cat.tempMin, 15)) /
        Math.max(1, Math.min(25, 25) - Math.max(15, 15));
      sensoryScore += tempOverlap * 0.2;
      if (tempOverlap > 0.5) reasoning.push(`Faixa de temperatura compatível (${cat.tempMin}-${cat.tempMax}°C)`);

      const origFlocc = parseFlocculation(undefined);
      const candFlocc = parseFlocculation(cat.flocculation);
      const floccScore = 1 - Math.abs(origFlocc - candFlocc);
      sensoryScore += floccScore * 0.2;
      if (floccScore > 0.7) reasoning.push(`Floculação similar`);

      const costSavings = yeast.price > 0 ? clamp((yeast.price - cat.price) / yeast.price, -1, 1) : 0;
      const availability = cat.source === "official" ? 1 : cat.source === "estimate" ? 0.7 : 0.5;
      const processImpact = originalType === candidateType ? 1 : 0.8;

      const weights = DEFAULT_WEIGHTS;
      const score = Math.round(
        (sensoryScore * weights.sensorySimilarity +
          Math.max(0, costSavings) * weights.costSavings +
          availability * weights.availability +
          processImpact * weights.processImpact) *
          100
      );

      candidates.push({
        catalogItem: cat,
        score,
        sensorySimilarity: Math.round(sensoryScore * 100),
        costSavings: Math.round(Math.max(0, costSavings) * 100),
        availability: Math.round(availability * 100),
        processImpact: Math.round(processImpact * 100),
        reasoning,
      });
    }
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, maxResults);
}

export function scoreSubstitution(
  original: RecipeFermentable | RecipeHop | RecipeYeast,
  candidate: CatalogFermentable | CatalogHop | CatalogYeast | CatalogMisc,
  weights: SubstitutionWeights = DEFAULT_WEIGHTS
): number {
  const candidates = findSubstitutes(original, [candidate], 1);
  if (candidates.length === 0) return 0;

  const c = candidates[0];
  return Math.round(
    (c.sensorySimilarity / 100) * weights.sensorySimilarity +
      (c.costSavings / 100) * weights.costSavings +
      (c.availability / 100) * weights.availability +
      (c.processImpact / 100) * weights.processImpact
  ) * 100;
}

export function analyzeRecipeCost(
  recipe: Recipe,
  inventory: Array<{ kind: string; name: string; amount: number; price: number }> = []
): CostAnalysisResult {
  const cost = recipeCost(recipe);
  const stats = recipeStats(recipe);

  let savingsFromInventory = 0;
  for (const ferm of recipe.fermentables) {
    const inv = inventory.find((i) => i.kind === "fermentavel" && i.name.toLowerCase() === ferm.name.toLowerCase());
    if (inv && inv.amount >= ferm.kg) {
      savingsFromInventory += ferm.kg * ferm.price;
    }
  }
  for (const hop of recipe.hops) {
    const inv = inventory.find((i) => i.kind === "lupulo" && i.name.toLowerCase() === hop.name.toLowerCase());
    if (inv && inv.amount >= hop.grams) {
      savingsFromInventory += (hop.grams / 1000) * hop.price;
    }
  }
  for (const yeast of recipe.yeasts) {
    const inv = inventory.find((i) => i.kind === "levedura" && i.name.toLowerCase() === yeast.name.toLowerCase());
    if (inv && inv.amount >= yeast.packs) {
      savingsFromInventory += yeast.packs * yeast.price;
    }
  }
  for (const misc of recipe.miscs) {
    const inv = inventory.find((i) => i.kind === "outro" && i.name.toLowerCase() === misc.name.toLowerCase());
    if (inv && inv.amount >= misc.amount) {
      savingsFromInventory += misc.amount * misc.price;
    }
  }

  const allCatalog = [...fermentables, ...hops, ...yeasts, ...miscs];
  let potentialSavings = 0;
  const substitutionCandidates: SubstitutionCandidate[] = [];

  for (const ferm of recipe.fermentables) {
    const subs = findSubstitutes(ferm, allCatalog, 3);
    for (const s of subs) {
      if (s.costSavings > 0) {
        potentialSavings += ferm.kg * (ferm.price - (s.catalogItem as CatalogFermentable).price);
        substitutionCandidates.push(s);
      }
    }
  }
  for (const hop of recipe.hops) {
    const subs = findSubstitutes(hop, allCatalog, 3);
    for (const s of subs) {
      if (s.costSavings > 0) {
        potentialSavings += (hop.grams / 1000) * (hop.price - (s.catalogItem as CatalogHop).price);
        substitutionCandidates.push(s);
      }
    }
  }
  for (const yeast of recipe.yeasts) {
    const subs = findSubstitutes(yeast, allCatalog, 3);
    for (const s of subs) {
      if (s.costSavings > 0) {
        potentialSavings += yeast.packs * (yeast.price - (s.catalogItem as CatalogYeast).price);
        substitutionCandidates.push(s);
      }
    }
  }

  return {
    totalCost: cost.total,
    costPerLiter: stats.costPerLiter,
    costBreakdown: {
      fermentables: cost.fermentables,
      hops: cost.hops,
      yeasts: cost.yeasts,
      miscs: cost.miscs,
      total: cost.total,
    },
    savingsFromInventory,
    potentialSavings: Math.max(0, potentialSavings),
    substitutionCandidates: substitutionCandidates.sort((a, b) => b.score - a.score),
  };
}

function applySubstitution(
  recipe: Recipe,
  sub: Substitution
): Recipe {
  const newRecipe = structuredClone(recipe);

  switch (sub.category) {
    case "fermentable": {
      const idx = newRecipe.fermentables.findIndex((f) => f.id === sub.originalId);
      if (idx >= 0) {
        const cat = sub.candidate.catalogItem as CatalogFermentable;
        newRecipe.fermentables[idx] = {
          ...newRecipe.fermentables[idx],
          name: cat.name,
          potential: cat.potential,
          color: cat.color,
          type: cat.type,
          price: cat.price,
        };
        if (sub.newAmount !== undefined) {
          newRecipe.fermentables[idx].kg = sub.newAmount;
        }
      }
      break;
    }
    case "hop": {
      const idx = newRecipe.hops.findIndex((h) => h.id === sub.originalId);
      if (idx >= 0) {
        const cat = sub.candidate.catalogItem as CatalogHop;
        const alphaRatio = cat.alpha / newRecipe.hops[idx].alpha;
        newRecipe.hops[idx] = {
          ...newRecipe.hops[idx],
          name: cat.name,
          alpha: cat.alpha,
          price: cat.price,
        };
        if (sub.newAmount !== undefined) {
          newRecipe.hops[idx].grams = sub.newAmount;
        } else if (alphaRatio !== 1) {
          newRecipe.hops[idx].grams = Math.round(newRecipe.hops[idx].grams * alphaRatio);
        }
      }
      break;
    }
    case "yeast": {
      const idx = newRecipe.yeasts.findIndex((y) => y.id === sub.originalId);
      if (idx >= 0) {
        const cat = sub.candidate.catalogItem as CatalogYeast;
        newRecipe.yeasts[idx] = {
          ...newRecipe.yeasts[idx],
          name: cat.name,
          attenuation: cat.attenuation,
          price: cat.price,
        };
        if (sub.newAmount !== undefined) {
          newRecipe.yeasts[idx].packs = sub.newAmount;
        }
      }
      break;
    }
    case "misc": {
      const idx = newRecipe.miscs.findIndex((m) => m.id === sub.originalId);
      if (idx >= 0) {
        const cat = sub.candidate.catalogItem as CatalogMisc;
        newRecipe.miscs[idx] = {
          ...newRecipe.miscs[idx],
          name: cat.name,
          price: cat.price,
        };
        if (sub.newAmount !== undefined) {
          newRecipe.miscs[idx].amount = sub.newAmount;
        }
      }
      break;
    }
  }

  return newRecipe;
}

export function previewSubstitution(
  recipe: Recipe,
  substitutions: Substitution[]
): SubstitutionPreview {
  let newRecipe = structuredClone(recipe);
  const changes: SubstitutionPreview["changes"] = [];

  for (const sub of substitutions) {
    const originalItem = (() => {
      switch (sub.category) {
        case "fermentable":
          return newRecipe.fermentables.find((f) => f.id === sub.originalId);
        case "hop":
          return newRecipe.hops.find((h) => h.id === sub.originalId);
        case "yeast":
          return newRecipe.yeasts.find((y) => y.id === sub.originalId);
        case "misc":
          return newRecipe.miscs.find((m) => m.id === sub.originalId);
      }
    })();

    if (originalItem) {
      const cat = sub.candidate.catalogItem;
      changes.push({
        type: "substituted",
        ingredientName: originalItem.name,
        category: sub.category,
        originalValue: `${originalItem.name} (R$${originalItem.price.toFixed(2)})`,
        newValue: `${cat.name} (R$${cat.price.toFixed(2)})`,
      });
    }

    newRecipe = applySubstitution(newRecipe, sub);
  }

  const originalStats = recipeStats(recipe);
  const newStats = recipeStats(newRecipe);

  return {
    recipe: newRecipe,
    estimatedStats: {
      og: newStats.og,
      fg: newStats.fg,
      abv: newStats.abv,
      ibu: newStats.ibu,
      srm: newStats.srm,
      cost: newStats.cost,
      costPerLiter: newStats.costPerLiter,
    },
    changes,
  };
}

export function optimizeRecipeCost(
  recipe: Recipe,
  inventory: Array<{ id: string; kind: string; name: string; amount: number; unit: string; price: number; minAmount: number; alpha?: number; potential?: number; color?: number; attenuation?: number }> = [],
  options: OptimizationOptions = {}
): CostOptimizationResult {
  const {
    maxCostIncrease = 0,
    maxSubstitutions = 3,
    preserveStyle = true,
    allowedCategories = ["fermentable", "hop", "yeast", "misc"],
    weights = DEFAULT_WEIGHTS,
  } = options;

  const originalStats = recipeStats(recipe);
  const originalCost = originalStats.cost.total;

  const allCatalog = [...fermentables, ...hops, ...yeasts, ...miscs];
  const possibleSubs: Array<{ ingredient: RecipeIngredient; category: IngredientCategory; candidates: SubstitutionCandidate[] }> = [];

  if (allowedCategories.includes("fermentable")) {
    for (const ferm of recipe.fermentables) {
      const candidates = findSubstitutes(ferm, allCatalog, 5).filter((c) => c.score >= 60);
      if (candidates.length > 0) {
        possibleSubs.push({ ingredient: ferm, category: "fermentable", candidates });
      }
    }
  }

  if (allowedCategories.includes("hop")) {
    for (const hop of recipe.hops) {
      const candidates = findSubstitutes(hop, allCatalog, 5).filter((c) => c.score >= 60);
      if (candidates.length > 0) {
        possibleSubs.push({ ingredient: hop, category: "hop", candidates });
      }
    }
  }

  if (allowedCategories.includes("yeast")) {
    for (const yeast of recipe.yeasts) {
      const candidates = findSubstitutes(yeast, allCatalog, 5).filter((c) => c.score >= 60);
      if (candidates.length > 0) {
        possibleSubs.push({ ingredient: yeast, category: "yeast", candidates });
      }
    }
  }

  if (allowedCategories.includes("misc")) {
    for (const misc of recipe.miscs) {
      const candidates = findSubstitutes(misc as RecipeFermentable | RecipeHop | RecipeYeast, allCatalog, 3).filter((c) => c.score >= 50);
      if (candidates.length > 0) {
        possibleSubs.push({ ingredient: misc, category: "misc", candidates });
      }
    }
  }

  possibleSubs.sort((a, b) => {
    const bestA = a.candidates[0]?.score || 0;
    const bestB = b.candidates[0]?.score || 0;
    return bestB - bestA;
  });

  const selectedSubs: Substitution[] = [];
  let currentRecipe = structuredClone(recipe);
  let currentCost = originalCost;

  for (const possible of possibleSubs) {
    if (selectedSubs.length >= maxSubstitutions) break;

    const bestCandidate = possible.candidates[0];
    if (!bestCandidate) continue;

    const cat = bestCandidate.catalogItem;
    let costDelta = 0;

    if (possible.category === "fermentable") {
      const ferm = possible.ingredient as RecipeFermentable;
      costDelta = ferm.kg * (cat.price - ferm.price);
    } else if (possible.category === "hop") {
      const hop = possible.ingredient as RecipeHop;
      costDelta = (hop.grams / 1000) * (cat.price - hop.price);
    } else if (possible.category === "yeast") {
      const yeast = possible.ingredient as RecipeYeast;
      costDelta = yeast.packs * (cat.price - yeast.price);
    } else if (possible.category === "misc") {
      const misc = possible.ingredient as RecipeMisc;
      costDelta = misc.amount * (cat.price - misc.price);
    }

    const newCost = currentCost + costDelta;
    const costIncrease = (newCost - originalCost) / originalCost;

    if (costIncrease > maxCostIncrease && costDelta > 0) continue;

    const testRecipe = applySubstitution(currentRecipe, {
      originalId: getIngredientId(possible.ingredient),
      originalName: getIngredientName(possible.ingredient),
      category: possible.category,
      candidate: bestCandidate,
    });

    if (preserveStyle) {
      const testStats = recipeStats(testRecipe);
      const ogDiff = Math.abs(testStats.og - originalStats.og);
      const ibuDiff = Math.abs(testStats.ibu - originalStats.ibu);
      const srmDiff = Math.abs(testStats.srm - originalStats.srm);
      const abvDiff = Math.abs(testStats.abv - originalStats.abv);

      if (ogDiff > 0.005 || ibuDiff > 5 || srmDiff > 3 || abvDiff > 0.5) {
        continue;
      }
    }

    selectedSubs.push({
      originalId: getIngredientId(possible.ingredient),
      originalName: getIngredientName(possible.ingredient),
      category: possible.category,
      candidate: bestCandidate,
    });

    currentRecipe = testRecipe;
    currentCost = newCost;
  }

  const optimizedStats = recipeStats(currentRecipe);

  return {
    optimizedRecipe: currentRecipe,
    substitutions: selectedSubs,
    savings: originalCost - currentCost,
    originalCost,
    optimizedCost: currentCost,
    statsComparison: {
      og: { original: originalStats.og, optimized: optimizedStats.og },
      fg: { original: originalStats.fg, optimized: optimizedStats.fg },
      abv: { original: originalStats.abv, optimized: optimizedStats.abv },
      ibu: { original: originalStats.ibu, optimized: optimizedStats.ibu },
      srm: { original: originalStats.srm, optimized: optimizedStats.srm },
    },
  };
}

export { DEFAULT_WEIGHTS };
