/** Inventory tests use only fictitious entries in the diagnostics sandbox. */

import {
  deductInventory,
  shoppingList,
  type InventoryItem,
  type Recipe,
} from "@/lib/recipe-calc";
import type { TestDefinition, TestResult } from "../types";

function item(amount = 10): InventoryItem {
  return {
    id: `diagnostics-${crypto.randomUUID()}`,
    kind: "fermentavel",
    name: "Pale Ale",
    amount,
    unit: "kg",
    price: 20,
    minAmount: 2,
    potential: 1.037,
    color: 3,
  };
}

function recipe(): Recipe {
  const timestamp = new Date().toISOString();
  return {
    id: "diagnostics-recipe",
    name: "Diagnostics Recipe",
    styleCode: "18B",
    author: "",
    notes: "",
    equipment: { batchL: 20, boilMinutes: 60, evaporationLh: 4, trubLossL: 1, fermenterLossL: 1, efficiency: 72 },
    mashSteps: [],
    fermentationTempC: 19,
    fermentationDays: 14,
    fermentables: [{ id: "malt-1", name: "Pale Ale", kg: 4, potential: 1.037, color: 3, type: "grao", price: 20 }],
    hops: [],
    yeasts: [],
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

export const inventoryTests: TestDefinition[] = [
  {
    id: "inv-list-001",
    name: "Listagem de inventário no sandbox",
    module: "inventory",
    description: "Lê uma coleção isolada, sem consultar o inventário real",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const items = context.sandbox.readCollection("inventory");
      return result(inventoryTests[0], Array.isArray(items), `${items.length} item(ns) no sandbox temporário.`);
    },
  },
  {
    id: "inv-create-002",
    name: "Criação de item de inventário",
    module: "inventory",
    description: "Grava e relê um ingrediente fictício na coleção isolada",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const testItem = item();
      context.sandbox.writeCollection("inventory", [testItem]);
      const saved = context.sandbox.readCollection("inventory").find((entry) => entry.id === testItem.id);
      return result(inventoryTests[1], saved?.amount === 10, "Item fictício gravado e relido somente no sandbox.");
    },
  },
  {
    id: "inv-movement-003",
    name: "Dedução de estoque por receita",
    module: "inventory",
    description: "Aplica uma dedução de receita a dados fictícios isolados",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const before = item();
      context.sandbox.writeCollection("inventory", [before]);
      const after = deductInventory(recipe(), context.sandbox.readCollection("inventory"));
      context.sandbox.writeCollection("inventory", after);
      const saved = context.sandbox.readCollection("inventory")[0];
      return result(inventoryTests[2], saved.amount === 6, `Quantidade após dedução: ${saved.amount} kg (esperado 6 kg).`);
    },
  },
  {
    id: "inv-shopping-004",
    name: "Lista de compras",
    module: "inventory",
    description: "Calcula falta de ingredientes usando somente receita e estoque fictícios",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const stock = item(2);
      context.sandbox.writeCollection("inventory", [stock]);
      const list = shoppingList(recipe(), context.sandbox.readCollection("inventory"));
      const missing = list.find((entry) => entry.name === "Pale Ale")?.missing;
      return result(inventoryTests[3], missing === 2, `Falta calculada: ${missing ?? "indisponível"} kg (esperado 2 kg).`);
    },
  },
  {
    id: "inv-persist-005",
    name: "Serialização de inventário no sandbox",
    module: "inventory",
    description: "Verifica round-trip de item fictício no armazenamento em memória temporário",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const testItem = item(100);
      context.sandbox.setItem("inventory-roundtrip", JSON.stringify(testItem));
      const raw = context.sandbox.getItem("inventory-roundtrip");
      const restored: unknown = raw ? JSON.parse(raw) : null;
      const passed = typeof restored === "object" && restored !== null && "amount" in restored && restored.amount === 100;
      return result(inventoryTests[4], passed, "Item fictício serializado e relido no sandbox; persistência real não foi acessada.");
    },
  },
];
