import { FINANCIAL_INSURANCE, type FinancialInsurance } from "./data/financialInsurance";

export { FINANCIAL_INSURANCE, FINANCIAL_INSURANCE_SOURCE } from "./data/financialInsurance";
export type { FinancialInsurance, LaterRate } from "./data/financialInsurance";

export const FINANCIAL_INSURANCE_MAX_AMOUNT = 100_000_000;
export const FINANCIAL_INSURANCE_EXAMPLE_AMOUNT = 10_000;

export type PprFilter = "all" | "ppr" | "notPpr";

export interface InsuranceFilters {
  /** Single premium in euros; NaN or <= 0 applies no amount filter. */
  amount: number;
  ppr: PprFilter;
  /** Keep only products that accept further premiums. */
  topUps: boolean;
  /** Keep only products with no subscription fee stated. */
  noSubscriptionFee: boolean;
}

export const DEFAULT_INSURANCE_FILTERS: InsuranceFilters = {
  amount: FINANCIAL_INSURANCE_EXAMPLE_AMOUNT,
  ppr: "all",
  topUps: false,
  noSubscriptionFee: false,
};

export function filterInsurance(
  filters: InsuranceFilters,
  products: readonly FinancialInsurance[] = FINANCIAL_INSURANCE,
): FinancialInsurance[] {
  const amount = Number.isFinite(filters.amount) && filters.amount > 0 ? filters.amount : null;
  return products.filter((product) => {
    if (amount !== null && product.minimum > amount) return false;
    if (filters.ppr === "ppr" && !product.ppr) return false;
    if (filters.ppr === "notPpr" && product.ppr) return false;
    if (filters.topUps && !product.topUps) return false;
    if (filters.noSubscriptionFee && product.subscriptionFeeMax !== null) return false;
    return true;
  });
}

/** First-year TANB descending; ties keep the source table's order (the sort is stable). */
export function sortInsurance(products: readonly FinancialInsurance[]): FinancialInsurance[] {
  return [...products].sort((a, b) => b.fixedRates[0] - a.fixedRates[0]);
}

export interface FirstYear {
  /** The premium after the maximum subscription fee: what starts earning interest. */
  invested: number;
  subscriptionFee: number;
  /** Interest credited over the first year, before IRS (taxed only on redemption). */
  interest: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * The first year on a single premium: the maximum subscription fee comes off the premium, and the
 * rest earns the first-year TANB, which is already net of the management fee. Null when the
 * amount is not a valid premium or is below the product's minimum.
 */
export function firstYear(product: FinancialInsurance, amount: number): FirstYear | null {
  if (!Number.isFinite(amount) || amount <= 0 || amount > FINANCIAL_INSURANCE_MAX_AMOUNT) return null;
  if (amount < product.minimum) return null;
  const subscriptionFee = round2((amount * (product.subscriptionFeeMax ?? 0)) / 100);
  const invested = round2(amount - subscriptionFee);
  return { invested, subscriptionFee, interest: round2((invested * product.fixedRates[0]) / 100) };
}
