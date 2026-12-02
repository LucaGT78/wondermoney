import { describe, expect, it } from "vitest";
import { COMPARISON_LIMITS, ELECTRIC_VS_FUEL_EXAMPLE as example, computeElectricVsFuel } from "./electricVsFuel";

function resultFor(input = example) {
  const calculation = computeElectricVsFuel(input);
  if (!calculation.ok) throw new Error(JSON.stringify(calculation.errors));
  return calculation.result;
}

describe("electric versus fuel costs", () => {
  it("compares the same distance and duration with charging losses and a weighted rate", () => {
    const result = resultFor();
    expect(result.totalDistance).toBe(75_000);
    expect(result.weightedRate).toBeCloseTo(0.26, 10);
    expect(result.purchasedKwhPer100).toBeCloseTo(16 / 0.9, 10);
    expect(result.electric.energyPer100).toBeCloseTo(16 / 0.9 * 0.26, 10);
    expect(result.fuel.energyPer100).toBeCloseTo(10.80, 10);
    expect(result.electric).toMatchObject({ totalEnergy: 3_466.8, totalRunning: 7_966.8, totalOwnership: 23_966.8 });
    expect(result.fuel).toMatchObject({ totalEnergy: 8_100, totalRunning: 14_350, totalOwnership: 26_850 });
    expect(result.electricSaving).toBeCloseTo(2_883.2, 8);
    expect(result.electric.monthlyOwnership * 60).toBeCloseTo(result.electric.totalOwnership, 8);
    expect(result.fuel.costPerKm).toBeCloseTo(26_850 / 75_000, 10);
  });

  it("handles all-home, all-public, mixed and free charging without double counting losses", () => {
    const electric = { ...example.electric, consumption: 20, chargingEfficiency: 80, homeRate: 0.20, publicRate: 0.60 };
    for (const [homeShare, expected] of [[100, 5], [0, 15], [25, 12.5]]) {
      expect(resultFor({ ...example, electric: { ...electric, homeShare } }).electric.energyPer100).toBeCloseTo(expected, 8);
    }
    expect(resultFor({ ...example, electric: { ...electric, chargingEfficiency: 100, homeShare: 100 } }).electric.energyPer100).toBe(4);
    expect(resultFor({ ...example, electric: { ...electric, homeRate: 0, publicRate: 0 } }).electric.totalEnergy).toBe(0);
  });

  it("keeps fixed costs at zero distance and leaves cost per km unavailable", () => {
    const result = resultFor({ ...example, annualDistance: 0, ownershipMonths: 6 });
    expect(result.totalDistance).toBe(0);
    expect(result.electric).toMatchObject({ totalEnergy: 0, totalRunning: 450, totalOwnership: 16_450, costPerKm: null });
    expect(result.fuel).toMatchObject({ totalEnergy: 0, totalRunning: 625, totalOwnership: 13_125, costPerKm: null });
    expect(result.electricSaving).toBeLessThan(0);
  });

  it("applies parking and tolls to the correct vehicle and can give an exact tie", () => {
    const result = resultFor({ ...example, electric: { ...example.electric, monthlyParking: 20, monthlyTolls: 30 } });
    expect(result.electric.totalRunning - resultFor().electric.totalRunning).toBeCloseTo(3_000, 8);
    expect(result.fuel).toEqual(resultFor().fuel);
    expect(resultFor({ ...example, electric: {
      ...example.fuel, chargingEfficiency: 100, homeShare: 100, homeRate: example.fuel.fuelRate, publicRate: 0,
    } }).electricSaving).toBe(0);
  });

  it("rejects blanks, nonfinite values, invalid percentages and fractional or zero months", () => {
    expect(computeElectricVsFuel({
      ...example, ownershipMonths: 1.5, annualDistance: NaN,
      electric: { ...example.electric, homeShare: 101, chargingEfficiency: 0, homeRate: -1 },
      fuel: { ...example.fuel, consumption: Infinity, price: NaN },
    })).toEqual({ ok: false, errors: {
      annualDistance: "required", ownershipMonths: "term", "electric.homeShare": "tooLarge",
      "electric.chargingEfficiency": "efficiency", "electric.homeRate": "negative",
      "fuel.consumption": "tooLarge", "fuel.price": "required",
    } });
    expect(computeElectricVsFuel({ ...example, ownershipMonths: 0 }).ok).toBe(false);
    expect(computeElectricVsFuel({ ...example, ownershipMonths: 361 }).ok).toBe(false);
  });

  it("rejects combinations exceeding the shared monthly energy limit instead of showing invalid totals", () => {
    expect(computeElectricVsFuel({
      ...example, annualDistance: COMPARISON_LIMITS.annualDistance,
      electric: { ...example.electric, consumption: 200, chargingEfficiency: 1, homeRate: 10, publicRate: 10 },
    })).toEqual({ ok: false, errors: { annualDistance: "energyLimit" } });
  });
});
