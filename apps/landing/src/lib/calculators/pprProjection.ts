import { PPR_TAX_RULES } from "./data/pprTaxRules";
import { pprDeduction, pprRedemptionRates } from "./pprComparison";

export interface PprProjectionInput {
  initial: number;
  monthly: number;
  years: number;
  returnPct: number;
  yearlyFeePct: number;
  entryFeePct: number;
  exitFeePct: number;
  age: number;
  retired: boolean;
  deductionUsedPct: number;
}

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export const PPR_PROJECTION_BOUNDS = {
  initial: [0, 1_000_000], monthly: [0, 10_000], years: [1, 60], returnPct: [-99, 30],
  yearlyFeePct: [0, 100], entryFeePct: [0, 100], exitFeePct: [0, 100],
  age: [0, 120], deductionUsedPct: [0, 100],
} as const;
export type ProjectionField = keyof typeof PPR_PROJECTION_BOUNDS;
export const PPR_SCENARIOS = ["age60", "retirement", "death", "outside"] as const;
export type PprScenario = typeof PPR_SCENARIOS[number];

export function validatePprProjection(input: PprProjectionInput): ProjectionField[] {
  return (Object.keys(PPR_PROJECTION_BOUNDS) as ProjectionField[]).filter((key) => {
    const [min, max] = PPR_PROJECTION_BOUNDS[key];
    return !Number.isFinite(input[key]) || input[key] < min || input[key] > max ||
      ((key === "age" || key === "years") && !Number.isInteger(input[key]));
  });
}

export const PPR_PROJECTION_EXAMPLE: PprProjectionInput = {
  initial: 2000, monthly: 100, years: 20, returnPct: 4, yearlyFeePct: 1,
  entryFeePct: 0, exitFeePct: 0, age: 40, retired: false, deductionUsedPct: 100,
};

/**
 * A new plan, starting on 1 January. Initial payment at opening, monthly payments at month end,
 * full lump-sum withdrawal at the end of the last year. No existing balances or transfers:
 * those need their original contribution/deduction history. Nominal euros, constant assumptions.
 * The monthly factors reproduce the entered annual gross return and annual asset-based fee.
 * Keep precision during compounding; round monetary outputs to cents, as other landing estimates.
 */
export function projectPpr(input: PprProjectionInput) {
  if (validatePprProjection(input).length || input.initial + input.monthly <= 0) return null;
  const months = input.years * 12;
  const grossFactor = (1 + input.returnPct / 100) ** (1 / 12);
  const feeFactor = (1 - input.yearlyFeePct / 100) ** (1 / 12);
  const entryFactor = 1 - input.entryFeePct / 100;
  let balance = input.initial * entryFactor;
  let yearlyFees = 0;
  const timeline = [{ year: 0, contributions: input.initial, capital: cents(balance) }];
  for (let month = 1; month <= months; month++) {
    const beforeFee = balance * grossFactor;
    yearlyFees += beforeFee * (1 - feeFactor);
    balance = beforeFee * feeFactor + input.monthly * entryFactor;
    if (month % 12 === 0) timeline.push({ year: month / 12, contributions: cents(input.initial + month * input.monthly), capital: cents(balance) });
  }
  const contributions = cents(input.initial + months * input.monthly);
  const capital = cents(balance);
  const exitFee = cents(capital * input.exitFeePct / 100);
  const payable = cents(capital - exitFee);
  // CIRS art. 5(3): positive difference between the amount paid on surrender and payments made.
  const taxableGain = cents(Math.max(0, payable - contributions));
  const firstMonth = input.initial > 0 ? 0 : 1;
  const elapsedMonths = months - firstMonth;
  const firstHalfEnd = (months + firstMonth) / 2;
  const firstHalfContributions = input.initial + Math.floor(firstHalfEnd) * input.monthly;
  const firstHalfPct = firstHalfContributions / contributions * 100;
  const meets35 = firstHalfContributions * 100 >= contributions * PPR_TAX_RULES.firstHalfShare;
  const lastMonth = input.monthly > 0 ? months : 0;
  // DL 158/2002 art. 4(2)-(3): either every payment is five years old, or the plan qualifies
  // for full reimbursement under the first-half rule. A reason is still required (AT PIV 25012).
  const holdingMet = months - lastMonth >= PPR_TAX_RULES.minYearsPerContribution * 12 ||
    (elapsedMonths >= PPR_TAX_RULES.minYearsPerContribution * 12 && meets35);
  const rates = pprRedemptionRates();
  let outsideRate = rates.outside[0].rate;
  if (meets35) for (const band of rates.outside) {
    if (elapsedMonths > band.afterYears * 12) outsideRate = band.rate;
  }
  let deductions = 0;
  let reversal = 0;
  let recentReversal = 0;
  for (let year = 0; year < input.years; year++) {
    const contribution = (year === 0 ? input.initial : 0) + input.monthly * 12;
    const deduction = cents(pprDeduction({ age: input.age + year, contribution, retired: input.retired }).deduction * input.deductionUsedPct / 100);
    deductions += deduction;
    // EBF art. 21(4), AT PIV 25012: simple 10% per year or fraction, from contribution year.
    const increase = 1 + (input.years - year) * PPR_TAX_RULES.clawbackPerYear / 100;
    reversal += cents(deduction * increase);
    // Permission under DL 158/2002 art. 4(3) does not remove EBF art. 21(4)'s
    // separate five-year test for each deducted payment. Allocate the year's used
    // deduction proportionally (AT PIV 25012); death alone waives this test.
    const recentMonthlyPayments = Array.from({ length: 12 }, (_, index) => year * 12 + index + 1)
      .filter((paymentMonth) => months - paymentMonth < PPR_TAX_RULES.minYearsPerContribution * 12).length;
    const recentContributions = recentMonthlyPayments * input.monthly +
      (year === 0 && months < PPR_TAX_RULES.minYearsPerContribution * 12 ? input.initial : 0);
    if (contribution > 0) recentReversal += cents(deduction * recentContributions / contribution * increase);
  }
  const scenario = (eligible: boolean, rate: number, deductionReversal: number) => {
    const tax = cents(taxableGain * rate / 100);
    return { eligible, rate, tax, reversal: deductionReversal, net: cents(payable - tax - deductionReversal) };
  };
  return {
    contributions, capital, taxableGain, exitFee, entryFees: cents(contributions * input.entryFeePct / 100),
    yearlyFees: cents(yearlyFees), deductions: cents(deductions), firstHalfPct, holdingMet, timeline,
    scenarios: {
      age60: scenario(input.age + input.years >= 60 && holdingMet, rates.legal, cents(recentReversal)),
      retirement: scenario(holdingMet, rates.legal, cents(recentReversal)),
      death: scenario(true, rates.legal, 0),
      outside: scenario(true, outsideRate, cents(reversal)),
    },
  };
}
