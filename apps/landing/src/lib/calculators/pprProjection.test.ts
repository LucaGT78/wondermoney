import { describe, expect, it } from "vitest";
import { PPR_PROJECTION_EXAMPLE, projectPpr, type PprProjectionInput } from "./pprProjection";

const input: PprProjectionInput = {
  initial: 1000, monthly: 0, years: 1, returnPct: 10, yearlyFeePct: 0,
  entryFeePct: 0, exitFeePct: 0, age: 40, retired: false, deductionUsedPct: 0,
};

describe("PPR personal projection", () => {
  it("shows capital, gain tax and net cash for a full withdrawal", () => {
    const result = projectPpr(input)!;
    expect(result.contributions).toBe(1000);
    expect(result.capital).toBe(1100);
    expect(result.scenarios.outside).toMatchObject({ rate: 21.5, tax: 21.5, reversal: 0, net: 1078.5 });
  });

  it("takes entry, ongoing and exit fees before computing positive taxable gain", () => {
    const result = projectPpr({ ...input, returnPct: 0, entryFeePct: 2, yearlyFeePct: 1, exitFeePct: 3 })!;
    expect(result.capital).toBe(970.2);
    expect(result.entryFees).toBe(20);
    expect(result.yearlyFees).toBe(9.8);
    expect(result.exitFee).toBe(29.11);
    expect(result.scenarios.outside).toMatchObject({ tax: 0, net: 941.09 });
  });

  it("puts monthly contributions in at month end and records annual growth", () => {
    const result = projectPpr({ ...input, initial: 0, monthly: 100, returnPct: 0, years: 2 })!;
    expect(result.contributions).toBe(2400);
    expect(result.capital).toBe(2400);
    expect(result.timeline.map((point) => point.capital)).toEqual([0, 1200, 2400]);
  });

  it("requires a qualifying reason as well as the holding period for legal treatment", () => {
    const early = projectPpr({ ...input, age: 59 })!;
    expect(early.scenarios.age60.eligible).toBe(false);
    const mature = projectPpr({ ...input, years: 5, age: 55, monthly: 100, deductionUsedPct: 100 })!;
    expect(mature.firstHalfPct).toBeCloseTo(57.142857);
    expect(mature.scenarios.age60).toMatchObject({ eligible: true, rate: 8 });
    expect(mature.scenarios.retirement).toMatchObject({ eligible: true, rate: 8 });
    expect(mature.scenarios.age60.reversal).toBeGreaterThan(0);
    expect(mature.scenarios.death).toMatchObject({ eligible: true, rate: 8, reversal: 0 });
    expect(mature.scenarios.outside.reversal).toBeGreaterThan(0);
  });

  it("counts plan life from the first actual payment for five-year eligibility", () => {
    expect(projectPpr({ ...input, years: 5, age: 60, initial: 0, monthly: 100 })!.scenarios.age60.eligible).toBe(false);
    expect(projectPpr({ ...input, years: 6, age: 60, initial: 0, monthly: 100 })!.scenarios.age60.eligible).toBe(true);
  });

  it("keeps the five-year deduction test separate from permission to withdraw the whole plan", () => {
    const result = projectPpr({ ...input, initial: 2000, monthly: 100, years: 5, age: 55, returnPct: 0, deductionUsedPct: 100 })!;
    // The opening payment has aged five years; every month-end payment is younger.
    // First-year used deduction: 300 × 1200 / 3200 × 1.5 = 168.75 to reverse.
    // Later years: 240 × (1.4 + 1.3 + 1.2 + 1.1) = 1200.
    expect(result.scenarios.age60).toMatchObject({ eligible: true, tax: 0, reversal: 1368.75, net: 6631.25 });
    expect(result.scenarios.retirement.reversal).toBe(1368.75);
    expect(result.scenarios.death.reversal).toBe(0);
  });

  it("retains deductions for mature payments, including the exact five-year boundary", () => {
    const result = projectPpr({ ...input, initial: 2000, years: 5, age: 55, deductionUsedPct: 100 })!;
    expect(result.scenarios.age60).toMatchObject({ eligible: true, reversal: 0 });
    const unused = projectPpr({ ...input, monthly: 100, years: 5, age: 55, deductionUsedPct: 0 })!;
    expect(unused.scenarios.age60.reversal).toBe(0);
  });

  it("allocates a partly used annual deduction proportionally to recent payments", () => {
    const result = projectPpr({ ...input, initial: 2000, monthly: 100, years: 5, age: 55, returnPct: 0, deductionUsedPct: 50 })!;
    expect(result.scenarios.age60.reversal).toBe(684.38);
  });

  it("reproduces the guide example and keeps prior IRS savings separate from withdrawal cash", () => {
    const result = projectPpr(PPR_PROJECTION_EXAMPLE)!;
    expect(result).toMatchObject({ contributions: 26000, capital: 36131.22, deductions: 4910 });
    expect(result.scenarios.age60).toMatchObject({ eligible: true, tax: 810.5, reversal: 1560, net: 33760.72 });
    expect(result.scenarios.outside).toMatchObject({ rate: 8.6, tax: 871.28, reversal: 10170, net: 25089.94 });
    expect(result.scenarios.death).toMatchObject({ tax: 810.5, reversal: 0, net: 35320.72 });
  });

  it.each([[5, 21.5], [6, 17.2], [8, 17.2], [9, 8.6]])("uses the strict holding boundary at %i years", (years, rate) => {
    expect(projectPpr({ ...input, years })!.scenarios.outside.rate).toBe(rate);
  });

  it("reverses each year's used deduction with simple 10% yearly increases, without adding savings to proceeds", () => {
    const result = projectPpr({ ...input, initial: 2000, monthly: 0, returnPct: 0, years: 5, deductionUsedPct: 100 })!;
    expect(result.deductions).toBe(350);
    expect(result.scenarios.outside).toMatchObject({ reversal: 525, tax: 0, net: 1475 });
    expect(result.scenarios.retirement.reversal).toBe(0);
    const unused = projectPpr({ ...input, initial: 2000, years: 5, deductionUsedPct: 0 })!;
    expect(unused.scenarios.outside.reversal).toBe(0);
  });

  it("updates annual deduction limits as age changes and excludes contributions after retirement", () => {
    const result = projectPpr({ ...input, initial: 800, monthly: 100, years: 2, returnPct: 0, age: 34, deductionUsedPct: 100 })!;
    expect(result.deductions).toBe(640);
    expect(result.scenarios.outside.reversal).toBe(744);
    expect(projectPpr({ ...input, retired: true, deductionUsedPct: 100 })!.deductions).toBe(0);
  });

  it("does not charge tax on losses and still reverses used deductions outside legal cases", () => {
    const result = projectPpr({ ...input, returnPct: -50, deductionUsedPct: 100 })!;
    expect(result.scenarios.outside).toMatchObject({ tax: 0, reversal: 220, net: 280 });
  });

  it.each([
    { initial: NaN }, { monthly: -1 }, { years: 0 }, { years: 1.5 }, { years: 61 },
    { returnPct: -100 }, { yearlyFeePct: 101 }, { exitFeePct: Infinity },
    { age: 121 }, { deductionUsedPct: -1 }, { initial: 0, monthly: 0 },
  ])("rejects invalid input %j without producing money", (change) => {
    expect(projectPpr({ ...input, ...change })).toBeNull();
  });
});
