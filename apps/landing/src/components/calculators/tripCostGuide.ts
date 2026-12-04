/**
 * The trip cost guide's content for one locale (TripCostGuide.astro): the worked example, the
 * formulas, their notes and the sources. Every figure comes from `computeTripCost` and the
 * dated prices it starts from (DGEG's average, ERSE's regulated price), so the guide never
 * quotes other figures than the calculator.
 */
import { Coins, Fuel, Receipt, Users } from "lucide-react";
import { ERSE_TARIFFS } from "@/lib/calculators/data/erseTariffs";
import { FUEL_PRICES_SOURCE } from "@/lib/calculators/data/fuelPrices";
import {
  TOLL_CALCULATORS_CHECKED,
  TRIP_CONSUMPTION_PRESETS,
  computeTripCost,
  tripDefaultPrice,
  type TripCostInput,
  type TripCostResult,
} from "@/lib/calculators/fuelCost";
import { regulatedElectricityPrice } from "@/lib/calculators/electricityTaxes";
import { formatLongDate } from "@/lib/calculators/retirementDateFormat";
import { formatShares } from "@/lib/calculators/tripCostFormat";
import { formatMoney, formatNumber, formatPercent } from "@/lib/numberFormat";
import type { Lang } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import {
  fraction,
  number,
  operator,
  variable,
  type GuideFigure,
  type GuideFlowOperator,
  type GuideFormulaLine,
  type GuideTerm,
} from "./guideBlocks";

/** Stable ids of the notes the formulas link to: the same in every locale. */
export const TRIP_COST_GUIDE_IDS = {
  distance: "trip-cost-note-distance",
  fuelPrice: "trip-cost-note-fuel-price",
  electricPrice: "trip-cost-note-electric-price",
  tolls: "trip-cost-note-tolls",
  split: "trip-cost-note-split",
  scope: "trip-cost-note-scope",
} as const;

/** Three people, 300 km each way and back in a diesel car, 40 EUR of tolls for the whole trip. */
export function tripCostGuideExample(): TripCostInput {
  return {
    energy: "diesel",
    distance: 300,
    returnTrip: true,
    consumption: TRIP_CONSUMPTION_PRESETS.diesel[1],
    price: tripDefaultPrice("diesel").price,
    tolls: 40,
    travellers: 3,
  };
}

export function tripCostGuideResult(): TripCostResult {
  const outcome = computeTripCost(tripCostGuideExample());
  if (!outcome.ok) throw new Error("The trip cost worked example has invalid inputs");
  return outcome.result;
}

export type TripCostGuideContent = {
  values: Record<string, string>;
  /** Whether the example's total splits into equal shares, which picks the sentence that explains it. */
  even: boolean;
  flow: GuideFigure[];
  operators: GuideFlowOperator[];
  formulas: GuideFormulaLine[];
  notes: GuideTerm[];
};

export function buildTripCostGuide(locale: Lang): TripCostGuideContent {
  const t = getTranslations(locale);
  const tool = (key: string) => t(`tools.tripCost.${key}`);
  const guide = (key: string, values?: Record<string, string>) => t(`tools.tripCost.guide.${key}`, values);
  const ids = TRIP_COST_GUIDE_IDS;
  const euro = (value: number, decimals = 2) => formatMoney(locale, value, { decimals });

  const example = tripCostGuideExample();
  const result = tripCostGuideResult();
  const oneWay = computeTripCost({ ...example, returnTrip: false });
  if (!oneWay.ok) throw new Error("The one-way trip cost example has invalid inputs");
  const { energyPerKwh, iecPerKwh, vat } = ERSE_TARIFFS;

  const values = {
    travellers: formatNumber(locale, example.travellers),
    distance: `${formatNumber(locale, example.distance)} km`,
    driven: `${formatNumber(locale, result.distance)} km`,
    consumption: `${formatNumber(locale, example.consumption, 1)} L/100 km`,
    price: `${euro(example.price, 3)}/L`,
    asOf: formatLongDate(locale, FUEL_PRICES_SOURCE.asOf),
    litres: `${formatNumber(locale, result.energyUsed, 1)} L`,
    fuelCost: euro(result.energyCost),
    oneWayFuel: euro(oneWay.result.energyCost),
    tolls: euro(result.tolls),
    total: euro(result.total),
    perPerson: euro(result.perPerson),
    split: formatShares(locale, result.shares),
    energy: `${euro(energyPerKwh.simple, 4)}/kWh`,
    iec: `${euro(iecPerKwh, 3)}/kWh`,
    vat: formatPercent(locale, vat.standard * 100, { decimals: 0 }),
    reducedVat: formatPercent(locale, vat.reduced * 100, { decimals: 0 }),
    reducedKwh: formatNumber(locale, vat.reducedKwhPer30Days),
    reducedDays: formatNumber(locale, vat.thresholdDays),
    electricPrice: `${euro(regulatedElectricityPrice(), 4)}/kWh`,
    erseFrom: formatLongDate(locale, ERSE_TARIFFS.effectiveFrom),
    erseChecked: formatLongDate(locale, ERSE_TARIFFS.checkedOn),
    tollsChecked: formatLongDate(locale, TOLL_CALCULATORS_CHECKED),
  };

  const flow: GuideFigure[] = [
    {
      label: tool("result.fuelCost"),
      value: values.fuelCost,
      icon: Fuel,
      detail: `${values.litres} × ${values.price}`,
    },
    { label: tool("result.tolls"), value: values.tolls, icon: Receipt },
    { label: tool("result.total"), value: values.total, icon: Coins },
    {
      label: tool("result.perPerson"),
      value: values.perPerson,
      icon: Users,
      detail: result.even ? undefined : values.split,
    },
  ];

  const f = (key: string) => guide(`formula.${key}`);
  const formulas: GuideFormulaLine[] = [
    {
      result: variable(f("used")),
      expression: [
        fraction(
          [variable(f("distance"), ids.distance), operator("×"), variable(f("consumption"))],
          [number(formatNumber(locale, 100))],
        ),
      ],
    },
    {
      result: variable(f("cost")),
      expression: [variable(f("used")), operator("×"), variable(f("price"), ids.fuelPrice)],
    },
    {
      result: variable(f("total")),
      expression: [variable(f("cost")), operator("+"), variable(f("tolls"), ids.tolls)],
    },
    {
      result: variable(f("perPerson"), ids.split),
      expression: [fraction([variable(f("total"))], [variable(f("travellers"), ids.split)])],
    },
  ];

  const note = (key: string, id: string): GuideTerm => ({
    term: guide(`${key}Term`),
    body: guide(`${key}Body`, values),
    id,
  });

  return {
    values,
    even: result.even,
    flow,
    operators: ["+", "=", "→"],
    formulas,
    notes: [
      note("distance", ids.distance),
      note("fuelPrice", ids.fuelPrice),
      note("electricPrice", ids.electricPrice),
      note("tolls", ids.tolls),
      note("split", ids.split),
      note("scope", ids.scope),
    ],
  };
}
