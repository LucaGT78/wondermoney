import { amortizeLevelPayment, monthlyRateFromAnnual, totalInterestCents } from "./amortization";
import { computeCarLoan, isCashPurchase, type CarLoanInput } from "./carLoan";

export const CAR_OWNERSHIP_LIMITS = {
  ownershipMonths: 360,
  resaleValue: 1_000_000,
  monthlyParking: 10_000,
  monthlyTolls: 10_000,
} as const;

export type CarOwnershipInput = CarLoanInput & Record<keyof typeof CAR_OWNERSHIP_LIMITS, number>;
type OwnershipField = keyof CarOwnershipInput;
type OwnershipError = "required" | "negative" | "tooLarge" | "term" | "deposit";

/**
 * Shared car ownership contract, in euros, annual nominal percent and whole months.
 * `monthlyFuel` is the monthly energy bill for either fuel or electricity. Annual bills
 * accrue proportionally over the horizon, rounded once to cents, rather than multiplying
 * rounded monthly estimates. Cash purchases use deposit = price; finance fields are then
 * ignored, just as in computeCarLoan.
 *
 * Total ownership = price - resale + running costs + financing incurred by the horizon.
 * For a sale before the loan ends, the remaining principal is settled at sale, so principal
 * is counted exactly once through price. Future interest/fees, early settlement charges,
 * inflation and investment opportunity costs are excluded. Resale may exceed purchase price.
 * This helper is independent of either tool's UI so the car-loan tool can also use it.
 */
export function computeCarOwnershipCost(input: CarOwnershipInput) {
  const loan = computeCarLoan(input);
  const errors: Partial<Record<OwnershipField, OwnershipError>> = loan.ok ? {} : { ...loan.errors };
  for (const field of Object.keys(CAR_OWNERSHIP_LIMITS) as (keyof typeof CAR_OWNERSHIP_LIMITS)[]) {
    const value = input[field];
    if (Number.isNaN(value)) errors[field] = "required";
    else if (value < 0) errors[field] = "negative";
    else if (!Number.isFinite(value) || value > CAR_OWNERSHIP_LIMITS[field]) errors[field] = "tooLarge";
    else if (field === "ownershipMonths" && (value < 1 || !Number.isInteger(value))) errors[field] = "term";
  }
  if (!loan.ok || Object.keys(errors).length > 0) return { ok: false as const, errors };

  const cents = (value: number) => Math.round(value * 100);
  const months = input.ownershipMonths;
  const cash = isCashPurchase(input);
  const schedule = cash ? [] : amortizeLevelPayment(
    cents(loan.result.financedAmount), monthlyRateFromAnnual(input.annualRate), input.termMonths,
  ).slice(0, months);
  const financingCents = cash ? 0
    : totalInterestCents(schedule) + cents(input.upfrontFees) + cents(input.monthlyFees) * schedule.length;
  const energyCents = cents(input.monthlyFuel) * months;
  const annualBillsCents = Math.round(
    (cents(input.annualInsurance) + cents(input.annualTax) + cents(input.annualMaintenance)) * months / 12,
  );
  const runningCents = energyCents + annualBillsCents
    + (cents(input.monthlyParking) + cents(input.monthlyTolls)) * months;
  const depreciationCents = cents(input.price) - cents(input.resaleValue);
  const totalCents = depreciationCents + financingCents + runningCents;
  return {
    ok: true as const,
    result: {
      totalEnergy: energyCents / 100,
      totalRunning: runningCents / 100,
      monthlyRunning: runningCents / months / 100,
      depreciation: depreciationCents / 100,
      financingCost: financingCents / 100,
      remainingPrincipal: (schedule.at(-1)?.balanceCents ?? 0) / 100,
      totalOwnership: totalCents / 100,
      monthlyOwnership: totalCents / months / 100,
    },
  };
}
