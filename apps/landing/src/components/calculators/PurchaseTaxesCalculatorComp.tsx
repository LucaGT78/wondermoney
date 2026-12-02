import { useEffect, useRef, useState } from "react";
import CalculatorInput from "./CalculatorInput";
import CalculatorLayout from "./CalculatorLayout";
import CalculatorResult from "./CalculatorResult";
import {
  HOME_PURCHASE_COSTS,
  HOME_PURCHASE_EXAMPLE,
  HOME_PURCHASE_LIMITS,
  PURCHASE_TAXES_TABLE,
  REGIONS,
  USES,
  YOUNG_LIMITS,
  computeHomePurchaseCash,
  type HomePurchaseInput,
  type HomePurchaseNumberField,
} from "@/lib/calculators/purchaseTaxes";
import { getPageType, pushGtmEvent } from "@/lib/gtm";
import type { Lang } from "@/lib/i18nLocale";
import { formatMoney, formatPercent } from "@/lib/numberFormat";
import { ReactTranslationsProvider, useTranslations } from "@/lib/reactTranslations";
import { toLocalizedPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

const k = (key: string) => `tools.purchaseTaxes.${key}`;

export default function PurchaseTaxesCalculatorComp({ locale }: { locale: Lang }) {
  return (
    <ReactTranslationsProvider locale={locale}>
      <PurchaseTaxesCalculator />
    </ReactTranslationsProvider>
  );
}

function PurchaseTaxesCalculator() {
  const { t, locale } = useTranslations();
  const [input, setInput] = useState<HomePurchaseInput>(HOME_PURCHASE_EXAMPLE);
  /** A full cash purchase: the down payment is the price and there is no bank and no mortgage. */
  const [cashPurchase, setCashPurchase] = useState(false);
  const used = useRef(false);
  const effective = cashPurchase ? { ...input, downPayment: input.price } : input;
  const calculation = computeHomePurchaseCash(effective);
  const valid = calculation.ok;
  const money = (value: number) => formatMoney(locale, value, { decimals: 2 });
  const euros = (value: number) => formatMoney(locale, value, { decimals: 0 });
  // The published emoluments and charge defaults, so the help texts cannot drift from the data.
  const costValues = {
    registration: euros(HOME_PURCHASE_COSTS.registration.purchase),
    mortgageRegistration: euros(HOME_PURCHASE_COSTS.registration.mortgage),
    registrationBoth: euros(
      HOME_PURCHASE_COSTS.registration.purchase + HOME_PURCHASE_COSTS.registration.mortgage,
    ),
    dossier: euros(HOME_PURCHASE_COSTS.bankCharges.dossier),
    appraisalFee: euros(HOME_PURCHASE_COSTS.bankCharges.appraisal),
    otherCharges: euros(HOME_PURCHASE_COSTS.bankCharges.other),
  };

  useEffect(() => {
    if (effective === HOME_PURCHASE_EXAMPLE || !valid || used.current) return;
    used.current = true;
    pushGtmEvent({ event: "tool_used", tool: "purchase_taxes", page_type: getPageType() });
  }, [effective, valid]);

  const field = (id: HomePurchaseNumberField) => {
    const error = calculation.ok ? undefined : calculation.errors[id];
    return (
      <CalculatorInput
        key={id}
        id={`purchaseTaxes-${id}`}
        label={t(k(`fields.${id}`))}
        helpText={t(k(`help.${id}`), costValues)}
        value={input[id]}
        onChange={(value) => setInput((current) => ({ ...current, [id]: value }))}
        min={0}
        max={HOME_PURCHASE_LIMITS[id]}
        step={1}
        prefix="€"
        error={error
          ? t(k(`errors.${error}`), { max: formatMoney(locale, HOME_PURCHASE_LIMITS[id], { decimals: 0 }) })
          : undefined}
      />
    );
  };

  const result = calculation.ok ? calculation.result : null;
  const own = input.use === "ownPermanent";
  const limits = YOUNG_LIMITS(input.region);
  const youngValues = {
    full: formatMoney(locale, limits.full, { decimals: 0 }),
    partial: formatMoney(locale, limits.partial, { decimals: 0 }),
  };

  return (
    <CalculatorLayout>
      <div className="space-y-6 rounded-card border border-border bg-background p-6">
        <fieldset className="space-y-4">
          <legend className="mb-3 text-lg font-semibold">{t(k("propertyTitle"))}</legend>
          {field("price")}
          {field("taxValue")}
          <ChoiceGroup
            name="purchaseTaxes-region"
            legend={t(k("fields.region"))}
            value={input.region}
            options={REGIONS.map((value) => ({ value, label: t(k(`regions.${value}`)) }))}
            onChange={(region) => setInput((current) => ({ ...current, region }))}
          />
          <ChoiceGroup
            name="purchaseTaxes-use"
            legend={t(k("fields.use"))}
            value={input.use}
            options={USES.map((value) => ({ value, label: t(k(`uses.${value}`)) }))}
            onChange={(use) => setInput((current) => ({ ...current, use }))}
          />
        </fieldset>
        <div className="border-t border-border pt-5">
          <fieldset className="space-y-4">
            <legend className="mb-3 text-lg font-semibold">{t(k("financingTitle"))}</legend>
            <label className="flex items-start gap-3 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                id="purchaseTaxes-cashPurchase"
                checked={cashPurchase}
                onChange={(event) => setCashPurchase(event.target.checked)}
                className="mt-1 h-4 w-4"
              />
              <span>{t(k("fields.cashPurchase"))}</span>
            </label>
            <p className="text-xs text-muted-foreground">{t(k("help.cashPurchase"))}</p>
            {!cashPurchase && field("downPayment")}
            {field("valuation")}
          </fieldset>
        </div>
        <div className="border-t border-border pt-5">
          <fieldset className="space-y-4">
            <legend className="mb-3 text-lg font-semibold">{t(k("chargesTitle"))}</legend>
            <p className="text-xs text-muted-foreground">{t(k("chargesNote"))}</p>
            {field("registration")}
            {!cashPurchase && field("mortgageRegistration")}
            {!cashPurchase && field("dossier")}
            {!cashPurchase && field("appraisalFee")}
            {!cashPurchase && field("otherCharges")}
          </fieldset>
        </div>
        <div className="border-t border-border pt-5">
          <fieldset className="space-y-3">
            <legend className="mb-3 text-lg font-semibold">{t(k("youngTitle"))}</legend>
            {own ? (
              <>
                <label className="flex items-start gap-3 text-sm font-medium text-foreground">
                  <input
                    type="checkbox"
                    id="purchaseTaxes-young"
                    checked={input.young}
                    onChange={(event) => setInput((current) => ({ ...current, young: event.target.checked }))}
                    className="mt-1 h-4 w-4"
                  />
                  <span>{t(k("fields.young"))}</span>
                </label>
                <p className="text-xs text-muted-foreground">{t(k("youngNote"), youngValues)}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t(k("youngUnavailable"))}</p>
            )}
          </fieldset>
        </div>
      </div>
      <div className="space-y-5 rounded-card border border-border bg-background p-6 lg:sticky lg:top-24">
        {!result && <p className="text-sm text-muted-foreground">{t(k("errors.summary"))}</p>}
        {result && (
          <>
            {!cashPurchase && (
            <div>
              <h2 className="mb-3 text-lg font-semibold">{t(k("result.financedTitle"))}</h2>
              <CalculatorResult
                items={[
                  { label: t(k("result.total")), value: money(result.totalFinanced), highlight: true, id: "purchaseTaxes-total" },
                  { label: t(k("result.downPayment")), value: money(result.downPayment) },
                  { label: t(k("result.reference")), value: money(result.reference) },
                  { label: t(k("result.imt")), value: money(result.imt) },
                  { label: t(k("result.stampPurchase")), value: money(result.stampPurchase) },
                  ...(result.loan > 0 ? [{ label: t(k("result.stampLoan")), value: money(result.stampLoan) }] : []),
                  { label: t(k("result.taxesTotal")), value: money(result.taxesTotal) },
                  { label: t(k("result.registration")), value: money(result.registration) },
                  ...(result.mortgageRegistration > 0
                    ? [{ label: t(k("result.mortgageRegistration")), value: money(result.mortgageRegistration) }]
                    : []),
                  ...(result.loan > 0
                    ? [
                        { label: t(k("result.dossier")), value: money(result.dossier) },
                        { label: t(k("result.appraisalFee")), value: money(result.appraisalFee) },
                        { label: t(k("result.otherCharges")), value: money(result.otherCharges) },
                        { label: t(k("result.stampOnCommissions")), value: money(result.stampOnCommissions) },
                      ]
                    : []),
                ]}
              />
              <p className="mt-2 text-sm text-muted-foreground">
                {t(k("result.beyondFinanced"), { amount: money(result.beyondFinanced) })}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t(k("result.effectiveRate"), { rate: formatPercent(locale, result.taxRate, { decimals: 2 }) })}
              </p>
              {result.loan > 0 && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(k("result.ltv"), { rate: formatPercent(locale, result.ltv, { decimals: 1 }) })}
                </p>
              )}
              {result.appraisalBelowPrice && (
                <p className="mt-1 text-sm text-muted-foreground">{t(k("result.appraisalBelow"))}</p>
              )}
            </div>
            )}
            <div className={cashPurchase ? "" : "border-t border-border pt-5"}>
              <h2 className="mb-3 text-lg font-semibold">{t(k("result.cashTitle"))}</h2>
              <CalculatorResult
                items={[
                  { label: t(k("result.cashTotal")), value: money(result.totalCash), highlight: true, id: "purchaseTaxes-cash-total" },
                  { label: t(k("result.price")), value: money(input.price) },
                  { label: t(k("result.imt")), value: money(result.imtCash) },
                  { label: t(k("result.stampPurchase")), value: money(result.stampPurchaseCash) },
                  { label: t(k("result.registration")), value: money(result.registration) },
                ]}
              />
              <p className="mt-2 text-sm text-muted-foreground">
                {t(k("result.beyondCash"), { amount: money(result.beyondCash) })}
              </p>
            </div>
            {result.exemption !== "none" && (
              <p className="rounded-md bg-paper-2 p-3 text-sm text-foreground">
                {t(k(result.exemption === "full" ? "result.exemptFull" : "result.exemptPartial"), {
                  saving: money(result.youngSaving),
                })}
              </p>
            )}
            {input.young && own && result.exemption === "none" && (
              <p className="text-sm text-muted-foreground">{t(k("result.exemptNone"), youngValues)}</p>
            )}
            <div className="border-t border-border pt-4">
              <h2 className="text-sm font-semibold text-foreground">{t(k("result.nextStepsTitle"))}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                <a
                  href={toLocalizedPath("toolYouthMortgage", locale)}
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  {t(k("result.nextStepYouth"))}
                </a>
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                <a
                  href={toLocalizedPath("toolSavingsGoal", locale)}
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  {t(k("result.nextStepSavingsGoal"))}
                </a>
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              {t(k("result.tableNote"), {
                year: String(PURCHASE_TAXES_TABLE.year),
                date: PURCHASE_TAXES_TABLE.reviewedOn,
                chargesDate: HOME_PURCHASE_COSTS.reviewedOn,
              })}
            </p>
          </>
        )}
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {result ? `${t(k("result.total"))}: ${money(result.totalFinanced)}` : ""}
        </p>
      </div>
    </CalculatorLayout>
  );
}

function ChoiceGroup<T extends string>({
  name,
  legend,
  value,
  options,
  onChange,
}: {
  name: string;
  legend: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 block text-sm font-medium text-foreground">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className="relative">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span
              className={cn(
                "inline-flex min-h-9 cursor-pointer items-center rounded-md border px-3 py-1 text-sm font-medium transition-colors",
                "peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2",
                value === option.value
                  ? "border-primary/60 bg-primary/10 text-primary"
                  : "border-input bg-background text-foreground hover:bg-accent",
              )}
            >
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
