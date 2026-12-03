/**
 * Twelve months of a freelancer's variable income (recibos verdes, simplified regime), January to
 * December of the rules' year. Every sum is in integer cents.
 *
 * - Social Security follows the real quarterly schedule (recibosVerdes.ts): the contribution of
 *   each month is 21.4% of a third of 70% of the services received in the quarter before, with
 *   the €20 minimum and the 12 × IAS cap. January–March therefore rest on October–December of
 *   the year before. Each month's contribution is paid between the 10th and the 20th of the next
 *   month. A first year of activity (the first 12 months, ISS guide 1009, section D1) owes none.
 * - The IRS reserve is one simple rule: the year's receipts times the activity's coefficient (CIRS
 *   art. 31(1)(b) and (c)), taxed on the 2026 brackets (art. 68, payroll.ts), spread evenly over
 *   the twelve months. It leaves out deductions, joint filing, other income and withholding: it is
 *   a reserve, not the assessment.
 * - The headline is the monthly set-aside: the year's contributions plus the IRS reserve, over 12.
 *   The opening buffer covers the lowest cumulative balance after the baseline expenses.
 */
import { toBudgetAmount, type HouseholdBudgetParams } from "./householdBudget";
import { annualBracketTaxCents } from "./payroll";
import { computeRecibosVerdes, RECIBOS_VERDES_2026 } from "./recibosVerdes";

/** CIRS art. 31(1): (b) professions in the art. 151 table, (c) other services. Basis points. */
export const FREELANCER_COEFFICIENTS_BP = { listed: 7500, other: 3500 } as const;
export type FreelancerActivity = keyof typeof FREELANCER_COEFFICIENTS_BP;
export const FREELANCER_ACTIVITIES = ["listed", "other"] as const satisfies readonly FreelancerActivity[];

/** The year the contribution rules and the IRS brackets are for. */
export const FREELANCER_BUDGET_YEAR = RECIBOS_VERDES_2026.year;
/** The largest receipt a month counts, far above the Social Security cap. */
export const FREELANCER_MAX_MONTHLY = 1_000_000;

export type FreelancerBudgetParams = {
  /** January to December: services received, before IRS withholding and excluding VAT, in euros. */
  receipts: readonly number[];
  /** Services received in October–December of the year before, in euros. */
  previousQuarter: number;
  /** Baseline household spending per month, in euros. */
  expenses: number;
  activity: FreelancerActivity;
  /** The first 12 months of activity: no Social Security contributions in the year. */
  exempt: boolean;
};

/** €6,000 of services a quarter, received €1,000, €2,000 and €3,000 across its three months. */
export const FREELANCER_BUDGET_EXAMPLE: Readonly<FreelancerBudgetParams> = {
  receipts: [1000, 2000, 3000, 1000, 2000, 3000, 1000, 2000, 3000, 1000, 2000, 3000],
  previousQuarter: 6000,
  expenses: 1400,
  activity: "listed",
  exempt: false,
};

export const FREELANCER_BUDGET_REVIEWED = "2026-12-03";

const CIRS = "https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages";
export const FREELANCER_BUDGET_SOURCES = {
  socialSecurity: RECIBOS_VERDES_2026.guideUrl,
  coefficients: `${CIRS}/irs31.aspx`,
  brackets: `${CIRS}/irs68.aspx`,
} as const;

const cents = (value: number) => Math.round(Math.min(toBudgetAmount(value), FREELANCER_MAX_MONTHLY) * 100);

/** One quarterly figure as twelve months: a third of it each month, cents kept whole per quarter. */
export function spreadQuarterly(quarter: number): number[] {
  const total = Math.round(Math.min(toBudgetAmount(quarter), FREELANCER_MAX_MONTHLY * 3) * 100);
  const first = Math.floor(total / 3);
  const months = [first, first, total - 2 * first].map((value) => value / 100);
  return [...months, ...months, ...months, ...months];
}

/** The monthly contribution owed for a quarter's services, through the Recibos Verdes engine. */
function quarterlyContributionCents(servicesCents: number, declarationMonth: number): number {
  const calculation = computeRecibosVerdes({
    year: RECIBOS_VERDES_2026.year,
    declarationMonth,
    // Above about €27,600 a quarter the 12 × IAS cap binds, so the engine's €1M limit changes nothing.
    services: Math.min(servicesCents, 100_000_000) / 100,
    goods: 0,
    category: "independent",
    situation: "ordinary",
    adjustment: 0,
  });
  if (!calculation.ok) throw new Error("Unexpected Recibos Verdes input");
  return calculation.result.monthlyCents;
}

export function computeFreelancerBudget(params: FreelancerBudgetParams) {
  const receipts = Array.from({ length: 12 }, (_, index) => cents(params.receipts[index] ?? 0));
  const expenses = cents(params.expenses);
  const coefficientBp = FREELANCER_COEFFICIENTS_BP[params.activity] ?? FREELANCER_COEFFICIENTS_BP.listed;

  const quarterServices = [
    cents(params.previousQuarter),
    ...[0, 3, 6].map((start) => receipts[start] + receipts[start + 1] + receipts[start + 2]),
  ];
  // The quarter declared in January, April, July and October sets that quarter's contributions.
  const contributions = [1, 4, 7, 10].map((declarationMonth, quarter) =>
    params.exempt ? 0 : quarterlyContributionCents(quarterServices[quarter], declarationMonth));

  const receiptsTotal = receipts.reduce((sum, value) => sum + value, 0);
  const taxableIncome = Math.round((receiptsTotal * coefficientBp) / 10_000);
  const irsTax = annualBracketTaxCents(taxableIncome);
  // Spread so each month is within a cent of a twelfth and the year adds up exactly.
  const irsBy = (month: number) => Math.round((irsTax * month) / 12);

  let cumulative = 0;
  let lowest = 0;
  let socialSecurityTotal = 0;
  const months = receipts.map((received, index) => {
    const number = index + 1;
    const socialSecurity = contributions[Math.floor(index / 3)];
    const irs = irsBy(number) - irsBy(number - 1);
    const balance = received - socialSecurity - irs - expenses;
    cumulative += balance;
    lowest = Math.min(lowest, cumulative);
    socialSecurityTotal += socialSecurity;
    const budget: HouseholdBudgetParams = {
      incomes: [{ id: "receipts", amount: received / 100 }],
      expenses: [
        { id: "baseline", category: "other", amount: expenses / 100 },
        { id: "socialSecurity", category: "other", amount: socialSecurity / 100 },
        { id: "irsReserve", category: "other", amount: irs / 100 },
      ],
    };
    return {
      month: number, receipts: received / 100, socialSecurity: socialSecurity / 100, irs: irs / 100,
      expenses: expenses / 100, balance: balance / 100, cumulative: cumulative / 100, budget,
    };
  });

  return {
    months,
    receipts: receiptsTotal / 100,
    taxableIncome: taxableIncome / 100,
    socialSecurity: socialSecurityTotal / 100,
    irs: irsTax / 100,
    setAside: Math.round((socialSecurityTotal + irsTax) / 12) / 100,
    expenses: (expenses * 12) / 100,
    balance: cumulative / 100,
    openingBuffer: Math.max(0, -lowest) / 100,
  };
}
