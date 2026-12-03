import { appLang, type AppLang } from "./appLinks";
import type { Lang } from "./i18nLocale";

/**
 * Cross-app handoff contract for carrying selected calculator results from wonder.money
 * into the app.wonder.money budget or goal review screens.
 *
 * Mirrored and strictly validated by `apps/web/lib/calculator-handoff/schema.ts`.
 * Personal figures travel ONLY in a POST body -> HttpOnly cookie, never in URLs or analytics.
 */
export const CALCULATOR_HANDOFF_VERSION = 1 as const;

export const CALCULATOR_HANDOFF_TOOLS = [
  "toolMortgage",
  "toolPurchaseTaxes",
  "toolRentUpdate",
  "toolPropertyTax",
  "toolIrsAnnual",
] as const;

export type CalculatorHandoffToolId = (typeof CALCULATOR_HANDOFF_TOOLS)[number];

export const CALCULATOR_HANDOFF_RECURRENCIES = ["MONTHLY", "ANNUALLY"] as const;
export type CalculatorHandoffRecurrency = (typeof CALCULATOR_HANDOFF_RECURRENCIES)[number];

export const CALCULATOR_HANDOFF_CATEGORIES = [
  "MORTGAGE",
  "RENT_AND_MAINTENANCE",
  "INSURANCE",
  "TAXES_AND_GOVERNMENT_FEES",
  "HEALTH",
  "EDUCATION",
  "HOUSING",
] as const;

export type CalculatorHandoffCategoryKey = (typeof CALCULATOR_HANDOFF_CATEGORIES)[number];

export const CALCULATOR_HANDOFF_ITEM_KEYS = [
  "mortgage_payment",
  "mortgage_fees",
  "monthly_rent",
  "property_tax",
  "irs_payable",
  "irs_rent",
  "irs_health",
  "irs_education",
] as const;

export type CalculatorHandoffItemKey = (typeof CALCULATOR_HANDOFF_ITEM_KEYS)[number];

export const CALCULATOR_HANDOFF_GOAL_PRESETS = [
  "home_purchase_cash",
  "property_tax",
  "irs_payable",
  "irs_refund",
] as const;

export type CalculatorHandoffGoalPresetKey = (typeof CALCULATOR_HANDOFF_GOAL_PRESETS)[number];

export interface CalculatorBudgetHandoffItem {
  readonly id: CalculatorHandoffItemKey;
  readonly suggestedCategory: CalculatorHandoffCategoryKey;
  readonly amount: number;
  readonly recurrency: CalculatorHandoffRecurrency;
}

export interface CalculatorBudgetHandoffPayload {
  readonly version: typeof CALCULATOR_HANDOFF_VERSION;
  readonly source: CalculatorHandoffToolId;
  readonly locale: AppLang;
  readonly target: "budget";
  readonly currency: "EUR";
  readonly items: readonly CalculatorBudgetHandoffItem[];
}

export interface CalculatorGoalHandoffPayload {
  readonly version: typeof CALCULATOR_HANDOFF_VERSION;
  readonly source: CalculatorHandoffToolId;
  readonly locale: AppLang;
  readonly target: "goal";
  readonly currency: "EUR";
  readonly goal: {
    readonly presetKey: CalculatorHandoffGoalPresetKey;
    readonly targetAmount: number;
    readonly monthlyContributionTarget?: number;
  };
}

export type CalculatorHandoffPayload =
  | CalculatorBudgetHandoffPayload
  | CalculatorGoalHandoffPayload;

const MAX_HANDOFF_AMOUNT = 999_999_999;

const ANALYTICS_TOOL_NAMES: Record<CalculatorHandoffToolId, string> = {
  toolMortgage: "mortgage",
  toolPurchaseTaxes: "purchase_taxes",
  toolRentUpdate: "rent_update",
  toolPropertyTax: "property_tax",
  toolIrsAnnual: "irs_annual",
};

function normalizeAmount(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  const rounded = Math.round(value * 100) / 100;
  if (rounded <= 0 || rounded > MAX_HANDOFF_AMOUNT) return null;
  return rounded;
}

/** Mortgage calculator -> proposed monthly mortgage and optional insurance/fees budget items. */
export function buildMortgageBudgetHandoff(
  locale: Lang,
  result: Readonly<{ monthlyPayment: number; monthlyTotal: number }>,
): CalculatorBudgetHandoffPayload | null {
  const items: CalculatorBudgetHandoffItem[] = [];
  const payment = normalizeAmount(result.monthlyPayment);
  if (payment !== null) {
    items.push({
      id: "mortgage_payment",
      suggestedCategory: "MORTGAGE",
      amount: payment,
      recurrency: "MONTHLY",
    });
  }
  const fees = normalizeAmount(result.monthlyTotal - result.monthlyPayment);
  if (fees !== null) {
    items.push({
      id: "mortgage_fees",
      suggestedCategory: "INSURANCE",
      amount: fees,
      recurrency: "MONTHLY",
    });
  }
  if (items.length === 0) return null;
  return {
    version: CALCULATOR_HANDOFF_VERSION,
    source: "toolMortgage",
    locale: appLang(locale),
    target: "budget",
    currency: "EUR",
    items,
  };
}

/** Rent update calculator -> proposed updated monthly rent budget item. */
export function buildRentUpdateBudgetHandoff(
  locale: Lang,
  result: Readonly<{ monthlyRentCents: number }>,
): CalculatorBudgetHandoffPayload | null {
  const monthlyRent = normalizeAmount(result.monthlyRentCents / 100);
  if (monthlyRent === null) return null;
  return {
    version: CALCULATOR_HANDOFF_VERSION,
    source: "toolRentUpdate",
    locale: appLang(locale),
    target: "budget",
    currency: "EUR",
    items: [
      {
        id: "monthly_rent",
        suggestedCategory: "RENT_AND_MAINTENANCE",
        amount: monthlyRent,
        recurrency: "MONTHLY",
      },
    ],
  };
}

/** Property tax (IMI) calculator -> annual budget line item and/or savings goal. */
export function buildPropertyTaxHandoffs(
  locale: Lang,
  result: Readonly<{ annualTax: number; monthlyProvision: number }>,
): {
  readonly budget: CalculatorBudgetHandoffPayload | null;
  readonly goal: CalculatorGoalHandoffPayload | null;
} {
  const annualTax = normalizeAmount(result.annualTax);
  if (annualTax === null) return { budget: null, goal: null };

  const monthlyProvision = normalizeAmount(result.monthlyProvision);
  const resolvedLocale = appLang(locale);

  return {
    budget: {
      version: CALCULATOR_HANDOFF_VERSION,
      source: "toolPropertyTax",
      locale: resolvedLocale,
      target: "budget",
      currency: "EUR",
      items: [
        {
          id: "property_tax",
          suggestedCategory: "TAXES_AND_GOVERNMENT_FEES",
          amount: annualTax,
          recurrency: "ANNUALLY",
        },
      ],
    },
    goal: {
      version: CALCULATOR_HANDOFF_VERSION,
      source: "toolPropertyTax",
      locale: resolvedLocale,
      target: "goal",
      currency: "EUR",
      goal: {
        presetKey: "property_tax",
        targetAmount: annualTax,
        ...(monthlyProvision !== null ? { monthlyContributionTarget: monthlyProvision } : {}),
      },
    },
  };
}

/** Home purchase cash / closing taxes calculator -> savings goal for upfront purchase cash. */
export function buildPurchaseTaxesGoalHandoff(
  locale: Lang,
  result: Readonly<{ cashPurchase: boolean; totalFinanced: number; totalCash: number }>,
): CalculatorGoalHandoffPayload | null {
  const targetAmount = normalizeAmount(
    result.cashPurchase ? result.totalCash : result.totalFinanced,
  );
  if (targetAmount === null) return null;
  return {
    version: CALCULATOR_HANDOFF_VERSION,
    source: "toolPurchaseTaxes",
    locale: appLang(locale),
    target: "goal",
    currency: "EUR",
    goal: {
      presetKey: "home_purchase_cash",
      targetAmount,
    },
  };
}

/**
 * Annual IRS settlement calculator -> budget items (annual tax payable when > 0, plus monthly
 * equivalents of entered recurring deductible housing/health/education expenses) and/or a savings
 * goal (when a settlement is payable or refunded).
 */
export function buildIrsAnnualHandoffs(
  locale: Lang,
  input: Readonly<{
    balanceCents: number;
    monthlyBalanceCents: number;
    annualRent: number;
    annualHealth: number;
    annualEducation: number;
  }>,
): {
  readonly budget: CalculatorBudgetHandoffPayload | null;
  readonly goal: CalculatorGoalHandoffPayload | null;
} {
  const resolvedLocale = appLang(locale);
  const items: CalculatorBudgetHandoffItem[] = [];

  const payable = input.balanceCents > 0 ? normalizeAmount(input.balanceCents / 100) : null;
  if (payable !== null) {
    items.push({
      id: "irs_payable",
      suggestedCategory: "TAXES_AND_GOVERNMENT_FEES",
      amount: payable,
      recurrency: "ANNUALLY",
    });
  }

  const monthlyRent = normalizeAmount(input.annualRent / 12);
  if (monthlyRent !== null) {
    items.push({
      id: "irs_rent",
      suggestedCategory: "RENT_AND_MAINTENANCE",
      amount: monthlyRent,
      recurrency: "MONTHLY",
    });
  }

  const monthlyHealth = normalizeAmount(input.annualHealth / 12);
  if (monthlyHealth !== null) {
    items.push({
      id: "irs_health",
      suggestedCategory: "HEALTH",
      amount: monthlyHealth,
      recurrency: "MONTHLY",
    });
  }

  const monthlyEducation = normalizeAmount(input.annualEducation / 12);
  if (monthlyEducation !== null) {
    items.push({
      id: "irs_education",
      suggestedCategory: "EDUCATION",
      amount: monthlyEducation,
      recurrency: "MONTHLY",
    });
  }

  const budget: CalculatorBudgetHandoffPayload | null =
    items.length > 0
      ? {
          version: CALCULATOR_HANDOFF_VERSION,
          source: "toolIrsAnnual",
          locale: resolvedLocale,
          target: "budget",
          currency: "EUR",
          items,
        }
      : null;

  let goal: CalculatorGoalHandoffPayload | null = null;
  if (payable !== null) {
    const monthlyReserve = normalizeAmount(Math.abs(input.monthlyBalanceCents) / 100);
    goal = {
      version: CALCULATOR_HANDOFF_VERSION,
      source: "toolIrsAnnual",
      locale: resolvedLocale,
      target: "goal",
      currency: "EUR",
      goal: {
        presetKey: "irs_payable",
        targetAmount: payable,
        ...(monthlyReserve !== null ? { monthlyContributionTarget: monthlyReserve } : {}),
      },
    };
  } else if (input.balanceCents < 0) {
    const refund = normalizeAmount(Math.abs(input.balanceCents) / 100);
    if (refund !== null) {
      goal = {
        version: CALCULATOR_HANDOFF_VERSION,
        source: "toolIrsAnnual",
        locale: resolvedLocale,
        target: "goal",
        currency: "EUR",
        goal: {
          presetKey: "irs_refund",
          targetAmount: refund,
        },
      };
    }
  }

  return { budget, goal };
}

/** Compact JSON serialization sent inside a hidden POST form field (never in a URL). */
export function serializeCalculatorHandoff(payload: CalculatorHandoffPayload): string {
  return JSON.stringify(payload);
}

/**
 * Coarse, privacy-safe analytics payload for a user-initiated handoff click.
 * Contains ONLY the tool name, target kind (`budget` | `goal`), and page type —
 * never amounts, categories, or personal tax/housing inputs.
 */
export function buildHandoffAnalyticsPayload(
  payload: CalculatorHandoffPayload,
  pageType: string,
): {
  readonly event: "calculator_handoff_started";
  readonly tool: string;
  readonly target: "budget" | "goal";
  readonly page_type: string;
} {
  return {
    event: "calculator_handoff_started",
    tool: ANALYTICS_TOOL_NAMES[payload.source],
    target: payload.target,
    page_type: pageType,
  };
}
