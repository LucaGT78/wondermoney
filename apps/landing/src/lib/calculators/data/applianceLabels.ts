// The EU energy label's consumption figure for each appliance the appliance cost tool knows, the
// unit the label prints it in, and a typical figure to start from. Kept by hand. Educational data.
//
// Label units, read on 2026-12-03 in each Commission Delegated Regulation supplementing Regulation
// (EU) 2017/1369, on EUR-Lex:
// - Refrigerating appliances, Regulation (EU) 2019/2016, Annex III: the "annual energy consumption"
//   in "kWh/annum" (Article 2: "the average daily energy consumption multiplied by 365").
// - Washing machines and washer-dryers, Regulation (EU) 2019/2014, Annex III: the "weighted energy
//   consumption per 100 cycles in kWh" (eco 40-60 programme); a washer-dryer's label also shows the
//   complete wash-and-dry cycle's figure, in the same unit.
// - Dishwashers, Regulation (EU) 2019/2017, Annex III: the "eco programme energy consumption (EPEC)
//   in kWh per 100 cycles".
// - Electronic displays (televisions), Regulation (EU) 2019/2013, Annex III: the "on mode energy
//   consumption in kWh per 1 000 h, when playing SDR content" (the HDR figure, where shown, too).
// - Tumble dryers, Regulation (EU) 2023/2534 (in force from 1 July 2025), Annex III: the "weighted
//   average energy consumption per 100 drying cycles in kWh".
//
// Typical figures, read on 2026-12-03 on the European Commission's product pages
// (energy-efficient-products.ec.europa.eu), which quote its Ecodesign Impact Accounting Overview
// Report 2024. Each is the average for appliances sold in the EU in 2020:
// - Refrigerator-freezers: "reduced to 181 kWh/a" in 2020. Used as printed: 181 kWh/year.
// - Washing machines: newly sold machines "reduced to 99 kWh/a in 2020", "running 174 cycles per
//   year". The page gives no per-cycle figure, so it is derived: 99 / 174 = 0.569 kWh a cycle,
//   57 kWh/100 cycles.
// - Dishwashers: "reduced to 174 kWh/a (0.8 kWh per cycle)" in 2020: 80 kWh/100 cycles.
// - Tumble dryers: heat pump dryers used 1.0 kWh a cycle in 2020 (vented and condenser
//   electric-heater dryers 2.7): 100 kWh/100 cycles. The guide says a dryer with a heating
//   element uses far more.
// - Televisions: sold televisions drew "1.0 W/dm2" of screen in on mode in 2020. For a 55-inch
//   16:9 screen (83.4 dm2) that is 83 W, so 83 kWh/1000 h.
// The usual uses (cycles a week, hours a day) are round examples, not EU averages: the Commission's
// pages give 174 washing cycles, 220 dishwasher cycles and 107 drying cycles a year, which are about
// 3, 4 and 2 a week.
//
// The power presets (kettle, oven, heater, air conditioner, computer) are round example figures
// for a common appliance, not averages: read the rating plate or the manual for the real one.

export type LabelUnit = "perYear" | "per100Cycles" | "per1000Hours";

export const LABEL_CATEGORIES = ["fridge", "washingMachine", "dishwasher", "tumbleDryer", "tv"] as const;
export type LabelCategory = (typeof LABEL_CATEGORIES)[number];

export interface LabelCategoryData {
  unit: LabelUnit;
  /** The typical label figure, in the category's unit. */
  typical: number;
  /** How the typical figure is drawn from the source: as printed, or derived from it. */
  basis: "printed" | "derived";
  /** The usual use to start from: cycles a week or hours a day; none for a fridge, which runs all the time. */
  use: number | null;
  /** The regulation that sets the label. */
  regulation: string;
  regulationUrl: string;
  /** The Commission page the typical figure is read on. */
  sourceUrl: string;
}

export const APPLIANCE_LABELS_REVIEWED = "2026-12-03";
/** The year the typical figures describe: appliances sold that year. */
export const APPLIANCE_LABELS_YEAR = 2020;
export const ECODESIGN_REPORT = "Ecodesign Impact Accounting Overview Report 2024";

export const LABEL_CATEGORY_DATA = {
  fridge: {
    unit: "perYear",
    typical: 181,
    basis: "printed",
    use: null,
    regulation: "2019/2016",
    regulationUrl: "https://eur-lex.europa.eu/eli/reg_del/2019/2016/oj",
    sourceUrl: "https://energy-efficient-products.ec.europa.eu/ecodesign-and-energy-label/product-list/fridges-and-freezers_en",
  },
  washingMachine: {
    unit: "per100Cycles",
    typical: 57,
    basis: "derived",
    use: 3,
    regulation: "2019/2014",
    regulationUrl: "https://eur-lex.europa.eu/eli/reg_del/2019/2014/oj",
    sourceUrl: "https://energy-efficient-products.ec.europa.eu/product-list/household-washing-machines_en",
  },
  dishwasher: {
    unit: "per100Cycles",
    typical: 80,
    basis: "printed",
    use: 4,
    regulation: "2019/2017",
    regulationUrl: "https://eur-lex.europa.eu/eli/reg_del/2019/2017/oj",
    sourceUrl: "https://energy-efficient-products.ec.europa.eu/product-list/household-dishwashers_en",
  },
  tumbleDryer: {
    unit: "per100Cycles",
    typical: 100,
    basis: "printed",
    use: 2,
    regulation: "2023/2534",
    regulationUrl: "https://eur-lex.europa.eu/eli/reg_del/2023/2534/oj",
    sourceUrl: "https://energy-efficient-products.ec.europa.eu/ecodesign-and-energy-label/product-list/tumble-dryers_en",
  },
  tv: {
    unit: "per1000Hours",
    typical: 83,
    basis: "derived",
    use: 4,
    regulation: "2019/2013",
    regulationUrl: "https://eur-lex.europa.eu/eli/reg_del/2019/2013/oj",
    sourceUrl: "https://energy-efficient-products.ec.europa.eu/product-list/electronic-displays_en",
  },
} as const satisfies Record<LabelCategory, LabelCategoryData>;

/** The figures the derived typical values come from, so a test can redo the arithmetic. */
export const LABEL_DERIVATIONS = {
  /** Newly sold washing machines in 2020: kWh a year, and cycles a year. */
  washingMachine: { kwhPerYear: 99, cyclesPerYear: 174 },
  /** Sold televisions in 2020: on-mode watts per dm2 of screen, for a 55-inch 16:9 screen. */
  tv: { wattsPerDm2: 1.0, diagonalInches: 55, aspect: [16, 9] as const },
} as const;

export const POWER_PRESETS = ["kettle", "oven", "heater", "airConditioner", "computer"] as const;
export type PowerPreset = (typeof POWER_PRESETS)[number];

/** Round examples, not averages: watts, hours a day and days a week. */
export const POWER_PRESET_DATA = {
  kettle: { watts: 2000, hoursPerDay: 0.25, daysPerWeek: 7 },
  oven: { watts: 2000, hoursPerDay: 1, daysPerWeek: 3 },
  heater: { watts: 2000, hoursPerDay: 3, daysPerWeek: 7 },
  airConditioner: { watts: 1000, hoursPerDay: 4, daysPerWeek: 7 },
  computer: { watts: 150, hoursPerDay: 4, daysPerWeek: 5 },
} as const satisfies Record<PowerPreset, { watts: number; hoursPerDay: number; daysPerWeek: number }>;
