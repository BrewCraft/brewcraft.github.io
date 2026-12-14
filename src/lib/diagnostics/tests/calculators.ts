/** Calculators module tests. */

import type { TestDefinition, TestContext } from "../types";
import { calculators, validateCalculator } from "@/lib/calculator-registry";

export const calculatorTests: TestDefinition[] = [
  {
    id: "calc-registry-001",
    name: "Registro de calculadoras",
    module: "calculators",
    description: "Verifica se todas as calculadoras estão registradas corretamente",
    prerequisites: [],
    isolated: true,
    run: async (context: TestContext) => {
      const expectedCount = 30;
      if (calculators.length !== expectedCount) {
        return {
          id: "calc-registry-001",
          name: "Registro de calculadoras",
          module: "calculators",
          status: "FAIL",
          duration: 0,
          expectedResult: `${expectedCount} calculadoras registradas`,
          actualResult: `${calculators.length} calculadoras registradas`,
          details: `Esperado: ${expectedCount}, Encontrado: ${calculators.length}`,
          prerequisitesMet: true,
        };
      }

      const ids = new Set(calculators.map((c) => c.id));
      if (ids.size !== calculators.length) {
        return {
          id: "calc-registry-001",
          name: "Registro de calculadoras",
          module: "calculators",
          status: "FAIL",
          duration: 0,
          expectedResult: "IDs únicos para todas as calculadoras",
          actualResult: "IDs duplicados encontrados",
          details: `${calculators.length - ids.size} ID(s) duplicado(s)`,
          prerequisitesMet: true,
        };
      }

      return {
        id: "calc-registry-001",
        name: "Registro de calculadoras",
        module: "calculators",
        status: "PASS",
        duration: 0,
        expectedResult: `${expectedCount} calculadoras com IDs únicos`,
        actualResult: "Registro íntegro",
        details: `${calculators.length} calculadoras registradas com IDs únicos`,
        prerequisitesMet: true,
      };
    },
  },
  {
    id: "calc-validation-002",
    name: "Validação de entradas iniciais",
    module: "calculators",
    description: "Verifica se valores iniciais de todas as calculadoras passam na validação",
    prerequisites: [],
    isolated: true,
    run: async (context: TestContext) => {
      const failures: string[] = [];

      for (const calc of calculators) {
        if (calc.converter) continue; // Skip converter-only calculators
        const values = Object.fromEntries(calc.fields.map((f) => [f.id, f.initial]));
        const error = validateCalculator(calc, values);
        if (error) {
          failures.push(`${calc.id}: ${error}`);
        }
      }

      if (failures.length > 0) {
        return {
          id: "calc-validation-002",
          name: "Validação de entradas iniciais",
          module: "calculators",
          status: "FAIL",
          duration: 0,
          expectedResult: "Todas as entradas iniciais válidas",
          actualResult: `${failures.length} calculadora(s) com valores iniciais inválidos`,
          details: failures.join("; "),
          prerequisitesMet: true,
        };
      }

      return {
        id: "calc-validation-002",
        name: "Validação de entradas iniciais",
        module: "calculators",
        status: "PASS",
        duration: 0,
        expectedResult: "Todas as entradas iniciais válidas",
        actualResult: "Validação passou para todas",
        details: `${calculators.filter((c) => !c.converter).length} calculadoras validadas`,
        prerequisitesMet: true,
      };
    },
  },
  {
    id: "calc-execution-003",
    name: "Execução de todas as calculadoras",
    module: "calculators",
    description: "Executa todas as calculadoras com valores iniciais e verifica resultados finitos",
    prerequisites: [],
    isolated: true,
    run: async (context: TestContext) => {
      const failures: string[] = [];
      let executed = 0;

      for (const calc of calculators) {
        if (calc.converter) continue;
        const values = Object.fromEntries(calc.fields.map((f) => [f.id, f.initial]));
        try {
          const results = calc.calculate(values);
          for (const result of results) {
            if (!Number.isFinite(result.value)) {
              failures.push(`${calc.id}: resultado não finito para ${result.label} = ${result.value}`);
            }
          }
          executed++;
        } catch (error) {
          failures.push(`${calc.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }

      if (failures.length > 0) {
        return {
          id: "calc-execution-003",
          name: "Execução de todas as calculadoras",
          module: "calculators",
          status: "FAIL",
          duration: 0,
          expectedResult: "Todas as calculadoras executam e retornam valores finitos",
          actualResult: `${failures.length} falha(s) na execução`,
          details: failures.join("; "),
          prerequisitesMet: true,
        };
      }

      return {
        id: "calc-execution-003",
        name: "Execução de todas as calculadoras",
        module: "calculators",
        status: "PASS",
        duration: 0,
        expectedResult: "Todas as calculadoras executam e retornam valores finitos",
        actualResult: "Todas executadas com sucesso",
        details: `${executed} calculadoras executadas, todas com resultados finitos`,
        prerequisitesMet: true,
      };
    },
  },
  {
    id: "calc-known-values-004",
    name: "Teste com valores conhecidos",
    module: "calculators",
    description: "Verifica calculadoras específicas com entradas conhecidas e resultados esperados",
    prerequisites: [],
    isolated: true,
    run: async (context: TestContext) => {
      const testCases = [
        { id: "alcohol", values: { og: "1.050", fg: "1.010", serving: "355" }, expected: { abv: 5.25, tolerance: 0.02 } },
        { id: "efficiency", values: { volume: "20", og: "1.050", malt: "5", potential: "1.037" }, expected: { efficiency: 64.77, tolerance: 0.2 } },
        { id: "ogfg", values: { malt: "5", volume: "20", efficiency: "75", attenuation: "75", potential: "1.037" }, expected: { og: 1.0579, tolerance: 0.002 } },
        { id: "hydrometer", values: { sg: "1.050", measured: "20", calibration: "20" }, expected: { corrected: 1.050, tolerance: 0.0001 } },
        { id: "strike", values: { grain: "5", water: "15", grainTemp: "20", target: "67", tun: "0", tunTemp: "20" }, expected: { strike: 73.42, tolerance: 0.1 } },
        { id: "gravity", values: { value: "1.050", unit: "sg" }, expected: { sg: 1.050, plato: 12.39, tolerance: 0.02 } },
        { id: "color", values: { value: "10", unit: "srm" }, expected: { srm: 10, ebc: 19.7, tolerance: 0.1 } },
        { id: "ibu", values: { weight: "30", alpha: "12.5", time: "60", volume: "20", og: "1.050" }, expected: { tinseth: 43.25, tolerance: 0.1 } },
      ];

      const failures: string[] = [];

      for (const tc of testCases) {
        const calc = calculators.find((c) => c.id === tc.id);
        if (!calc) {
          failures.push(`${tc.id}: calculadora não encontrada`);
          continue;
        }
        try {
          const results = calc.calculate(tc.values);
          for (const [key, expected] of Object.entries(tc.expected)) {
            if (key === "tolerance") continue;
            const localizedKey = key
              .replace("abv", "alcoólico")
              .replace("efficiency", "eficiência")
              .replace("og", "densidade inicial")
              .replace("fg", "densidade final")
              .replace("corrected", "corrigida")
              .replace("strike", "água de ataque")
              .replace("sg", "gravidade")
              .replace("plato", "extrato")
              .replace("srm", "cor")
              .replace("ebc", "ebc")
              .replace("tinseth", "tinseth");
            const result = results.find(
              (r) =>
                r.label.toLowerCase().includes(key.toLowerCase()) ||
                r.label.toLowerCase().includes(localizedKey),
            );
            if (!result) {
              failures.push(`${tc.id}: resultado esperado '${key}' não encontrado`);
              continue;
            }
            const tolerance = tc.expected.tolerance || 0.01;
            if (Math.abs(result.value - expected) > tolerance) {
              failures.push(`${tc.id}: ${key} = ${result.value.toFixed(4)}, esperado ${expected} (±${tolerance})`);
            }
          }
        } catch (error) {
          failures.push(`${tc.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }

      if (failures.length > 0) {
        return {
          id: "calc-known-values-004",
          name: "Teste com valores conhecidos",
          module: "calculators",
          status: "FAIL",
          duration: 0,
          expectedResult: "Resultados dentro da tolerância esperada",
          actualResult: `${failures.length} calculadora(s) fora da tolerância`,
          details: failures.join("; "),
          prerequisitesMet: true,
        };
      }

      return {
        id: "calc-known-values-004",
        name: "Teste com valores conhecidos",
        module: "calculators",
        status: "PASS",
        duration: 0,
        expectedResult: "Resultados dentro da tolerância esperada",
        actualResult: "Todos os valores conhecidos conferem",
        details: `${testCases.length} casos de teste verificados`,
        prerequisitesMet: true,
      };
    },
  },
  {
    id: "calc-edge-cases-005",
    name: "Casos de borda e validações",
    module: "calculators",
    description: "Verifica validações de limites e condições impossíveis",
    prerequisites: [],
    isolated: true,
    run: async (context: TestContext) => {
      const testCases = [
        { id: "evaporation", values: { final: "0" }, shouldFail: true },
        { id: "evaporation", values: { time: "0" }, shouldFail: true },
        { id: "alcohol", values: { fg: "1.06" }, shouldFail: true },
        { id: "rest", values: { infusion: "70" }, shouldFail: true },
        { id: "rest", values: { target: "60" }, shouldFail: true },
        { id: "yeast", values: { viability: "0", starter: "1" }, shouldFail: true },
        { id: "gravity", values: { value: "0.9" }, shouldFail: true },
        { id: "scale", values: { oldVolume: "0" }, shouldFail: true },
      ];

      let passed = 0;
      let failed = 0;

      for (const tc of testCases) {
        const calc = calculators.find((c) => c.id === tc.id);
        if (!calc) continue;
        const error = validateCalculator(calc, { ...Object.fromEntries(calc.fields.map((f) => [f.id, f.initial])), ...tc.values });
        if (tc.shouldFail) {
          if (error) passed++; else { failed++; console.warn(`Expected validation error for ${tc.id} with ${JSON.stringify(tc.values)}`); }
        } else {
          if (!error) passed++; else failed++;
        }
      }

      if (failed > 0) {
        return {
          id: "calc-edge-cases-005",
          name: "Casos de borda e validações",
          module: "calculators",
          status: "FAIL",
          duration: 0,
          expectedResult: "Validações bloqueiam entradas inválidas",
          actualResult: `${failed} validação(ões) falharam`,
          details: `${passed} passaram, ${failed} falharam de ${testCases.length} casos`,
          prerequisitesMet: true,
        };
      }

      return {
        id: "calc-edge-cases-005",
        name: "Casos de borda e validações",
        module: "calculators",
        status: "PASS",
        duration: 0,
        expectedResult: "Validações bloqueiam entradas inválidas",
        actualResult: "Todas as validações funcionam corretamente",
        details: `${testCases.length} casos de borda testados`,
        prerequisitesMet: true,
      };
    },
  },
];
