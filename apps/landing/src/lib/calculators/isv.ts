/**
 * ISV (imposto sobre veículos), the one-off tax paid when a light passenger car is first
 * registered in Portugal: a new car, or a used car brought from another EU member state.
 * Educational estimate only. The tables are in `data/isvTables.ts`, with their articles.
 *
 * The order of the steps, read in the code's own text (consolidated Código do ISV, 2026):
 *
 * 1. Tabela A (art. 7.º, n.º 1): the engine size part plus the CO2 part; a negative CO2 part is
 *    deducted from the engine part (art. 7.º, n.º 4). Cars that run only on natural gas pay the
 *    petrol CO2 rates (art. 7.º, n.º 8).
 * 2. The intermediate rate (art. 8.º, n.º 1) is "a percentage of the tax resulting from Tabela A
 *    of n.º 1 of the previous article", so it applies to step 1 only.
 * 3. The diesel surcharge (art. 7.º, n.º 3) is "an aggravation of €500 on the total amount of tax
 *    to pay", a separate number of art. 7.º: it is added after the intermediate rate, in full.
 * 4. The age reduction for a car with an EU registration (art. 11.º, n.º 1, Tabela D) applies to
 *    "the tax resulting from the table … including the aggravation of n.º 3 of art. 7.º": to the
 *    result of steps 1 to 3, surcharge included.
 * 5. The €100 minimum (art. 7.º, n.º 4: "the total of the tax to pay cannot be below €100,
 *    whatever the result of applying Tabela A or Tabela B") bounds the tax to pay, so it applies
 *    last, after the age reduction.
 *
 * Fully electric cars are outside the tax (art. 2.º, n.º 2, a)). Amounts are worked in integer
 * cents, each step rounded to the cent, so the itemised parts add up to the total.
 */
import {
  ISV_AGE_REDUCTIONS,
  ISV_CO2_BANDS,
  ISV_DIESEL_SURCHARGE_CENTS,
  ISV_ENGINE_BANDS,
  ISV_INTERMEDIATE_RATES,
  ISV_MINIMUM_CENTS,
  type IsvRateBand,
} from "./data/isvTables";
import { VEHICLE_TAX_LIMITS, type VehicleDetails, type VehicleFuel } from "./vehicleTax";

/** A used car from another EU member state comes first: it is what most people look up. */
export const ISV_SCENARIOS = ["euImport", "new"] as const;
export type IsvScenario = (typeof ISV_SCENARIOS)[number];
export const ISV_POWERTRAINS = ["combustion", "hybrid", "phev", "naturalGas", "electric"] as const;
export type IsvPowertrain = (typeof ISV_POWERTRAINS)[number];
/** Petrol or diesel; an electric car is a powertrain here, not a fuel. */
export type IsvFuel = Exclude<VehicleFuel, "electric">;

/**
 * One car's details. The engine size, CO2 and test cycle are the IUC calculator's
 * `VehicleDetails`; the first registration is a full date, since an age band ends on a day.
 */
export interface IsvInput extends Pick<VehicleDetails, "cc" | "co2" | "standard"> {
  scenario: IsvScenario;
  powertrain: IsvPowertrain;
  fuel: IsvFuel;
  /** Date of first registration in another EU member state, YYYY-MM-DD (EU import only). */
  firstRegistration: string;
  /** The certificate of conformity shows particles below 0,001 g/km (diesel only). */
  lowParticles: boolean;
  /** Electric range in km (hybrid and plug-in hybrid only). */
  electricRangeKm: number;
  /** Type-approved under the Euro 6e-bis emissions standard (plug-in hybrid only). */
  euro6eBis: boolean;
  /** Purchase price in euros, to add to the tax; NaN when not given. */
  purchasePrice: number;
}

export type IsvField = "cc" | "co2" | "firstRegistration" | "electricRangeKm" | "purchasePrice";
export type IsvFieldError = "required" | "zero" | "negative" | "tooLarge" | "invalid" | "future" | "tooEarly";

export const ISV_LIMITS = {
  cc: VEHICLE_TAX_LIMITS.cc,
  co2: VEHICLE_TAX_LIMITS.co2,
  rangeKm: 1_000,
  purchasePrice: 10_000_000,
  /** Cars made before 1970 pay on engine size only (art. 4.º, n.º 1, c)), which this tool leaves out. */
  earliestRegistration: "1970-01-01",
} as const;

/** Why the intermediate rate applies, or why a hybrid does not get one. */
export type IsvRateRule = "hybrid" | "phev" | "phevEuro6eBis" | "phevEu2015To2020" | "naturalGas";
export type IsvRateStatus =
  | { kind: "none" }
  | { kind: "applied"; rule: IsvRateRule; percent: number }
  | { kind: "notMet"; powertrain: "hybrid" | "phev" };

export interface IsvAgeBand {
  /** Index into Tabela D. */
  index: number;
  /** Lower bound in years (exclusive, 0 for the first band) and upper bound (inclusive; null for the last). */
  fromYears: number;
  toYears: number | null;
  percent: number;
}

export interface IsvResult {
  /** Fully electric: outside the tax. */
  exempt: boolean;
  /** Art. 7.º, Tabela A: the engine size part and the CO2 part (may be negative), in euros. */
  enginePart: number;
  co2Part: number;
  /** The two parts together. */
  tableA: number;
  rate: IsvRateStatus;
  /** What the intermediate rate takes off the Tabela A tax (≤ 0). */
  rateReduction: number;
  /** Art. 7.º, n.º 3 (0 or 500). */
  dieselSurcharge: number;
  /** EU import only: the Tabela D band on the reference day, and the day the next band starts. */
  ageBand: IsvAgeBand | null;
  nextBand: { date: string; percent: number } | null;
  /** What the age reduction takes off (≤ 0). */
  ageReduction: number;
  /** What the €100 minimum adds (≥ 0). */
  minimumTopUp: number;
  /** The ISV to pay. */
  total: number;
  /** The purchase price given, and price plus ISV; null without a price. */
  purchasePrice: number | null;
  budget: number | null;
}

export type IsvCalculation =
  | { ok: true; result: IsvResult }
  | { ok: false; errors: Partial<Record<IsvField, IsvFieldError>> };

/** The guide's worked check: a new petrol car, 1 498 cm³, 130 g/km WLTP, pays €2 274,83. */
export const ISV_NEW_PETROL_EXAMPLE: IsvInput = {
  scenario: "new",
  powertrain: "combustion",
  fuel: "petrol",
  cc: 1498,
  co2: 130,
  standard: "wltp",
  firstRegistration: "",
  lowParticles: false,
  electricRangeKm: 0,
  euro6eBis: false,
  purchasePrice: Number.NaN,
};

/** The import preset's age, in months: five and a half years, in the "more than 5 to 6 years" band. */
export const ISV_IMPORT_AGE_MONTHS = 66;

/** The guide's import example, on a fixed day so its figures do not move. */
export const ISV_IMPORT_EXAMPLE: IsvInput = {
  ...ISV_NEW_PETROL_EXAMPLE,
  scenario: "euImport",
  fuel: "diesel",
  cc: 1598,
  co2: 120,
  firstRegistration: "2021-06-15",
};
export const ISV_IMPORT_EXAMPLE_DAY = "2026-12-03";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (value: number, width = 2) => String(value).padStart(width, "0");
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function parseIso(iso: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE.exec(iso);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/**
 * The same day `months` months later (or earlier, when negative), or the month's last day when
 * it has none (Código Civil, art. 279.º, c)): a car first registered on 29 February is a year
 * old on 28 February.
 */
export function addMonths(iso: string, months: number): string {
  const date = parseIso(iso);
  if (!date) throw new Error(`Invalid date: ${iso}`);
  const total = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12 + 1;
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(date.day, daysInMonth(year, month)))}`;
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Tabela D's band for a car first registered on `firstRegistration`, counted to `day`: "up to
 * 1 year" while the first anniversary has not passed, then "more than 1 to 2 years" from the
 * day after it, and so on. The next band starts the day after the anniversary that ends this one.
 */
export function ageBandOn(firstRegistration: string, day: string): { band: IsvAgeBand; nextBand: { date: string; percent: number } | null } {
  let index = 0;
  while (index < ISV_AGE_REDUCTIONS.length - 1 && day > addMonths(firstRegistration, ISV_AGE_REDUCTIONS[index].upToYears * 12)) {
    index++;
  }
  const row = ISV_AGE_REDUCTIONS[index];
  const last = index === ISV_AGE_REDUCTIONS.length - 1;
  const band: IsvAgeBand = {
    index,
    fromYears: index === 0 ? 0 : ISV_AGE_REDUCTIONS[index - 1].upToYears,
    toYears: last ? null : row.upToYears,
    percent: row.percent,
  };
  const nextBand = last
    ? null
    : { date: addDays(addMonths(firstRegistration, row.upToYears * 12), 1), percent: ISV_AGE_REDUCTIONS[index + 1].percent };
  return { band, nextBand };
}

function bandTax(bands: readonly IsvRateBand[], value: number): number {
  const band = bands.find((row) => value <= row.upTo)!;
  return Math.round(value * band.rateCents - band.deductCents);
}

function checkNumber(value: number, max: number, { allowZero = false } = {}): IsvFieldError | undefined {
  if (Number.isNaN(value)) return "required";
  if (value < 0) return "negative";
  if (value === 0 && !allowZero) return "zero";
  return value > max ? "tooLarge" : undefined;
}

/** The intermediate rate of art. 8.º, n.º 1 for this car, if any. */
function intermediateRate(input: IsvInput): IsvRateStatus {
  const rates = ISV_INTERMEDIATE_RATES;
  const range = input.electricRangeKm;
  if (input.powertrain === "naturalGas") return { kind: "applied", rule: "naturalGas", percent: rates.naturalGas.percent };
  if (input.powertrain === "hybrid") {
    return range > rates.hybrid.rangeAboveKm && input.co2 < rates.hybrid.co2BelowG
      ? { kind: "applied", rule: "hybrid", percent: rates.hybrid.percent }
      : { kind: "notMet", powertrain: "hybrid" };
  }
  if (input.powertrain === "phev") {
    const { phev, phevEuRegistered2015To2020: older } = rates;
    if (range >= phev.rangeAtLeastKm && input.co2 < phev.co2BelowG) return { kind: "applied", rule: "phev", percent: phev.percent };
    if (input.euro6eBis && range >= phev.rangeAtLeastKm && input.co2 < phev.euro6eBisCo2BelowG) {
      return { kind: "applied", rule: "phevEuro6eBis", percent: phev.percent };
    }
    const registered = input.firstRegistration;
    if (input.scenario === "euImport" && registered >= older.from && registered <= older.to && range >= older.rangeAtLeastKm) {
      return { kind: "applied", rule: "phevEu2015To2020", percent: older.percent };
    }
    return { kind: "notMet", powertrain: "phev" };
  }
  return { kind: "none" };
}

/**
 * The ISV for one car. `day` (YYYY-MM-DD) is the day the age is counted to, for an EU import:
 * the page passes today once it runs in the browser.
 */
export function computeIsv(input: IsvInput, day: string): IsvCalculation {
  const errors: Partial<Record<IsvField, IsvFieldError>> = {};
  const electric = input.powertrain === "electric";
  const usesRange = input.powertrain === "hybrid" || input.powertrain === "phev";
  const imported = input.scenario === "euImport";

  if (!electric) {
    const cc = checkNumber(input.cc, ISV_LIMITS.cc);
    if (cc) errors.cc = cc;
    const co2 = checkNumber(input.co2, ISV_LIMITS.co2);
    if (co2) errors.co2 = co2;
    if (usesRange) {
      const range = checkNumber(input.electricRangeKm, ISV_LIMITS.rangeKm, { allowZero: true });
      if (range) errors.electricRangeKm = range;
    }
    if (imported) {
      if (!input.firstRegistration) errors.firstRegistration = "required";
      else if (!parseIso(input.firstRegistration)) errors.firstRegistration = "invalid";
      else if (input.firstRegistration < ISV_LIMITS.earliestRegistration) errors.firstRegistration = "tooEarly";
      else if (input.firstRegistration > day) errors.firstRegistration = "future";
    }
  }
  const hasPrice = !Number.isNaN(input.purchasePrice);
  if (hasPrice) {
    const price = checkNumber(input.purchasePrice, ISV_LIMITS.purchasePrice, { allowZero: true });
    if (price) errors.purchasePrice = price;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const priceCents = hasPrice ? Math.round(input.purchasePrice * 100) : null;
  const euros = (cents: number) => cents / 100;
  const budget = (totalCents: number) => (priceCents === null ? null : euros(priceCents + totalCents));

  if (electric) {
    return {
      ok: true,
      result: {
        exempt: true, enginePart: 0, co2Part: 0, tableA: 0, rate: { kind: "none" }, rateReduction: 0,
        dieselSurcharge: 0, ageBand: null, nextBand: null, ageReduction: 0, minimumTopUp: 0, total: 0,
        purchasePrice: priceCents === null ? null : euros(priceCents), budget: budget(0),
      },
    };
  }

  // Natural gas pays the petrol CO2 rates (art. 7.º, n.º 8), and no diesel surcharge.
  const co2Fuel: IsvFuel = input.powertrain === "naturalGas" ? "petrol" : input.fuel;
  const engineCents = bandTax(ISV_ENGINE_BANDS, input.cc);
  const co2Cents = bandTax(ISV_CO2_BANDS[input.standard][co2Fuel], input.co2);
  const tableACents = engineCents + co2Cents;

  // A Tabela A tax at or below zero (a small engine with a negative CO2 part) has nothing for a
  // percentage to reduce; the €100 minimum then sets the tax.
  const rate = intermediateRate(input);
  const ratedCents = rate.kind === "applied" && tableACents > 0 ? Math.round((tableACents * rate.percent) / 100) : tableACents;
  const rateReductionCents = ratedCents - tableACents;

  const surchargeCents = co2Fuel === "diesel" && !input.lowParticles ? ISV_DIESEL_SURCHARGE_CENTS : 0;
  const beforeAgeCents = ratedCents + surchargeCents;

  let ageBand: IsvAgeBand | null = null;
  let nextBand: IsvResult["nextBand"] = null;
  let ageReductionCents = 0;
  if (imported) {
    ({ band: ageBand, nextBand } = ageBandOn(input.firstRegistration, day));
    if (beforeAgeCents > 0) ageReductionCents = -Math.round((beforeAgeCents * ageBand.percent) / 100);
  }

  const subtotalCents = beforeAgeCents + ageReductionCents;
  const minimumTopUpCents = Math.max(ISV_MINIMUM_CENTS - subtotalCents, 0);
  const totalCents = subtotalCents + minimumTopUpCents;

  return {
    ok: true,
    result: {
      exempt: false,
      enginePart: euros(engineCents),
      co2Part: euros(co2Cents),
      tableA: euros(tableACents),
      rate,
      rateReduction: euros(rateReductionCents),
      dieselSurcharge: euros(surchargeCents),
      ageBand,
      nextBand,
      ageReduction: euros(ageReductionCents),
      minimumTopUp: euros(minimumTopUpCents),
      total: euros(totalCents),
      purchasePrice: priceCents === null ? null : euros(priceCents),
      budget: budget(totalCents),
    },
  };
}
