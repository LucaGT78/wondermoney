import { useEffect, useRef, useState } from "react";
import CalculatorInput from "./CalculatorInput";
import CalculatorLayout from "./CalculatorLayout";
import CalculatorResult from "./CalculatorResult";
import {
  IRS_ANNUAL_EXAMPLE,
  IRS_ANNUAL_LIMITS,
  computeIrsAnnual,
  type IrsAnnualAmountField,
} from "@/lib/calculators/irsAnnual";
import { getPageType, pushGtmEvent } from "@/lib/gtm";
import type { Lang } from "@/lib/i18nLocale";
import { formatMoney, formatPercent } from "@/lib/numberFormat";
import { ReactTranslationsProvider, useTranslations } from "@/lib/reactTranslations";

const k = (key: string) => `tools.irsAnnual.${key}`;

export default function IrsAnnualCalculatorComp({ locale }: { locale: Lang }) {
  return (
    <ReactTranslationsProvider locale={locale}>
      <IrsAnnualCalculator />
    </ReactTranslationsProvider>
  );
}

/** The amount fields, in the order the form shows them: income first, then the expenses. */
const AMOUNTS: ReadonlyArray<{ field: IrsAnnualAmountField; group: "income" | "expenses" }> = [
  { field: "grossAnnual", group: "income" },
  { field: "socialSecurity", group: "income" },
  { field: "withholding", group: "income" },
  { field: "generalExpenses", group: "expenses" },
  { field: "health", group: "expenses" },
  { field: "education", group: "expenses" },
  { field: "rent", group: "expenses" },
  { field: "mortgageInterest", group: "expenses" },
  { field: "careHomes", group: "expenses" },
  { field: "alimony", group: "expenses" },
  { field: "invoiceIva", group: "expenses" },
];

/** How many dependant age fields the count asks for, within the limit the module validates. */
function resize(ages: number[], count: number): number[] {
  const next = ages.slice(0, count);
  // A new dependant starts with no age, which the module reads as over 6.
  while (next.length < count) next.push(Number.NaN);
  return next;
}

function IrsAnnualCalculator() {
  const { t, locale } = useTranslations();
  const [input, setInput] = useState(IRS_ANNUAL_EXAMPLE);
  const used = useRef(false);
  const calculation = computeIrsAnnual(input);
  const valid = calculation.ok;
  const errors = calculation.ok ? {} : calculation.errors;
  const result = calculation.ok ? calculation.result : null;

  useEffect(() => {
    if (input === IRS_ANNUAL_EXAMPLE || !valid || used.current) return;
    used.current = true;
    // Metadata only: never the income, the dependants or the result.
    pushGtmEvent({ event: "tool_used", tool: "irs_annual", page_type: getPageType() });
  }, [input, valid]);

  const money = (cents: number) => formatMoney(locale, cents / 100, { decimals: 2 });
  const absolute = (cents: number) => formatMoney(locale, Math.abs(cents) / 100, { decimals: 2 });
  const update = <K extends keyof typeof input>(key: K, value: (typeof input)[K]) =>
    setInput((current) => ({ ...current, [key]: value }));
  const err = (field: keyof typeof errors, params?: Record<string, string>) =>
    errors[field] ? t(k(`errors.${errors[field]}`), params) : undefined;

  const amountField = (field: IrsAnnualAmountField) => (
    <CalculatorInput
      id={`irsAnnual-${field}`}
      label={t(k(`fields.${field}`))}
      value={input[field]}
      onChange={(value) => update(field, value)}
      min={0}
      max={IRS_ANNUAL_LIMITS.amount}
      step={0.01}
      prefix="€"
      helpText={t(k(`help.${field}`))}
      error={err(field, {
        max: formatMoney(locale, IRS_ANNUAL_LIMITS.amount, { decimals: 0 }),
      })}
    />
  );

  const balance = result?.balanceCents ?? 0;
  const refunded = balance < 0;
  const settled = balance === 0;
  const deductionsCut =
    result !== null &&
    result.deductions.limitCents !== null &&
    result.deductions.cappedSumCents > result.deductions.limitCents;

  return (
    <CalculatorLayout>
      <div className="space-y-6 rounded-card border border-border bg-background p-6">
        <fieldset className="space-y-5">
          <legend className="mb-1 text-sm font-semibold text-foreground">{t(k("groups.income"))}</legend>
          {AMOUNTS.filter((entry) => entry.group === "income").map((entry) => (
            <div key={entry.field}>{amountField(entry.field)}</div>
          ))}
          <CalculatorInput
            id="irsAnnual-dependants"
            label={t(k("fields.dependants"))}
            value={input.dependantAges.length}
            onChange={(value) =>
              update("dependantAges", resize(input.dependantAges, Number.isNaN(value) ? 0 : Math.round(value)))
            }
            min={0}
            max={IRS_ANNUAL_LIMITS.dependants}
            helpText={t(k("help.dependants"))}
            error={err("dependants", { max: String(IRS_ANNUAL_LIMITS.dependants) })}
          />
          {input.dependantAges.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2" role="group" aria-label={t(k("fields.dependantAges"))}>
              {input.dependantAges.map((age, index) => (
                <CalculatorInput
                  key={index}
                  id={`irsAnnual-dependantAge-${index}`}
                  label={t(k("fields.dependantAge"), { n: String(index + 1) })}
                  value={age}
                  onChange={(value) =>
                    update(
                      "dependantAges",
                      input.dependantAges.map((current, position) => (position === index ? value : current)),
                    )
                  }
                  min={0}
                  max={120}
                  helpText={index === 0 ? t(k("help.dependantAge")) : undefined}
                />
              ))}
            </div>
          )}
          <label className="flex items-start gap-3 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              id="irsAnnual-singleParent"
              checked={input.singleParent}
              onChange={(event) => update("singleParent", event.target.checked)}
              className="mt-1 h-4 w-4"
            />
            <span>
              {t(k("fields.singleParent"))}
              <span className="mt-1 block text-sm font-normal text-muted-foreground">{t(k("help.singleParent"))}</span>
            </span>
          </label>
        </fieldset>

        <fieldset className="space-y-5 rounded-md bg-muted p-4">
          <legend className="float-left w-full text-sm font-semibold text-foreground">{t(k("groups.expenses"))}</legend>
          <div className="clear-left space-y-5 pt-3">
            {AMOUNTS.filter((entry) => entry.group === "expenses").map((entry) => (
              <div key={entry.field}>{amountField(entry.field)}</div>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="space-y-5 rounded-card border border-border bg-background p-6 lg:sticky lg:top-24">
        <div aria-live="polite">
          {result ? (
            <CalculatorResult
              items={[
                { label: t(k("result.specificDeduction")), value: `−${money(result.specificDeductionCents)}`, id: "irsAnnual-specific" },
                ...(result.minimumExistenceAbatementCents > 0
                  ? [{ label: t(k("result.minimumExistence")), value: `−${money(result.minimumExistenceAbatementCents)}`, id: "irsAnnual-minimum" }]
                  : []),
                { label: t(k("result.taxableIncome")), value: money(result.taxableIncomeCents), id: "irsAnnual-taxable" },
                { label: t(k("result.coleta")), value: money(result.coletaCents), id: "irsAnnual-coleta" },
                { label: t(k("result.deductionsFromTax")), value: `−${money(result.deductions.appliedCents)}`, id: "irsAnnual-deductions" },
                { label: t(k("result.tax")), value: money(result.taxAfterDeductionsCents), id: "irsAnnual-tax" },
                // The solidarity surcharge of art. 68.º-A is not a deduction, so it comes after and is
                // shown on its own line, with the total that adds it.
                ...(result.solidarityCents > 0
                  ? [
                      { label: t(k("result.solidarity")), value: `+${money(result.solidarityCents)}`, id: "irsAnnual-solidarity" },
                      { label: t(k("result.totalTax")), value: money(result.taxCents), id: "irsAnnual-totalTax" },
                    ]
                  : []),
                { label: t(k("result.withheld")), value: `−${money(result.withholdingCents)}`, id: "irsAnnual-withheld" },
                {
                  label: settled
                    ? t(k("result.settled"))
                    : refunded
                      ? t(k("result.refund"))
                      : t(k("result.payable")),
                  value: absolute(balance),
                  id: "irsAnnual-balance",
                  highlight: true,
                },
                {
                  label: refunded ? t(k("result.perMonthRefund")) : t(k("result.perMonthPayable")),
                  value: money(Math.abs(result.monthlyBalanceCents)),
                  id: "irsAnnual-monthly",
                },
                {
                  label: t(k("result.effectiveRate")),
                  value: formatPercent(locale, result.effectiveRateBp / 100, { decimals: 1 }),
                  id: "irsAnnual-rate",
                },
              ]}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t(k("errors.summary"))}</p>
          )}
        </div>
        {result && result.deductions.cuts.length > 0 && (
          <div className="rounded-md bg-muted p-3">
            <p className="text-sm font-medium text-foreground">{t(k("result.cutsTitle"))}</p>
            <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
              {result.deductions.cuts.map((cut) => (
                <li key={cut.field} className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span>{t(k(`fields.${cut.field}`))}</span>
                  <span className="font-mono text-foreground">
                    {"−"}
                    {money(cut.appliedCents)}{" "}
                    <span className="font-sans text-muted-foreground">
                      {t(k("result.cutFrom"), { requested: money(cut.requestedCents) })}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {result && (
          <>
            {deductionsCut && (
              <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">{t(k("result.cappedNote"))}</p>
            )}
            <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">{t(k("result.note"))}</p>
          </>
        )}
      </div>
    </CalculatorLayout>
  );
}
