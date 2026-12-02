import { computeCarOwnershipCost } from "./carOwnership";

export const COMPARISON_LIMITS = {
  annualDistance: 1_000_000,
  ownershipMonths: 360,
  consumption: 200,
  chargingEfficiency: 100,
  homeShare: 100,
  homeRate: 10,
  publicRate: 10,
  fuelRate: 10,
  price: 1_000_000,
  resaleValue: 1_000_000,
  annualInsurance: 100_000,
  annualTax: 100_000,
  annualMaintenance: 100_000,
  monthlyParking: 10_000,
  monthlyTolls: 10_000,
} as const;

type VehicleCosts = Record<
  "price" | "resaleValue" | "annualInsurance" | "annualTax" | "annualMaintenance"
  | "monthlyParking" | "monthlyTolls" | "consumption", number
>;
export type ElectricVsFuelInput = {
  annualDistance: number;
  ownershipMonths: number;
  electric: VehicleCosts & Record<"chargingEfficiency" | "homeShare" | "homeRate" | "publicRate", number>;
  fuel: VehicleCosts & { fuelRate: number };
};
export type ComparisonField = keyof typeof COMPARISON_LIMITS;
export type ComparisonError = "required" | "negative" | "tooLarge" | "term" | "efficiency" | "energyLimit";
export type ComparisonErrors = Record<string, ComparisonError>;

export const ELECTRIC_VS_FUEL_EXAMPLE: ElectricVsFuelInput = {
  annualDistance: 15_000,
  ownershipMonths: 60,
  electric: {
    price: 32_000, resaleValue: 16_000, annualInsurance: 600, annualTax: 0,
    annualMaintenance: 300, monthlyParking: 0, monthlyTolls: 0,
    consumption: 16, chargingEfficiency: 90, homeShare: 80, homeRate: 0.20, publicRate: 0.50,
  },
  fuel: {
    price: 25_000, resaleValue: 12_500, annualInsurance: 600, annualTax: 150,
    annualMaintenance: 500, monthlyParking: 0, monthlyTolls: 0, consumption: 6, fuelRate: 1.80,
  },
};

/** Same driving distance and horizon, user-supplied constant all-in prices, cash purchases. */
export function computeElectricVsFuel(input: ElectricVsFuelInput) {
  const errors: ComparisonErrors = {};
  const check = (field: ComparisonField, value: number, path = field as string) => {
    if (Number.isNaN(value)) errors[path] = "required";
    else if (value < 0) errors[path] = "negative";
    else if (!Number.isFinite(value) || value > COMPARISON_LIMITS[field]) errors[path] = "tooLarge";
    else if (field === "ownershipMonths" && (value < 1 || !Number.isInteger(value))) errors[path] = "term";
    else if (field === "chargingEfficiency" && value < 1) errors[path] = "efficiency";
  };
  check("annualDistance", input.annualDistance);
  check("ownershipMonths", input.ownershipMonths);
  for (const vehicle of ["electric", "fuel"] as const) {
    for (const [field, value] of Object.entries(input[vehicle])) {
      check(field as ComparisonField, value, `${vehicle}.${field}`);
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false as const, errors };

  const weightedRate = input.electric.homeRate * input.electric.homeShare / 100
    + input.electric.publicRate * (1 - input.electric.homeShare / 100);
  const purchasedKwhPer100 = input.electric.consumption / (input.electric.chargingEfficiency / 100);
  const electricPer100 = purchasedKwhPer100 * weightedRate;
  const fuelPer100 = input.fuel.consumption * input.fuel.fuelRate;
  const totalDistance = input.annualDistance * input.ownershipMonths / 12;
  const ownership = (vehicle: VehicleCosts, per100: number) => {
    const calculation = computeCarOwnershipCost({
      ...vehicle, ownershipMonths: input.ownershipMonths,
      deposit: vehicle.price, termMonths: 1, annualRate: 0, upfrontFees: 0, monthlyFees: 0,
      monthlyFuel: input.annualDistance / 12 / 100 * per100,
    });
    // The comparison's limits ensure the shared helper's preconditions, including energy bills.
    if (!calculation.ok) return calculation;
    return { ok: true as const, result: {
      ...calculation.result,
      energyPer100: per100,
      costPerKm: totalDistance > 0 ? calculation.result.totalOwnership / totalDistance : null,
    } };
  };
  const electric = ownership(input.electric, electricPer100);
  const fuel = ownership(input.fuel, fuelPer100);
  // An extremely high consumption/distance/price combination may exceed the energy bill limit.
  if (!electric.ok || !fuel.ok) {
    errors.annualDistance = "energyLimit";
    return { ok: false as const, errors };
  }
  return { ok: true as const, result: {
    totalDistance, weightedRate, purchasedKwhPer100,
    electric: electric.result, fuel: fuel.result,
    // Positive means electric costs less; a negative figure means fuel costs less.
    electricSaving: Math.round((fuel.result.totalOwnership - electric.result.totalOwnership) * 100) / 100,
  } };
}
