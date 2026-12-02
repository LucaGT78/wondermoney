export type DividendIncomeInput = {
  netIncome: number;
  period: "monthly" | "annual";
  annualYield: number;
  taxRate: number;
  annualAllowance: number;
  lowerYield: number;
};

export const DIVIDEND_INCOME_EXAMPLE: DividendIncomeInput = {
  netIncome: 1000,
  period: "monthly",
  annualYield: 4,
  taxRate: 28,
  annualAllowance: 0,
  lowerYield: 3,
};

export const DIVIDEND_INCOME_MAX_AMOUNT = 1_000_000_000;
export type DividendIncomeField = Exclude<keyof DividendIncomeInput, "period">;

export type DividendIncomeResult = {
  requiredCapital: number;
  annualGross: number;
  annualTax: number;
  annualNet: number;
  lowerRequiredCapital: number | null;
  lowerAnnualNet: number;
  annualShortfall: number;
};

type Calculation =
  | { ok: true; result: DividendIncomeResult }
  | { ok: false; errors: Partial<Record<DividendIncomeField, true>> };

/** A flat effective tax rate above an annual allowance, with no reinvestment or capital sales. */
export function computeDividendIncome(input: DividendIncomeInput): Calculation {
  const errors: Partial<Record<DividendIncomeField, true>> = {};
  for (const field of ["netIncome", "annualAllowance"] as const) {
    if (!Number.isFinite(input[field]) || input[field] < 0 || input[field] > DIVIDEND_INCOME_MAX_AMOUNT) {
      errors[field] = true;
    }
  }
  if (!Number.isFinite(input.annualYield) || input.annualYield <= 0 || input.annualYield > 100) {
    errors.annualYield = true;
  }
  if (!Number.isFinite(input.taxRate) || input.taxRate < 0 || input.taxRate >= 100) {
    errors.taxRate = true;
  }
  if (!Number.isFinite(input.lowerYield) || input.lowerYield < 0 || input.lowerYield >= input.annualYield) {
    errors.lowerYield = true;
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const annualNet = input.netIncome * (input.period === "monthly" ? 12 : 1);
  const taxRate = input.taxRate / 100;
  // Only income above the allowance needs grossing up.
  const annualGross = annualNet <= input.annualAllowance
    ? annualNet
    : input.annualAllowance + (annualNet - input.annualAllowance) / (1 - taxRate);
  const requiredCapital = annualGross / (input.annualYield / 100);
  const lowerGross = requiredCapital * (input.lowerYield / 100);
  const lowerAnnualNet = lowerGross - Math.max(0, lowerGross - input.annualAllowance) * taxRate;
  // At zero yield, no finite capital can supply positive dividend income.
  const lowerRequiredCapital = annualGross === 0 ? 0
    : input.lowerYield === 0 ? null : annualGross / (input.lowerYield / 100);

  // Reject extreme finite inputs whose products overflow instead of displaying Infinity/NaN.
  if (![annualGross, requiredCapital, lowerAnnualNet, lowerRequiredCapital ?? 0].every(Number.isFinite)) {
    return { ok: false, errors: { annualYield: true, lowerYield: true } };
  }
  return {
    ok: true,
    result: {
      requiredCapital,
      annualGross,
      annualTax: annualGross - annualNet,
      annualNet,
      lowerRequiredCapital,
      lowerAnnualNet,
      annualShortfall: Math.max(0, annualNet - lowerAnnualNet),
    },
  };
}
