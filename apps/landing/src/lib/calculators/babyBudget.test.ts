import { describe, expect, it } from "vitest";
import { BABY_BUDGET_EXAMPLE, computeBabyBudget } from "./babyBudget";
import { computeHouseholdBudget } from "./householdBudget";

describe("first-year baby budget", () => {
  it("reconciles all twelve example months and keeps the early shortfall visible", () => {
    const result = computeBabyBudget(BABY_BUDGET_EXAMPLE);
    expect(result.months).toHaveLength(12);
    expect(result.months.map((row) => row.income)).toEqual([
      2400, 2532.07, 2532.07, 2532.07, 2532.07, 2832.07,
      2832.07, 2832.07, 2832.07, 2832.07, 2832.07, 2832.07,
    ]);
    expect(result.months.map((row) => row.expenses)).toEqual([
      3590, 2390, 2390, 2390, 2390, 2390, 2740, 2740, 2740, 2740, 2740, 2740,
    ]);
    expect(result.months.map((row) => row.cumulative)).toEqual([
      -1190, -1047.93, -905.86, -763.79, -621.72, -179.65,
      -87.58, 4.49, 96.56, 188.63, 280.7, 372.77,
    ]);
    expect(result).toMatchObject({
      income: 32352.77, expenses: 31980, balance: 372.77,
      babyCosts: 5460, allowance: 1452.77, openingBuffer: 1190,
    });
    for (const row of result.months) {
      const monthly = computeHouseholdBudget(row.budget);
      expect(monthly.totalIncome).toBe(row.income);
      expect(monthly.totalExpenses).toBe(row.expenses);
      expect(monthly.balance).toBe(row.balance);
    }
    expect(Math.round(result.months.reduce((sum, row) => sum + row.income, 0) * 100)).toBe(3235277);
    expect(result.months.reduce((sum, row) => sum + row.expenses, 0)).toBe(31980);
  });

  it.each([1, 12, 13])("starts childcare inclusively in month %i (13 means outside the year)", (start) => {
    const result = computeBabyBudget({ ...BABY_BUDGET_EXAMPLE, childcareStart: start });
    expect(result.months.filter((row) => row.childcare > 0)).toHaveLength(13 - start);
    expect(result.months.reduce((sum, row) => sum + row.childcare, 0)).toBe((13 - start) * 350);
  });

  it("replaces regular income during leave instead of adding it twice", () => {
    const noLeave = computeBabyBudget({ ...BABY_BUDGET_EXAMPLE, leaveMonths: 0 });
    const allLeave = computeBabyBudget({ ...BABY_BUDGET_EXAMPLE, leaveMonths: 12 });
    expect(noLeave.income).toBe(33852.77);
    expect(allLeave.income).toBe(30252.77);
  });

  it("moves purchases and allowance to the chosen month and supports no benefit or free childcare", () => {
    const result = computeBabyBudget({
      ...BABY_BUDGET_EXAMPLE, purchaseMonth: 12, allowanceStart: 12, childcare: 0,
    });
    expect(result.months[0].purchases).toBe(0);
    expect(result.months[11].purchases).toBe(1200);
    expect(result.allowance).toBe(132.07);
    expect(result.babyCosts).toBe(3360);
    expect(computeBabyBudget({ ...BABY_BUDGET_EXAMPLE, allowance: 0 }).allowance).toBe(0);
    expect(computeBabyBudget({ ...BABY_BUDGET_EXAMPLE, allowanceStart: 13 }).allowance).toBe(0);
  });

  it("rounds entered amounts before using them in twelve monthly cash flows", () => {
    const result = computeBabyBudget({ ...BABY_BUDGET_EXAMPLE, recurring: 0.105 });
    expect(result.months.every((row) => row.recurring === 0.11)).toBe(true);
    expect(result.babyCosts).toBe(3301.32);
  });

  it("normalizes empty, negative and non-finite fields without NaN totals", () => {
    const result = computeBabyBudget({
      ...BABY_BUDGET_EXAMPLE, regularIncome: NaN, leaveIncome: -1, allowance: Infinity,
      recurring: -10, equipment: NaN, sleep: 0, carSeat: 0, householdExpenses: 0,
      childcare: 0, leaveMonths: NaN, childcareStart: NaN,
    });
    expect(result).toMatchObject({ income: 0, expenses: 0, balance: 0, openingBuffer: 0 });
  });
});
