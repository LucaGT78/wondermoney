/**
 * The ISV guide's content for one locale (IsvGuide.astro): the two worked examples, the
 * formula and its notes, what the tool leaves out and the tables. Every figure comes from
 * `computeIsv` and the dated tables (`data/isvTables.ts`), so the guide never quotes other
 * figures than the calculator.
 */
import { CalendarClock, Cloud, Fuel, Gauge, Stamp } from "lucide-react";
import {
  ISV_AGE_REDUCTIONS,
  ISV_CO2_BANDS,
  ISV_DIESEL_SURCHARGE_CENTS,
  ISV_ENGINE_BANDS,
  ISV_INTERMEDIATE_RATES,
  ISV_MINIMUM_CENTS,
  ISV_TABLES_REVIEWED,
  ISV_TAX_YEAR,
  type IsvRateBand,
} from "@/lib/calculators/data/isvTables";
import {
  ISV_IMPORT_EXAMPLE,
  ISV_IMPORT_EXAMPLE_DAY,
  ISV_NEW_PETROL_EXAMPLE,
  computeIsv,
  type IsvInput,
  type IsvResult,
} from "@/lib/calculators/isv";
import { formatLongDate } from "@/lib/calculators/retirementDateFormat";
import { formatMoney, formatNumber } from "@/lib/numberFormat";
import type { Lang } from "@/lib/routes";
import { getTranslations } from "@/lib/translations";
import {
  call,
  group,
  number,
  operator,
  variable,
  type GuideFigure,
  type GuideFormulaLine,
  type GuideTerm,
} from "./guideBlocks";

/** Stable ids of the notes the formulas link to: the same in every locale. */
export const ISV_GUIDE_IDS = {
  engine: "isv-note-engine",
  co2: "isv-note-co2",
  diesel: "isv-note-diesel",
  rate: "isv-note-rate",
  age: "isv-note-age",
  minimum: "isv-note-minimum",
  order: "isv-note-order",
  electric: "isv-note-electric",
  tables: "isv-tables",
} as const;

export function isvExample(input: IsvInput): IsvResult {
  const calculation = computeIsv(input, ISV_IMPORT_EXAMPLE_DAY);
  if (!calculation.ok) throw new Error("Invalid ISV worked example");
  return calculation.result;
}

export interface IsvTableRow {
  /** The band, in words ("Up to 1 000"). */
  band: string;
  /** The rate per unit and the deduction, formatted. */
  rate: string;
  deduction: string;
}

export interface IsvRateTable {
  id: string;
  title: string;
  unit: string;
  rows: IsvTableRow[];
}

export type IsvGuideContent = {
  values: Record<string, string>;
  newFlow: GuideFigure[];
  importFlow: GuideFigure[];
  formulas: GuideFormulaLine[];
  notes: GuideTerm[];
  scope: GuideTerm[];
  rateTables: IsvRateTable[];
  ageTable: { band: string; reduction: string }[];
};

export function buildIsvGuide(locale: Lang): IsvGuideContent {
  const t = getTranslations(locale);
  const tool = (key: string, values?: Record<string, string>) => t(`tools.isv.${key}`, values);
  const guide = (key: string, values?: Record<string, string>) => t(`tools.isv.guide.${key}`, values);
  const ids = ISV_GUIDE_IDS;
  const money = (value: number) => formatMoney(locale, value, { decimals: 2 });
  const wholeMoney = (value: number) => formatMoney(locale, value, { decimals: 0 });
  const whole = (value: number) => formatNumber(locale, value);
  const date = (iso: string) => formatLongDate(locale, iso);
  const percent = (value: number) => `${value}%`;

  const fresh = isvExample(ISV_NEW_PETROL_EXAMPLE);
  const imported = isvExample(ISV_IMPORT_EXAMPLE);
  if (!imported.ageBand || !imported.nextBand || imported.ageBand.toYears === null) {
    throw new Error("The ISV import example needs an age band with a next band");
  }
  const beforeAge = imported.tableA + imported.rateReduction + imported.dieselSurcharge;
  const rates = ISV_INTERMEDIATE_RATES;

  const values = {
    cc: whole(ISV_NEW_PETROL_EXAMPLE.cc),
    co2: whole(ISV_NEW_PETROL_EXAMPLE.co2),
    engine: money(fresh.enginePart),
    co2Part: money(fresh.co2Part),
    total: money(fresh.total),
    importCc: whole(ISV_IMPORT_EXAMPLE.cc),
    importCo2: whole(ISV_IMPORT_EXAMPLE.co2),
    registration: date(ISV_IMPORT_EXAMPLE.firstRegistration),
    day: date(ISV_IMPORT_EXAMPLE_DAY),
    band: tool("result.band", { from: String(imported.ageBand.fromYears), to: String(imported.ageBand.toYears) }),
    percent: percent(imported.ageBand.percent),
    tableA: money(imported.tableA),
    beforeAge: money(beforeAge),
    reduction: money(-imported.ageReduction),
    importTotal: money(imported.total),
    nextDate: date(imported.nextBand.date),
    nextPercent: percent(imported.nextBand.percent),
    surcharge: wholeMoney(ISV_DIESEL_SURCHARGE_CENTS / 100),
    minimum: wholeMoney(ISV_MINIMUM_CENTS / 100),
    particles: formatNumber(locale, 0.001, 3),
    hybridPercent: percent(rates.hybrid.percent),
    phevPercent: percent(rates.phev.percent),
    gasPercent: percent(rates.naturalGas.percent),
    hybridRange: String(rates.hybrid.rangeAboveKm),
    phevRange: String(rates.phev.rangeAtLeastKm),
    co2Limit: String(rates.phev.co2BelowG),
    euro6eBisLimit: String(rates.phev.euro6eBisCo2BelowG),
    olderRange: String(rates.phevEuRegistered2015To2020.rangeAtLeastKm),
    olderFrom: date(rates.phevEuRegistered2015To2020.from),
    olderTo: date(rates.phevEuRegistered2015To2020.to),
    firstPercent: percent(ISV_AGE_REDUCTIONS[0].percent),
    lastPercent: percent(ISV_AGE_REDUCTIONS[ISV_AGE_REDUCTIONS.length - 1].percent),
    taxYear: String(ISV_TAX_YEAR),
    nextYear: String(ISV_TAX_YEAR + 1),
    reviewed: date(ISV_TABLES_REVIEWED),
  };

  const newFlow: GuideFigure[] = [
    { label: tool("result.engine"), value: values.engine, icon: Gauge },
    { label: tool("result.co2"), value: values.co2Part, icon: Cloud },
    { label: tool("result.total"), value: values.total, icon: Stamp },
  ];
  const importFlow: GuideFigure[] = [
    { label: guide("figureTableA"), value: values.tableA, icon: Gauge },
    { label: tool("result.diesel"), value: money(imported.dieselSurcharge), icon: Fuel },
    { label: tool("result.age", { percent: values.percent }), value: values.reduction, icon: CalendarClock, detail: values.band, detailText: true },
    { label: tool("result.total"), value: values.importTotal, icon: Stamp },
  ];

  const f = (key: string) => guide(`formula.${key}`);
  const formulas: GuideFormulaLine[] = [
    {
      result: variable(f("tableA"), ids.engine),
      expression: [variable(f("engine"), ids.engine), operator("+"), variable(f("co2"), ids.co2)],
    },
    {
      result: variable(f("tax"), ids.order),
      expression: [
        group([
          variable(f("tableA"), ids.engine),
          operator("×"),
          variable(f("rate"), ids.rate),
          operator("+"),
          variable(f("surcharge"), ids.diesel),
        ]),
        operator("×"),
        group([number("1"), operator("−"), variable(f("age"), ids.age)]),
      ],
    },
    {
      result: variable(f("toPay"), ids.minimum),
      expression: [call(f("max"), [variable(f("tax"), ids.order)], [number(values.minimum)])],
    },
  ];

  const note = (key: string, id: string): GuideTerm => ({ term: guide(`${key}Term`), body: guide(`${key}Body`, values), id });
  const notes = [
    note("engine", ids.engine),
    note("co2", ids.co2),
    note("diesel", ids.diesel),
    note("rate", ids.rate),
    note("age", ids.age),
    note("minimum", ids.minimum),
    note("order", ids.order),
    note("electric", ids.electric),
  ];
  const scope = ["vat", "exemptions", "vehicles", "valuation", "nonEu", "older"].map((key) => ({
    term: guide(`scope.${key}Term`),
    body: guide(`scope.${key}Body`, values),
  }));

  const rows = (bands: readonly IsvRateBand[]): IsvTableRow[] =>
    bands.map((band, index) => {
      const previous = index === 0 ? null : bands[index - 1].upTo;
      const label = previous === null
        ? guide("tableUpTo", { value: whole(band.upTo) })
        : band.upTo === Infinity
          ? guide("tableOver", { value: whole(previous) })
          : guide("tableBetween", { from: whole(previous + 1), to: whole(band.upTo) });
      return { band: label, rate: money(band.rateCents / 100), deduction: money(band.deductCents / 100) };
    });
  const fuelName = (fuel: "petrol" | "diesel") => tool(`fuels.${fuel}`);
  const rateTables: IsvRateTable[] = [
    { id: "isv-table-engine", title: guide("tableEngine"), unit: "cm³", rows: rows(ISV_ENGINE_BANDS) },
    ...(["wltp", "nedc"] as const).flatMap((cycle) =>
      (["petrol", "diesel"] as const).map((fuel) => ({
        id: `isv-table-${cycle}-${fuel}`,
        title: guide("tableCo2", { cycle: cycle.toUpperCase(), fuel: fuelName(fuel) }),
        unit: "g/km",
        rows: rows(ISV_CO2_BANDS[cycle][fuel]),
      })),
    ),
  ];
  const ageTable = ISV_AGE_REDUCTIONS.map((row, index) => {
    const previous = index === 0 ? 0 : ISV_AGE_REDUCTIONS[index - 1].upToYears;
    const band = index === 0
      ? tool("result.bandFirst")
      : row.upToYears === Infinity
        ? tool("result.bandOver", { from: String(previous) })
        : tool("result.band", { from: String(previous), to: String(row.upToYears) });
    return { band, reduction: percent(row.percent) };
  });

  return { values, newFlow, importFlow, formulas, notes, scope, rateTables, ageTable };
}
