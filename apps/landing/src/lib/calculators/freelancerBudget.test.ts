import { describe, expect, it } from "vitest";
import {
  computeFreelancerBudget,
  FREELANCER_BUDGET_EXAMPLE,
  spreadQuarterly,
  type FreelancerBudgetParams,
} from "./freelancerBudget";
import { computeHouseholdBudget } from "./householdBudget";
import { annualBracketTaxCents } from "./payroll";
import { computeRecibosVerdes, RECIBOS_VERDES_EXAMPLE } from "./recibosVerdes";

const budget = (patch: Partial<FreelancerBudgetParams> = {}) =>
  computeFreelancerBudget({ ...FREELANCER_BUDGET_EXAMPLE, ...patch });

describe("freelancer variable-income budget", () => {
  it("reproduces the €6,000-a-quarter example: €299.60 a month of Social Security and a €531.95 set-aside", () => {
    const result = budget();
    // The ISS example the Recibos Verdes tool reproduces (#907): €6,000 of services, €299.60 a month.
    const quarter = computeRecibosVerdes(RECIBOS_VERDES_EXAMPLE);
    expect(quarter.ok && quarter.result.monthlyCents).toBe(29960);
    expect(result.months.map((row) => row.socialSecurity)).toEqual(Array(12).fill(299.6));
    expect(result).toMatchObject({
      receipts: 24000,
      taxableIncome: 18000,
      socialSecurity: 3595.2,
      irs: 2788.15,
      setAside: 531.95,
      expenses: 16800,
      balance: 816.65,
      openingBuffer: 931.95,
    });
    // 18,000 taxable: 8,342 × 12.2% + 4,245 × 15.2% + 5,251 × 20.7% + 162 × 23.6%.
    expect(annualBracketTaxCents(1_800_000)).toBe(278815);
  });

  it("spreads the IRS reserve within a cent of a twelfth and reconciles every month", () => {
    const result = budget();
    expect(result.months.map((row) => row.irs)).toEqual([
      232.35, 232.34, 232.35, 232.34, 232.35, 232.35, 232.34, 232.35, 232.34, 232.35, 232.34, 232.35,
    ]);
    expect(Math.round(result.months.reduce((sum, row) => sum + row.irs, 0) * 100)).toBe(278815);
    expect(result.months.map((row) => row.cumulative)).toEqual([
      -931.95, -863.89, 204.16, -727.78, -659.73, 408.32, -523.62, -455.57, 612.49, -319.46, -251.4, 816.65,
    ]);
    for (const row of result.months) {
      const monthly = computeHouseholdBudget(row.budget);
      expect(monthly.totalIncome).toBe(row.receipts);
      expect(monthly.totalExpenses).toBe(Math.round((row.expenses + row.socialSecurity + row.irs) * 100) / 100);
      expect(monthly.balance).toBe(row.balance);
    }
  });

  it("charges each quarter's contributions on the quarter before, starting from October–December", () => {
    const receipts = [0, 0, 0, 3000, 3000, 3000, 0, 0, 0, 0, 0, 0];
    const result = budget({ receipts, previousQuarter: 0 });
    // Jan–Mar rest on an empty Oct–Dec (the €20 minimum), Apr–Jun on an empty Jan–Mar,
    // Jul–Sep on the €9,000 of Apr–Jun (70% / 3 × 21.4% = €449.40), Oct–Dec on an empty Jul–Sep.
    expect(result.months.map((row) => row.socialSecurity)).toEqual([
      20, 20, 20, 20, 20, 20, 449.4, 449.4, 449.4, 20, 20, 20,
    ]);
    expect(budget({ previousQuarter: 9000 }).months.slice(0, 3).map((row) => row.socialSecurity)).toEqual([449.4, 449.4, 449.4]);
  });

  it("caps the contribution at 12 × IAS on a large quarter", () => {
    const result = budget({ receipts: [60000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], previousQuarter: 0 });
    expect(result.months[3].socialSecurity).toBe(1379.35);
  });

  it("owes no Social Security in an exempt first year and keeps the IRS reserve", () => {
    const result = budget({ exempt: true });
    expect(result.months.every((row) => row.socialSecurity === 0)).toBe(true);
    expect(result).toMatchObject({
      socialSecurity: 0, irs: 2788.15, setAside: 232.35, balance: 4411.85, openingBuffer: 632.35,
    });
  });

  it("uses the 0.35 coefficient for services outside the art. 151 table", () => {
    const result = budget({ activity: "other" });
    expect(result).toMatchObject({ taxableIncome: 8400, irs: 1026.54 });
    expect(result.setAside).toBe(Math.round((359520 + 102654) / 12) / 100);
  });

  it("prefills twelve months from one quarterly figure, keeping each quarter whole", () => {
    expect(spreadQuarterly(6000)).toEqual(Array(12).fill(2000));
    expect(spreadQuarterly(1000)).toEqual([333.33, 333.33, 333.34, 333.33, 333.33, 333.34, 333.33, 333.33, 333.34, 333.33, 333.33, 333.34]);
    const even = budget({ receipts: spreadQuarterly(6000) });
    expect(even).toMatchObject({ socialSecurity: 3595.2, irs: 2788.15, setAside: 531.95, openingBuffer: 0 });
    expect(spreadQuarterly(NaN)).toEqual(Array(12).fill(0));
  });

  it("normalizes empty, negative and missing months without NaN totals", () => {
    const result = budget({ receipts: [NaN, -5, Infinity], expenses: NaN, previousQuarter: -1, exempt: true });
    expect(result).toMatchObject({ receipts: 0, irs: 0, setAside: 0, balance: 0, openingBuffer: 0 });
    expect(result.months).toHaveLength(12);
  });
});
