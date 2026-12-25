/** Browser-local persistence for recipes, batches and inventory, with cross-component sync. */
import { useCallback, useEffect, useState } from "react";
import { defaultEquipment, type Batch, type InventoryItem, type Measurement, type Recipe, type RecipeVersion } from "./recipe-calc";
import { getLocale, readSettings } from "./settings";
import { markLocalMutation } from "./sync-signal";

export const storeStorageKeys = { recipes: "brewfather-recipes", batches: "brewfather-batches", inventory: "brewfather-inventory" } as const;
type Key = keyof typeof storeStorageKeys;
const EVENT = "brewfather-store";

export const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));

const now = new Date().toISOString();
const seedRecipe: Recipe = {
  id: "seed-apa", name: "APA da Casa", styleCode: "18B", author: "", notes: "Receita de exemplo. Edite ou exclua à vontade.",
  equipment: { ...defaultEquipment }, mashSteps: [{ name: "Sacarificação", tempC: 66, minutes: 60 }, { name: "Mash-out", tempC: 76, minutes: 10 }],
  fermentationTempC: 19, fermentationDays: 14,
  fermentables: [
    { id: "f1", name: "Pale Ale", kg: 4.2, potential: 1.037, color: 3, type: "grao", price: 20 },
    { id: "f2", name: "Caramelo 40L", kg: 0.3, potential: 1.034, color: 40, type: "grao", price: 26 },
  ],
  hops: [
    { id: "h1", name: "Magnum", grams: 15, alpha: 13, minutes: 60, use: "fervura", price: 220 },
    { id: "h2", name: "Cascade", grams: 30, alpha: 6, minutes: 10, use: "fervura", price: 250 },
    { id: "h3", name: "Cascade", grams: 50, alpha: 6, minutes: 0, use: "dryhop", price: 250, dryHopDay: 7 },
  ],
  yeasts: [{ id: "y1", name: "SafAle US-05", attenuation: 81, packs: 1, price: 35 }],
  miscs: [{ id: "m1", name: "Whirlfloc", amount: 1, unit: "un", use: "Fervura", price: 2 }],
  createdAt: now, updatedAt: now, version: "1.0", versionHistory: [],
};
const seedInventory: InventoryItem[] = [
  { id: "i1", kind: "fermentavel", name: "Pale Ale", amount: 10, unit: "kg", price: 20, minAmount: 5, potential: 1.037, color: 3 },
  { id: "i2", kind: "fermentavel", name: "Caramelo 40L", amount: 0.2, unit: "kg", price: 26, minAmount: 0.5, potential: 1.034, color: 40 },
  { id: "i3", kind: "lupulo", name: "Cascade", amount: 100, unit: "g", price: 0.25, minAmount: 50, alpha: 6 },
  { id: "i4", kind: "lupulo", name: "Magnum", amount: 50, unit: "g", price: 0.22, minAmount: 20, alpha: 13 },
  { id: "i5", kind: "levedura", name: "SafAle US-05", amount: 2, unit: "pacote", price: 35, minAmount: 1, attenuation: 81 },
];
type CollectionMap = {
  recipes: Recipe;
  batches: Batch;
  inventory: InventoryItem;
};

export interface StoreAdapterOptions {
  defaultCollections?: { [K in Key]: CollectionMap[K][] };
  onLocalMutation?: () => void;
  onStoreEvent?: (key: Key) => void;
}

export interface StoreAdapter {
  read<K extends Key>(key: K): CollectionMap[K][];
  write<T>(key: Key, value: T[]): void;
}

type StoredRecipe = Omit<Recipe, "version" | "versionHistory"> & {
  version?: string;
  versionHistory?: RecipeVersion[];
};

const seeds: { [K in Key]: CollectionMap[K][] } = {
  recipes: [seedRecipe],
  batches: [],
  inventory: seedInventory,
};

function normalizeStoredRecipe(recipe: StoredRecipe): Recipe {
  return {
    ...recipe,
    version: recipe.version || "1.0",
    versionHistory: Array.isArray(recipe.versionHistory) ? recipe.versionHistory : [],
  };
}

function normalizeStoredMeasurement(measurement: Measurement): Measurement {
  return {
    ...measurement,
    source: measurement.source ?? "manual",
    deviceKind: measurement.deviceKind ?? "manual",
    valid: measurement.valid ?? true,
  };
}

function normalizeStoredBatch(batch: Batch): Batch {
  return {
    ...batch,
    measurements: Array.isArray(batch.measurements)
      ? batch.measurements
          .filter((m) => Boolean(m) && typeof m === "object")
          .map(normalizeStoredMeasurement)
      : [],
  };
}

export function createStoreAdapter(
  storage: Pick<Storage, "getItem" | "setItem">,
  options: StoreAdapterOptions = {},
): StoreAdapter {
  const defaultCollections = options.defaultCollections ?? seeds;

  function read<K extends Key>(key: K): CollectionMap[K][] {
    const raw = storage.getItem(storeStorageKeys[key]);
    if (raw === null) return defaultCollections[key];
    try {
      if (key === "recipes") {
        const parsed: StoredRecipe[] = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter((recipe) => Boolean(recipe) && typeof recipe === "object" && !Array.isArray(recipe))
          .map(normalizeStoredRecipe) as CollectionMap[K][];
      }
      if (key === "batches") {
        const parsed: Batch[] = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter((batch) => Boolean(batch) && typeof batch === "object" && !Array.isArray(batch))
          .map(normalizeStoredBatch) as CollectionMap[K][];
      }
      const parsed: InventoryItem[] = JSON.parse(raw);
      return (Array.isArray(parsed) ? parsed : []) as CollectionMap[K][];
    } catch {
      return [];
    }
  }

  function write<T>(key: Key, value: T[]): void {
    storage.setItem(storeStorageKeys[key], JSON.stringify(value));
    options.onLocalMutation?.();
    options.onStoreEvent?.(key);
  }

  return { read, write };
}

function liveStoreAdapter(): StoreAdapter {
  return createStoreAdapter(localStorage, {
    defaultCollections: seeds,
    onLocalMutation: markLocalMutation,
    onStoreEvent: (key) => window.dispatchEvent(new CustomEvent(EVENT, { detail: key })),
  });
}

export function read<K extends Key>(key: K): CollectionMap[K][];
export function read<T>(key: Key): T[];
export function read(key: Key): CollectionMap[Key][] {
  return liveStoreAdapter().read(key);
}

export function write<T>(key: Key, value: T[]) {
  liveStoreAdapter().write(key, value);
}

function useCollection<K extends Key>(key: K) {
  const [items, setItems] = useState<CollectionMap[K][]>(() => read(key));
  useEffect(() => {
    const sync = () => setItems(read(key));
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, [key]);
  const save = useCallback((next: CollectionMap[K][]) => write(key, next), [key]);
  return [items, save] as const;
}

export const useRecipes = () => useCollection("recipes");
export const useBatches = () => useCollection("batches");
export const useInventory = () => useCollection("inventory");

export interface SavedProfile { id: string; name: string; descricao?: string; values: Record<string, string> }
export function readProfiles(slug: "equipamento" | "mostura" | "fermentacao" | "agua" | "estilos"): SavedProfile[] {
  try { return JSON.parse(localStorage.getItem(`brewfather-profiles-${slug}`) || "[]"); } catch { return []; }
}
export function writeProfiles(slug: "equipamento" | "mostura" | "fermentacao" | "agua" | "estilos", profiles: SavedProfile[]) {
  try { localStorage.setItem(`brewfather-profiles-${slug}`, JSON.stringify(profiles)); } catch { /* armazenamento indisponível */ }
}

export const fmt = (v: number, d = 1, locale = getLocale(readSettings())) => Number(v).toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });
export const money = (v: number, locale = getLocale(readSettings())) => new Intl.NumberFormat(locale, { style: "currency", currency: "BRL" }).format(v);

import { bjcpStyles, type BjcpStyle } from "./catalog";
const num = (v: string | undefined, d = 0) => { const n = Number((v ?? "").replace(",", ".")); return Number.isFinite(n) && v !== "" && v !== undefined ? n : d; };
/** BJCP styles plus the user's custom style profiles (single values become ±10% ranges). */
export function allStyles(): BjcpStyle[] {
  const custom = readProfiles("estilos").map(p => {
    const v = p.values; const around = (x: number): [number, number] => [x * 0.9, x * 1.1];
    return { code: `custom-${p.id}`, name: `${p.name} (personalizado)`, og: [num(v.ogMin, 1.04), num(v.ogMax, 1.06)], fg: [num(v.fgMin, 1.008), num(v.fgMax, 1.014)], ibu: around(num(v.ibu, 30)), srm: around(num(v.srm, 8)), abv: around(num(v.abv, 5)) } as BjcpStyle;
  });
  return [...bjcpStyles, ...custom].sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.code.localeCompare(b.code));
}
export const profileNumber = num;
