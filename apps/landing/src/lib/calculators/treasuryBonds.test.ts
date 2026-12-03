import { describe, expect, it } from "vitest";
import { computeTreasuryBonds, TREASURY_EXAMPLE, type TreasuryInput } from "./treasuryBonds";

function run(overrides: Partial<TreasuryInput> = {}) {
  const calculation = computeTreasuryBonds({ ...TREASURY_EXAMPLE, ...overrides });
  if (!calculation.ok) throw new Error(JSON.stringify(calculation.errors));
  return calculation.result;
}

describe("Treasury cash flows held to maturity", () => {
  it("pays the 2029 OT coupon annually and returns principal only at maturity", () => {
    const result = run();
    // IGCP Aviso 2074/2019: 1.95% annual coupon, 15 June, redemption 15 June 2029.
    // EUR 195 gross - 54.60 withholding - 2 collection fee = 138.40 per coupon.
    expect(result.purchase).toBe(10_000);
    expect(result.accrued).toBe(0);
    expect(result.initialOutlay).toBe(10_020);
    expect(result.flows).toEqual([
      { date: "2027-06-15", grossCoupon: 195, tax: 54.6, fees: 2, principal: 0, net: 138.4 },
      { date: "2028-06-15", grossCoupon: 195, tax: 54.6, fees: 2, principal: 0, net: 138.4 },
      { date: "2029-06-15", grossCoupon: 195, tax: 54.6, fees: 7, principal: 10_000, net: 10_133.4 },
    ]);
    expect(result.grossCoupons).toBe(585);
    expect(result.totalTax).toBe(163.8);
    expect(result.totalFees).toBe(31);
    expect(result.profit).toBe(390.2);
    expect(result.maturityCash).toBe(10_133.4);
  });

  it("annualizes dated payments rather than treating coupons as reinvested at maturity", () => {
    // Independent high-precision solution of 10020 = 138.4/(1+r) +
    // 138.4/(1+r)^(731/365) + 10133.4/(1+r)^(1096/365).
    expect(run().netAnnualYield).toBeCloseTo(1.29794874823542, 10);
    const oneYear = run({ settlement: "2028-06-15", purchaseFee: 0, couponFee: 0, redemptionFee: 0 });
    expect(oneYear.netAnnualYield).toBeCloseTo(1.404, 10);
  });

  it("uses the second issue's 3% coupon and shifts weekend payments to Monday", () => {
    const result = run({ issue: "ot2035", settlement: "2029-06-15", couponFee: 0 });
    expect(result.flows).toHaveLength(6);
    expect(result.flows[0]).toEqual({ date: "2030-06-17", grossCoupon: 300, tax: 84, fees: 0, principal: 0, net: 216 });
    expect(result.flows[1].date).toBe("2031-06-16");
    expect(result.flows.at(-1)?.date).toBe("2035-06-15");
    expect(result.maturityCash).toBe(10_211);
  });

  it("adds Actual/Actual accrued interest to the clean quote without shrinking the next coupon", () => {
    // 183/365 of the 195 EUR coupon has accrued between 15 June and 15 December 2026.
    const result = run({ settlement: "2026-12-15", price: 98, redemptionTax: 50 });
    expect(result.purchase).toBe(9800);
    expect(result.accrued).toBe(97.77);
    expect(result.initialOutlay).toBe(9917.77);
    expect(result.flows[0].grossCoupon).toBe(195);
    expect(result.flows[0].tax).toBe(54.6);
    expect(result.maturityCash).toBe(10083.4);
    expect(result.totalTax).toBe(213.8);
  });

  it("uses 366 days for accrual across February 2028 and excludes the settlement-day coupon", () => {
    // 214 / 366 × 195 = 114.01639...
    expect(run({ settlement: "2028-01-15" }).accrued).toBe(114.02);
    expect(run({ settlement: "2028-06-15" }).flows).toHaveLength(1);
  });

  it("reports negative yields when the premium and fees outweigh the coupons", () => {
    expect(run({ price: 110 }).netAnnualYield).toBeLessThan(0);
    expect(run({ price: 110 }).profit).toBeLessThan(0);
  });

  it("solves a principal-only stream when coupons are fully withheld", () => {
    const result = run({ issue: "ot2035", couponTaxRate: 100, purchaseFee: 0, couponFee: 0, redemptionFee: 0 });
    expect(result.netAnnualYield).toBeCloseTo(0, 10);
    expect(result.profit).toBe(0);
  });

  it.each([
    { nominal: NaN }, { price: Infinity }, { price: 0 }, { nominal: 0.001 },
    { purchaseFee: -1 }, { couponTaxRate: 101 }, { redemptionTax: -10 },
    { settlement: "2027-02-29" }, { settlement: "2029-06-15" },
    { settlement: "2025-06-15" }, { settlement: "" },
    { issue: "ot2035" as const, settlement: "2030-06-16" },
    { couponFee: 141 }, { redemptionFee: 11_000 },
  ])("rejects invalid inputs without returning a plausible yield: %j", (overrides) => {
    expect(computeTreasuryBonds({ ...TREASURY_EXAMPLE, ...overrides }).ok).toBe(false);
  });
});
