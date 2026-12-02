import {
  type WaterProfile,
  type Ion,
  ions,
  zeroProfile,
  waterPresets,
  saltsCatalog,
  type SaltDefinition,
  residualAlkalinity,
  totalAlkalinity,
  sulfateChlorideRatio,
  applySalts,
  optimizeSalts,
  estimateMashPh,
  type GrainAddition,
  type AcidAddition,
  type MashPhEstimate,
} from "./water-calc";

export type { WaterProfile, Ion, SaltDefinition, GrainAddition, AcidAddition, MashPhEstimate };

export { ions, zeroProfile, waterPresets, saltsCatalog, residualAlkalinity, totalAlkalinity, sulfateChlorideRatio, applySalts, optimizeSalts, estimateMashPh };

export interface CityWaterProfile extends WaterProfile {
  id: string;
  name: string;
  city: string;
  state?: string;
  country: string;
  source: string;
  ph?: number;
  hardness?: number;
  alkalinity?: number;
  notes?: string;
}

export interface StyleWaterTarget extends WaterProfile {
  styleCode: string;
  styleName: string;
  category: string;
  so4ClRatioTarget: [number, number];
  caTarget: [number, number];
  mgTarget: [number, number];
  naTarget: [number, number];
  notes: string;
}

export interface SaltAddition {
  saltId: string;
  saltName: string;
  amountG: number;
  amountTsp?: number;
  ionChanges: Partial<WaterProfile>;
  purpose: string;
}

export interface AcidAdditionDetail {
  acidType: "lactic85" | "phosphoric75" | "phosphoric10" | "crs" | "acidulatedMalt";
  name: string;
  amountMl: number;
  amountG?: number;
  phImpact: number;
  meq: number;
}

export interface WaterAdjustmentPlan {
  sourceWater: WaterProfile;
  targetProfile: WaterProfile;
  waterVolumeL: number;
  saltAdditions: SaltAddition[];
  acidAdditions: AcidAdditionDetail[];
  achievedProfile: WaterProfile;
  deviations: Record<Ion, number>;
  residualAlkalinity: number;
  so4ClRatio: number;
  mashPhEstimate?: MashPhEstimate;
  warnings: string[];
  success: boolean;
}

export interface EpaWaterReport {
  utilityName: string;
  city: string;
  state: string;
  zipCode?: string;
  reportYear: number;
  parameters: Record<string, number | string>;
  sourceUrl?: string;
}

export interface ParsedEpaProfile {
  waterProfile: WaterProfile;
  ph?: number;
  hardness?: number;
  alkalinity?: number;
  confidence: "high" | "medium" | "low";
  unmappedParameters: string[];
  notes: string[];
}

export interface WaterReport {
  id: string;
  name: string;
  sourceWater: WaterProfile;
  targetProfile: WaterProfile;
  waterVolumeL: number;
  adjustmentPlan: WaterAdjustmentPlan;
  createdAt: number;
  updatedAt: number;
  notes?: string;
}

export const cityWaterProfiles: CityWaterProfile[] = [
  {
    id: "pilsen",
    name: "Pilsen (Plzeň) - República Tcheca",
    city: "Plzeň",
    country: "CZ",
    source: "Água municipal de Plzeň - muito mole, ideal para Pilsners",
    ca: 7, mg: 3, na: 2, so4: 5, cl: 5, hco3: 15,
    ph: 7.2, hardness: 30, alkalinity: 12,
    notes: "Perfil clássico para Bohemian Pilsner (BJCP 3A). Água extremamente mole.",
  },
  {
    id: "burton",
    name: "Burton upon Trent - Reino Unido",
    city: "Burton upon Trent",
    country: "GB",
    source: "Água rica em sulfato e cálcio - histórica para Pale Ales",
    ca: 275, mg: 40, na: 25, so4: 610, cl: 35, hco3: 270,
    ph: 7.8, hardness: 860, alkalinity: 221,
    notes: "Perfil clássico para Burton Ale / English IPA (BJCP 12C). Alto sulfato realça amargor.",
  },
  {
    id: "dublin",
    name: "Dublin - Irlanda",
    city: "Dublin",
    country: "IE",
    source: "Água alcalina rica em bicarbonato - clássica para Stouts",
    ca: 118, mg: 4, na: 12, so4: 54, cl: 19, hco3: 160,
    ph: 7.6, hardness: 310, alkalinity: 131,
    notes: "Perfil clássico para Irish Stout (BJCP 15B). Alta alcalinidade equilibra maltes torrados.",
  },
  {
    id: "munich",
    name: "Munique - Alemanha",
    city: "Munich",
    country: "DE",
    source: "Água moderadamente dura, alcalina - ideal para lagers maltadas",
    ca: 76, mg: 17, na: 2, so4: 41, cl: 2, hco3: 152,
    ph: 7.5, hardness: 260, alkalinity: 125,
    notes: "Perfil clássico para Munich Helles (BJCP 4A), Dunkel (BJCP 8A).",
  },
  {
    id: "vienna",
    name: "Viena - Áustria",
    city: "Vienna",
    country: "AT",
    source: "Água moderadamente dura com sulfato e cloreto equilibrados",
    ca: 90, mg: 15, na: 8, so4: 80, cl: 50, hco3: 100,
    ph: 7.4, hardness: 290, alkalinity: 82,
    notes: "Perfil clássico para Vienna Lager (BJCP 7A).",
  },
  {
    id: "london",
    name: "Londres - Reino Unido",
    city: "London",
    country: "GB",
    source: "Água alcalina com cálcio moderado - clássica para Porters e Bitters",
    ca: 90, mg: 5, na: 25, so4: 45, cl: 55, hco3: 165,
    ph: 7.6, hardness: 245, alkalinity: 135,
    notes: "Perfil clássico para English Porter (BJCP 13C), Best Bitter (BJCP 11A).",
  },
  {
    id: "edinburgh",
    name: "Edimburgo - Reino Unido",
    city: "Edinburgh",
    country: "GB",
    source: "Água mole a moderada - histórica para Scottish Ales",
    ca: 55, mg: 12, na: 15, so4: 120, cl: 25, hco3: 65,
    ph: 7.3, hardness: 190, alkalinity: 53,
    notes: "Perfil clássico para Scottish Export (BJCP 14C), Wee Heavy (BJCP 17C).",
  },
  {
    id: "dortmund",
    name: "Dortmund - Alemanha",
    city: "Dortmund",
    country: "DE",
    source: "Água rica em sulfato e cloreto - Export/Dortmunder",
    ca: 225, mg: 40, na: 60, so4: 300, cl: 120, hco3: 150,
    ph: 7.5, hardness: 740, alkalinity: 123,
    notes: "Perfil clássico para Dortmunder Export (BJCP 5C).",
  },
  {
    id: "nyc",
    name: "Nova York - EUA",
    city: "New York City",
    state: "NY",
    country: "US",
    source: "Água de reservatórios Catskill/Delaware - muito mole, baixa alcalinidade",
    ca: 12, mg: 2, na: 8, so4: 10, cl: 15, hco3: 18,
    ph: 7.0, hardness: 38, alkalinity: 15,
    notes: "Excelente base para qualquer estilo - similar a RO com minerais residuais.",
  },
  {
    id: "la",
    name: "Los Angeles - EUA",
    city: "Los Angeles",
    state: "CA",
    country: "US",
    source: "Mistura de água importada e local - variável, tipicamente moderada",
    ca: 55, mg: 18, na: 45, so4: 85, cl: 65, hco3: 110,
    ph: 7.8, hardness: 210, alkalinity: 90,
    notes: "Pode variar sazonalmente. Verificar relatório CCR atual.",
  },
  {
    id: "chicago",
    name: "Chicago - EUA",
    city: "Chicago",
    state: "IL",
    country: "US",
    source: "Água do Lago Michigan - moderadamente dura",
    ca: 45, mg: 15, na: 8, so4: 25, cl: 12, hco3: 110,
    ph: 7.6, hardness: 170, alkalinity: 90,
    notes: "Boa para estilos maltados. Baixo sulfato.",
  },
  {
    id: "denver",
    name: "Denver - EUA",
    city: "Denver",
    state: "CO",
    country: "US",
    source: "Água de degelo das Montanhas Rochosas - muito mole",
    ca: 15, mg: 3, na: 5, so4: 8, cl: 5, hco3: 20,
    ph: 7.2, hardness: 50, alkalinity: 16,
    notes: "Excelente base neutra. Similar a Pilsen.",
  },
  {
    id: "san_diego",
    name: "San Diego - EUA",
    city: "San Diego",
    state: "CA",
    country: "US",
    source: "Água importada (Colorado River + State Water Project) - alta dureza",
    ca: 85, mg: 25, na: 95, so4: 180, cl: 110, hco3: 130,
    ph: 8.0, hardness: 315, alkalinity: 107,
    notes: "Alta em sulfato e sódio. Diluição com RO recomendada para estilos delicados.",
  },
  {
    id: "bruges",
    name: "Bruges - Bélgica",
    city: "Bruges",
    country: "BE",
    source: "Água moderadamente dura - base para ales belgas",
    ca: 85, mg: 12, na: 10, so4: 60, cl: 40, hco3: 120,
    ph: 7.4, hardness: 260, alkalinity: 98,
    notes: "Adequada para Belgian Blond (BJCP 25A), Saison (BJCP 25B).",
  },
  {
    id: "brussels",
    name: "Bruxelas - Bélgica",
    city: "Brussels",
    country: "BE",
    source: "Água calcária - alta alcalinidade",
    ca: 110, mg: 8, na: 15, so4: 35, cl: 25, hco3: 180,
    ph: 7.7, hardness: 310, alkalinity: 148,
    notes: "Perfil para Lambic/Gueuze (BJCP 23D) e witbiers tradicionais.",
  },
  {
    id: "cologne",
    name: "Colônia - Alemanha",
    city: "Cologne",
    country: "DE",
    source: "Água mole do Reno - clássica para Kölsch",
    ca: 40, mg: 8, na: 10, so4: 30, cl: 20, hco3: 60,
    ph: 7.3, hardness: 135, alkalinity: 49,
    notes: "Perfil clássico para Kölsch (BJCP 5B). Água mole e equilibrada.",
  },
];

export const styleWaterTargets: StyleWaterTarget[] = [
  {
    styleCode: "1A",
    styleName: "American Light Lager",
    category: "Lager",
    ca: 50, mg: 5, na: 10, so4: 50, cl: 50, hco3: 0,
    so4ClRatioTarget: [0.8, 1.2],
    caTarget: [50, 70],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Água mole, baixa alcalinidade. pH alvo ~5.3-5.4.",
  },
  {
    styleCode: "1B",
    styleName: "American Lager",
    category: "Lager",
    ca: 50, mg: 5, na: 10, so4: 60, cl: 50, hco3: 0,
    so4ClRatioTarget: [1.0, 1.3],
    caTarget: [50, 80],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Ligeiramente mais sulfato que Light Lager para amargor limpo.",
  },
  {
    styleCode: "1D",
    styleName: "American Wheat Beer",
    category: "Ale",
    ca: 50, mg: 5, na: 10, so4: 60, cl: 70, hco3: 0,
    so4ClRatioTarget: [0.6, 0.9],
    caTarget: [50, 80],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Mais cloreto para realçar corpo e doçura do trigo.",
  },
  {
    styleCode: "3A",
    styleName: "Czech Premium Pale Lager",
    category: "Lager",
    ca: 50, mg: 10, na: 5, so4: 80, cl: 50, hco3: 20,
    so4ClRatioTarget: [1.4, 1.8],
    caTarget: [50, 80],
    mgTarget: [5, 15],
    naTarget: [0, 15],
    notes: "Perfil Pilsen com sulfato moderado para amargor Saaz assertivo.",
  },
  {
    styleCode: "3B",
    styleName: "Czech Premium Pale Lager (3B)",
    category: "Lager",
    ca: 50, mg: 10, na: 5, so4: 80, cl: 50, hco3: 20,
    so4ClRatioTarget: [1.4, 1.8],
    caTarget: [50, 80],
    mgTarget: [5, 15],
    naTarget: [0, 15],
    notes: "Perfil Pilsen com sulfato moderado para amargor Saaz assertivo.",
  },
  {
    styleCode: "4A",
    styleName: "Munich Helles",
    category: "Lager",
    ca: 60, mg: 10, na: 5, so4: 40, cl: 40, hco3: 40,
    so4ClRatioTarget: [0.8, 1.2],
    caTarget: [50, 80],
    mgTarget: [5, 15],
    naTarget: [0, 15],
    notes: "Equilibrado, alcalinidade moderada para maltesidade suave.",
  },
  {
    styleCode: "5A",
    styleName: "German Pils",
    category: "Lager",
    ca: 60, mg: 10, na: 5, so4: 120, cl: 40, hco3: 0,
    so4ClRatioTarget: [2.0, 3.0],
    caTarget: [50, 100],
    mgTarget: [5, 15],
    naTarget: [0, 10],
    notes: "Alto sulfato para amargor nítido e seco característico.",
  },
  {
    styleCode: "5B",
    styleName: "Kölsch",
    category: "Ale",
    ca: 50, mg: 5, na: 5, so4: 50, cl: 50, hco3: 20,
    so4ClRatioTarget: [0.8, 1.2],
    caTarget: [40, 70],
    mgTarget: [5, 10],
    naTarget: [0, 15],
    notes: "Água mole estilo Colônia. Equilibrada e delicada.",
  },
  {
    styleCode: "6A",
    styleName: "Märzen",
    category: "Lager",
    ca: 70, mg: 10, na: 10, so4: 50, cl: 60, hco3: 40,
    so4ClRatioTarget: [0.7, 1.0],
    caTarget: [60, 100],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Mais cloreto para corpo e maltesidade rica.",
  },
  {
    styleCode: "7A",
    styleName: "Vienna Lager",
    category: "Lager",
    ca: 80, mg: 10, na: 10, so4: 80, cl: 60, hco3: 40,
    so4ClRatioTarget: [1.1, 1.5],
    caTarget: [70, 100],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Equilibrado sulfato/cloreto para perfil maltado e amargor limpo.",
  },
  {
    styleCode: "8A",
    styleName: "Munich Dunkel",
    category: "Lager",
    ca: 70, mg: 10, na: 10, so4: 40, cl: 60, hco3: 60,
    so4ClRatioTarget: [0.5, 0.8],
    caTarget: [60, 100],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Mais cloreto e alcalinidade para maltesidade profunda.",
  },
  {
    styleCode: "8B",
    styleName: "Schwarzbier",
    category: "Lager",
    ca: 80, mg: 10, na: 10, so4: 50, cl: 70, hco3: 80,
    so4ClRatioTarget: [0.5, 0.8],
    caTarget: [70, 100],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Alcalinidade elevada equilibra maltes torrados. Cloreto para corpo.",
  },
  {
    styleCode: "9A",
    styleName: "Doppelbock",
    category: "Lager",
    ca: 80, mg: 15, na: 15, so4: 60, cl: 80, hco3: 80,
    so4ClRatioTarget: [0.6, 0.9],
    caTarget: [70, 120],
    mgTarget: [10, 20],
    naTarget: [10, 30],
    notes: "Água rica para alta gravidade. Cloreto e alcalinidade elevados.",
  },
  {
    styleCode: "10A",
    styleName: "Weissbier",
    category: "Ale",
    ca: 50, mg: 10, na: 10, so4: 50, cl: 60, hco3: 40,
    so4ClRatioTarget: [0.6, 0.9],
    caTarget: [40, 70],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Equilibrada para trigo. Cloreto realça corpo e banana/clove.",
  },
  {
    styleCode: "11A",
    styleName: "Ordinary Bitter",
    category: "Ale",
    ca: 80, mg: 10, na: 15, so4: 120, cl: 80, hco3: 60,
    so4ClRatioTarget: [1.2, 1.8],
    caTarget: [70, 120],
    mgTarget: [5, 15],
    naTarget: [10, 30],
    notes: "Sulfato elevado para amargor assertivo. Alcalinidade moderada.",
  },
  {
    styleCode: "11B",
    styleName: "Best Bitter",
    category: "Ale",
    ca: 90, mg: 10, na: 15, so4: 140, cl: 80, hco3: 80,
    so4ClRatioTarget: [1.5, 2.0],
    caTarget: [80, 130],
    mgTarget: [5, 15],
    naTarget: [10, 30],
    notes: "Mais sulfato e alcalinidade para gravidade maior.",
  },
  {
    styleCode: "12A",
    styleName: "British Golden Ale",
    category: "Ale",
    ca: 70, mg: 10, na: 10, so4: 100, cl: 60, hco3: 40,
    so4ClRatioTarget: [1.4, 1.8],
    caTarget: [60, 100],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Sulfato proeminente para amargor limpo e final seco.",
  },
  {
    styleCode: "12C",
    styleName: "English IPA",
    category: "Ale",
    ca: 150, mg: 20, na: 20, so4: 300, cl: 60, hco3: 60,
    so4ClRatioTarget: [4.0, 6.0],
    caTarget: [130, 200],
    mgTarget: [15, 30],
    naTarget: [10, 30],
    notes: "Estilo Burton. Sulfato muito alto para amargor intenso e seco.",
  },
  {
    styleCode: "13A",
    styleName: "English Porter",
    category: "Ale",
    ca: 90, mg: 10, na: 15, so4: 80, cl: 100, hco3: 120,
    so4ClRatioTarget: [0.6, 0.9],
    caTarget: [80, 120],
    mgTarget: [5, 15],
    naTarget: [10, 30],
    notes: "Cloreto e alcalinidade altos para corpo e doçura maltada.",
  },
  {
    styleCode: "13C",
    styleName: "English Porter (13C)",
    category: "Ale",
    ca: 90, mg: 10, na: 15, so4: 80, cl: 100, hco3: 120,
    so4ClRatioTarget: [0.6, 0.9],
    caTarget: [80, 120],
    mgTarget: [5, 15],
    naTarget: [10, 30],
    notes: "Cloreto e alcalinidade altos para corpo e doçura maltada.",
  },
  {
    styleCode: "14C",
    styleName: "Scottish Export",
    category: "Ale",
    ca: 70, mg: 10, na: 10, so4: 80, cl: 40, hco3: 40,
    so4ClRatioTarget: [1.5, 2.5],
    caTarget: [60, 100],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Sulfato moderado, cloreto baixo. Perfil Edimburgo.",
  },
  {
    styleCode: "15B",
    styleName: "Irish Stout",
    category: "Ale",
    ca: 100, mg: 5, na: 15, so4: 50, cl: 50, hco3: 160,
    so4ClRatioTarget: [0.8, 1.2],
    caTarget: [80, 130],
    mgTarget: [0, 10],
    naTarget: [10, 30],
    notes: "Alta alcalinidade (Dublin) essencial para equilibrar maltes torrados ácidos.",
  },
  {
    styleCode: "16A",
    styleName: "Sweet Stout",
    category: "Ale",
    ca: 80, mg: 10, na: 15, so4: 60, cl: 100, hco3: 100,
    so4ClRatioTarget: [0.5, 0.8],
    caTarget: [70, 110],
    mgTarget: [5, 15],
    naTarget: [10, 30],
    notes: "Cloreto elevado para corpo doce. Alcalinidade moderada.",
  },
  {
    styleCode: "16C",
    styleName: "Oatmeal Stout",
    category: "Ale",
    ca: 80, mg: 10, na: 15, so4: 60, cl: 100, hco3: 100,
    so4ClRatioTarget: [0.5, 0.8],
    caTarget: [70, 110],
    mgTarget: [5, 15],
    naTarget: [10, 30],
    notes: "Cloreto elevado para corpo cremoso de aveia.",
  },
  {
    styleCode: "17C",
    styleName: "Wee Heavy",
    category: "Ale",
    ca: 80, mg: 15, na: 15, so4: 100, cl: 60, hco3: 60,
    so4ClRatioTarget: [1.2, 1.8],
    caTarget: [70, 120],
    mgTarget: [10, 25],
    naTarget: [10, 30],
    notes: "Perfil Edimburgo adaptado para alta gravidade.",
  },
  {
    styleCode: "18B",
    styleName: "American Pale Ale",
    category: "Ale",
    ca: 80, mg: 10, na: 10, so4: 150, cl: 60, hco3: 0,
    so4ClRatioTarget: [2.0, 3.0],
    caTarget: [70, 120],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Sulfato elevado para amargor hop-forward limpo.",
  },
  {
    styleCode: "18C",
    styleName: "American IPA",
    category: "Ale",
    ca: 100, mg: 10, na: 10, so4: 250, cl: 50, hco3: 0,
    so4ClRatioTarget: [4.0, 6.0],
    caTarget: [80, 150],
    mgTarget: [5, 15],
    naTarget: [5, 15],
    notes: "Sulfato muito alto para amargor intenso e percepção seca.",
  },
  {
    styleCode: "18D",
    styleName: "Double IPA",
    category: "Ale",
    ca: 120, mg: 10, na: 10, so4: 300, cl: 50, hco3: 0,
    so4ClRatioTarget: [5.0, 7.0],
    caTarget: [100, 180],
    mgTarget: [5, 15],
    naTarget: [5, 15],
    notes: "Sulfato extremo para amargor massivo. Cálcio alto para estabilidade.",
  },
  {
    styleCode: "18E",
    styleName: "Hazy IPA / NEIPA",
    category: "Ale",
    ca: 80, mg: 10, na: 15, so4: 60, cl: 150, hco3: 0,
    so4ClRatioTarget: [0.3, 0.5],
    caTarget: [60, 100],
    mgTarget: [5, 15],
    naTarget: [10, 25],
    notes: "Cloreto muito alto, sulfato baixo. Corpo suculento, amargor baixo percebido.",
  },
  {
    styleCode: "19A",
    styleName: "American Amber Ale",
    category: "Ale",
    ca: 80, mg: 10, na: 10, so4: 100, cl: 80, hco3: 20,
    so4ClRatioTarget: [1.0, 1.5],
    caTarget: [70, 120],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Equilibrada para maltesidade caramelo e amargor moderado.",
  },
  {
    styleCode: "19C",
    styleName: "American Brown Ale",
    category: "Ale",
    ca: 80, mg: 10, na: 10, so4: 80, cl: 100, hco3: 40,
    so4ClRatioTarget: [0.6, 0.9],
    caTarget: [70, 120],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Mais cloreto para corpo e doçura de maltes caramelo.",
  },
  {
    styleCode: "20A",
    styleName: "American Stout",
    category: "Ale",
    ca: 100, mg: 10, na: 10, so4: 100, cl: 80, hco3: 80,
    so4ClRatioTarget: [1.0, 1.5],
    caTarget: [80, 150],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Sulfato e cloreto moderados. Alcalinidade para maltes torrados.",
  },
  {
    styleCode: "20B",
    styleName: "Imperial Stout",
    category: "Ale",
    ca: 120, mg: 15, na: 15, so4: 120, cl: 100, hco3: 120,
    so4ClRatioTarget: [0.8, 1.3],
    caTarget: [100, 180],
    mgTarget: [10, 25],
    naTarget: [10, 30],
    notes: "Água rica e equilibrada para alta gravidade.",
  },
  {
    styleCode: "21A",
    styleName: "Blonde Ale",
    category: "Ale",
    ca: 50, mg: 5, na: 10, so4: 60, cl: 50, hco3: 20,
    so4ClRatioTarget: [1.0, 1.4],
    caTarget: [40, 80],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Leve e equilibrada. Baixa alcalinidade.",
  },
  {
    styleCode: "21B",
    styleName: "American Wheat",
    category: "Ale",
    ca: 50, mg: 5, na: 10, so4: 50, cl: 70, hco3: 20,
    so4ClRatioTarget: [0.5, 0.8],
    caTarget: [40, 80],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Cloreto > sulfato para corpo de trigo.",
  },
  {
    styleCode: "24A",
    styleName: "Belgian Witbier",
    category: "Ale",
    ca: 50, mg: 10, na: 10, so4: 40, cl: 50, hco3: 50,
    so4ClRatioTarget: [0.6, 1.0],
    caTarget: [40, 80],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Alcalinidade moderada. Suave para especiarias.",
  },
  {
    styleCode: "25A",
    styleName: "Belgian Blond Ale",
    category: "Ale",
    ca: 70, mg: 10, na: 10, so4: 60, cl: 50, hco3: 60,
    so4ClRatioTarget: [1.0, 1.4],
    caTarget: [60, 100],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Equilibrada para fermentação complexa de levedura belga.",
  },
  {
    styleCode: "25B",
    styleName: "Saison",
    category: "Ale",
    ca: 80, mg: 15, na: 10, so4: 80, cl: 50, hco3: 40,
    so4ClRatioTarget: [1.3, 1.8],
    caTarget: [70, 120],
    mgTarget: [10, 25],
    naTarget: [5, 20],
    notes: "Magnésio elevado para nutrição de levedura. Sulfato para secura.",
  },
  {
    styleCode: "25C",
    styleName: "Bière de Garde",
    category: "Ale",
    ca: 80, mg: 10, na: 10, so4: 70, cl: 60, hco3: 60,
    so4ClRatioTarget: [1.0, 1.4],
    caTarget: [70, 120],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Equilibrada com alcalinidade para maltesidade rica.",
  },
  {
    styleCode: "26A",
    styleName: "Belgian Dubbel",
    category: "Ale",
    ca: 80, mg: 10, na: 10, so4: 50, cl: 60, hco3: 80,
    so4ClRatioTarget: [0.6, 1.0],
    caTarget: [70, 120],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Alcalinidade para maltes escuros. Cloreto para corpo.",
  },
  {
    styleCode: "26C",
    styleName: "Belgian Tripel",
    category: "Ale",
    ca: 80, mg: 10, na: 10, so4: 70, cl: 50, hco3: 40,
    so4ClRatioTarget: [1.2, 1.6],
    caTarget: [70, 120],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Sulfato para secura e drinkability em alta gravidade.",
  },
  {
    styleCode: "26D",
    styleName: "Belgian Dark Strong",
    category: "Ale",
    ca: 100, mg: 15, na: 15, so4: 80, cl: 80, hco3: 100,
    so4ClRatioTarget: [0.8, 1.2],
    caTarget: [80, 150],
    mgTarget: [10, 25],
    naTarget: [10, 30],
    notes: "Água rica e equilibrada para complexidade maltada.",
  },
  {
    styleCode: "27",
    styleName: "Berliner Weisse",
    category: "Sour",
    ca: 30, mg: 5, na: 5, so4: 30, cl: 30, hco3: 0,
    so4ClRatioTarget: [0.8, 1.2],
    caTarget: [20, 50],
    mgTarget: [0, 10],
    naTarget: [0, 10],
    notes: "Água muito mole, sem alcalinidade. Acidez da fermentação láctica.",
  },
  {
    styleCode: "27G",
    styleName: "Gose",
    category: "Sour",
    ca: 50, mg: 10, na: 100, so4: 60, cl: 80, hco3: 0,
    so4ClRatioTarget: [0.6, 0.9],
    caTarget: [40, 80],
    mgTarget: [5, 15],
    naTarget: [80, 150],
    notes: "Sódio muito alto (sal adicionado). Cloreto para salinidade.",
  },
  {
    styleCode: "23D",
    styleName: "Lambic / Gueuze",
    category: "Sour",
    ca: 100, mg: 10, na: 15, so4: 40, cl: 30, hco3: 160,
    so4ClRatioTarget: [1.0, 1.5],
    caTarget: [80, 140],
    mgTarget: [5, 15],
    naTarget: [10, 30],
    notes: "Alta alcalinidade (Bruxelas) para long fermentação mista.",
  },
  {
    styleCode: "4C",
    styleName: "Helles Bock",
    category: "Lager",
    ca: 80, mg: 10, na: 10, so4: 60, cl: 60, hco3: 40,
    so4ClRatioTarget: [0.8, 1.2],
    caTarget: [70, 120],
    mgTarget: [5, 15],
    naTarget: [5, 20],
    notes: "Equilibrada para bock clara maltada.",
  },
];

const EPA_ION_MAPPING: Record<string, { ion: Ion; multiplier: number; unit: "mg/L" | "ppm" | "ug/L" | "mg/L as CaCO3" | "su" | "uS/cm" }> = {
  "calcium": { ion: "ca", multiplier: 1, unit: "mg/L" },
  "magnesium": { ion: "mg", multiplier: 1, unit: "mg/L" },
  "sodium": { ion: "na", multiplier: 1, unit: "mg/L" },
  "sulfate": { ion: "so4", multiplier: 1, unit: "mg/L" },
  "chloride": { ion: "cl", multiplier: 1, unit: "mg/L" },
  "bicarbonate": { ion: "hco3", multiplier: 1, unit: "mg/L" },
  "alkalinity": { ion: "hco3", multiplier: 61 / 50, unit: "mg/L as CaCO3" },
  "hardness": { ion: "ca", multiplier: 1, unit: "mg/L as CaCO3" },
  "ph": { ion: "ca", multiplier: 0, unit: "su" },
  "conductivity": { ion: "ca", multiplier: 0, unit: "uS/cm" },
  "tds": { ion: "ca", multiplier: 0, unit: "mg/L" },
  "potassium": { ion: "na", multiplier: 0, unit: "mg/L" },
  "fluoride": { ion: "na", multiplier: 0, unit: "mg/L" },
  "nitrate": { ion: "na", multiplier: 0, unit: "mg/L" },
  "iron": { ion: "na", multiplier: 0, unit: "mg/L" },
  "manganese": { ion: "na", multiplier: 0, unit: "mg/L" },
  "copper": { ion: "na", multiplier: 0, unit: "mg/L" },
  "lead": { ion: "na", multiplier: 0, unit: "mg/L" },
  "zinc": { ion: "na", multiplier: 0, unit: "mg/L" },
  "aluminum": { ion: "na", multiplier: 0, unit: "mg/L" },
  "arsenic": { ion: "na", multiplier: 0, unit: "ug/L" },
  "barium": { ion: "na", multiplier: 0, unit: "mg/L" },
  "cadmium": { ion: "na", multiplier: 0, unit: "ug/L" },
  "chromium": { ion: "na", multiplier: 0, unit: "ug/L" },
  "mercury": { ion: "na", multiplier: 0, unit: "ug/L" },
  "selenium": { ion: "na", multiplier: 0, unit: "ug/L" },
  "antimony": { ion: "na", multiplier: 0, unit: "ug/L" },
  "beryllium": { ion: "na", multiplier: 0, unit: "ug/L" },
  "thallium": { ion: "na", multiplier: 0, unit: "ug/L" },
  "chlorine": { ion: "cl", multiplier: 0.35, unit: "mg/L" },
  "chloramine": { ion: "cl", multiplier: 0.5, unit: "mg/L" },
  "total_chlorine": { ion: "cl", multiplier: 0.5, unit: "mg/L" },
};

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]+/g, "_");
}

export function parseEPAReport(report: EpaWaterReport): ParsedEpaProfile {
  const profile: WaterProfile = { ...zeroProfile };
  const notes: string[] = [];
  const unmappedParameters: string[] = [];
  let ph: number | undefined;
  let hardness: number | undefined;
  let alkalinity: number | undefined;

  for (const [key, value] of Object.entries(report.parameters)) {
    const normalized = normalizeKey(key);
    const mapping = EPA_ION_MAPPING[normalized];

    if (!mapping) {
      const similar = Object.keys(EPA_ION_MAPPING).find(
        (k) => k.includes(normalized) || normalized.includes(k)
      );
      if (similar) {
        const m = EPA_ION_MAPPING[similar];
        const numValue = typeof value === "number" ? value : parseFloat(String(value));
        if (!isNaN(numValue) && m.multiplier > 0) {
          profile[m.ion] += numValue * m.multiplier;
          notes.push(`Mapeado "${key}" → ${m.ion.toUpperCase()} via correspondência aproximada: ${m.ion}`);
        } else {
          unmappedParameters.push(key);
        }
      } else {
        unmappedParameters.push(key);
      }
      continue;
    }

    const numValue = typeof value === "number" ? value : parseFloat(String(value));
    if (isNaN(numValue)) {
      unmappedParameters.push(key);
      continue;
    }

    if (normalized === "ph") {
      ph = numValue;
      notes.push(`pH reportado: ${ph}`);
      continue;
    }

    if (normalized === "hardness") {
      hardness = numValue;
      notes.push(`Dureza total (como CaCO₃): ${hardness} ppm`);
      continue;
    }

    if (normalized === "alkalinity") {
      alkalinity = numValue;
      profile.hco3 = numValue * (61 / 50);
      notes.push(`Alcalinidade (como CaCO₃): ${alkalinity} ppm → HCO₃⁻ estimado: ${Math.round(profile.hco3)} ppm`);
      continue;
    }

    if (mapping.multiplier > 0) {
      profile[mapping.ion] += numValue * mapping.multiplier;
      notes.push(`Mapeado "${key}" (${numValue} ${mapping.unit}) → ${mapping.ion.toUpperCase()}: +${Math.round(numValue * mapping.multiplier)} ppm`);
    } else {
      unmappedParameters.push(key);
    }
  }

  if (profile.hco3 <= 0 && alkalinity) {
    profile.hco3 = alkalinity * (61 / 50);
  }

  let confidence: "high" | "medium" | "low" = "high";
  const mappedIons = Object.keys(profile).filter((k) => profile[k as Ion] > 0).length;
  if (mappedIons < 4) confidence = "low";
  else if (mappedIons < 6) confidence = "medium";

  if (unmappedParameters.length > 0) {
    notes.push(`Parâmetros não mapeados (${unmappedParameters.length}): ${unmappedParameters.join(", ")}`);
  }

  return {
    waterProfile: profile,
    ph,
    hardness,
    alkalinity,
    confidence,
    unmappedParameters,
    notes,
  };
}

export function calculateResidualAlkalinity(water: WaterProfile): number {
  return residualAlkalinity(water);
}

export function estimateHardness(water: WaterProfile): number {
  return (water.ca * 2.5) + (water.mg * 4.1);
}

export function getCityWaterProfile(cityId: string): CityWaterProfile | undefined {
  return cityWaterProfiles.find((c) => c.id === cityId);
}

export function getStyleWaterTarget(styleCode: string): StyleWaterTarget | undefined {
  return styleWaterTargets.find((s) => s.styleCode === styleCode);
}

export function matchStyleProfile(styleCode: string, waterVolumeL: number): WaterProfile {
  const target = getStyleWaterTarget(styleCode);
  if (!target) {
    return { ca: 80, mg: 10, na: 15, so4: 80, cl: 75, hco3: 50 };
  }
  const { styleCode: _, styleName: __, category: ___, so4ClRatioTarget: ____, caTarget: _____, mgTarget: ______, naTarget: _______, notes: ________, ...profile } = target;
  return profile;
}

export function calculateAdjustments(
  sourceWater: WaterProfile,
  targetProfile: WaterProfile,
  waterVolumeL: number,
  options: { allowChalk?: boolean; includeAcids?: boolean; grains?: GrainAddition[]; mashWaterL?: number } = {}
): WaterAdjustmentPlan {
  const optimizerReport = optimizeSalts(sourceWater, targetProfile, waterVolumeL, {
    allowChalk: options.allowChalk,
  });

  const saltAdditions: SaltAddition[] = [];
  for (const [saltId, amountG] of Object.entries(optimizerReport.additions)) {
    if (amountG > 0.05) {
      const saltDef = saltsCatalog.find((s) => s.id === saltId);
      if (saltDef) {
        const ionChanges: Partial<WaterProfile> = {};
        for (const [ion, ppmPerGram] of Object.entries(saltDef.ppm) as [Ion, number][]) {
          ionChanges[ion] = Math.round((amountG * ppmPerGram) / waterVolumeL * 10) / 10;
        }
        saltAdditions.push({
          saltId,
          saltName: saltDef.name,
          amountG: Math.round(amountG * 10) / 10,
          amountTsp: Math.round((amountG / 5) * 100) / 100,
          ionChanges,
          purpose: saltDef.notes || "",
        });
      }
    }
  }

  const acidAdditions: AcidAdditionDetail[] = [];
  if (options.includeAcids && options.grains && options.mashWaterL) {
    const noAcidEstimate = estimateMashPh(options.grains, options.mashWaterL, optimizerReport.achievedProfile, {});
    if (noAcidEstimate.estimatedPh > 5.55) {
      const targetPh = 5.4;
      const phDiff = noAcidEstimate.estimatedPh - targetPh;
      const maltBufferCapacity = options.grains.reduce((sum, g) => sum + g.kg, 0) * 40;
      const requiredMeq = phDiff * maltBufferCapacity;

      const lacticMeqPerMl = 11.3;
      const lacticMl = Math.max(0, requiredMeq / lacticMeqPerMl);

      if (lacticMl > 0.5) {
        acidAdditions.push({
          acidType: "lactic85",
          name: "Ácido Lático 85%",
          amountMl: Math.round(lacticMl * 10) / 10,
          phImpact: -phDiff,
          meq: Math.round(lacticMl * lacticMeqPerMl),
        });
      }
    }
  }

  let mashPhEstimate: MashPhEstimate | undefined;
  if (options.grains && options.mashWaterL) {
    const acids: AcidAddition = {};
    for (const a of acidAdditions) {
      if (a.acidType === "lactic85") acids.lactic85Ml = a.amountMl;
      else if (a.acidType === "phosphoric75") acids.phosphoric75Ml = a.amountMl;
      else if (a.acidType === "phosphoric10") acids.phosphoric10Ml = a.amountMl;
      else if (a.acidType === "acidulatedMalt") acids.acidulatedMaltGrams = a.amountG;
    }
    mashPhEstimate = estimateMashPh(options.grains, options.mashWaterL, optimizerReport.achievedProfile, acids);
  }

  return {
    sourceWater,
    targetProfile,
    waterVolumeL,
    saltAdditions,
    acidAdditions,
    achievedProfile: optimizerReport.achievedProfile,
    deviations: optimizerReport.deviations,
    residualAlkalinity: optimizerReport.residualAlkalinity,
    so4ClRatio: optimizerReport.ratio,
    mashPhEstimate,
    warnings: optimizerReport.warnings,
    success: optimizerReport.success,
  };
}

export function createWaterReport(
  name: string,
  sourceWater: WaterProfile,
  targetProfile: WaterProfile,
  waterVolumeL: number,
  options: { grains?: GrainAddition[]; mashWaterL?: number; allowChalk?: boolean; notes?: string } = {}
): WaterReport {
  const adjustmentPlan = calculateAdjustments(sourceWater, targetProfile, waterVolumeL, {
    allowChalk: options.allowChalk,
    includeAcids: !!options.grains && !!options.mashWaterL,
    grains: options.grains,
    mashWaterL: options.mashWaterL,
  });

  const now = Date.now();
  return {
    id: `water_${now}_${Math.random().toString(36).slice(2, 9)}`,
    name,
    sourceWater,
    targetProfile,
    waterVolumeL,
    adjustmentPlan,
    createdAt: now,
    updatedAt: now,
    notes: options.notes,
  };
}

export const saltDefinitions = saltsCatalog;

export const acidDefinitions = [
  { id: "lactic85", name: "Ácido Lático 85%", meqPerMl: 11.3, phDropPerMlPer10L: 0.15, maxRecommendedMlPer10L: 10 },
  { id: "phosphoric75", name: "Ácido Fosfórico 75%", meqPerMl: 11.5, phDropPerMlPer10L: 0.15, maxRecommendedMlPer10L: 8 },
  { id: "phosphoric10", name: "Ácido Fosfórico 10%", meqPerMl: 1.5, phDropPerMlPer10L: 0.02, maxRecommendedMlPer10L: 50 },
  { id: "crs", name: "CRS (Ácido Sulfúrico + Clorídrico)", meqPerMl: 12.0, phDropPerMlPer10L: 0.16, maxRecommendedMlPer10L: 15 },
  { id: "acidulatedMalt", name: "Malte Acidulado (3-5% ácido lático)", meqPer100g: 28, phDropPer100gPer10L: 0.1, maxRecommendedGPer10L: 500 },
];

export function getAllCityProfiles(): CityWaterProfile[] {
  return [...cityWaterProfiles];
}

export function getAllStyleTargets(): StyleWaterTarget[] {
  return [...styleWaterTargets];
}

export function searchCityProfiles(query: string): CityWaterProfile[] {
  const q = query.toLowerCase();
  return cityWaterProfiles.filter(
    (c) => c.name.toLowerCase().includes(q) || c.city.toLowerCase().includes(q) || c.country.toLowerCase().includes(q)
  );
}

export function searchStyleTargets(query: string): StyleWaterTarget[] {
  const q = query.toLowerCase();
  return styleWaterTargets.filter(
    (s) => s.styleName.toLowerCase().includes(q) || s.styleCode.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)
  );
}
