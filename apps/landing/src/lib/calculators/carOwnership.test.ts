import { describe, expect, it } from "vitest";
import { CAR_LOAN_EXAMPLE, computeCarLoan } from "./carLoan";
import { computeCarOwnershipCost, type CarOwnershipInput } from "./carOwnership";

const example: CarOwnershipInput = {
  ...CAR_LOAN_EXAMPLE, ownershipMonths: 60, resaleValue: 8_000, monthlyParking: 20, monthlyTolls: 30,
};
const resultFor = (overrides: Partial<CarOwnershipInput> = {}) => {
  const calculation = computeCarOwnershipCost({ ...example, ...overrides });
  if (!calculation.ok) throw new Error(JSON.stringify(calculation.errors));
  return calculation.result;
};

describe("shared car ownership costs", () => {
  it("includes depreciation and running costs once for a cash purchase", () => {
    expect(resultFor({ deposit: example.price, termMonths: NaN, annualRate: NaN })).toMatchObject({
      totalEnergy: 6_000, totalRunning: 15_000, monthlyRunning: 250,
      depreciation: 12_000, financingCost: 0, remainingPrincipal: 0,
      totalOwnership: 27_000, monthlyOwnership: 450,
    });
  });

  it("settles outstanding principal at sale without charging future interest or fees", () => {
    // €2,000 deposit + €120 fee + 6 × €505 + €9,000 balance − €10,000 resale.
    expect(resultFor({
      price: 14_000, deposit: 2_000, termMonths: 24, annualRate: 0,
      upfrontFees: 120, monthlyFees: 5, ownershipMonths: 6, resaleValue: 10_000,
      monthlyFuel: 0, annualInsurance: 0, annualTax: 0, annualMaintenance: 0,
      monthlyParking: 0, monthlyTolls: 0,
    })).toMatchObject({ totalOwnership: 4_150, financingCost: 150, remainingPrincipal: 9_000 });
    const loan = computeCarLoan(example);
    if (!loan.ok) throw new Error("Invalid example");
    expect(resultFor({ ownershipMonths: 120 }).financingCost).toBe(loan.result.financingCost);
  });

  it("accrues annual bills over partial years without compounding monthly rounding", () => {
    const result = resultFor({
      deposit: example.price, ownershipMonths: 13, monthlyFuel: 0,
      annualInsurance: 100.01, annualTax: 20.02, annualMaintenance: 300.03,
      monthlyParking: 0, monthlyTolls: 0,
    });
    expect(result.totalRunning).toBe(455.07);
    expect(result.monthlyRunning * 13).toBeCloseTo(result.totalRunning, 8);
    expect(result.monthlyOwnership * 13).toBeCloseTo(result.totalOwnership, 8);
  });

  it("includes only the interest incurred by an early sale", () => {
    expect(resultFor({
      price: 12_000, deposit: 2_000, termMonths: 24, annualRate: 12,
      ownershipMonths: 1, upfrontFees: 100, monthlyFees: 5,
    }).financingCost).toBe(205); // €10,000 × 1% in month one, plus the two fees.
  });

  it("allows an already-owned car and resale above its original purchase price", () => {
    expect(resultFor({ price: 0, deposit: 0, resaleValue: 1_000 }).depreciation).toBe(-1_000);
  });

  it("validates horizon, costs and the existing loan fields before calculating", () => {
    expect(computeCarOwnershipCost({
      ...example, ownershipMonths: 0, resaleValue: NaN, monthlyParking: -1,
      monthlyTolls: Infinity, deposit: 30_000,
    })).toEqual({ ok: false, errors: {
      deposit: "deposit", ownershipMonths: "term", resaleValue: "required",
      monthlyParking: "negative", monthlyTolls: "tooLarge",
    } });
    for (const ownershipMonths of [0.5, 361, Infinity, NaN]) {
      expect(computeCarOwnershipCost({ ...example, ownershipMonths }).ok).toBe(false);
    }
  });
});
