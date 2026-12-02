import { CAR_LOAN_LIMITS, computeCarLoan, type CarLoanInput } from "./carLoan";

export const COMPARISON_LIMITS = {
  annualDistance: 1_000_000,
  ownershipYears: CAR_LOAN_LIMITS.ownershipYears,
  consumption: 200,
  chargingEfficiency: 100,
  homeShare: 100,
  homeRate: 10,
  publicRate: 10,
  fuelRate: 10,
  price: CAR_LOAN_LIMITS.price,
  resaleValue: CAR_LOAN_LIMITS.resaleValue,
  annualInsurance: CAR_LOAN_LIMITS.annualInsurance,
  annualTax: CAR_LOAN_LIMITS.annualTax,
  annualMaintenance: CAR_LOAN_LIMITS.annualMaintenance,
  monthlyParking: CAR_LOAN_LIMITS.monthlyParking,
  monthlyTolls: CAR_LOAN_LIMITS.monthlyTolls,
} as const;

type VehicleCosts = Pick<CarLoanInput,
  "price" | "resaleValue" | "annualInsurance" | "annualTax" | "annualMaintenance"
  | "monthlyParking" | "monthlyTolls"
> & { consumption: number };
export type ElectricVsFuelInput = {
  annualDistance: number;
  ownershipYears: number;
  electric: VehicleCosts & Record<"chargingEfficiency" | "homeShare" | "homeRate" | "publicRate", number>;
  fuel: VehicleCosts & { fuelRate: number };
};
export type ComparisonField = keyof typeof COMPARISON_LIMITS;
export type ComparisonError = "required" | "negative" | "tooLarge" | "term" | "efficiency" | "resale" | "energyLimit";
export type ComparisonErrors = Record<string, ComparisonError>;

export const ELECTRIC_VS_FUEL_EXAMPLE: ElectricVsFuelInput = {
  annualDistance: 15_000,
  ownershipYears: 5,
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
    else if (field === "ownershipYears" && (value < 1 || !Number.isInteger(value))) errors[path] = "term";
    else if (field === "chargingEfficiency" && value < 1) errors[path] = "efficiency";
  };
  check("annualDistance", input.annualDistance);
  check("ownershipYears", input.ownershipYears);
  for (const vehicle of ["electric", "fuel"] as const) {
    for (const [field, value] of Object.entries(input[vehicle])) {
      check(field as ComparisonField, value, `${vehicle}.${field}`);
    }
    if (!errors[`${vehicle}.price`] && !errors[`${vehicle}.resaleValue`]
      && Math.round(input[vehicle].resaleValue * 100) > Math.round(input[vehicle].price * 100)) {
      errors[`${vehicle}.resaleValue`] = "resale";
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false as const, errors };

  const weightedRate = input.electric.homeRate * input.electric.homeShare / 100
    + input.electric.publicRate * (1 - input.electric.homeShare / 100);
  const purchasedKwhPer100 = input.electric.consumption / (input.electric.chargingEfficiency / 100);
  const electricPer100 = purchasedKwhPer100 * weightedRate;
  const fuelPer100 = input.fuel.consumption * input.fuel.fuelRate;
  const totalDistance = input.annualDistance * input.ownershipYears;
  const ownership = (vehicle: VehicleCosts, per100: number) => {
    // Both tools use the same car cost calculation, cent rounding and resale validation.
    const calculation = computeCarLoan({
      ...vehicle, ownershipYears: input.ownershipYears,
      deposit: vehicle.price, termMonths: 1, annualRate: 0, upfrontFees: 0, monthlyFees: 0,
      monthlyFuel: input.annualDistance / 12 / 100 * per100,
    });
    // The comparison's limits ensure the shared helper's preconditions, including energy bills.
    if (!calculation.ok) return calculation;
    return { ok: true as const, result: {
      totalEnergy: Math.round(calculation.result.monthlyFuel * 100) * calculation.result.horizonMonths / 100,
      totalRunning: calculation.result.runningOverHorizon,
      monthlyRunning: calculation.result.monthlyRunning,
      depreciation: calculation.result.depreciation,
      totalOwnership: calculation.result.totalOwnershipCost,
      monthlyOwnership: calculation.result.monthlyOwnershipCost,
      energyPer100: per100,
      costPerKm: totalDistance > 0 ? calculation.result.totalOwnershipCost / totalDistance : null,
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
