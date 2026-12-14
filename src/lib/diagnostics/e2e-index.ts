/** E2E Test Entry Point - Only exports E2E tests, no app imports. */

export { e2eNavigationTests } from "./tests/e2e-navigation";
export { e2eRecipeTests } from "./tests/e2e-recipes";
export { e2eBatchTests } from "./tests/e2e-batches";
export { e2eEquipmentTests } from "./tests/e2e-equipment";
export { e2eInventoryTests } from "./tests/e2e-inventory";
export { e2eCalculatorTests } from "./tests/e2e-calculators";
export { e2eAiAssistantTests } from "./tests/e2e-ai-assistant";
export { e2eBackupRestoreTests } from "./tests/e2e-backup-restore";
export { e2eSettingsSyncTests } from "./tests/e2e-settings-sync";
export { e2ePwaOfflineTests } from "./tests/e2e-pwa-offline";

export const e2eTests = [
  ...(await import("./tests/e2e-navigation")).e2eNavigationTests,
  ...(await import("./tests/e2e-recipes")).e2eRecipeTests,
  ...(await import("./tests/e2e-batches")).e2eBatchTests,
  ...(await import("./tests/e2e-equipment")).e2eEquipmentTests,
  ...(await import("./tests/e2e-inventory")).e2eInventoryTests,
  ...(await import("./tests/e2e-calculators")).e2eCalculatorTests,
  ...(await import("./tests/e2e-ai-assistant")).e2eAiAssistantTests,
  ...(await import("./tests/e2e-backup-restore")).e2eBackupRestoreTests,
  ...(await import("./tests/e2e-settings-sync")).e2eSettingsSyncTests,
  ...(await import("./tests/e2e-pwa-offline")).e2ePwaOfflineTests,
];

export const e2eTestsByModule = {
  "e2e-navigation": (await import("./tests/e2e-navigation")).e2eNavigationTests,
  "e2e-recipes": (await import("./tests/e2e-recipes")).e2eRecipeTests,
  "e2e-batches": (await import("./tests/e2e-batches")).e2eBatchTests,
  "e2e-equipment": (await import("./tests/e2e-equipment")).e2eEquipmentTests,
  "e2e-inventory": (await import("./tests/e2e-inventory")).e2eInventoryTests,
  "e2e-calculators": (await import("./tests/e2e-calculators")).e2eCalculatorTests,
  "e2e-ai-assistant": (await import("./tests/e2e-ai-assistant")).e2eAiAssistantTests,
  "e2e-backup-restore": (await import("./tests/e2e-backup-restore")).e2eBackupRestoreTests,
  "e2e-settings-sync": (await import("./tests/e2e-settings-sync")).e2eSettingsSyncTests,
  "e2e-pwa-offline": (await import("./tests/e2e-pwa-offline")).e2ePwaOfflineTests,
};

export const e2eModuleOrder = [
  "e2e-navigation",
  "e2e-recipes",
  "e2e-batches",
  "e2e-equipment",
  "e2e-inventory",
  "e2e-calculators",
  "e2e-ai-assistant",
  "e2e-backup-restore",
  "e2e-settings-sync",
  "e2e-pwa-offline",
] as const;