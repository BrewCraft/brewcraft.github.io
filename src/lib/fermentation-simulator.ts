/**
 * Fermentation simulation using modified Gompertz kinetics.
 *
 * References:
 * - Modified Gompertz equation for microbial growth (Zwietering et al., 1990)
 * - Arrhenius temperature dependence for microbial growth rates
 * - Cardinal temperature model for yeast fermentation (Ratkowsky et al., 1982)
 * - Brewing yeast kinetics (Boulton & Quain, 2001; Fix, 1999)
 */

import { sgToPlato, platoToSg } from "./brewing";

export interface YeastProfile {
  name: string;
  lab: string;
  type: "Ale" | "Lager" | "Hybrid" | "Wild" | "Bacteria";
  attenuationMin: number;
  attenuationMax: number;
  attenuationTypical: number;
  tempMin: number;
  tempOpt: number;
  tempMax: number;
  alcoholTolerance: number;
  flocculation: "Low" | "Medium" | "Medium-High" | "High" | "Very High";
  muMaxOpt: number;
  lagPhaseOpt: number;
  asymptoticA: number;
}

export const yeastDatabase: YeastProfile[] = [
  {
    name: "SafAle US-05",
    lab: "Fermentis",
    type: "Ale",
    attenuationMin: 78,
    attenuationMax: 82,
    attenuationTypical: 80,
    tempMin: 12,
    tempOpt: 20,
    tempMax: 25,
    alcoholTolerance: 11,
    flocculation: "Medium",
    muMaxOpt: 0.35,
    lagPhaseOpt: 6,
    asymptoticA: 1.2,
  },
  {
    name: "SafAle S-04",
    lab: "Fermentis",
    type: "Ale",
    attenuationMin: 72,
    attenuationMax: 78,
    attenuationTypical: 75,
    tempMin: 12,
    tempOpt: 18,
    tempMax: 22,
    alcoholTolerance: 10,
    flocculation: "High",
    muMaxOpt: 0.30,
    lagPhaseOpt: 8,
    asymptoticA: 1.1,
  },
  {
    name: "SafAle WB-06",
    lab: "Fermentis",
    type: "Ale",
    attenuationMin: 82,
    attenuationMax: 88,
    attenuationTypical: 85,
    tempMin: 15,
    tempOpt: 21,
    tempMax: 26,
    alcoholTolerance: 11,
    flocculation: "Low",
    muMaxOpt: 0.40,
    lagPhaseOpt: 4,
    asymptoticA: 1.3,
  },
  {
    name: "SafAle BE-256",
    lab: "Fermentis",
    type: "Ale",
    attenuationMin: 80,
    attenuationMax: 86,
    attenuationTypical: 83,
    tempMin: 12,
    tempOpt: 22,
    tempMax: 28,
    alcoholTolerance: 12,
    flocculation: "High",
    muMaxOpt: 0.38,
    lagPhaseOpt: 5,
    asymptoticA: 1.25,
  },
  {
    name: "SafAle T-58",
    lab: "Fermentis",
    type: "Ale",
    attenuationMin: 70,
    attenuationMax: 76,
    attenuationTypical: 73,
    tempMin: 12,
    tempOpt: 20,
    tempMax: 25,
    alcoholTolerance: 10,
    flocculation: "Medium",
    muMaxOpt: 0.28,
    lagPhaseOpt: 10,
    asymptoticA: 1.05,
  },
  {
    name: "SafAle K-97",
    lab: "Fermentis",
    type: "Ale",
    attenuationMin: 78,
    attenuationMax: 82,
    attenuationTypical: 80,
    tempMin: 12,
    tempOpt: 20,
    tempMax: 25,
    alcoholTolerance: 11,
    flocculation: "Medium",
    muMaxOpt: 0.32,
    lagPhaseOpt: 6,
    asymptoticA: 1.15,
  },
  {
    name: "SafAle S-33",
    lab: "Fermentis",
    type: "Ale",
    attenuationMin: 68,
    attenuationMax: 74,
    attenuationTypical: 71,
    tempMin: 12,
    tempOpt: 20,
    tempMax: 25,
    alcoholTolerance: 9,
    flocculation: "Low",
    muMaxOpt: 0.25,
    lagPhaseOpt: 12,
    asymptoticA: 1.0,
  },
  {
    name: "SafAle BE-134",
    lab: "Fermentis",
    type: "Ale",
    attenuationMin: 86,
    attenuationMax: 92,
    attenuationTypical: 89,
    tempMin: 15,
    tempOpt: 24,
    tempMax: 30,
    alcoholTolerance: 13,
    flocculation: "Low",
    muMaxOpt: 0.45,
    lagPhaseOpt: 4,
    asymptoticA: 1.4,
  },
  {
    name: "SafLager W-34/70",
    lab: "Fermentis",
    type: "Lager",
    attenuationMin: 80,
    attenuationMax: 85,
    attenuationTypical: 82,
    tempMin: 8,
    tempOpt: 12,
    tempMax: 18,
    alcoholTolerance: 10,
    flocculation: "High",
    muMaxOpt: 0.22,
    lagPhaseOpt: 15,
    asymptoticA: 1.1,
  },
  {
    name: "SafLager S-23",
    lab: "Fermentis",
    type: "Lager",
    attenuationMin: 78,
    attenuationMax: 84,
    attenuationTypical: 81,
    tempMin: 8,
    tempOpt: 12,
    tempMax: 18,
    alcoholTolerance: 10,
    flocculation: "High",
    muMaxOpt: 0.20,
    lagPhaseOpt: 18,
    asymptoticA: 1.05,
  },
  {
    name: "Nottingham",
    lab: "Lallemand",
    type: "Ale",
    attenuationMin: 77,
    attenuationMax: 83,
    attenuationTypical: 80,
    tempMin: 8,
    tempOpt: 18,
    tempMax: 24,
    alcoholTolerance: 11,
    flocculation: "High",
    muMaxOpt: 0.33,
    lagPhaseOpt: 5,
    asymptoticA: 1.2,
  },
  {
    name: "Verdant IPA",
    lab: "Lallemand",
    type: "Ale",
    attenuationMin: 74,
    attenuationMax: 80,
    attenuationTypical: 77,
    tempMin: 16,
    tempOpt: 20,
    tempMax: 24,
    alcoholTolerance: 11,
    flocculation: "Medium",
    muMaxOpt: 0.30,
    lagPhaseOpt: 7,
    asymptoticA: 1.1,
  },
  {
    name: "Voss Kveik",
    lab: "Lallemand",
    type: "Ale",
    attenuationMin: 75,
    attenuationMax: 82,
    attenuationTypical: 78,
    tempMin: 20,
    tempOpt: 35,
    tempMax: 42,
    alcoholTolerance: 14,
    flocculation: "High",
    muMaxOpt: 0.60,
    lagPhaseOpt: 2,
    asymptoticA: 1.5,
  },
  {
    name: "Belle Saison",
    lab: "Lallemand",
    type: "Ale",
    attenuationMin: 86,
    attenuationMax: 92,
    attenuationTypical: 89,
    tempMin: 12,
    tempOpt: 25,
    tempMax: 35,
    alcoholTolerance: 13,
    flocculation: "Low",
    muMaxOpt: 0.42,
    lagPhaseOpt: 6,
    asymptoticA: 1.35,
  },
  {
    name: "Novalager",
    lab: "Lallemand",
    type: "Lager",
    attenuationMin: 77,
    attenuationMax: 83,
    attenuationTypical: 80,
    tempMin: 8,
    tempOpt: 14,
    tempMax: 22,
    alcoholTolerance: 10,
    flocculation: "Medium",
    muMaxOpt: 0.24,
    lagPhaseOpt: 12,
    asymptoticA: 1.1,
  },
  {
    name: "Diamond Lager",
    lab: "Lallemand",
    type: "Lager",
    attenuationMin: 74,
    attenuationMax: 80,
    attenuationTypical: 77,
    tempMin: 8,
    tempOpt: 12,
    tempMax: 16,
    alcoholTolerance: 10,
    flocculation: "High",
    muMaxOpt: 0.21,
    lagPhaseOpt: 16,
    asymptoticA: 1.05,
  },
  {
    name: "Mangrove Jack's M21 Belgian Wit",
    lab: "Mangrove Jack's",
    type: "Ale",
    attenuationMin: 69,
    attenuationMax: 75,
    attenuationTypical: 72,
    tempMin: 16,
    tempOpt: 22,
    tempMax: 27,
    alcoholTolerance: 9,
    flocculation: "Low",
    muMaxOpt: 0.28,
    lagPhaseOpt: 8,
    asymptoticA: 1.05,
  },
  {
    name: "Mangrove Jack's M44 US West Coast",
    lab: "Mangrove Jack's",
    type: "Ale",
    attenuationMin: 78,
    attenuationMax: 84,
    attenuationTypical: 81,
    tempMin: 16,
    tempOpt: 20,
    tempMax: 24,
    alcoholTolerance: 11,
    flocculation: "High",
    muMaxOpt: 0.34,
    lagPhaseOpt: 5,
    asymptoticA: 1.2,
  },
  {
    name: "WLP001 California Ale",
    lab: "White Labs",
    type: "Ale",
    attenuationMin: 73,
    attenuationMax: 80,
    attenuationTypical: 77,
    tempMin: 16,
    tempOpt: 20,
    tempMax: 24,
    alcoholTolerance: 11,
    flocculation: "Medium",
    muMaxOpt: 0.31,
    lagPhaseOpt: 6,
    asymptoticA: 1.15,
  },
  {
    name: "WLP300 Hefeweizen Ale",
    lab: "White Labs",
    type: "Ale",
    attenuationMin: 70,
    attenuationMax: 77,
    attenuationTypical: 74,
    tempMin: 18,
    tempOpt: 21,
    tempMax: 24,
    alcoholTolerance: 10,
    flocculation: "Low",
    muMaxOpt: 0.27,
    lagPhaseOpt: 7,
    asymptoticA: 1.05,
  },
  {
    name: "WLP500 Monastery Ale",
    lab: "White Labs",
    type: "Ale",
    attenuationMin: 73,
    attenuationMax: 80,
    attenuationTypical: 77,
    tempMin: 16,
    tempOpt: 20,
    tempMax: 24,
    alcoholTolerance: 12,
    flocculation: "Medium",
    muMaxOpt: 0.30,
    lagPhaseOpt: 8,
    asymptoticA: 1.1,
  },
  {
    name: "WY1968 London ESB",
    lab: "Wyeast",
    type: "Ale",
    attenuationMin: 66,
    attenuationMax: 72,
    attenuationTypical: 69,
    tempMin: 16,
    tempOpt: 20,
    tempMax: 24,
    alcoholTolerance: 10,
    flocculation: "Very High",
    muMaxOpt: 0.25,
    lagPhaseOpt: 10,
    asymptoticA: 1.0,
  },
];

export type TemperatureProfile =
  | { kind: "constant"; temperatureC: number }
  | { kind: "ramp"; startTempC: number; endTempC: number; rampStartHour: number; rampDurationHours: number }
  | { kind: "steps"; steps: Array<{ timeHours: number; temperatureC: number }> };

export interface FermentationParams {
  originalGravity: number;
  yeast: YeastProfile | string;
  volumeL: number;
  temperatureProfile: TemperatureProfile;
  simulationHours: number;
  timeStepHours?: number;
  pitchRateMillionPerMlPerPlato?: number;
  viabilityPercent?: number;
}

export interface SimulationPoint {
  timeHours: number;
  sg: number;
  temperatureC: number;
  abv: number;
  co2RateGPerHour: number;
  apparentAttenuationPct: number;
  realAttenuationPct: number;
  cellsBillionsPerMl: number;
}

export interface SimulationResult {
  points: SimulationPoint[];
  finalGravity: number;
  finalAbv: number;
  timeToFgHours: number;
  timeToStabilizationHours: number;
  maxCo2RateGPerHour: number;
  totalCo2ProducedG: number;
  warnings: string[];
}

const R_GAS = 8.314;
const EA_DEFAULT = 65000;

function getTemperatureAt(profile: TemperatureProfile, timeHours: number): number {
  if (profile.kind === "constant") {
    return profile.temperatureC;
  }
  if (profile.kind === "ramp") {
    const { startTempC, endTempC, rampStartHour, rampDurationHours } = profile;
    if (timeHours <= rampStartHour) return startTempC;
    if (timeHours >= rampStartHour + rampDurationHours) return endTempC;
    const progress = (timeHours - rampStartHour) / rampDurationHours;
    return startTempC + (endTempC - startTempC) * progress;
  }
  const { steps } = profile;
  if (steps.length === 0) return 20;
  if (timeHours <= steps[0].timeHours) return steps[0].temperatureC;
  for (let i = 1; i < steps.length; i++) {
    if (timeHours <= steps[i].timeHours) {
      const prev = steps[i - 1];
      const curr = steps[i];
      const progress = (timeHours - prev.timeHours) / (curr.timeHours - prev.timeHours);
      return prev.temperatureC + (curr.temperatureC - prev.temperatureC) * progress;
    }
  }
  return steps[steps.length - 1].temperatureC;
}

export function getYeastProfile(yeast: YeastProfile | string): YeastProfile {
  if (typeof yeast === "string") {
    const found = yeastDatabase.find(y => y.name.toLowerCase() === yeast.toLowerCase());
    if (!found) {
      throw new Error(`Yeast strain not found: ${yeast}`);
    }
    return found;
  }
  return yeast;
}

export function estimateFG(originalGravity: number, yeastAttenuationPct: number): number {
  if (originalGravity <= 1 || yeastAttenuationPct <= 0) return originalGravity;
  const attenuation = Math.min(100, Math.max(0, yeastAttenuationPct)) / 100;
  return 1 + (originalGravity - 1) * (1 - attenuation);
}

export function calculateABV(og: number, fg: number, formula: "standard" | "alternative" = "standard"): number {
  if (og <= 1 || fg <= 0 || og <= fg) return 0;
  if (formula === "alternative") {
    return Math.max(0, (76.08 * (og - fg) / (1.775 - og)) * (fg / 0.794));
  }
  return Math.max(0, (og - fg) * 131.25);
}

export function temperatureCorrectionArrhenius(muMaxOpt: number, temperatureC: number, tempOptC: number, ea = EA_DEFAULT): number {
  const T = temperatureC + 273.15;
  const TOpt = tempOptC + 273.15;
  if (T <= 0) return 0;
  const exponent = -(ea / R_GAS) * (1 / T - 1 / TOpt);
  return Math.max(0, muMaxOpt * Math.exp(exponent));
}

export function temperatureCorrectionCardinal(
  muMaxOpt: number,
  temperatureC: number,
  tempMin: number,
  tempOpt: number,
  tempMax: number
): number {
  if (temperatureC <= tempMin || temperatureC >= tempMax) return 0;
  if (temperatureC >= tempOpt) {
    return muMaxOpt * ((tempMax - temperatureC) / (tempMax - tempOpt));
  }
  return muMaxOpt * ((temperatureC - tempMin) / (tempOpt - tempMin)) ** 2;
}

export function modifiedGompertzSG(
  timeHours: number,
  sgInitial: number,
  sgFinal: number,
  muMax: number,
  lagPhaseHours: number,
  asymptoticA: number
): number {
  if (timeHours <= 0) return sgInitial;
  if (sgInitial <= sgFinal) return sgFinal;
  if (muMax <= 0) return sgInitial;
  const e = Math.E;
  const inner = (muMax * e / asymptoticA) * (lagPhaseHours - timeHours) + 1;
  const expInner = Math.exp(inner);
  const gompertz = Math.exp(-expInner);
  return sgFinal + (sgInitial - sgFinal) * gompertz;
}

function calculateCo2Rate(sgInitial: number, sgCurrent: number, sgFinal: number, volumeL: number, muMax: number, timeHours: number): number {
  if (timeHours <= 0 || sgCurrent <= sgFinal) return 0;
  const gravityDrop = sgInitial - sgCurrent;
  const totalGravityDrop = sgInitial - sgFinal;
  if (totalGravityDrop <= 0) return 0;
  const progress = Math.min(1, gravityDrop / totalGravityDrop);
  const maxCo2GPerL = 0.45 * (sgInitial - 1) * 1000;
  const co2Rate = maxCo2GPerL * volumeL * muMax * progress * Math.exp(-muMax * timeHours * 0.5);
  return Math.max(0, co2Rate);
}

function calculateCellConcentration(
  initialCellsPerMl: number,
  muMax: number,
  lagPhaseHours: number,
  timeHours: number,
  asymptoticA: number
): number {
  if (timeHours <= lagPhaseHours) return initialCellsPerMl;
  const e = Math.E;
  const inner = (muMax * e / asymptoticA) * (lagPhaseHours - timeHours) + 1;
  const growth = Math.exp(-Math.exp(inner));
  return initialCellsPerMl + (initialCellsPerMl * 100 * growth);
}

export function simulateFermentation(params: FermentationParams): SimulationResult {
  const yeast = getYeastProfile(params.yeast);
  const og = Math.max(1.001, params.originalGravity);
  const volumeL = Math.max(0.1, params.volumeL);
  const simHours = Math.max(1, params.simulationHours);
  const timeStep = params.timeStepHours ?? 0.5;
  const pitchRate = params.pitchRateMillionPerMlPerPlato ?? 0.75;
  const viability = params.viabilityPercent ?? 100;

  const plato = sgToPlato(og);
  const targetCellsPerMl = plato * pitchRate;
  const initialViableCellsPerMl = targetCellsPerMl * (viability / 100);

  const fg = estimateFG(og, yeast.attenuationTypical);

  const points: SimulationPoint[] = [];
  let timeToFg = simHours;
  let timeToStabilization = simHours;
  let maxCo2Rate = 0;
  let totalCo2 = 0;
  let prevSg = og;
  let stabilized = false;
  const warnings: string[] = [];

  for (let t = 0; t <= simHours; t += timeStep) {
    const tempC = getTemperatureAt(params.temperatureProfile, t);
    const muMax = temperatureCorrectionCardinal(yeast.muMaxOpt, tempC, yeast.tempMin, yeast.tempOpt, yeast.tempMax);
    const lagPhase = yeast.lagPhaseOpt * (yeast.tempOpt / Math.max(0.1, tempC));

    const sg = modifiedGompertzSG(t, og, fg, muMax, lagPhase, yeast.asymptoticA);
    const abv = calculateABV(og, sg);
    const apparentAttenuation = og > 1 ? ((og - sg) / (og - 1)) * 100 : 0;
    const realAttenuation = sg > 0 ? ((sgToPlato(og) - sgToPlato(sg)) / sgToPlato(og)) * 100 : 0;
    const co2Rate = calculateCo2Rate(og, sg, fg, volumeL, muMax, t);
    const cells = calculateCellConcentration(initialViableCellsPerMl, muMax, lagPhase, t, yeast.asymptoticA);

    maxCo2Rate = Math.max(maxCo2Rate, co2Rate);
    totalCo2 += co2Rate * timeStep;

    if (!stabilized && Math.abs(prevSg - sg) < 0.0005 && t > 24) {
      timeToStabilization = t;
      stabilized = true;
    }
    if (timeToFg === simHours && sg <= fg * 1.002) {
      timeToFg = t;
    }

    points.push({
      timeHours: Math.round(t * 10) / 10,
      sg: Math.round(sg * 10000) / 10000,
      temperatureC: Math.round(tempC * 10) / 10,
      abv: Math.round(abv * 100) / 100,
      co2RateGPerHour: Math.round(co2Rate * 100) / 100,
      apparentAttenuationPct: Math.round(apparentAttenuation * 10) / 10,
      realAttenuationPct: Math.round(realAttenuation * 10) / 10,
      cellsBillionsPerMl: Math.round(cells * 100) / 100,
    });

    prevSg = sg;
  }

  if (timeToFg === simHours) {
    warnings.push(`Fermentation did not reach target FG (${fg.toFixed(3)}) within ${simHours} hours`);
  }
  if (yeast.alcoholTolerance > 0 && calculateABV(og, fg) > yeast.alcoholTolerance) {
    warnings.push(`Predicted ABV (${calculateABV(og, fg).toFixed(1)}%) exceeds yeast alcohol tolerance (${yeast.alcoholTolerance}%)`);
  }
  if (params.temperatureProfile.kind === "constant") {
    const temp = params.temperatureProfile.temperatureC;
    if (temp < yeast.tempMin || temp > yeast.tempMax) {
      warnings.push(`Temperature ${temp}°C outside yeast range (${yeast.tempMin}-${yeast.tempMax}°C)`);
    }
  }

  return {
    points,
    finalGravity: Math.round(fg * 10000) / 10000,
    finalAbv: Math.round(calculateABV(og, fg) * 100) / 100,
    timeToFgHours: Math.round(timeToFg * 10) / 10,
    timeToStabilizationHours: Math.round(timeToStabilization * 10) / 10,
    maxCo2RateGPerHour: Math.round(maxCo2Rate * 100) / 100,
    totalCo2ProducedG: Math.round(totalCo2 * 10) / 10,
    warnings,
  };
}

export function predictFermentationTime(
  params: FermentationParams,
  targetFg?: number
): { hours: number; reached: boolean; sgAtEnd: number } {
  const yeast = getYeastProfile(params.yeast);
  const og = Math.max(1.001, params.originalGravity);
  const fg = targetFg ?? estimateFG(og, yeast.attenuationTypical);
  const maxHours = params.simulationHours;

  const tempProfile = params.temperatureProfile;
  const avgTemp = tempProfile.kind === "constant"
    ? tempProfile.temperatureC
    : tempProfile.kind === "ramp"
      ? (tempProfile.startTempC + tempProfile.endTempC) / 2
      : tempProfile.steps.reduce((sum, s) => sum + s.temperatureC, 0) / Math.max(1, tempProfile.steps.length);

  const muMax = temperatureCorrectionCardinal(yeast.muMaxOpt, avgTemp, yeast.tempMin, yeast.tempOpt, yeast.tempMax);
  const lagPhase = yeast.lagPhaseOpt * (yeast.tempOpt / Math.max(0.1, avgTemp));

  if (muMax <= 0) {
    return { hours: maxHours, reached: false, sgAtEnd: og };
  }

  let t = lagPhase;
  const step = 0.5;
  while (t <= maxHours) {
    const sg = modifiedGompertzSG(t, og, fg, muMax, lagPhase, yeast.asymptoticA);
    if (sg <= fg * 1.001) {
      return { hours: Math.round(t * 10) / 10, reached: true, sgAtEnd: Math.round(sg * 10000) / 10000 };
    }
    t += step;
  }

  const finalSg = modifiedGompertzSG(maxHours, og, fg, muMax, lagPhase, yeast.asymptoticA);
  return { hours: maxHours, reached: false, sgAtEnd: Math.round(finalSg * 10000) / 10000 };
}

export interface ScenarioVariation {
  label: string;
  temperatureProfile?: TemperatureProfile;
  yeast?: YeastProfile | string;
  originalGravity?: number;
  pitchRateMillionPerMlPerPlato?: number;
  viabilityPercent?: number;
}

export function compareScenarios(
  baseParams: FermentationParams,
  variations: ScenarioVariation[]
): Array<{ label: string; result: SimulationResult; diff: { fg: number; abv: number; timeToFg: number } }> {
  const baseResult = simulateFermentation(baseParams);
  const results = variations.map(v => {
    const params: FermentationParams = {
      ...baseParams,
      ...v,
      yeast: v.yeast ?? baseParams.yeast,
      temperatureProfile: v.temperatureProfile ?? baseParams.temperatureProfile,
    };
    const result = simulateFermentation(params);
    return {
      label: v.label,
      result,
      diff: {
        fg: Math.round((result.finalGravity - baseResult.finalGravity) * 10000) / 10000,
        abv: Math.round((result.finalAbv - baseResult.finalAbv) * 100) / 100,
        timeToFg: Math.round((result.timeToFgHours - baseResult.timeToFgHours) * 10) / 10,
      },
    };
  });
  return results;
}

export function getYeastByName(name: string): YeastProfile | undefined {
  return yeastDatabase.find(y => y.name.toLowerCase() === name.toLowerCase());
}

export function listYeastNames(): string[] {
  return yeastDatabase.map(y => y.name);
}

export function filterYeastByType(type: YeastProfile["type"]): YeastProfile[] {
  return yeastDatabase.filter(y => y.type === type);
}

export function filterYeastByTempRange(minTempC: number, maxTempC: number): YeastProfile[] {
  return yeastDatabase.filter(y => y.tempMin <= maxTempC && y.tempMax >= minTempC);
}
