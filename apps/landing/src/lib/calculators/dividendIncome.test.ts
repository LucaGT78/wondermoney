import { describe, expect, it } from "vitest";
import { computeDividendIncome, DIVIDEND_INCOME_EXAMPLE, type DividendIncomeInput } from "./dividendIncome";

function calculate(overrides: Partial<DividendIncomeInput> = {}) {
  const calculation = computeDividendIncome({ ...DIVIDEND_INCOME_EXAMPLE, ...overrides });
  if (!calculation.ok) throw new Error("Expected valid inputs");
  return calculation.result;
}

describe("dividend income goal", () => {
  it("grosses up the monthly net target and shows the effect of a lower yield", () => {
    const result = calculate();
    expect(result.annualNet).toBe(12_000);
    expect(result.annualGross).toBeCloseTo(16_666.666667);
    expect(result.annualTax).toBeCloseTo(4_666.666667);
    expect(result.requiredCapital).toBeCloseTo(416_666.666667);
    expect(result.lowerRequiredCapital).toBeCloseTo(555_555.555556);
    expect(result.lowerAnnualNet).toBeCloseTo(9_000);
    expect(result.annualShortfall).toBeCloseTo(3_000);
    expect(result.annualGross - result.annualTax).toBe(result.annualNet);
  });

  it("gives the same answer for equivalent monthly and annual targets", () => {
    expect(calculate({ period: "annual", netIncome: 12_000 })).toEqual(calculate());
  });

  it("taxes only gross income above the annual allowance", () => {
    const result = calculate({ annualAllowance: 2_000, taxRate: 20 });
    expect(result.annualGross).toBe(14_500);
    expect(result.annualTax).toBe(2_500);
    expect(result.requiredCapital).toBe(362_500);
    expect(result.lowerAnnualNet).toBe(9_100);
    expect(result.annualShortfall).toBe(2_900);
  });

  it("keeps income tax-free within the allowance, including in the lower-yield scenario", () => {
    const result = calculate({ annualAllowance: 15_000 });
    expect(result.annualGross).toBe(12_000);
    expect(result.annualTax).toBe(0);
    expect(result.lowerAnnualNet).toBe(9_000);
    expect(calculate({ annualAllowance: 12_000 }).annualTax).toBe(0);
    const crossing = calculate({ annualAllowance: 10_000, lowerYield: 2 });
    expect(crossing.lowerAnnualNet).toBeCloseTo(crossing.requiredCapital * 0.02);
  });

  it("supports zero tax and zero income", () => {
    expect(calculate({ taxRate: 0 }).requiredCapital).toBe(300_000);
    expect(calculate({ netIncome: 0, lowerYield: 0 })).toEqual({
      requiredCapital: 0, annualGross: 0, annualTax: 0, annualNet: 0,
      lowerRequiredCapital: 0, lowerAnnualNet: 0, annualShortfall: 0,
    });
  });

  it("reports no finite capital at a zero stress yield", () => {
    const result = calculate({ lowerYield: 0 });
    expect(result.lowerRequiredCapital).toBeNull();
    expect(result.lowerAnnualNet).toBe(0);
    expect(result.annualShortfall).toBe(12_000);
  });

  it.each([
    ["netIncome", NaN], ["netIncome", -1], ["netIncome", Infinity], ["netIncome", 1_000_000_001],
    ["annualYield", 0], ["annualYield", -1], ["annualYield", 101], ["annualYield", NaN],
    ["taxRate", -1], ["taxRate", 100], ["taxRate", NaN],
    ["annualAllowance", -1], ["annualAllowance", NaN], ["annualAllowance", 1_000_000_001],
    ["lowerYield", -1], ["lowerYield", 4], ["lowerYield", 5], ["lowerYield", NaN],
  ] as const)("rejects invalid %s: %s", (field, value) => {
    expect(computeDividendIncome({ ...DIVIDEND_INCOME_EXAMPLE, [field]: value })).toMatchObject({
      ok: false, errors: { [field]: true },
    });
  });

  it("rejects overflowing capital instead of returning Infinity", () => {
    expect(computeDividendIncome({ ...DIVIDEND_INCOME_EXAMPLE, annualYield: 1e-305, lowerYield: 0 }).ok).toBe(false);
  });
});
