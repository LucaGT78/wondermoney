import { describe, expect, it } from "vitest";
import {
  DEFAULT_INSURANCE_FILTERS,
  FINANCIAL_INSURANCE,
  filterInsurance,
  firstYear,
  sortInsurance,
} from "./financialInsurance";

const byId = (id: string) => {
  const product = FINANCIAL_INSURANCE.find((entry) => entry.id === id);
  if (!product) throw new Error(`No product ${id}`);
  return product;
};

describe("financial insurance data", () => {
  it("transcribes the eleven rows of the source table with unique ids", () => {
    expect(FINANCIAL_INSURANCE).toHaveLength(11);
    expect(new Set(FINANCIAL_INSURANCE.map((product) => product.id)).size).toBe(11);
  });

  it("keeps the table's order, highest first-year rate first", () => {
    const firstRates = FINANCIAL_INSURANCE.map((product) => product.fixedRates[0]);
    expect(firstRates).toEqual([...firstRates].sort((a, b) => b - a));
    expect(sortInsurance(FINANCIAL_INSURANCE).map((product) => product.id)).toEqual(
      FINANCIAL_INSURANCE.map((product) => product.id),
    );
  });

  it("has sane figures and a later-rate rule after the fixed years", () => {
    for (const product of FINANCIAL_INSURANCE) {
      expect(product.fixedRates.length).toBeGreaterThan(0);
      for (const rate of product.fixedRates) expect(rate).toBeGreaterThan(0);
      expect(product.minimum).toBeGreaterThan(0);
      expect(product.laterRates[0]?.fromYear).toBe(product.fixedRates.length + 1);
      if (product.subscriptionFeeMax !== null) expect(product.subscriptionFeeMax).toBeLessThan(5);
    }
  });

  it("marks the five PPR rows", () => {
    expect(FINANCIAL_INSURANCE.filter((product) => product.ppr).map((product) => product.id)).toEqual([
      "prevoir-ppr",
      "gamalife-ppr-garantia",
      "real-vida-ppr-capital-mais-protegido",
      "santander-totta-ppr-santander-garantia",
      "lusitania-vida-ppr-cresce-1",
    ]);
  });
});

describe("filterInsurance", () => {
  it("shows every product for the default amount", () => {
    expect(filterInsurance(DEFAULT_INSURANCE_FILTERS)).toHaveLength(11);
  });

  it("hides products whose minimum is above the amount", () => {
    const ids = filterInsurance({ ...DEFAULT_INSURANCE_FILTERS, amount: 400 }).map((product) => product.id);
    expect(ids).toEqual(["prevoir-ppr", "gamalife-ppr-garantia", "prevoir-capital", "fidelidade-savings-seguro"]);
  });

  it("applies no amount filter without a valid amount", () => {
    expect(filterInsurance({ ...DEFAULT_INSURANCE_FILTERS, amount: Number.NaN })).toHaveLength(11);
  });

  it("filters by PPR, top-ups and subscription fee", () => {
    expect(filterInsurance({ ...DEFAULT_INSURANCE_FILTERS, ppr: "ppr" })).toHaveLength(5);
    expect(filterInsurance({ ...DEFAULT_INSURANCE_FILTERS, ppr: "notPpr" })).toHaveLength(6);
    expect(filterInsurance({ ...DEFAULT_INSURANCE_FILTERS, topUps: true }).every((product) => product.topUps)).toBe(true);
    const noFee = filterInsurance({ ...DEFAULT_INSURANCE_FILTERS, noSubscriptionFee: true });
    expect(noFee.map((product) => product.id)).not.toContain("prevoir-capital");
    expect(noFee).toHaveLength(7);
  });
});

describe("firstYear", () => {
  it("earns the first-year rate on the whole premium when there is no subscription fee", () => {
    expect(firstYear(byId("generali-tranquilidade-poupanca-garantida-4"), 10_000)).toEqual({
      invested: 10_000,
      subscriptionFee: 0,
      interest: 300,
    });
  });

  it("takes the maximum subscription fee off the premium first", () => {
    // 10 000 € − 0,60% = 9 940 €, at 2,60% = 258,44 €.
    expect(firstYear(byId("prevoir-capital"), 10_000)).toEqual({ invested: 9_940, subscriptionFee: 60, interest: 258.44 });
  });

  it("returns null below the minimum or without a valid amount", () => {
    expect(firstYear(byId("generali-tranquilidade-poupanca-garantida-4"), 999)).toBeNull();
    expect(firstYear(byId("fidelidade-savings-seguro"), 0)).toBeNull();
    expect(firstYear(byId("fidelidade-savings-seguro"), Number.NaN)).toBeNull();
  });
});
