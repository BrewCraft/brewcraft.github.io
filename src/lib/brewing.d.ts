/** Brewing calculations use liters, kilograms, Celsius and SG unless stated otherwise. */
/** Lincoln polynomial for SG to Plato (°P). Clamped at 0 for pure water / sub-1.0 gravity. */
export declare const sgToPlato: (sg: number) => number;
/** ASBC polynomial inversion for Plato (°P) to SG. */
export declare const platoToSg: (p: number) => number;
/**
 * Complete alcoholic fermentation calculation:
 * - abv: Standard formula (Miller / Papazian / Palmer) (OG - FG) * 131.25
 * - abvAlternative: Hall advanced formula for high-gravity beers (> 6% ABV)
 * - abw: Alcohol by Weight (ASBC Balling relation)
 * - apparent: Apparent degree of attenuation (%)
 * - real: Real degree of fermentation (%)
 * - realExtract: Balling real extract in °P
 * - calories: ASBC / USDA caloric estimation per serving
 */
export declare const alcohol: (og: number, fg: number, serving?: number) => {
    abv: number;
    abvAlternative: number;
    abw: number;
    apparent: number;
    real: number;
    realExtract: number;
    calories: number;
};
/**
 * Sean Terrill linear model for refractometer reading of fermented wort.
 * For unfermented wort, use platoToSg(brix / correction).
 */
export declare const correctedRefractometer: (originalBrix: number, currentBrix: number, correction?: number) => number;
/** Hydrometer temperature correction based on calibration temperature (default 20°C). */
export declare const correctedHydrometer: (sg: number, measuredC: number, calibrationC?: number) => number;
/** Specific gravity adjustment following volume changes (boil evaporation or dilution). */
export declare const gravityAfterVolumeChange: (sg: number, initial: number, final: number) => number;
/**
 * Carbonation and priming calculations:
 * - residual: dissolved CO2 in volumes based on highest fermentation temperature
 * - sugar: required priming sugar (g) for bottle conditioning
 * - psi & bar: keg equilibrium pressure at serving temperature
 * - gl: carbonation in grams per liter (1 vol ≈ 1.96 g/L)
 */
export declare const carbonation: (temperature: number, target: number, liters: number, sugarFactor?: number) => {
    residual: number;
    sugar: number;
    psi: number;
    bar: number;
    gl: number;
};
/**
 * Hop alpha-acid degradation over storage time:
 * First-order exponential decay at 20°C with Arrhenius Q10 = 2 temperature adjustment
 * and packaging barrier factor.
 */
export declare const hopFreshness: (alpha: number, lossSixMonths: number, days: number, temperature: number, packaging?: number) => {
    alpha: number;
    retention: number;
};
/** Strike water temperature by thermal equilibrium (Palmer / Hall). */
export declare const strikeTemperature: (grainKg: number, waterL: number, grainC: number, targetC: number, tunEquivalentL?: number, tunC?: number) => number;
/** Hot water infusion volume to step mash temperature without external heat. */
export declare const infusionWater: (grainKg: number, waterL: number, currentC: number, targetC: number, infusionC?: number) => number;
/** Mash tun thermal mass calibration in equivalent liters of water. */
export declare const tunCalibration: (grainKg: number, waterL: number, grainC: number, waterC: number, tunC: number, finalC: number) => number;
export { type FermentationType, type YeastForm, type StarterAgitation, type StarterStageInput, type StarterStageResult, type StarterSimulationResult, type BatchYeastPlan, pitchRatePresets, estimateYeastViability, simulateStarterStages, planBatchYeast, } from "./yeast-calc";
/**
 * Yeast pitch rate and propagation:
 * - needed: required cells (billions)
 * - available: viable cells currently available (billions)
 * - deficit: missing cells before starter
 * - propagated: estimated cells after starter
 */
export declare const yeastPitch: (liters: number, sg: number, rate: number, packs: number, cellsPerPack: number, viability: number, starterLiters: number, yieldPerGram: number) => {
    needed: number;
    available: number;
    deficit: number;
    propagated: number;
    extractGrams: number;
};
/** Glenn Tinseth IBU formula for boil hop additions. */
export declare const ibuTinseth: (grams: number, alphaPercent: number, minutes: number, liters: number, sg: number) => number;
/** Jackie Rager IBU formula with gravity adjustment for dense wort. */
export declare const ibuRager: (grams: number, alphaPercent: number, minutes: number, liters: number, sg: number) => number;
/** Dan Morey SRM color formula for malt additions. */
export declare const moreySrm: (kg1: number, lovibond1: number, kg2: number, lovibond2: number, liters: number) => number;
/**
 * Brewhouse efficiency calculator:
 * Compares actual gravity points in fermenter against theoretical maximum extract.
 */
export declare const brewhouseEfficiency: (volumeL: number, measuredOg: number, grainKg: number, potentialSg?: number) => {
    efficiency: number;
    actualPoints: number;
    potentialPoints: number;
    pointsPerKg: number;
};
/**
 * Theoretical OG and FG estimation from grain bill, efficiency and yeast attenuation.
 */
export declare const estimateOgFg: (grainKg: number, volumeL: number, efficiencyPercent: number, attenuationPercent: number, potentialSg?: number) => {
    og: number;
    fg: number;
    points: number;
    abv: number;
    plato: number;
};
export declare const unitFamilies: {
    readonly volume: {
        readonly label: "Volume";
        readonly units: {
            readonly L: 1;
            readonly mL: 0.001;
            readonly "m\u00B3": 1000;
            readonly "gal (US)": 3.785411784;
            readonly "gal (UK)": 4.54609;
            readonly "fl oz (US)": 0.0295735295625;
            readonly "pint (US)": 0.473176473;
        };
    };
    readonly weight: {
        readonly label: "Peso";
        readonly units: {
            readonly kg: 1;
            readonly g: 0.001;
            readonly mg: 0.000001;
            readonly lb: 0.45359237;
            readonly oz: 0.028349523125;
        };
    };
    readonly pressure: {
        readonly label: "Pressão";
        readonly units: {
            readonly bar: 1;
            readonly psi: 0.0689475729318;
            readonly kPa: 0.01;
            readonly Pa: 0.00001;
            readonly atm: 1.01325;
        };
    };
    readonly temperature: {
        readonly label: "Temperatura";
        readonly units: {
            readonly "\u00B0C": 1;
            readonly "\u00B0F": 1;
            readonly K: 1;
        };
    };
    readonly length: {
        readonly label: "Comprimento";
        readonly units: {
            readonly m: 1;
            readonly cm: 0.01;
            readonly mm: 0.001;
            readonly in: 0.0254;
            readonly ft: 0.3048;
        };
    };
};
export type UnitFamily = keyof typeof unitFamilies;
export declare function convertUnit(value: number, family: UnitFamily, from: string, to: string): number;
