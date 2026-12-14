/** Equipment tests use sandboxed profiles and pure calculation functions. */

import { defaultEquipment, volumes } from "@/lib/recipe-calc";
import type { SavedProfile } from "@/lib/store";
import type { TestDefinition, TestResult } from "../types";
import type { ProfileCategory } from "../sandbox";

const categories: ProfileCategory[] = ["equipamento", "mostura", "fermentacao", "agua", "estilos"];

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

export const equipmentTests: TestDefinition[] = [
  {
    id: "equip-list-001",
    name: "Listagem de perfis no sandbox",
    module: "equipment",
    description: "Lê perfis fictícios sem consultar configurações reais",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const profiles = context.sandbox.readProfiles("equipamento");
      return result(equipmentTests[0], Array.isArray(profiles), `${profiles.length} perfil(is) no sandbox temporário.`);
    },
  },
  {
    id: "equip-create-002",
    name: "Criação de perfil de equipamento",
    module: "equipment",
    description: "Grava e relê um perfil fictício no armazenamento isolado",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const profile: SavedProfile = {
        id: `diagnostics-${crypto.randomUUID()}`,
        name: "Diagnostics Equipment",
        descricao: "Perfil fictício",
        values: Object.fromEntries(Object.entries(defaultEquipment).map(([key, value]) => [key, String(value)])),
      };
      context.sandbox.writeProfiles("equipamento", [profile]);
      const saved = context.sandbox.readProfiles("equipamento").find((item) => item.id === profile.id);
      return result(equipmentTests[1], saved?.values.efficiency === "72", "Perfil fictício gravado e relido somente no sandbox.");
    },
  },
  {
    id: "equip-calc-003",
    name: "Cálculos associados ao equipamento",
    module: "equipment",
    description: "Verifica volumes de pré-fervura, pós-fervura e envase",
    prerequisites: [],
    isolated: true,
    run: async () => {
      const resultVolumes = volumes(defaultEquipment);
      const passed = resultVolumes.postBoil === 21 && resultVolumes.preBoil === 25 && resultVolumes.packaged === 19;
      return result(equipmentTests[2], passed, `Pré-fervura ${resultVolumes.preBoil} L; pós-fervura ${resultVolumes.postBoil} L; envasável ${resultVolumes.packaged} L.`);
    },
  },
  {
    id: "equip-profiles-004",
    name: "Categorias de perfil isoladas",
    module: "equipment",
    description: "Verifica leitura e escrita das categorias no armazenamento temporário",
    prerequisites: [],
    isolated: true,
    run: async (context) => {
      const profile: SavedProfile = { id: `diagnostics-${crypto.randomUUID()}`, name: "Fixture", values: {} };
      for (const category of categories) context.sandbox.writeProfiles(category, [profile]);
      const counts = categories.map((category) => context.sandbox.readProfiles(category).length);
      return result(equipmentTests[3], counts.every((count) => count === 1), `${categories.length} categorias isoladas lidas e gravadas.`);
    },
  },
];
