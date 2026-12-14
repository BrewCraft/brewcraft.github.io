/** Recipe tests run exclusively against the per-test diagnostics sandbox. */

import type { Recipe } from "@/lib/recipe-calc";
import { recipeStats } from "@/lib/recipe-calc";
import type { TestDefinition, TestResult } from "../types";

function fixture(): Recipe {
  const timestamp = new Date().toISOString();
  return {
    id: `diagnostics-${crypto.randomUUID()}`,
    name: "Diagnostics Recipe",
    styleCode: "18B",
    author: "",
    notes: "",
    equipment: { batchL: 20, boilMinutes: 60, evaporationLh: 4, trubLossL: 1, fermenterLossL: 1, efficiency: 72 },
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

export const recipeTests: TestDefinition[] = [
  {
    id: "recipe-list-001",
    name: "Listagem de receitas no sandbox",
    module: "recipes",
    description: "Lê uma coleção isolada sem acessar o armazenamento do aplicativo",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const recipes = context.sandbox.readCollection("recipes");
      return result(recipeTests[0], Array.isArray(recipes), `${recipes.length} receita(s) no sandbox temporário.`);
    },
  },
  {
    id: "recipe-create-002",
    name: "Criação de receita no sandbox",
    module: "recipes",
    description: "Cria e relê uma receita fictícia na coleção isolada",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const recipe = fixture();
      context.sandbox.writeCollection("recipes", [recipe]);
      const saved = context.sandbox.readCollection("recipes").find((item) => item.id === recipe.id);
      return result(recipeTests[1], saved?.name === recipe.name, "Criação e leitura da receita fictícia verificadas.");
    },
  },
  {
    id: "recipe-read-003",
    name: "Leitura de receita no sandbox",
    module: "recipes",
    description: "Confirma que uma receita isolada preserva seus campos essenciais",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const recipe = fixture();
      context.sandbox.writeCollection("recipes", [recipe]);
      const saved = context.sandbox.readCollection("recipes")[0];
      return result(recipeTests[2], saved?.id === recipe.id && saved.fermentables.length === 1, "ID e ingredientes lidos da coleção isolada.");
    },
  },
  {
    id: "recipe-update-004",
    name: "Edição de receita no sandbox",
    module: "recipes",
    description: "Atualiza uma receita fictícia sem alterar dados reais",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const recipe = fixture();
      context.sandbox.writeCollection("recipes", [recipe]);
      context.sandbox.writeCollection("recipes", [{ ...recipe, name: "Updated Diagnostics Recipe" }]);
      const saved = context.sandbox.readCollection("recipes")[0];
      return result(recipeTests[3], saved?.name === "Updated Diagnostics Recipe", "Atualização confirmada somente no sandbox.");
    },
  },
  {
    id: "recipe-delete-005",
    name: "Exclusão de receita no sandbox",
    module: "recipes",
    description: "Remove uma receita fictícia da coleção isolada",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const recipe = fixture();
      context.sandbox.writeCollection("recipes", [recipe]);
      context.sandbox.writeCollection("recipes", context.sandbox.readCollection("recipes").filter((item) => item.id !== recipe.id));
      return result(recipeTests[4], context.sandbox.readCollection("recipes").length === 0, "Exclusão confirmada somente no sandbox.");
    },
  },
  {
    id: "recipe-persist-006",
    name: "Serialização de receita no sandbox",
    module: "recipes",
    description: "Verifica serialização e desserialização temporária de uma receita",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const recipe = fixture();
      context.sandbox.setItem("recipe-roundtrip", JSON.stringify(recipe));
      const raw = context.sandbox.getItem("recipe-roundtrip");
      const restored: unknown = raw ? JSON.parse(raw) : null;
      const valid = typeof restored === "object" && restored !== null && "id" in restored && restored.id === recipe.id;
      return result(recipeTests[5], valid, "Round-trip JSON verificado no armazenamento em memória do sandbox.");
    },
  },
  {
    id: "recipe-validation-007",
    name: "Campos e cálculos de receita",
    module: "recipes",
    description: "Verifica campos essenciais e resultados finitos de uma receita fictícia",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const recipe = fixture();
      const stats = recipeStats(recipe);
      const fieldsPresent = Boolean(recipe.id && recipe.name && recipe.styleCode && recipe.equipment && recipe.fermentables.length);
      const validStats = Number.isFinite(stats.og) && Number.isFinite(stats.fg) && Number.isFinite(stats.ibu);
      context.sandbox.writeCollection("recipes", [recipe]);
      return result(recipeTests[6], fieldsPresent && validStats, `Campos presentes; OG ${stats.og.toFixed(4)}, FG ${stats.fg.toFixed(4)}, IBU ${stats.ibu.toFixed(1)}.`);
    },
  },
];
