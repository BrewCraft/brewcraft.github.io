/** Batch tests use fictitious recipes and batches in the diagnostics sandbox. */

import {
  createRecipeSnapshot,
  defaultEquipment,
  recipeStats,
  type Batch,
  type Recipe,
} from "@/lib/recipe-calc";
import type { TestDefinition, TestResult } from "../types";

function recipeFixture(): Recipe {
  const timestamp = new Date().toISOString();
  return {
    id: `diagnostics-recipe-${crypto.randomUUID()}`,
    name: "Diagnostics Batch Recipe",
    styleCode: "18B",
    author: "",
    notes: "",
    equipment: defaultEquipment,
    mashSteps: [{ name: "Sacarificação", tempC: 66, minutes: 60 }],
    fermentationTempC: 19,
    fermentationDays: 14,
    fermentables: [{ id: "malt-1", name: "Pale Ale", kg: 4, potential: 1.037, color: 3, type: "grao", price: 20 }],
    hops: [{ id: "hop-1", name: "Cascade", grams: 30, alpha: 6, minutes: 60, use: "fervura", price: 250 }],
    yeasts: [{ id: "yeast-1", name: "US-05", attenuation: 80, packs: 1, price: 35 }],
    miscs: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    version: "1.0",
    versionHistory: [],
  };
}

function batchFixture(): Batch {
  const recipe = recipeFixture();
  return {
    id: `diagnostics-batch-${crypto.randomUUID()}`,
    number: 1,
    name: "Diagnostics Batch",
    recipeId: recipe.id,
    recipe: createRecipeSnapshot(recipe) as Recipe,
    status: "planejamento",
    brewDate: new Date().toISOString().slice(0, 10),
    measurements: [],
    notes: "",
    inventoryDeducted: false,
    createdAt: new Date().toISOString(),
  };
}

function result(test: TestDefinition, passed: boolean, details: string): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status: passed ? "PASS" : "FAIL",
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet: true,
  };
}

export const batchTests: TestDefinition[] = [
  {
    id: "batch-calc-001",
    name: "Cálculos de brassagem",
    module: "batches",
    description: "Verifica OG, FG, IBU e ABV em uma receita fictícia",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const stats = recipeStats(recipeFixture());
      const valid = stats.og > 1 && stats.fg > 1 && Number.isFinite(stats.ibu) && Number.isFinite(stats.abv);
      return result(batchTests[0], valid, `OG ${stats.og.toFixed(4)}, FG ${stats.fg.toFixed(4)}, IBU ${stats.ibu.toFixed(1)}, ABV ${stats.abv.toFixed(1)}%.`);
    },
  },
  {
    id: "batch-create-002",
    name: "Criação de lote no sandbox",
    module: "batches",
    description: "Cria e relê um lote fictício na coleção temporária",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const batch = batchFixture();
      context.sandbox.writeCollection("batches", [batch]);
      const saved = context.sandbox.readCollection("batches").find((item) => item.id === batch.id);
      return result(batchTests[1], saved?.recipeId === batch.recipeId, "Lote e vínculo com a receita verificados no sandbox.");
    },
  },
  {
    id: "batch-fermentation-003",
    name: "Parâmetros de fermentação",
    module: "batches",
    description: "Confirma que o snapshot mantém os parâmetros de fermentação",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const batch = batchFixture();
      context.sandbox.writeCollection("batches", [batch]);
      const saved = context.sandbox.readCollection("batches")[0];
      const valid = saved.recipe.fermentationTempC === 19 && saved.recipe.fermentationDays === 14;
      return result(batchTests[2], valid, `Temperatura ${saved.recipe.fermentationTempC}°C; duração ${saved.recipe.fermentationDays} dias.`);
    },
  },
  {
    id: "batch-measurements-004",
    name: "Medições de fermentação",
    module: "batches",
    description: "Persiste e relê uma medição fictícia no lote isolado",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const batch = batchFixture();
      const measurement = { id: crypto.randomUUID(), date: new Date().toISOString(), sg: 1.04, tempC: 20, source: "manual" as const, deviceKind: "manual" as const };
      context.sandbox.writeCollection("batches", [{ ...batch, measurements: [measurement] }]);
      const saved = context.sandbox.readCollection("batches")[0];
      const valid = saved.measurements.length === 1 && saved.measurements[0].sg === 1.04;
      return result(batchTests[3], valid, `Medição SG ${saved.measurements[0]?.sg ?? "indisponível"} verificada no sandbox.`);
    },
  },
  {
    id: "batch-snapshot-005",
    name: "Snapshot imutável da receita",
    module: "batches",
    description: "Confirma que o lote conserva seus ingredientes e o identificador original",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const batch = batchFixture();
      context.sandbox.writeCollection("batches", [batch]);
      const saved = context.sandbox.readCollection("batches")[0];
      const valid = saved.recipe.id === saved.recipeId && saved.recipe.fermentables.length === 1 && saved.recipe.hops.length === 1;
      return result(batchTests[4], valid, `${saved.recipe.fermentables.length} fermentável(is) e ${saved.recipe.hops.length} lúpulo(s) no snapshot isolado.`);
    },
  },
];
