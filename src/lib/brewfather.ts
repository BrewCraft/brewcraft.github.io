/** Brewfather JSON export utility (https://docs.brewfather.app/integrations/json-format/). */
import {
  type Recipe,
  type RecipeFermentable,
  type RecipeHop,
  type RecipeYeast,
  type RecipeMisc,
  type Equipment,
  type MashStep,
  type HopUse,
  recipeStats,
  defaultEquipment,
} from "./recipe-calc";
import { type BjcpStyle } from "./catalog";

const BREW_FATHER_VERSION = 1;

function mapHopUseToBrewfather(use: HopUse): "Boil" | "Aroma" | "Whirlpool" | "Dry Hop" | "First Wort" {
  switch (use) {
    case "fervura":
      return "Boil";
    case "whirlpool":
      return "Whirlpool";
    case "dryhop":
      return "Dry Hop";
    case "primeiro_mosto":
      return "First Wort";
    default:
      return "Boil";
  }
}

function mapFermentableTypeToBrewfather(type: string): "Grain" | "Extract" | "Sugar" | "Adjunct" {
  const t = (type || "").toLowerCase();
  if (t === "extrato") return "Extract";
  if (t === "acucar") return "Sugar";
  if (t === "adjunto") return "Adjunct";
  return "Grain";
}

function mapYeastTypeToBrewfather(type?: string): "Ale" | "Lager" | "Wheat" | "Champagne" | "Wine" | "Cider" | "Bacteria" | "Other" {
  const t = (type || "").toLowerCase();
  if (t.includes("lager")) return "Lager";
  if (t.includes("wheat") || t.includes("weiss") || t.includes("hefe")) return "Wheat";
  if (t.includes("champagne")) return "Champagne";
  if (t.includes("wine")) return "Wine";
  if (t.includes("cider")) return "Cider";
  if (t.includes("bacteria") || t.includes("lacto") || t.includes("pedio")) return "Bacteria";
  if (t.includes("ale") || t.includes("kveik") || t.includes("saison") || t.includes("belgian") || t.includes("trappist")) return "Ale";
  return "Other";
}

function mapYeastFormToBrewfather(form?: string): "Dry" | "Liquid" | "Slant" | "Culture" {
  const f = (form || "").toLowerCase();
  if (f.includes("liquid") || f.includes("líquido") || f.includes("pitch") || f.includes("vial") || f.includes("smack")) return "Liquid";
  if (f.includes("slant")) return "Slant";
  if (f.includes("culture")) return "Culture";
  return "Dry";
}

function getStyleFromCode(styleCode: string, styles: BjcpStyle[]): BjcpStyle | undefined {
  if (!styleCode) return undefined;
  const match = styles.find(s => s.code === styleCode || s.name.toLowerCase() === styleCode.toLowerCase());
  return match;
}

export function recipeToBrewfatherJson(recipe: Recipe, styles: BjcpStyle[] = []): string {
  const stats = recipeStats(recipe);
  const style = getStyleFromCode(recipe.styleCode, styles);
  
  const boilHours = recipe.equipment.boilMinutes > 0 ? recipe.equipment.boilMinutes / 60 : 1;
  const boilSize = recipe.equipment.batchL + recipe.equipment.trubLossL + recipe.equipment.evaporationLh * boilHours;

  const fermentables = recipe.fermentables.map((f: RecipeFermentable) => ({
    name: f.name,
    amount: f.kg,
    yield: (f.potential - 1) * 1000,
    color: f.color,
    type: mapFermentableTypeToBrewfather(f.type),
    origin: "",
    supplier: "",
  }));

  const hops = recipe.hops.map((h: RecipeHop) => ({
    name: h.name,
    amount: h.grams,
    alpha: h.alpha,
    use: mapHopUseToBrewfather(h.use),
    time: h.use === "dryhop" ? 0 : h.minutes,
    form: "Pellet",
  }));

  const yeasts = recipe.yeasts.map((y: RecipeYeast) => {
    const yeastForm = "Dry";
    return {
      name: y.name,
      type: mapYeastTypeToBrewfather(),
      form: yeastForm,
      attenuation: y.attenuation,
      amount: y.packs,
      lab: "",
    };
  });

  const miscs = recipe.miscs.map((m: RecipeMisc) => ({
    name: m.name,
    amount: m.amount,
    type: m.use,
    use: m.use,
    time: 0,
    amountIsWeight: m.unit === "g" || m.unit === "kg",
  }));

  const mashSteps = recipe.mashSteps.map((s: MashStep) => ({
    name: s.name,
    type: "Infusion",
    temp: s.tempC,
    time: s.minutes,
  }));

  const doc = {
    name: recipe.name,
    version: BREW_FATHER_VERSION,
    batchSize: recipe.equipment.batchL,
    boilSize: Number(boilSize.toFixed(2)),
    boilTime: recipe.equipment.boilMinutes,
    efficiency: recipe.equipment.efficiency,
    recipeType: "All Grain",
    abv: Number(stats.abv.toFixed(1)),
    ibu: Number(stats.ibu.toFixed(1)),
    og: Number(stats.og.toFixed(3)),
    fg: Number(stats.fg.toFixed(3)),
    srm: Number(stats.srm.toFixed(1)),
    ph: 5.4,
    fermentation: {
      temp: recipe.fermentationTempC,
      tempUnit: "c",
    },
    mash: {
      ph: 5.4,
      steps: mashSteps,
    },
    fermentables,
    hops,
    yeasts,
    miscs,
    notes: recipe.notes || "",
    tastingNotes: "",
    tastingDate: "",
    author: recipe.author || "",
    style: style
      ? {
          name: style.name,
          category: style.code.slice(0, -1),
          styleLetter: style.code.slice(-1),
          ogMin: style.og[0],
          ogMax: style.og[1],
          fgMin: style.fg[0],
          fgMax: style.fg[1],
          ibuMin: style.ibu[0],
          ibuMax: style.ibu[1],
          srmMin: style.srm[0],
          srmMax: style.srm[1],
          abvMin: style.abv[0],
          abvMax: style.abv[1],
        }
      : undefined,
  };

  return JSON.stringify(doc, null, 2);
}

export function parseBrewfatherJson(json: string): Partial<Recipe> | null {
  if (!json || !json.trim()) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  const r = parsed;
  
  const getNum = (obj: Record<string, unknown>, key: string, fallback: number) => {
    const v = obj[key];
    return typeof v === "number" ? v : fallback;
  };
  
  const getStr = (obj: Record<string, unknown>, key: string, fallback: string) => {
    const v = obj[key];
    return typeof v === "string" ? v : fallback;
  };

  const equipment: Equipment = {
    batchL: getNum(r, "batchSize", defaultEquipment.batchL),
    boilMinutes: getNum(r, "boilTime", defaultEquipment.boilMinutes),
    evaporationLh: defaultEquipment.evaporationLh,
    trubLossL: defaultEquipment.trubLossL,
    fermenterLossL: defaultEquipment.fermenterLossL,
    efficiency: getNum(r, "efficiency", defaultEquipment.efficiency),
  };

  const fermentation = r.fermentation as Record<string, unknown> | undefined;
  const fermentationTempC = fermentation ? getNum(fermentation, "temp", 19) : 19;
  const fermentationDays = 14;

  const fermentables: RecipeFermentable[] = Array.isArray(r.fermentables)
    ? r.fermentables.map((f: unknown, idx: number) => {
        const ff = f as Record<string, unknown>;
        return {
          id: crypto.randomUUID(),
          name: getStr(ff, "name", `Fermentável ${idx + 1}`),
          kg: getNum(ff, "amount", 0),
          potential: 1 + getNum(ff, "yield", 0) / 1000,
          color: getNum(ff, "color", 3),
          type: mapFermentableTypeFromBrewfather(getStr(ff, "type", "")),
          price: 0,
        };
      })
    : [];

  const hops: RecipeHop[] = Array.isArray(r.hops)
    ? r.hops.map((h: unknown, idx: number) => {
        const hh = h as Record<string, unknown>;
        const use = mapHopUseFromBrewfather(getStr(hh, "use", "Boil"));
        return {
          id: crypto.randomUUID(),
          name: getStr(hh, "name", `Lúpulo ${idx + 1}`),
          grams: getNum(hh, "amount", 0),
          alpha: getNum(hh, "alpha", 0),
          minutes: use === "dryhop" ? 0 : getNum(hh, "time", 60),
          use,
          price: 0,
          dryHopDay: use === "dryhop" ? 3 : undefined,
        };
      })
    : [];

  const yeasts: RecipeYeast[] = Array.isArray(r.yeasts)
    ? r.yeasts.map((y: unknown, idx: number) => {
        const yy = y as Record<string, unknown>;
        return {
          id: crypto.randomUUID(),
          name: getStr(yy, "name", `Levedura ${idx + 1}`),
          attenuation: getNum(yy, "attenuation", 75),
          packs: getNum(yy, "amount", 1),
          price: 0,
        };
      })
    : [];

  const miscs: RecipeMisc[] = Array.isArray(r.miscs)
    ? r.miscs.map((m: unknown, idx: number) => {
        const mm = m as Record<string, unknown>;
        return {
          id: crypto.randomUUID(),
          name: getStr(mm, "name", `Adjunto ${idx + 1}`),
          amount: getNum(mm, "amount", 0),
          unit: getStr(mm, "type", "g"),
          use: getStr(mm, "use", "Fervura"),
          price: 0,
        };
      })
    : [];

  const mash = r.mash as Record<string, unknown> | undefined;
  const mashSteps: MashStep[] = mash && Array.isArray(mash.steps)
    ? mash.steps.map((s: unknown) => {
        const ss = s as Record<string, unknown>;
        return {
          name: getStr(ss, "name", "Rampa"),
          tempC: getNum(ss, "temp", 66),
          minutes: getNum(ss, "time", 60),
        };
      })
    : [{ name: "Sacarificação", tempC: 66, minutes: 60 }];

  const styleName = getStr(r, "name", "");
  const styleCode = (r.style as Record<string, unknown> | undefined) ? getStr(r.style as Record<string, unknown>, "category", "") + getStr(r.style as Record<string, unknown>, "styleLetter", "") : "";

  return {
    name: styleName,
    styleCode,
    author: getStr(r, "author", ""),
    notes: getStr(r, "notes", ""),
    equipment,
    mashSteps,
    fermentationTempC,
    fermentationDays,
    fermentables,
    hops,
    yeasts,
    miscs,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: "1.0",
    versionHistory: [],
  };
}

function mapFermentableTypeFromBrewfather(type: string): "grao" | "extrato" | "acucar" | "adjunto" {
  const t = (type || "").toLowerCase();
  if (t === "extract") return "extrato";
  if (t === "sugar") return "acucar";
  if (t === "adjunct") return "adjunto";
  return "grao";
}

function mapHopUseFromBrewfather(use: string): HopUse {
  const u = (use || "").toLowerCase();
  if (u.includes("dry")) return "dryhop";
  if (u.includes("whirl") || u.includes("aroma") || u.includes("flame")) return "whirlpool";
  if (u.includes("first")) return "primeiro_mosto";
  return "fervura";
}
