import { useState } from "react";
import { useTranslations } from "@/lib/reactTranslations";
import { formatMoney, toIntlLocale } from "@/lib/numberFormat";
import { toLocalizedPath } from "@/lib/routes";
import { resolveLearnGuide } from "@/lib/relatedContentTools";
import {
  computeFreelancerBudget,
  FREELANCER_ACTIVITIES,
  FREELANCER_BUDGET_EXAMPLE,
  FREELANCER_BUDGET_SOURCES,
  FREELANCER_BUDGET_YEAR,
  FREELANCER_MAX_MONTHLY,
  spreadQuarterly,
  type FreelancerBudgetParams,
} from "@/lib/calculators/freelancerBudget";
import type { HouseholdBudgetParams } from "@/lib/calculators/householdBudget";
import { Button } from "@/components/ui/button";
import { CheckboxField } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { RadioGroup } from "@/components/ui/radioGroup";
import CalculatorResult from "./CalculatorResult";
import NumericInput from "./NumericInput";

type Props = {
  onUseMonth: (budget: HouseholdBudgetParams) => void;
  onEdit: () => void;
};

const EXAMPLE_QUARTER = FREELANCER_BUDGET_EXAMPLE.previousQuarter;

export default function FreelancerBudgetPlanner({ onUseMonth, onEdit }: Props) {
  const { t, locale } = useTranslations();
  const k = (key: string) => `tools.householdBudget.freelancer.${key}`;
  const [params, setParams] = useState<FreelancerBudgetParams>({ ...FREELANCER_BUDGET_EXAMPLE });
  const [quarterly, setQuarterly] = useState(EXAMPLE_QUARTER);
  const [loaded, setLoaded] = useState<number | null>(null);
  const result = computeFreelancerBudget(params);
  const year = FREELANCER_BUDGET_YEAR;
  const money = (value: number) => formatMoney(locale, value, { decimals: 2 });
  const monthName = (month: number, style: "short" | "long") =>
    new Intl.DateTimeFormat(toIntlLocale(locale), { month: style, timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
  const guide = resolveLearnGuide("freelancerBudget", locale);

  const change = (patch: Partial<FreelancerBudgetParams>) => {
    onEdit();
    setLoaded(null);
    setParams((previous) => ({ ...previous, ...patch }));
  };
  const setReceipt = (index: number, value: number) =>
    change({ receipts: params.receipts.map((amount, month) => (month === index ? value : amount)) });
  const amountInput = (id: string, value: number, onChange: (value: number) => void, max = FREELANCER_MAX_MONTHLY) => (
    <NumericInput id={id} value={value} min={0} max={max} step={10} prefix="€" onChange={onChange} />
  );

  return (
    <section id="freelancer-budget" aria-labelledby="freelancer-heading" className="scroll-mt-24 space-y-6 rounded-card border border-border p-4 sm:p-6">
      <div className="space-y-2">
        <h2 id="freelancer-heading" className="text-xl font-semibold text-foreground">{t(k("heading"))}</h2>
        <p className="text-sm text-muted-foreground">{t(k("intro"), { year })}</p>
        <button type="button" className="text-sm font-medium text-primary underline underline-offset-4"
          onClick={() => { onEdit(); setParams({ ...FREELANCER_BUDGET_EXAMPLE }); setQuarterly(EXAMPLE_QUARTER); setLoaded(null); }}>
          {t(k("reset"))}
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div aria-live="polite" className="lg:order-2 lg:col-span-5">
          <CalculatorResult items={[
            { label: t(k("setAside")), value: money(result.setAside), highlight: true, id: "freelancer-setAside" },
            { label: t(k("socialSecurityYear"), { year }), value: money(result.socialSecurity), id: "freelancer-socialSecurity" },
            { label: t(k("irsYear"), { year }), value: money(result.irs), id: "freelancer-irs" },
            { label: t(k("openingBuffer")), value: money(result.openingBuffer), id: "freelancer-openingBuffer" },
            { label: t(k("yearBalance"), { year }), value: money(result.balance), id: "freelancer-balance" },
          ]} />
        </div>

        <div className="space-y-5 lg:order-1 lg:col-span-7">
          <div className="flex flex-wrap items-end gap-3">
            <Field id="freelancer-quarterly" label={t(k("quarterly"))} className="w-56">
              {amountInput("freelancer-quarterly", quarterly, setQuarterly, FREELANCER_MAX_MONTHLY * 3)}
            </Field>
            <Button type="button" variant="secondary"
              onClick={() => change({ receipts: spreadQuarterly(quarterly), previousQuarter: quarterly })}>
              {t(k("fill"))}
            </Button>
          </div>

          <fieldset className="space-y-3">
            <legend className="mb-1.5 text-sm font-medium text-foreground">{t(k("receiptsLegend"))}</legend>
            <Field id="freelancer-previousQuarter" label={t(k("previousQuarter"), { year: year - 1 })} className="w-56">
              {amountInput("freelancer-previousQuarter", params.previousQuarter, (value) => change({ previousQuarter: value }), FREELANCER_MAX_MONTHLY * 3)}
            </Field>
            <div className="grid grid-cols-3 gap-3">
              {params.receipts.map((amount, index) => (
                <Field key={index} id={`freelancer-month-${index + 1}`} label={monthName(index + 1, "short")}>
                  {amountInput(`freelancer-month-${index + 1}`, amount, (value) => setReceipt(index, value))}
                </Field>
              ))}
            </div>
          </fieldset>

          <Field id="freelancer-expenses" label={t(k("expenses"))} className="w-56">
            {amountInput("freelancer-expenses", params.expenses, (value) => change({ expenses: value }))}
          </Field>
          <RadioGroup name="freelancer-activity" legend={t(k("activity"))} variant="segmented" value={params.activity}
            options={FREELANCER_ACTIVITIES.map((value) => ({ value, label: t(k(`activities.${value}`)) }))}
            onChange={(activity) => change({ activity })} />
          <CheckboxField id="freelancer-exempt" label={t(k("exempt"))} checked={params.exempt}
            onChange={(exempt) => change({ exempt })} />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="mb-3 text-left font-semibold">{t(k("tableCaption"), { year })}</caption>
          <thead><tr className="border-b border-border text-left">
            {["monthLabel", "receipts", "socialSecurity", "irs", "expensesColumn", "balance", "cumulative", "useHeading"].map((key) => (
              <th key={key} scope="col" className="px-2 py-2 font-medium">{t(k(key))}</th>
            ))}
          </tr></thead>
          <tbody>{result.months.map((row) => (
            <tr key={row.month} id={`freelancer-row-${row.month}`} className="border-b border-border-2">
              <th scope="row" className="whitespace-nowrap px-2 py-3 text-left font-normal">{monthName(row.month, "short")}</th>
              {[row.receipts, row.socialSecurity, row.irs, row.expenses, row.balance, row.cumulative].map((value, index) => (
                <td key={index} className={`whitespace-nowrap px-2 py-3 text-right font-mono${index === 5 && value < 0 ? " text-destructive-text" : ""}`}>{money(value)}</td>
              ))}
              <td className="px-2 py-3"><button type="button" className="whitespace-nowrap text-primary underline underline-offset-4"
                aria-label={t(k("useMonth"), { month: monthName(row.month, "long") })}
                onClick={() => { onEdit(); onUseMonth(row.budget); setLoaded(row.month); }}>
                {t(k("use"))}
              </button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p role="status" className="text-sm text-muted-foreground">{loaded === null ? "" : t(k("loaded"), { month: monthName(loaded, "long") })}</p>

      <div className="space-y-2 text-sm text-muted-foreground">
        <p>
          {t(k("estimate"), { year })}
          {guide && <>{" "}<a className="font-medium text-primary underline" href={guide.href}>{t(k("guideLink"))}</a></>}
        </p>
        <p>{t(k("sources"))}{" "}
          <a className="text-primary underline" href={FREELANCER_BUDGET_SOURCES.socialSecurity}>{t(k("socialSecuritySource"))}</a>{" · "}
          <a className="text-primary underline" href={FREELANCER_BUDGET_SOURCES.coefficients}>{t(k("coefficientsSource"))}</a>{" · "}
          <a className="text-primary underline" href={FREELANCER_BUDGET_SOURCES.brackets}>{t(k("bracketsSource"))}</a>
        </p>
        <p><a className="font-medium text-primary underline" href={toLocalizedPath("toolRecibosVerdes", locale)}>{t(k("recibosLink"))}</a></p>
      </div>
    </section>
  );
}
