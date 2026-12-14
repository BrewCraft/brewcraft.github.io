/** BrewCraft Diagnostics - Main export. */

export * from "./types";
export * from "./engine";
export * from "./reports";
import { applicationTests } from "./tests/application";
import { recipeTests } from "./tests/recipes";
import { batchTests } from "./tests/batches";
import { equipmentTests } from "./tests/equipment";
import { calculatorTests } from "./tests/calculators";
import { inventoryTests } from "./tests/inventory";
import { aiAssistantTests } from "./tests/ai-assistant";
import { backupRestoreTests } from "./tests/backup-restore";
import { syncTests } from "./tests/sync";
import { pwaOfflineTests } from "./tests/pwa-offline";
import { databaseTests } from "./tests/database";

export {
  applicationTests,
  recipeTests,
  batchTests,
  equipmentTests,
  calculatorTests,
  inventoryTests,
  aiAssistantTests,
  backupRestoreTests,
  syncTests,
  pwaOfflineTests,
  databaseTests,
};

export const unitTests = [
  ...applicationTests,
  ...recipeTests,
  ...batchTests,
  ...equipmentTests,
  ...calculatorTests,
  ...inventoryTests,
  ...aiAssistantTests,
  ...backupRestoreTests,
  ...syncTests,
  ...pwaOfflineTests,
  ...databaseTests,
];

// This browser-facing entry point contains only safe, in-app diagnostic tests.
export const allTests = unitTests;

export const unitTestsByModule = {
  application: applicationTests,
  recipes: recipeTests,
  batches: batchTests,
  equipment: equipmentTests,
  calculators: calculatorTests,
  inventory: inventoryTests,
  "ai-assistant": aiAssistantTests,
  "backup-restore": backupRestoreTests,
  sync: syncTests,
  "pwa-offline": pwaOfflineTests,
  database: databaseTests,
};

export const testsByModule = unitTestsByModule;

// Module labels for UI
export const moduleLabels: Record<string, string> = {
  application: "Aplicação",
  recipes: "Receitas",
  batches: "Brassagem e Lotes",
  equipment: "Equipamentos",
  calculators: "Calculadoras",
  inventory: "Estoque",
  "ai-assistant": "Assistente IA",
  "backup-restore": "Backup e Restauração",
  sync: "Sincronização",
  "pwa-offline": "PWA e Offline",
  database: "Banco de Dados",
};

// Module order for display
export const unitModuleOrder = [
  "application",
  "recipes",
  "batches",
  "equipment",
  "calculators",
  "inventory",
  "ai-assistant",
  "backup-restore",
  "sync",
  "pwa-offline",
  "database",
] as const;

export const moduleOrder = unitModuleOrder;

