import { describe, expect, it } from "vitest";
import { computeIndexProjection, type IndexProjectionInput } from "./indexProjection";

const base: IndexProjectionInput = {
  principal: 10_000,
  monthlyContribution: 0,
  annualRate: 10,
  annualFee: 2,
  years: 1,
  inflationRate: 0,
  withdrawalTaxRate: 0,
};

describe("index investment projection", () => {
  it("taxes only positive gains after fees on full withdrawal, then discounts purchasing power", () => {
    expect(computeIndexProjection({ ...base, inflationRate: 10, withdrawalTaxRate: 28 })).toMatchObject({
      status: "ok", contributed: 10_000, afterFees: 10_780, nominalGain: 780,
      withdrawalTax: 218, afterTax: 10_562, afterTaxGain: 562,
      realAfterFees: 9_800, realAfterTax: 9_602, realContributed: 10_000, realAfterTaxGain: -398,
    });
  });

  it("compounds the annual return, then accounts for the annual fee on the portfolio", () => {
    expect(computeIndexProjection(base)).toMatchObject({
      status: "ok", contributed: 10_000, beforeFees: 11_000, afterFees: 10_780, feeImpact: 220,
    });
  });

  it("models a loss and a fee independently", () => {
    expect(computeIndexProjection({ ...base, annualRate: -10 })).toMatchObject({
      status: "ok", beforeFees: 9_000, afterFees: 8_820, feeImpact: 180,
    });
  });

  it("never taxes contributed capital or refunds investment losses", () => {
    expect(computeIndexProjection({ ...base, annualRate: -10, withdrawalTaxRate: 28 })).toMatchObject({
      status: "ok", nominalGain: -1180, withdrawalTax: 0, afterTax: 8820, afterTaxGain: -1180,
    });
    expect(computeIndexProjection({ ...base, withdrawalTaxRate: 100 })).toMatchObject({
      status: "ok", withdrawalTax: 780, afterTax: 10_000, afterTaxGain: 0,
    });
    expect(computeIndexProjection({ ...base, years: 0, withdrawalTaxRate: 28, inflationRate: 2 }))
      .toMatchObject({ status: "ok", withdrawalTax: 0, afterTax: 10_000, realAfterTax: 10_000 });
  });

  it("discounts monthly contributions at deposit time, separately from investment gains", () => {
    // At 12.6825% annual inflation, each month discounts by 1.01.
    expect(computeIndexProjection({
      ...base, principal: 0, monthlyContribution: 100, annualRate: 0, annualFee: 0,
      inflationRate: 12.682503013196978, withdrawalTaxRate: 28,
    })).toMatchObject({
      status: "ok", contributed: 1200, nominalGain: 0, withdrawalTax: 0, afterTax: 1200,
      realContributed: 1126, realAfterTax: 1065, realAfterTaxGain: -61,
    });
  });

  it("shows identical real balances when there is no withdrawal tax", () => {
    // Sub-euro balances round before discounting, as all displayed projection amounts do.
    const result = computeIndexProjection({ ...base, principal: 100.51, annualRate: 0, annualFee: 0, inflationRate: 10 });
    expect(result).toMatchObject({ status: "ok", realAfterFees: 92, realAfterTax: 92 });
  });

  it.each(["inflationRate", "withdrawalTaxRate"] as const)("validates the %s assumption", (field) => {
    expect(computeIndexProjection({ ...base, [field]: NaN })).toEqual({ status: "incomplete" });
    for (const value of [-1, 101, Infinity]) {
      expect(computeIndexProjection({ ...base, [field]: value })).toEqual({ status: "outOfRange" });
    }
  });

  it("adds deposits at month end, after that month's return", () => {
    expect(computeIndexProjection({
      ...base, principal: 0, monthlyContribution: 100, annualRate: 1.01 ** 12 * 100 - 100, annualFee: 0,
    })).toMatchObject({ status: "ok", contributed: 1200, beforeFees: 1268, afterFees: 1268, feeImpact: 0 });
  });

  it("handles zero amounts, rates and periods", () => {
    expect(computeIndexProjection({ ...base, principal: 0, annualRate: 0, annualFee: 0 }))
      .toMatchObject({ status: "ok", afterFees: 0, feeImpact: 0 });
    expect(computeIndexProjection({ ...base, monthlyContribution: 200, years: 0 }))
      .toMatchObject({ status: "ok", contributed: 10_000, afterFees: 10_000 });
  });

  it("gives a status instead of results for missing, out-of-range and overflowing scenarios", () => {
    expect(computeIndexProjection({ ...base, annualFee: NaN })).toEqual({ status: "incomplete" });
    expect(computeIndexProjection({ ...base, years: 1.5 })).toEqual({ status: "outOfRange" });
    expect(computeIndexProjection({ ...base, principal: Infinity })).toEqual({ status: "outOfRange" });
    expect(computeIndexProjection({ ...base, principal: 1e9, annualRate: 50, years: 60 }))
      .toEqual({ status: "tooLarge" });
  });
});
