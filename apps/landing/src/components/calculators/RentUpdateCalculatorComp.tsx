import { useEffect, useRef, useState } from "react";
import CalculatorInput from "./CalculatorInput";
import CalculatorLayout from "./CalculatorLayout";
import CalculatorResult from "./CalculatorResult";
import { FieldMessage } from "@/components/ui/fieldMessage";
import { Select } from "@/components/ui/select";
import {
  RENT_UPDATE_EXAMPLE,
  RENT_UPDATE_INPUT_LIMITS,
  SUPPORTED_RENT_UPDATE_YEARS,
  computeRentUpdate,
  type RentUpdateInput,
} from "@/lib/calculators/rentUpdate";
import { getPageType, pushGtmEvent } from "@/lib/gtm";
import type { Lang } from "@/lib/i18nLocale";
import { formatMoney, formatNumber, formatPercent } from "@/lib/numberFormat";
import { ReactTranslationsProvider, useTranslations } from "@/lib/reactTranslations";

const k = (key: string) => `tools.rentUpdate.${key}`;

export default function RentUpdateCalculatorComp({ locale }: { locale: Lang }) {
  return (
    <ReactTranslationsProvider locale={locale}>
      <RentUpdateCalculator />
    </ReactTranslationsProvider>
  );
}

function RentUpdateCalculator() {
  const { t, locale } = useTranslations();
  const [input, setInput] = useState<RentUpdateInput>(RENT_UPDATE_EXAMPLE);
  const used = useRef(false);
  const calculation = computeRentUpdate(input);
  const valid = calculation.ok;
  const errors = calculation.ok ? {} : calculation.errors;
  const result = calculation.ok ? calculation.result : null;

  useEffect(() => {
    if (input === RENT_UPDATE_EXAMPLE || !valid || used.current) return;
    used.current = true;
    // Metadata only: never the rent, the property or the result.
    pushGtmEvent({ event: "tool_used", tool: "rent_update", page_type: getPageType() });
  }, [input, valid]);

  const money = (cents: number) => formatMoney(locale, cents / 100, { decimals: 2 });
  const change = (cents: number) => formatMoney(locale, cents / 100, { decimals: 2, sign: "always" });
  const update = <K extends keyof RentUpdateInput>(key: K, value: RentUpdateInput[K]) =>
    setInput((current) => ({ ...current, [key]: value }));
  const err = (field: keyof typeof errors, params?: Record<string, string>) =>
    errors[field] ? t(k(`errors.${errors[field]}`), params) : undefined;
  const values = result ? { year: String(result.year) } : {};

  return (
    <CalculatorLayout>
      <div className="space-y-5 rounded-card border border-border bg-background p-6">
        <CalculatorInput
          id="rentUpdate-rent"
          label={t(k("fields.rent"))}
          value={input.rent}
          onChange={(value) => update("rent", value)}
          min={0}
          max={RENT_UPDATE_INPUT_LIMITS.rent}
          step={0.01}
          prefix="€"
          helpText={t(k("help.rent"))}
          error={err("rent", { max: formatMoney(locale, RENT_UPDATE_INPUT_LIMITS.rent, { decimals: 0 }) })}
        />
        <div className="space-y-1.5">
          <label htmlFor="rentUpdate-year" className="block text-sm font-medium text-foreground">
            {t(k("fields.year"))}
          </label>
          <Select
            id="rentUpdate-year"
            value={String(input.year)}
            onChange={(event) => update("year", Number(event.currentTarget.value))}
            aria-describedby="rentUpdate-year-help"
          >
            {SUPPORTED_RENT_UPDATE_YEARS.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </Select>
          <FieldMessage id="rentUpdate-year-help">{t(k("help.year"))}</FieldMessage>
        </div>
        <fieldset className="rounded-md bg-muted p-4">
          <legend className="float-left w-full text-sm font-semibold text-foreground">{t(k("capsSection.title"))}</legend>
          <div className="clear-left space-y-4 pt-3">
            <p className="text-sm text-muted-foreground">{t(k("capsSection.note"))}</p>
            <CalculatorInput
              id="rentUpdate-vpt"
              label={t(k("fields.vpt"))}
              value={input.vpt}
              onChange={(value) => update("vpt", value)}
              min={0}
              max={RENT_UPDATE_INPUT_LIMITS.vpt}
              step={1}
              prefix="€"
              helpText={t(k("help.vpt"))}
              error={err("vpt", { max: formatMoney(locale, RENT_UPDATE_INPUT_LIMITS.vpt, { decimals: 0 }) })}
            />
            <CalculatorInput
              id="rentUpdate-rabc"
              label={t(k("fields.rabc"))}
              value={input.rabc}
              onChange={(value) => update("rabc", value)}
              min={0}
              max={RENT_UPDATE_INPUT_LIMITS.rabc}
              step={1}
              prefix="€"
              helpText={t(k("help.rabc"))}
              error={err("rabc", { max: formatMoney(locale, RENT_UPDATE_INPUT_LIMITS.rabc, { decimals: 0 }) })}
            />
          </div>
        </fieldset>
      </div>
      <div className="space-y-5 rounded-card border border-border bg-background p-6 lg:sticky lg:top-24">
        <div aria-live="polite">
          {result ? (
            <CalculatorResult
              items={[
                { label: t(k("result.newRent")), value: money(result.newRentCents), highlight: true },
                {
                  label: t(k("result.coefficient"), { year: String(result.year) }),
                  value: formatNumber(locale, 1 + result.rateBp / 10_000, 4),
                  id: "rentUpdate-coefficient",
                },
                {
                  label: t(k("result.change")),
                  value: formatPercent(locale, result.rateBp / 100, { decimals: 2, sign: "always" }),
                },
                { label: t(k("result.monthlyIncrease")), value: change(result.monthlyIncreaseCents) },
                { label: t(k("result.annualIncrease")), value: change(result.annualIncreaseCents) },
                { label: t(k("result.annualCost")), value: money(result.annualCostCents) },
                { label: t(k("result.act")), value: result.act, text: true },
              ]}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t(k("errors.summary"))}</p>
          )}
        </div>
        {result && (
          <>
            <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">{t(k("result.rounding"))}</p>
            {result.oldRent && (
              <p id="rentUpdate-oldRent" className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
                {t(k("result.oldRentReference"), { reference: money(result.oldRent.referenceCents) })}{" "}
                {result.oldRent.belowReference ? t(k("result.oldRentBelow")) : t(k("result.oldRentAbove"))}
              </p>
            )}
            {result.household && (
              <p id="rentUpdate-household" className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
                {t(k("result.household"), { fiveRmna: money(result.household.fiveRmnaCents) })}{" "}
                {result.household.belowFiveRmna ? t(k("result.householdBelow")) : t(k("result.householdAbove"))}
              </p>
            )}
            <p className="text-sm text-muted-foreground">{t(k("result.coverage"), values)}</p>
          </>
        )}
      </div>
    </CalculatorLayout>
  );
}
