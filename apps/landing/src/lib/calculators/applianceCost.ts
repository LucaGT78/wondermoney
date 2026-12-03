// What an electrical appliance costs to run, from its power and use, or from the consumption its
// EU energy label prints. One price per kWh for every kWh: tariff periods, standby, the fixed power
// charge and the 6% VAT band are left out (the guide says so).
import {
  LABEL_CATEGORY_DATA,
  POWER_PRESET_DATA,
  type LabelCategory,
  type LabelUnit,
  type PowerPreset,
} from "./data/applianceLabels";
import { regulatedElectricityPrice } from "./electricityTaxes";

export const APPLIANCE_MODES = ["power", "label"] as const;
export type ApplianceMode = (typeof APPLIANCE_MODES)[number];

export const DAYS_PER_YEAR = 365;
export const MONTHS_PER_YEAR = 12;
const WEEKS_PER_YEAR = DAYS_PER_YEAR / 7;

export const APPLIANCE_LIMITS = {
  /** Watts: well above any household appliance (an oven or a wallbox draws a few thousand). */
  watts: 20_000,
  hoursPerDay: 24,
  daysPerWeek: 7,
  /** Cycles a week: seven a day. */
  cyclesPerWeek: 49,
  /** Euro per kWh. */
  price: 2,
  /** The label figure, per unit. */
  figure: { perYear: 5_000, per100Cycles: 1_000, per1000Hours: 2_000 } satisfies Record<LabelUnit, number>,
} as const;

export type PowerInput = {
  mode: "power";
  watts: number;
  hoursPerDay: number;
  daysPerWeek: number;
  /** Euro per kWh. */
  price: number;
};

export type LabelInput = {
  mode: "label";
  category: LabelCategory;
  /** The label's figure, in the category's unit (kWh/year, kWh/100 cycles or kWh/1000 h). */
  figure: number;
  /** Cycles a week, or hours a day for a TV; a fridge's label already counts a whole year. */
  use: number;
  price: number;
};

export type ApplianceCostInput = PowerInput | LabelInput;
export type ApplianceCostField = "watts" | "hoursPerDay" | "daysPerWeek" | "figure" | "use" | "price";
export type ApplianceCostError = "required" | "negative" | "zero" | "tooLarge";

/** What one "use" is: a day's hours of a powered appliance, a wash or a dry, or a day. */
export type UsePeriod = "session" | "cycle" | "day";

export interface EnergyCost {
  kwh: number;
  /** Euro, not rounded: the page rounds to the cent. */
  cost: number;
}

export interface ApplianceCostResult {
  period: UsePeriod;
  perUse: EnergyCost;
  month: EnergyCost;
  year: EnergyCost;
}

export type ApplianceCostOutcome =
  | { ok: true; result: ApplianceCostResult }
  | { ok: false; errors: Partial<Record<ApplianceCostField, ApplianceCostError>> };

export function labelUnit(category: LabelCategory): LabelUnit {
  return LABEL_CATEGORY_DATA[category].unit;
}

/** What the use field counts for a category: cycles a week, hours a day, or nothing (a fridge). */
export function labelUse(category: LabelCategory): "cyclesPerWeek" | "hoursPerDay" | null {
  const unit = labelUnit(category);
  return unit === "per100Cycles" ? "cyclesPerWeek" : unit === "per1000Hours" ? "hoursPerDay" : null;
}

export function powerPresetInput(preset: PowerPreset, price = regulatedElectricityPrice()): PowerInput {
  return { mode: "power", ...POWER_PRESET_DATA[preset], price };
}

export function labelPresetInput(category: LabelCategory, price = regulatedElectricityPrice()): LabelInput {
  const data = LABEL_CATEGORY_DATA[category];
  return { mode: "label", category, figure: data.typical, use: data.use ?? 0, price };
}

function withCost(kwh: number, price: number): EnergyCost {
  return { kwh, cost: kwh * price };
}

export function computeApplianceCost(input: ApplianceCostInput): ApplianceCostOutcome {
  const errors: Partial<Record<ApplianceCostField, ApplianceCostError>> = {};
  const check = (field: ApplianceCostField, value: number, max: number, allowZero: boolean) => {
    if (!Number.isFinite(value)) errors[field] = "required";
    else if (value < 0) errors[field] = "negative";
    else if (value === 0 && !allowZero) errors[field] = "zero";
    else if (value > max) errors[field] = "tooLarge";
  };

  check("price", input.price, APPLIANCE_LIMITS.price, false);
  if (input.mode === "power") {
    check("watts", input.watts, APPLIANCE_LIMITS.watts, false);
    check("hoursPerDay", input.hoursPerDay, APPLIANCE_LIMITS.hoursPerDay, true);
    check("daysPerWeek", input.daysPerWeek, APPLIANCE_LIMITS.daysPerWeek, true);
  } else {
    const unit = labelUnit(input.category);
    check("figure", input.figure, APPLIANCE_LIMITS.figure[unit], false);
    const use = labelUse(input.category);
    if (use) check("use", input.use, APPLIANCE_LIMITS[use], true);
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const { price } = input;
  if (input.mode === "power") {
    // W x h / 1000 = kWh for one day's use; the days a week set how many such days a year has.
    const perUse = (input.watts * input.hoursPerDay) / 1000;
    const year = perUse * input.daysPerWeek * WEEKS_PER_YEAR;
    return { ok: true, result: costs("session", perUse, year, price) };
  }

  const { figure, use } = input;
  switch (labelUnit(input.category)) {
    case "perYear":
      // The label already counts the whole year, every day of it.
      return { ok: true, result: costs("day", figure / DAYS_PER_YEAR, figure, price) };
    case "per100Cycles": {
      const perCycle = figure / 100;
      return { ok: true, result: costs("cycle", perCycle, perCycle * use * WEEKS_PER_YEAR, price) };
    }
    case "per1000Hours": {
      const perDay = (figure / 1000) * use;
      return { ok: true, result: costs("day", perDay, perDay * DAYS_PER_YEAR, price) };
    }
  }
}

function costs(period: UsePeriod, perUseKwh: number, yearKwh: number, price: number): ApplianceCostResult {
  return {
    period,
    perUse: withCost(perUseKwh, price),
    month: withCost(yearKwh / MONTHS_PER_YEAR, price),
    year: withCost(yearKwh, price),
  };
}
