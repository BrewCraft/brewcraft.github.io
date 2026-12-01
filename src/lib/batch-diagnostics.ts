/** Batch fermentation diagnostics and AI-powered suggestions. */
import type { Recipe, Measurement, Batch, RecipeYeast } from "./recipe-calc";
import type { AlertConfig } from "./fermentation-monitor";
import { yeasts, type CatalogYeast } from "./catalog";
import { recipeStats } from "./recipe-calc";
import { sgToPlato, platoToSg } from "./brewing";
import { calculateAbv, defaultSettings, type AppSettings } from "./settings-model";

export type DiagnosticSeverity = "info" | "warning" | "critical";
export type DiagnosticCategory = "temperature" | "gravity" | "activity" | "yeast" | "process";

export interface BatchDiagnostic {
  id: string;
  severity: DiagnosticSeverity;
  category: DiagnosticCategory;
  title: string;
  description: string;
  suggestedAction: string;
  confidence: number;
  affectedMeasurementIds: string[];
  detectedAt: string;
  expectedValue?: number;
  actualValue?: number;
  threshold?: number;
}

export interface FermentationStage {
  stage: "lag" | "active" | "deceleration" | "stationary" | "conditioning";
  startDay: number;
  expectedEndDay: number;
  description: string;
  expectedGravityRange: [number, number];
  expectedTempRange: [number, number];
}

export interface TemperatureAnalysis {
  inRangePercentage: number;
  avgTempC: number;
  minTempC: number;
  maxTempC: number;
  tempSpikes: { date: string; tempC: number; deviation: number }[];
  tempDrops: { date: string; tempC: number; deviation: number }[];
  adherenceScore: number;
  issues: BatchDiagnostic[];
}

export interface GravityTrendAnalysis {
  currentAttenuationPct: number;
  expectedAttenuationPct: number;
  attenuationRate: number;
  expectedRate: number;
  gravityVelocity: number;
  daysSinceStart: number;
  latestSg: number;
  isStuck: boolean;
  isStalled: boolean;
  isEarly: boolean;
  isLate: boolean;
  issues: BatchDiagnostic[];
  projectedFg: number;
  expectedFg: number;
}

export interface FermentationProfileAnalysis {
  temperature: TemperatureAnalysis;
  gravity: GravityTrendAnalysis;
  currentStage: FermentationStage;
  overallHealth: "excellent" | "good" | "concerning" | "critical";
  diagnostics: BatchDiagnostic[];
}

export interface Suggestion {
  id: string;
  priority: "high" | "medium" | "low";
  title: string;
  description: string;
  action: string;
  category: DiagnosticCategory;
  relatedDiagnosticIds: string[];
}

function generateId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

function getYeastFromRecipe(recipe: Recipe): { attenuation: number; tempMin: number; tempMax: number; flocculation?: string } | null {
  if (!recipe.yeasts || recipe.yeasts.length === 0) return null;
  const primaryYeast = recipe.yeasts[0];
  const catalogYeast = findYeastInCatalog(primaryYeast.name);
  return {
    attenuation: primaryYeast.attenuation,
    tempMin: catalogYeast?.tempMin ?? 15,
    tempMax: catalogYeast?.tempMax ?? 24,
    flocculation: catalogYeast?.flocculation,
  };
}

function findYeastInCatalog(name: string): CatalogYeast | undefined {
  const catalogYeasts = yeasts;
  return catalogYeasts.find((y: CatalogYeast) => y.name.toLowerCase() === name.toLowerCase());
}

function getExpectedFg(recipe: Recipe): number {
  const stats = recipeStats(recipe);
  return stats.fg;
}

function getExpectedOg(recipe: Recipe): number {
  const stats = recipeStats(recipe);
  return stats.og;
}

function calculateTheoreticalGravityCurve(
  og: number,
  expectedFg: number,
  days: number,
  day: number
): number {
  if (day <= 0) return og;
  if (day >= days) return expectedFg;
  
  const progress = day / days;
  const attenuationCurve = 1 - Math.pow(1 - progress, 2.5);
  return og - (og - expectedFg) * attenuationCurve;
}

function getDaysSinceStart(measurements: Measurement[]): number {
  if (measurements.length === 0) return 0;
  const sorted = [...measurements].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const start = new Date(sorted[0].date).getTime();
  const now = new Date().getTime();
  return Math.max(0, (now - start) / (1000 * 60 * 60 * 24));
}

function sortMeasurements(measurements: Measurement[]): Measurement[] {
  return [...measurements].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

export function detectFermentationStage(
  measurements: Measurement[],
  recipe: Recipe,
  daysSinceStart: number
): FermentationStage {
  const yeast = getYeastFromRecipe(recipe);
  const expectedFg = getExpectedFg(recipe);
  const expectedOg = getExpectedOg(recipe);
  const fermentationDays = recipe.fermentationDays || 14;
  
  const sorted = sortMeasurements(measurements);
  const latestSg = sorted[sorted.length - 1]?.sg ?? expectedOg;
  const attenuation = expectedOg > 1 ? ((expectedOg - latestSg) / (expectedOg - 1)) * 100 : 0;
  const expectedAttenuation = yeast ? yeast.attenuation : 75;
  
  const stages: FermentationStage[] = [
    {
      stage: "lag",
      startDay: 0,
      expectedEndDay: 2,
      description: "Fase de latência: levedura adaptando-se ao mosto, multiplicação celular inicial",
      expectedGravityRange: [expectedOg, expectedOg - 0.002],
      expectedTempRange: yeast ? [yeast.tempMin, yeast.tempMax] : [18, 22],
    },
    {
      stage: "active",
      startDay: 1,
      expectedEndDay: Math.min(5, fermentationDays * 0.4),
      description: "Fermentação ativa: queda rápida de gravidade, produção de CO₂ e calor",
      expectedGravityRange: [expectedOg - 0.002, expectedOg - (expectedOg - expectedFg) * 0.6],
      expectedTempRange: yeast ? [yeast.tempMin, yeast.tempMax] : [18, 22],
    },
    {
      stage: "deceleration",
      startDay: Math.min(4, fermentationDays * 0.3),
      expectedEndDay: Math.min(10, fermentationDays * 0.7),
      description: "Desaceleração: queda de gravidade diminui, levedura começa a flocular",
      expectedGravityRange: [expectedOg - (expectedOg - expectedFg) * 0.6, expectedOg - (expectedOg - expectedFg) * 0.9],
      expectedTempRange: yeast ? [yeast.tempMin + 1, yeast.tempMax + 1] : [19, 23],
    },
    {
      stage: "stationary",
      startDay: Math.min(8, fermentationDays * 0.6),
      expectedEndDay: fermentationDays,
      description: "Estacionária: gravidade estável, atenuação final atingida, maturação",
      expectedGravityRange: [expectedFg - 0.002, expectedFg + 0.002],
      expectedTempRange: yeast ? [yeast.tempMin, yeast.tempMax] : [18, 22],
    },
    {
      stage: "conditioning",
      startDay: fermentationDays,
      expectedEndDay: fermentationDays + 14,
      description: "Condicionamento: limpeza de sabores, carbonatação natural, clarificação",
      expectedGravityRange: [expectedFg - 0.001, expectedFg + 0.001],
      expectedTempRange: [0, 15],
    },
  ];

  for (const stage of stages) {
    if (daysSinceStart >= stage.startDay && daysSinceStart <= stage.expectedEndDay) {
      return stage;
    }
  }

  if (daysSinceStart < stages[0].startDay) return stages[0];
  return stages[stages.length - 1];
}

export function analyzeTemperatureProfile(
  measurements: Measurement[],
  recipe: Recipe
): TemperatureAnalysis {
  const yeast = getYeastFromRecipe(recipe);
  const tempMin = yeast?.tempMin ?? 15;
  const tempMax = yeast?.tempMax ?? 24;
  const targetTemp = recipe.fermentationTempC || (tempMin + tempMax) / 2;
  
  const validMeasurements = measurements.filter(
    m => m.tempC !== undefined && m.tempC !== null && !isNaN(m.tempC)
  );
  
  if (validMeasurements.length === 0) {
    return {
      inRangePercentage: 0,
      avgTempC: targetTemp,
      minTempC: targetTemp,
      maxTempC: targetTemp,
      tempSpikes: [],
      tempDrops: [],
      adherenceScore: 0,
      issues: [{
        id: generateId(),
        severity: "warning",
        category: "temperature",
        title: "Sem dados de temperatura",
        description: "Nenhuma medição de temperatura válida encontrada para análise",
        suggestedAction: "Configure um dispositivo de monitoramento de temperatura (Tilt, iSpindel, RAPT) ou insira medições manuais",
        confidence: 0.9,
        affectedMeasurementIds: [],
        detectedAt: new Date().toISOString(),
      }],
    };
  }

  const temps = validMeasurements.map(m => m.tempC!);
  const avgTempC = temps.reduce((a, b) => a + b, 0) / temps.length;
  const minTempC = Math.min(...temps);
  const maxTempC = Math.max(...temps);
  
  const inRange = temps.filter(t => t >= tempMin && t <= tempMax).length;
  const inRangePercentage = (inRange / temps.length) * 100;
  
  const tempSpikes: { date: string; tempC: number; deviation: number }[] = [];
  const tempDrops: { date: string; tempC: number; deviation: number }[] = [];
  
  for (const m of validMeasurements) {
    const deviation = m.tempC! - targetTemp;
    if (deviation > 2) {
      tempSpikes.push({ date: m.date, tempC: m.tempC!, deviation });
    } else if (deviation < -2) {
      tempDrops.push({ date: m.date, tempC: m.tempC!, deviation: Math.abs(deviation) });
    }
  }

  const adherenceScore = Math.max(0, 100 - (tempSpikes.length + tempDrops.length) * 10 - Math.abs(avgTempC - targetTemp) * 5);

  const issues: BatchDiagnostic[] = [];
  
  if (inRangePercentage < 70) {
    issues.push({
      id: generateId(),
      severity: inRangePercentage < 40 ? "critical" : "warning",
      category: "temperature",
      title: "Temperatura fora da faixa ideal",
      description: `Apenas ${inRangePercentage.toFixed(0)}% das medições estão na faixa ideal (${tempMin}–${tempMax}°C). Média: ${avgTempC.toFixed(1)}°C`,
      suggestedAction: avgTempC > targetTemp 
        ? `Baixe a temperatura em ${(avgTempC - targetTemp).toFixed(1)}°C para ${targetTemp}°C`
        : `Aumente a temperatura em ${(targetTemp - avgTempC).toFixed(1)}°C para ${targetTemp}°C`,
      confidence: 0.85,
      affectedMeasurementIds: validMeasurements.map(m => m.id),
      detectedAt: new Date().toISOString(),
      expectedValue: targetTemp,
      actualValue: avgTempC,
    });
  }

  if (tempSpikes.length > 0) {
    const maxSpike = tempSpikes.reduce((max, s) => s.deviation > max.deviation ? s : max, tempSpikes[0]);
    issues.push({
      id: generateId(),
      severity: maxSpike.deviation > 5 ? "critical" : "warning",
      category: "temperature",
      title: "Pico de temperatura detectado",
      description: `Temperatura subiu ${maxSpike.deviation.toFixed(1)}°C acima do alvo (${maxSpike.tempC.toFixed(1)}°C) em ${maxSpike.date.slice(0, 10)}`,
      suggestedAction: "Verifique controle de temperatura (câmara, jacket, serpentina). Considere resfriamento de emergência",
      confidence: 0.9,
      affectedMeasurementIds: [maxSpike.date],
      detectedAt: new Date().toISOString(),
      expectedValue: targetTemp,
      actualValue: maxSpike.tempC,
      threshold: targetTemp + 2,
    });
  }

  if (tempDrops.length > 0) {
    const maxDrop = tempDrops.reduce((max, d) => d.deviation > max.deviation ? d : max, tempDrops[0]);
    issues.push({
      id: generateId(),
      severity: maxDrop.deviation > 5 ? "critical" : "warning",
      category: "temperature",
      title: "Queda brusca de temperatura",
      description: `Temperatura caiu ${maxDrop.deviation.toFixed(1)}°C abaixo do alvo (${maxDrop.tempC.toFixed(1)}°C) em ${maxDrop.date.slice(0, 10)}`,
      suggestedAction: "Verifique aquecimento ou isolamento. Quedas bruscas podem causar floculação prematura",
      confidence: 0.85,
      affectedMeasurementIds: [maxDrop.date],
      detectedAt: new Date().toISOString(),
      expectedValue: targetTemp,
      actualValue: maxDrop.tempC,
      threshold: targetTemp - 2,
    });
  }

  return {
    inRangePercentage,
    avgTempC,
    minTempC,
    maxTempC,
    tempSpikes,
    tempDrops,
    adherenceScore: Math.round(adherenceScore),
    issues,
  };
}

export function analyzeGravityTrend(
  measurements: Measurement[],
  recipe: Recipe
): GravityTrendAnalysis {
  const expectedOg = getExpectedOg(recipe);
  const expectedFg = getExpectedFg(recipe);
  const yeast = getYeastFromRecipe(recipe);
  const expectedAttenuation = yeast?.attenuation ?? 75;
  const fermentationDays = recipe.fermentationDays || 14;
  
  const sorted = sortMeasurements(measurements);
  const validMeasurements = sorted.filter(m => m.sg !== undefined && m.sg !== null && !isNaN(m.sg));
  
  if (validMeasurements.length < 2) {
    return {
      currentAttenuationPct: 0,
      expectedAttenuationPct: expectedAttenuation,
      attenuationRate: 0,
      expectedRate: (expectedOg - expectedFg) / fermentationDays,
      gravityVelocity: 0,
      daysSinceStart: getDaysSinceStart(measurements),
      latestSg: expectedOg,
      isStuck: false,
      isStalled: false,
      isEarly: false,
      isLate: false,
      issues: [{
        id: generateId(),
        severity: "info",
        category: "gravity",
        title: "Dados insuficientes para análise de gravidade",
        description: "São necessárias pelo menos 2 medições de gravidade válidas",
        suggestedAction: "Aguarde mais medições ou insira leituras manuais de densímetro",
        confidence: 0.5,
        affectedMeasurementIds: [],
        detectedAt: new Date().toISOString(),
      }],
      projectedFg: expectedFg,
      expectedFg,
    };
  }

  const firstSg = validMeasurements[0].sg;
  const latestSg = validMeasurements[validMeasurements.length - 1].sg;
  const daysSinceStart = getDaysSinceStart(measurements);
  
  const currentAttenuationPct = expectedOg > 1 ? ((expectedOg - latestSg) / (expectedOg - 1)) * 100 : 0;
  
  let attenuationRate = 0;
  let gravityVelocity = 0;
  
  if (daysSinceStart > 0.1) {
    attenuationRate = currentAttenuationPct / daysSinceStart;
    gravityVelocity = (firstSg - latestSg) / daysSinceStart;
  }
  
  const expectedRate = expectedAttenuation / fermentationDays;
  const projectedFg = latestSg - gravityVelocity * Math.max(0, fermentationDays - daysSinceStart);
  
  const isStuck = currentAttenuationPct < expectedAttenuation * 0.3 && daysSinceStart > 3;
  const isStalled = gravityVelocity < 0.0005 && daysSinceStart > 2 && currentAttenuationPct < expectedAttenuation * 0.8;
  const isEarly = currentAttenuationPct > expectedAttenuation * 0.9 && daysSinceStart < fermentationDays * 0.5;
  const isLate = currentAttenuationPct < expectedAttenuation * 0.7 && daysSinceStart > fermentationDays;

  const issues: BatchDiagnostic[] = [];
  
  if (isStuck) {
    issues.push({
      id: generateId(),
      severity: "critical",
      category: "gravity",
      title: "Fermentação parada (stuck fermentation)",
      description: `Atenuação atual: ${currentAttenuationPct.toFixed(1)}% (esperado: ${expectedAttenuation}%). Gravidade não cai há ${daysSinceStart.toFixed(1)} dias`,
      suggestedAction: "Verifique viabilidade da levedura. Considere re-pitch com levedura fresca ou starter ativo. Aqueça 2-3°C para estimular atividade",
      confidence: 0.9,
      affectedMeasurementIds: validMeasurements.slice(-3).map(m => m.id),
      detectedAt: new Date().toISOString(),
      expectedValue: expectedOg - (expectedOg - expectedFg) * 0.3,
      actualValue: latestSg,
    });
  } else if (isStalled) {
    issues.push({
      id: generateId(),
      severity: "warning",
      category: "gravity",
      title: "Fermentação estagnada (stalled fermentation)",
      description: `Queda de gravidade muito lenta (${gravityVelocity.toFixed(5)} SG/dia). Atenuação: ${currentAttenuationPct.toFixed(1)}%`,
      suggestedAction: "Aumente temperatura em 1-2°C. Verifique se levedura floculou precocemente. Considere agitação suave ou nutriente",
      confidence: 0.8,
      affectedMeasurementIds: validMeasurements.slice(-5).map(m => m.id),
      detectedAt: new Date().toISOString(),
      expectedValue: expectedOg - (expectedOg - expectedFg) * (daysSinceStart / fermentationDays),
      actualValue: latestSg,
    });
  } else if (isEarly) {
    issues.push({
      id: generateId(),
      severity: "info",
      category: "gravity",
      title: "Fermentação adiantada",
      description: `Atenuação de ${currentAttenuationPct.toFixed(1)}% atingida em apenas ${daysSinceStart.toFixed(1)} dias (previsto: ${fermentationDays} dias)`,
      suggestedAction: "Monitore para evitar super-atenuação. Considere baixar temperatura para desacelerar se necessário",
      confidence: 0.7,
      affectedMeasurementIds: validMeasurements.slice(-3).map(m => m.id),
      detectedAt: new Date().toISOString(),
      expectedValue: expectedOg - (expectedOg - expectedFg) * (daysSinceStart / fermentationDays),
      actualValue: latestSg,
    });
  } else if (isLate) {
    issues.push({
      id: generateId(),
      severity: "warning",
      category: "gravity",
      title: "Fermentação atrasada",
      description: `Apenas ${currentAttenuationPct.toFixed(1)}% de atenuação após ${daysSinceStart.toFixed(1)} dias (meta: ${expectedAttenuation}% em ${fermentationDays} dias)`,
      suggestedAction: "Aumente temperatura em 1-2°C. Verifique saúde da levedura. Considere adição de nutriente ou oxigenação",
      confidence: 0.75,
      affectedMeasurementIds: validMeasurements.slice(-5).map(m => m.id),
      detectedAt: new Date().toISOString(),
      expectedValue: expectedOg - (expectedOg - expectedFg) * (daysSinceStart / fermentationDays),
      actualValue: latestSg,
    });
  }

  const theoreticalSg = calculateTheoreticalGravityCurve(expectedOg, expectedFg, fermentationDays, daysSinceStart);
  const gravityDeviation = Math.abs(latestSg - theoreticalSg);
  
  if (gravityDeviation > 0.005) {
    issues.push({
      id: generateId(),
      severity: gravityDeviation > 0.01 ? "warning" : "info",
      category: "gravity",
      title: "Desvio da curva teórica de gravidade",
      description: `Gravidade atual (${latestSg.toFixed(3)}) difere ${gravityDeviation > 0 ? 'acima' : 'abaixo'} do esperado (${theoreticalSg.toFixed(3)}) por ${gravityDeviation.toFixed(3)} SG`,
      suggestedAction: gravityDeviation > 0 
        ? "Fermentação mais lenta que o esperado. Verifique temperatura e saúde da levedura"
        : "Fermentação mais rápida que o esperado. Monitore para evitar super-atenuação",
      confidence: 0.7,
      affectedMeasurementIds: [validMeasurements[validMeasurements.length - 1].id],
      detectedAt: new Date().toISOString(),
      expectedValue: theoreticalSg,
      actualValue: latestSg,
    });
  }

  return {
    currentAttenuationPct,
    expectedAttenuationPct: expectedAttenuation,
    attenuationRate,
    expectedRate,
    gravityVelocity,
    daysSinceStart,
    latestSg,
    isStuck,
    isStalled,
    isEarly,
    isLate,
    issues,
    projectedFg: Math.max(expectedFg * 0.9, projectedFg),
    expectedFg,
  };
}

export function analyzeFermentationProfile(
  measurements: Measurement[],
  recipe: Recipe,
  config?: AlertConfig
): FermentationProfileAnalysis {
  const temperature = analyzeTemperatureProfile(measurements, recipe);
  const gravity = analyzeGravityTrend(measurements, recipe);
  const daysSinceStart = getDaysSinceStart(measurements);
  const currentStage = detectFermentationStage(measurements, recipe, daysSinceStart);
  
  const allDiagnostics = [...temperature.issues, ...gravity.issues];
  
  if (config) {
    const tempConfigIssues = checkAlertConfigAgainstMeasurements(config, measurements);
    allDiagnostics.push(...tempConfigIssues);
  }
  
  let overallHealth: FermentationProfileAnalysis["overallHealth"] = "excellent";
  const hasCritical = allDiagnostics.some(d => d.severity === "critical");
  const hasWarning = allDiagnostics.some(d => d.severity === "warning");
  
  if (hasCritical) overallHealth = "critical";
  else if (hasWarning) overallHealth = "concerning";
  else if (allDiagnostics.length > 0) overallHealth = "good";
  
  return {
    temperature,
    gravity,
    currentStage,
    overallHealth,
    diagnostics: allDiagnostics,
  };
}

function checkAlertConfigAgainstMeasurements(
  config: AlertConfig,
  measurements: Measurement[]
): BatchDiagnostic[] {
  const issues: BatchDiagnostic[] = [];
  const valid = measurements.filter(m => m.sg !== undefined && m.tempC !== undefined);
  if (valid.length === 0) return issues;
  
  const latest = valid[valid.length - 1];
  
  if (config.tempMin !== undefined && latest.tempC! < config.tempMin) {
    issues.push({
      id: generateId(),
      severity: "warning",
      category: "temperature",
      title: "Temperatura abaixo do mínimo configurado",
      description: `Temperatura atual ${latest.tempC!.toFixed(1)}°C < mínimo ${config.tempMin}°C`,
      suggestedAction: `Aumente temperatura para pelo menos ${config.tempMin}°C`,
      confidence: 0.95,
      affectedMeasurementIds: [latest.id],
      detectedAt: new Date().toISOString(),
      expectedValue: config.tempMin,
      actualValue: latest.tempC,
      threshold: config.tempMin,
    });
  }
  
  if (config.tempMax !== undefined && latest.tempC! > config.tempMax) {
    issues.push({
      id: generateId(),
      severity: "warning",
      category: "temperature",
      title: "Temperatura acima do máximo configurado",
      description: `Temperatura atual ${latest.tempC!.toFixed(1)}°C > máximo ${config.tempMax}°C`,
      suggestedAction: `Baixe temperatura para no máximo ${config.tempMax}°C`,
      confidence: 0.95,
      affectedMeasurementIds: [latest.id],
      detectedAt: new Date().toISOString(),
      expectedValue: config.tempMax,
      actualValue: latest.tempC,
      threshold: config.tempMax,
    });
  }
  
  if (config.gravityMin !== undefined && latest.sg! < config.gravityMin) {
    issues.push({
      id: generateId(),
      severity: "warning",
      category: "gravity",
      title: "Gravidade abaixo do mínimo configurado",
      description: `Gravidade atual ${latest.sg!.toFixed(3)} SG < mínimo ${config.gravityMin.toFixed(3)} SG`,
      suggestedAction: "Verifique se fermentação completou ou se há erro de leitura",
      confidence: 0.8,
      affectedMeasurementIds: [latest.id],
      detectedAt: new Date().toISOString(),
      expectedValue: config.gravityMin,
      actualValue: latest.sg,
      threshold: config.gravityMin,
    });
  }
  
  return issues;
}

export function generateSuggestions(diagnostics: BatchDiagnostic[]): Suggestion[] {
  const suggestions: Suggestion[] = [];
  const seenActions = new Set<string>();
  
  for (const diag of diagnostics) {
    const actionKey = diag.suggestedAction.toLowerCase().slice(0, 50);
    if (seenActions.has(actionKey)) continue;
    seenActions.add(actionKey);
    
    let priority: Suggestion["priority"] = "medium";
    if (diag.severity === "critical") priority = "high";
    else if (diag.severity === "info") priority = "low";
    
    suggestions.push({
      id: generateId(),
      priority,
      title: diag.title,
      description: diag.description,
      action: diag.suggestedAction,
      category: diag.category,
      relatedDiagnosticIds: [diag.id],
    });
  }
  
  const categoryActions: Record<DiagnosticCategory, string[]> = {
    temperature: [
      "Baixe temperatura em 2°C",
      "Aumente temperatura em 1-2°C",
      "Verifique controle de temperatura (câmara, jacket, serpentina)",
      "Isole o fermentador contra variações ambientais",
    ],
    gravity: [
      "AeraçãO adicional recomendada",
      "Considere adicionar levedura fresca (re-pitch)",
      "Prepare starter ativo para re-pitch",
      "Adicione nutriente de levedura",
      "Agite suavemente o fermentador para ressuspender levedura",
    ],
    activity: [
      "Verifique vedação do fermentador e airlock",
      "Confirme atividade com bolhas no airlock",
      "Meça gravidade com densímetro para validar sensor",
    ],
    yeast: [
      "Verifique viabilidade da levedura (data de validade, armazenamento)",
      "Considere levedura de backup para emergência",
    ],
    process: [
      "Registre medições com maior frequência",
      "Calibre equipamentos de medição",
    ],
  };
  
  for (const diag of diagnostics) {
    const extraActions = categoryActions[diag.category] || [];
    for (const action of extraActions) {
      const actionKey = action.toLowerCase().slice(0, 50);
      if (seenActions.has(actionKey)) continue;
      seenActions.add(actionKey);
      
      let priority: Suggestion["priority"] = "low";
      if (diag.severity === "critical") priority = "high";
      else if (diag.severity === "warning") priority = "medium";
      
      suggestions.push({
        id: generateId(),
        priority,
        title: `Ação sugerida: ${action}`,
        description: `Baseado em: ${diag.title}`,
        action,
        category: diag.category,
        relatedDiagnosticIds: [diag.id],
      });
    }
  }
  
  return suggestions.sort((a, b) => {
    const priorityOrder = { high: 0, medium: 1, low: 2 };
    return priorityOrder[a.priority] - priorityOrder[b.priority];
  });
}

export function compareActualVsExpected(
  measurements: Measurement[],
  recipe: Recipe
): {
  gravityComparison: { day: number; actual: number; expected: number; deviation: number }[];
  temperatureComparison: { day: number; actual: number; expected: number; deviation: number }[];
  summary: { avgGravityDeviation: number; avgTempDeviation: number; maxGravityDeviation: number; maxTempDeviation: number };
} {
  const expectedOg = getExpectedOg(recipe);
  const expectedFg = getExpectedFg(recipe);
  const fermentationDays = recipe.fermentationDays || 14;
  const targetTemp = recipe.fermentationTempC || 20;
  
  const sorted = sortMeasurements(measurements);
  const validGravity = sorted.filter(m => m.sg !== undefined && m.sg !== null);
  const validTemp = sorted.filter(m => m.tempC !== undefined && m.tempC !== null);
  
  const gravityComparison = validGravity.map(m => {
    const day = (new Date(m.date).getTime() - new Date(sorted[0].date).getTime()) / (1000 * 60 * 60 * 24);
    const expected = calculateTheoreticalGravityCurve(expectedOg, expectedFg, fermentationDays, day);
    return {
      day: Math.round(day * 10) / 10,
      actual: m.sg!,
      expected: Math.round(expected * 1000) / 1000,
      deviation: Math.round((m.sg! - expected) * 10000) / 10000,
    };
  });
  
  const temperatureComparison = validTemp.map(m => {
    const day = (new Date(m.date).getTime() - new Date(sorted[0].date).getTime()) / (1000 * 60 * 60 * 24);
    return {
      day: Math.round(day * 10) / 10,
      actual: m.tempC!,
      expected: targetTemp,
      deviation: Math.round((m.tempC! - targetTemp) * 10) / 10,
    };
  });
  
  const gravityDeviations = gravityComparison.map(c => Math.abs(c.deviation));
  const tempDeviations = temperatureComparison.map(c => Math.abs(c.deviation));
  
  return {
    gravityComparison,
    temperatureComparison,
    summary: {
      avgGravityDeviation: gravityDeviations.length ? gravityDeviations.reduce((a, b) => a + b, 0) / gravityDeviations.length : 0,
      avgTempDeviation: tempDeviations.length ? tempDeviations.reduce((a, b) => a + b, 0) / tempDeviations.length : 0,
      maxGravityDeviation: gravityDeviations.length ? Math.max(...gravityDeviations) : 0,
      maxTempDeviation: tempDeviations.length ? Math.max(...tempDeviations) : 0,
    },
  };
}

export function estimateFermentationCompletion(
  measurements: Measurement[],
  recipe: Recipe
): { estimatedDaysRemaining: number; projectedFg: number; confidence: number } {
  const gravity = analyzeGravityTrend(measurements, recipe);
  const expectedFg = getExpectedFg(recipe);
  
  if (gravity.gravityVelocity <= 0) {
    return {
      estimatedDaysRemaining: gravity.isStuck ? 999 : 0,
      projectedFg: gravity.latestSg ?? expectedFg,
      confidence: 0.3,
    };
  }
  
  const remainingGravity = (gravity.latestSg ?? gravity.projectedFg) - expectedFg;
  const daysRemaining = Math.max(0, remainingGravity / gravity.gravityVelocity);
  
  let confidence = 0.7;
  if (gravity.daysSinceStart < 2) confidence = 0.4;
  else if (gravity.isStalled) confidence = 0.5;
  else if (gravity.currentAttenuationPct > gravity.expectedAttenuationPct * 0.9) confidence = 0.85;
  
  return {
    estimatedDaysRemaining: Math.round(daysRemaining * 10) / 10,
    projectedFg: Math.max(expectedFg, gravity.projectedFg),
    confidence: Math.round(confidence * 100) / 100,
  };
}

interface BatchDiagnosticInput {
  measurements: Measurement[];
  recipe: Recipe;
  config?: AlertConfig;
}

export function runFullDiagnostics(input: BatchDiagnosticInput): {
  profile: FermentationProfileAnalysis;
  suggestions: Suggestion[];
  comparison: ReturnType<typeof compareActualVsExpected>;
  completion: ReturnType<typeof estimateFermentationCompletion>;
} {
  const profile = analyzeFermentationProfile(input.measurements, input.recipe, input.config);
  const suggestions = generateSuggestions(profile.diagnostics);
  const comparison = compareActualVsExpected(input.measurements, input.recipe);
  const completion = estimateFermentationCompletion(input.measurements, input.recipe);
  
  return { profile, suggestions, comparison, completion };
}
