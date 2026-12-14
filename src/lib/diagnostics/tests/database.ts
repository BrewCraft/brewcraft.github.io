/** Database checks use a unique temporary IndexedDB or the in-memory sandbox. */

import type { Recipe } from "../../recipe-calc";
import { createStoreAdapter } from "../../store";
import type { TestDefinition, TestResult } from "../types";
import { withTemporaryIndexedDB } from "../sandbox";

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

function blocked(test: TestDefinition, details: string): TestResult {
  return {
    id: test.id,
    name: test.name,
    module: test.module,
    status: "BLOCKED",
    duration: 0,
    expectedResult: test.description,
    actualResult: details,
    details,
    prerequisitesMet: false,
  };
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Falha na operação IndexedDB temporária."));
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Transação temporária falhou."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Transação temporária foi abortada."));
  });
}

function recipeFixture(): Recipe {
  const timestamp = new Date().toISOString();
  return {
    id: "diagnostics-integrity-fixture",
    name: "Diagnostics Integrity",
    styleCode: "18B",
    author: "",
    notes: "",
    equipment: { batchL: 20, boilMinutes: 60, evaporationLh: 4, trubLossL: 1, fermenterLossL: 1, efficiency: 72 },
    mashSteps: [],
    fermentationTempC: 19,
    fermentationDays: 14,
    fermentables: [{ id: "f1", name: "Malt", kg: 5, potential: 1.037, color: 3, type: "grao", price: 20 }],
    hops: [],
    yeasts: [],
    miscs: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    version: "1.0",
    versionHistory: [],
  };
}

export const databaseTests: TestDefinition[] = [
  {
    id: "db-indexeddb-001",
    name: "IndexedDB temporário",
    module: "database",
    description: "Cria e remove um banco com identificador exclusivo desta execução",
    prerequisites: ["indexedDB"],
    isolated: true,
    run: async (context) => {
      const created = await withTemporaryIndexedDB(context.sandbox.id, async (database) => database.objectStoreNames.contains("records"));
      return result(databaseTests[0], created, "Banco temporário exclusivo criado e fechado; limpeza solicitada ao final.");
    },
  },
  {
    id: "db-localstorage-readwrite-002",
    name: "Armazenamento isolado de leitura e escrita",
    module: "database",
    description: "Verifica round-trip de JSON no armazenamento em memória do sandbox",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const value = { data: "fixture", nested: { value: 123 } };
      context.sandbox.setItem("db-roundtrip", JSON.stringify(value));
      const raw = context.sandbox.getItem("db-roundtrip");
      const decoded: unknown = raw ? JSON.parse(raw) : null;
      const valid = typeof decoded === "object" && decoded !== null && "nested" in decoded;
      return result(databaseTests[1], valid, "Round-trip JSON verificado sem acessar localStorage real.");
    },
  },
  {
    id: "db-store-hooks-003",
    name: "Adaptador usado pelos hooks do armazenamento",
    module: "database",
    description: "Verifica leitura, escrita, normalização e eventos com o adaptador de armazenamento injetado",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const storage = {
        getItem: (key: string) => context.sandbox.getItem(`store:${key}`),
        setItem: (key: string, value: string) => context.sandbox.setItem(`store:${key}`, value),
      };
      const events: string[] = [];
      const adapter = createStoreAdapter(storage, {
        defaultCollections: { recipes: [], batches: [], inventory: [] },
        onLocalMutation: () => events.push("mutation"),
        onStoreEvent: (key) => events.push(key),
      });
      const fixture = recipeFixture();
      adapter.write("recipes", [fixture]);
      const restored = adapter.read("recipes")[0];
      const passed =
        restored?.id === fixture.id &&
        restored.version === fixture.version &&
        events.join(",") === "mutation,recipes";
      return result(databaseTests[2], passed, "O adaptador compartilhado pelos hooks persistiu e normalizou uma receita fictícia.");
    },
  },
  {
    id: "db-integrity-004",
    name: "Integridade dos registros isolados",
    module: "database",
    description: "Verifica preservação de dados após cinco ciclos de leitura e escrita no sandbox",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const original = recipeFixture();
      context.sandbox.writeCollection("recipes", [original]);
      for (let iteration = 0; iteration < 5; iteration += 1) {
        const recipes = context.sandbox.readCollection("recipes");
        const found = recipes.find((item) => item.id === original.id);
        if (!found || found.name !== original.name || found.fermentables[0]?.kg !== 5) {
          return result(databaseTests[3], false, `Integridade perdida na iteração ${iteration + 1}.`);
        }
        context.sandbox.writeCollection("recipes", recipes);
      }
      return result(databaseTests[3], true, "Cinco ciclos preservaram os campos do registro fictício.");
    },
  },
  {
    id: "db-persistence-005",
    name: "Persistência temporária no IndexedDB",
    module: "database",
    description: "Grava e relê um registro fictício no banco IndexedDB temporário",
    prerequisites: ["indexedDB"],
    isolated: true,
    run: async (context) => {
      const value = { id: "fixture", name: "Diagnostics only" };
      const restored = await withTemporaryIndexedDB(context.sandbox.id, async (database) => {
        const write = database.transaction("records", "readwrite");
        write.objectStore("records").put(value);
        await transactionComplete(write);
        const read = database.transaction("records", "readonly");
        const restored = await requestValue<{ id: string; name: string } | undefined>(read.objectStore("records").get("fixture"));
        await transactionComplete(read);
        return restored;
      });
      return result(databaseTests[4], restored?.name === value.name, "Registro fictício lido do IndexedDB temporário; nenhum banco real foi aberto.");
    },
  },
  {
    id: "db-storage-errors-006",
    name: "Recuperação e propagação de erros do armazenamento",
    module: "database",
    description: "Verifica fallback para JSON corrompido e propagação de erro de escrita em armazenamento temporário",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const storage = {
        getItem: (key: string) => key.endsWith("recipes") ? "{fixture-invalid-json" : context.sandbox.getItem(`broken:${key}`),
        setItem: () => { throw new Error("DIAGNOSTICS_FIXTURE_QUOTA_ERROR"); },
      };
      const adapter = createStoreAdapter(storage, {
        defaultCollections: { recipes: [], batches: [], inventory: [] },
      });
      const recovered = adapter.read("recipes");
      let writeErrorSurfaced = false;
      try {
        adapter.write("recipes", []);
      } catch (error) {
        writeErrorSurfaced = error instanceof Error && error.message === "DIAGNOSTICS_FIXTURE_QUOTA_ERROR";
      }
      const passed = recovered.length === 0 && writeErrorSurfaced;
      return result(databaseTests[5], passed, "JSON fictício inválido foi isolado; falha de escrita foi propagada sem fallback de sucesso.");
    },
  },
];
