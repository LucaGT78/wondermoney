/**
 * The appliance cost guide's content for one locale (ApplianceCostGuide.astro): the two worked
 * examples, the formulas and their notes, the label table and what the tool leaves out. Every
 * figure comes from `computeApplianceCost`, the label data (`data/applianceLabels.ts`) and ERSE's
 * dated prices, so the guide never quotes other figures than the calculator.
 */
import { CalendarDays, Coins, Receipt, Zap } from "lucide-react";
import {
  computeApplianceCost,
  labelPresetInput,
  labelUse,
  powerPresetInput,
  type ApplianceCostInput,
  type ApplianceCostResult,
} from "@/lib/calculators/applianceCost";
import { formatEnergyCost, formatKwh } from "@/lib/calculators/applianceCostFormat";
import {
  APPLIANCE_LABELS_REVIEWED,
  APPLIANCE_LABELS_YEAR,
  LABEL_CATEGORIES,
  LABEL_CATEGORY_DATA,
  LABEL_DERIVATIONS,
  type LabelCategory,
} from "@/lib/calculators/data/applianceLabels";
import { ERSE_TARIFFS } from "@/lib/calculators/data/erseTariffs";
import { regulatedElectricityPrice } from "@/lib/calculators/electricityTaxes";
import { formatLongDate } from "@/lib/calculators/retirementDateFormat";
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
export const APPLIANCE_COST_GUIDE_IDS = {
  power: "appliance-cost-note-power",
  label: "appliance-cost-note-label",
  typical: "appliance-cost-note-typical",
  price: "appliance-cost-note-price",
  period: "appliance-cost-note-period",
  labels: "appliance-cost-labels",
} as const;

/** The two worked examples: the heater preset, and a washing machine at its typical label figure. */
export const APPLIANCE_GUIDE_EXAMPLES = {
  power: () => powerPresetInput("heater"),
  label: () => labelPresetInput("washingMachine"),
} as const;

/** The derived TV figure's screen: a 16:9 diagonal in inches, as dm2. */
export function tvScreenAreaDm2(): number {
  const { diagonalInches, aspect: [w, h] } = LABEL_DERIVATIONS.tv;
  const diagonalDm = (diagonalInches * 2.54) / 10;
  return (diagonalDm ** 2 * w * h) / (w ** 2 + h ** 2);
}

export function applianceGuideResult(input: ApplianceCostInput): ApplianceCostResult {
  const outcome = computeApplianceCost(input);
  if (!outcome.ok) throw new Error("The appliance cost worked example has invalid inputs");
  return outcome.result;
}

export interface ApplianceLabelRow {
  category: LabelCategory;
  name: string;
  unit: string;
  regulation: string;
  regulationUrl: string;
  typical: string;
  /** Whether the typical figure is derived from the Commission's figures rather than printed. */
  derived: boolean;
  sourceUrl: string;
  use: string;
}

/** How the worked-example cards join: a use becomes a month of kWh, times the price, is the month's cost. */
export const APPLIANCE_GUIDE_OPERATORS: GuideFlowOperator[] = ["→", "×", "="];

export type ApplianceCostGuideContent = {
  values: Record<string, string>;
  powerFlow: GuideFigure[];
  labelFlow: GuideFigure[];
  formulas: GuideFormulaLine[];
  notes: GuideTerm[];
  scope: GuideTerm[];
  labels: ApplianceLabelRow[];
};

export function buildApplianceCostGuide(locale: Lang): ApplianceCostGuideContent {
  const t = getTranslations(locale);
  const tool = (key: string, values?: Record<string, string>) => t(`tools.applianceCost.${key}`, values);
  const guide = (key: string, values?: Record<string, string>) => t(`tools.applianceCost.guide.${key}`, values);
  const ids = APPLIANCE_COST_GUIDE_IDS;
  const euro = (value: number, decimals = 2) => formatMoney(locale, value, { decimals });
  const kwh = (value: number) => formatKwh(locale, value);
  const cost = (value: number) => formatEnergyCost(locale, value);
  const percent = (rate: number) => formatPercent(locale, rate * 100, { decimals: 0 });

  const powerInput = powerPresetInput("heater");
  const power = applianceGuideResult(powerInput);
  const labelInput = labelPresetInput("washingMachine");
  const label = applianceGuideResult(labelInput);
  const price = regulatedElectricityPrice();
  const { energyPerKwh, iecPerKwh, vat } = ERSE_TARIFFS;
  const unitText = (category: LabelCategory) => tool(`units.${LABEL_CATEGORY_DATA[category].unit}`);

  const values = {
    watts: `${formatNumber(locale, powerInput.watts)} W`,
    hours: `${formatNumber(locale, powerInput.hoursPerDay)} h`,
    days: formatNumber(locale, powerInput.daysPerWeek),
    perUse: kwh(power.perUse.kwh),
    perUseCost: cost(power.perUse.cost),
    yearKwh: kwh(power.year.kwh),
    monthKwh: kwh(power.month.kwh),
    month: cost(power.month.cost),
    year: cost(power.year.cost),
    figure: `${formatNumber(locale, labelInput.figure)} ${unitText("washingMachine")}`,
    perCycle: kwh(label.perUse.kwh),
    perCycleCost: cost(label.perUse.cost),
    cycles: formatNumber(locale, labelInput.use),
    labelMonthKwh: kwh(label.month.kwh),
    labelMonth: cost(label.month.cost),
    labelYear: cost(label.year.cost),
    price: `${euro(price, 4)}/kWh`,
    energy: `${euro(energyPerKwh.simple, 4)}/kWh`,
    iec: `${euro(iecPerKwh, 3)}/kWh`,
    vat: percent(vat.standard),
    reducedVat: percent(vat.reduced),
    reducedKwh: formatNumber(locale, vat.reducedKwhPer30Days),
    reducedDays: formatNumber(locale, vat.thresholdDays),
    erseFrom: formatLongDate(locale, ERSE_TARIFFS.effectiveFrom),
    erseChecked: formatLongDate(locale, ERSE_TARIFFS.checkedOn),
    labelsChecked: formatLongDate(locale, APPLIANCE_LABELS_REVIEWED),
    labelsYear: String(APPLIANCE_LABELS_YEAR),
    wmKwh: formatNumber(locale, LABEL_DERIVATIONS.washingMachine.kwhPerYear),
    wmCycles: formatNumber(locale, LABEL_DERIVATIONS.washingMachine.cyclesPerYear),
    tvWatts: formatNumber(locale, LABEL_DERIVATIONS.tv.wattsPerDm2, 1),
    tvInches: formatNumber(locale, LABEL_DERIVATIONS.tv.diagonalInches),
    tvArea: formatNumber(locale, tvScreenAreaDm2(), 0),
  };

  const priceFigure: GuideFigure = { label: tool("fields.price"), value: values.price, icon: Receipt };
  const powerFlow: GuideFigure[] = [
    {
      label: tool("result.perUse.session", { hours: values.hours }),
      value: values.perUse,
      icon: Zap,
      detail: `${values.watts} × ${values.hours}`,
    },
    { label: guide("flowMonthKwh"), value: values.monthKwh, icon: CalendarDays },
    priceFigure,
    { label: tool("result.month"), value: values.month, icon: Coins },
  ];
  const labelFlow: GuideFigure[] = [
    { label: tool("result.perUse.cycle"), value: values.perCycle, icon: Zap, detail: values.figure },
    { label: guide("flowMonthKwh"), value: values.labelMonthKwh, icon: CalendarDays },
    priceFigure,
    { label: tool("result.month"), value: values.labelMonth, icon: Coins },
  ];

  const f = (key: string) => guide(`formula.${key}`);
  const weeks = fraction([number(formatNumber(locale, 365))], [number(formatNumber(locale, 7))]);
  const formulas: GuideFormulaLine[] = [
    {
      result: variable(f("yearPower")),
      expression: [
        fraction([variable(f("power"), ids.power), operator("×"), variable(f("hoursPerDay"))], [number(formatNumber(locale, 1000))]),
        operator("×"),
        variable(f("daysPerWeek")),
        operator("×"),
        weeks,
      ],
    },
    {
      result: variable(f("yearCycles")),
      expression: [
        fraction([variable(f("labelCycles"), ids.label)], [number(formatNumber(locale, 100))]),
        operator("×"),
        variable(f("cyclesPerWeek")),
        operator("×"),
        weeks,
      ],
    },
    {
      result: variable(f("yearHours")),
      expression: [
        fraction([variable(f("labelHours"), ids.label)], [number(formatNumber(locale, 1000))]),
        operator("×"),
        variable(f("hoursPerDay")),
        operator("×"),
        number(formatNumber(locale, 365)),
      ],
    },
    {
      result: variable(f("monthCost"), ids.period),
      expression: [
        fraction([variable(f("yearKwh"))], [number(formatNumber(locale, 12))]),
        operator("×"),
        variable(f("price"), ids.price),
      ],
    },
  ];

  const note = (key: string, id: string): GuideTerm => ({ term: guide(`${key}Term`), body: guide(`${key}Body`, values), id });
  const scopeTerm = (key: string): GuideTerm => ({ term: guide(`scope.${key}Term`), body: guide(`scope.${key}Body`, values) });

  const labels: ApplianceLabelRow[] = LABEL_CATEGORIES.map((category) => {
    const data = LABEL_CATEGORY_DATA[category];
    const use = labelUse(category);
    return {
      category,
      name: tool(`labelCategories.${category}`),
      unit: unitText(category),
      regulation: guide("regulation", { number: data.regulation }),
      regulationUrl: data.regulationUrl,
      typical: `${formatNumber(locale, data.typical)} ${unitText(category)}`,
      derived: data.basis === "derived",
      sourceUrl: data.sourceUrl,
      use: use && data.use !== null
        ? guide(`use.${use}`, { count: formatNumber(locale, data.use) })
        : guide("use.always"),
    };
  });

  return {
    values,
    powerFlow,
    labelFlow,
    formulas,
    notes: [
      note("power", ids.power),
      note("label", ids.label),
      note("typical", ids.typical),
      note("price", ids.price),
      note("period", ids.period),
    ],
    scope: [scopeTerm("periods"), scopeTerm("standby"), scopeTerm("powerCharge"), scopeTerm("vat")],
    labels,
  };
}
