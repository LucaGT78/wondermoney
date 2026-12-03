import { describe, expect, it } from "vitest";
import { ANNUAL_IRS_BRACKETS_2026, annualBracketTaxCents, specificDeductionCents } from "./payroll";
import { IAS_2026_CENTS } from "./unemploymentBenefit";
import {
  IRS_ANNUAL_COUPLE_EXAMPLE,
  IRS_ANNUAL_EXAMPLE,
  IRS_ANNUAL_HOUSEHOLD_STATUSES,
  IRS_ANNUAL_LIMITS,
  IRS_ANNUAL_TABLES_2026,
  computeIrsAnnual,
  computeIrsAnnualCouple,
  jointFilingAvailable,
  deductionLimitCents,
  dependantDeductionCents,
  generalExpensesBand,
  minimumExistenceAbatementCents,
  mortgageInterestLimitCents,
  rentLimitCents,
  solidaritySurchargeCents,
  validateIrsAnnual,
  validateIrsAnnualCouple,
  type IrsAnnualCoupleInput,
  type IrsAnnualHolderInput,
  type IrsAnnualInput,
  type IrsAnnualTables,
} from "./irsAnnual";

/** The example with nothing filled in: a year of salary and no other input. */
const base: IrsAnnualInput = {
  grossAnnual: 20_000,
  withholding: 0,
  socialSecurity: 0,
  dependantAges: [],
  singleParent: false,
  generalExpenses: 0,
  health: 0,
  education: 0,
  rent: 0,
  mortgageInterest: 0,
  careHomes: 0,
  alimony: 0,
  invoiceIva: 0,
};

function compute(input: Partial<IrsAnnualInput> = {}) {
  const result = computeIrsAnnual({ ...base, ...input });
  if (!result.ok) throw new Error(`invalid input: ${JSON.stringify(result.errors)}`);
  return result.result;
}

describe("the 2026 figures", () => {
  it("uses the 2026 IAS, its 8,54 multiple and the minimum-existence reference", () => {
    expect(IAS_2026_CENTS).toBe(53_713);
    // Art. 25.º, n.º 1 a): 8,54 × 537,13 €.
    expect(specificDeductionCents(IAS_2026_CENTS, 0)).toBe(458_709);
    // Art. 70.º, n.º 1: the larger of 12 880 € and 1,5 × 14 × IAS (11 279,73 €).
    expect(IRS_ANNUAL_TABLES_2026.minimumExistence.referenceCents).toBe(1_288_000);
    // Art. 70.º, n.º 4 a): 2,2 × 14 × IAS.
    expect(IRS_ANNUAL_TABLES_2026.minimumExistence.exclusionPerTaxpayerCents).toBe(1_654_360);
  });

  it("keeps the deduction caps of arts. 78.º-A to 78.º-F and 83.º-A", () => {
    const { generalExpenses, health, education, rent, mortgageInterest, invoiceIva, dependantCents } = IRS_ANNUAL_TABLES_2026;
    expect(generalExpenses).toEqual({ rateBp: 3500, limitCents: 25_000 });
    expect(health).toEqual({ rateBp: 1500, limitCents: 100_000 });
    expect(education).toEqual({ rateBp: 3000, limitCents: 80_000 });
    expect(rent).toEqual({ rateBp: 1500, limitCents: 75_000, lowIncomeLimitCents: 105_000, minimumLimitCents: 90_000 });
    expect(mortgageInterest).toEqual({ rateBp: 1500, limitCents: 29_600, lowIncomeLimitCents: 45_000 });
    expect(invoiceIva).toEqual({ rateBp: 1500, limitCents: 25_000 });
    expect(dependantCents).toBe(60_000);
  });

  it("applies the annual brackets of payroll.ts, unchanged", () => {
    // Rendimento coletável of 20 000 €: 8 342 × 12,2 % + 4 245 × 15,2 % + 5 251 × 20,7 %
    // + 2 162 × 23,6 %.
    expect(annualBracketTaxCents(2_000_000)).toBe(101_772 + 64_524 + 108_696 + 51_023);
    expect(ANNUAL_IRS_BRACKETS_2026).toHaveLength(9);
  });
});

describe("the specific deduction (art. 25.º)", () => {
  it("is 8,54 × IAS when the contributions are lower, and the contributions when they are higher", () => {
    expect(compute({ grossAnnual: 20_000, socialSecurity: 2_200 }).specificDeductionCents).toBe(458_709);
    // 11 % of 50 000 € is 5 500 €, above the 8,54 × IAS.
    expect(compute({ grossAnnual: 50_000, socialSecurity: 5_500 }).specificDeductionCents).toBe(550_000);
  });

  it("never exceeds the income itself", () => {
    expect(compute({ grossAnnual: 1_000, socialSecurity: 1_000 }).specificDeductionCents).toBe(100_000);
  });
});

describe("the minimum-existence abatement (art. 70.º)", () => {
  const specific = 458_709;
  /** 250 € of general expenses at the first bracket's 12,2 % rate. */
  const generalIncome = Math.round((25_000 * 10_000) / 1220);

  it("cancels the whole taxable income at or below the reference value", () => {
    expect(minimumExistenceAbatementCents(1_288_000, specific)).toBe(1_288_000 - specific - generalIncome);
    const atReference = compute({ grossAnnual: 12_880, socialSecurity: 1_416.8 });
    expect(atReference.taxableIncomeCents).toBe(generalIncome);
    expect(atReference.coletaCents).toBe(25_000);
    // The 250 € of general expenses cancel exactly that tax: no IRS at the reference value.
    expect(compute({ grossAnnual: 12_880, socialSecurity: 1_416.8, generalExpenses: 8_000 }).taxCents).toBe(0);
  });

  it("takes the abatement down by 2,60 per euro above the reference value", () => {
    const gross = 1_400_000;
    const expected = 1_288_000 - Math.round(2.6 * (gross - 1_288_000)) - specific - generalIncome;
    expect(minimumExistenceAbatementCents(gross, specific)).toBe(expected);
  });

  it("switches to the 1,35 slope past the band's ceiling, where the two lines meet", () => {
    // L = 12 880 € − (250 € / 12,2 %) / 3,60 + 8 342 € / 3,60, art. 70.º, n.º 3.
    const bandCeiling = 1_288_000 - (25_000 * 10_000) / 1220 / 3.6 + 834_200 / 3.6;
    const atCeiling = minimumExistenceAbatementCents(Math.floor(bandCeiling), specific);
    const justPast = minimumExistenceAbatementCents(Math.ceil(bandCeiling) + 1, specific);
    // The 2,60 line and the 1,35 line meet at L: the two branches agree to within a cent.
    expect(Math.abs(atCeiling - justPast)).toBeLessThanOrEqual(4);
    expect(atCeiling).toBe(169_893);
    const past = 1_500_000;
    expect(minimumExistenceAbatementCents(past, specific)).toBe(
      Math.round(bandCeiling - 834_200 - 1.35 * (past - bandCeiling) - specific),
    );
  });

  it("disappears above 2,2 × 14 × IAS and never goes negative", () => {
    const exclusion = IRS_ANNUAL_TABLES_2026.minimumExistence.exclusionPerTaxpayerCents;
    // With no specific deduction the abatement is still positive at the exclusion threshold.
    expect(minimumExistenceAbatementCents(exclusion, 0)).toBeGreaterThan(0);
    expect(minimumExistenceAbatementCents(exclusion + 1, 0)).toBe(0);
    expect(minimumExistenceAbatementCents(1_300_000, 1_300_000)).toBe(0);
    expect(minimumExistenceAbatementCents(0, 0)).toBe(0);
  });
});

describe("the tax before deductions", () => {
  it("charges nothing on a taxable income the minimum existence has cancelled", () => {
    const result = compute({ grossAnnual: 8_000, socialSecurity: 880 });
    expect(result.taxableIncomeCents).toBe(0);
    expect(result.coletaCents).toBe(0);
  });

  it("adds the solidarity surcharge after the deductions, which do not reduce it (art. 68.º-A)", () => {
    const high = compute({ grossAnnual: 300_000, socialSecurity: 33_000, health: 7_000, rent: 12_000 });
    expect(high.taxAfterDeductionsCents).toBe(high.coletaCents - high.deductions.appliedCents);
    expect(high.taxCents).toBe(high.taxAfterDeductionsCents + high.solidarityCents);
    // Without any deduction from tax the sum is clean, which is what the panel shows row by row.
    const plain = compute({ grossAnnual: 300_000, socialSecurity: 33_000 });
    expect(plain.deductions.appliedCents).toBe(0);
    expect(plain.taxCents).toBe(plain.coletaCents + plain.solidarityCents);
    // 5 % above 250 000 € and 2,5 % between 80 000 € and 250 000 € of taxable income.
    expect(plain.taxableIncomeCents).toBeGreaterThan(25_000_000);
    expect(plain.solidarityCents).toBe(
      Math.round((25_000_000 - 8_000_000) * 0.025 + (plain.taxableIncomeCents - 25_000_000) * 0.05),
    );
  });

  it("adds the solidarity surcharge above 80 000 € (art. 68.º-A)", () => {
    expect(solidaritySurchargeCents(8_000_000)).toBe(0);
    expect(solidaritySurchargeCents(10_000_000)).toBe(50_000);
    expect(solidaritySurchargeCents(30_000_000)).toBe(425_000 + 250_000);
    const high = compute({ grossAnnual: 200_000, socialSecurity: 22_000 });
    expect(high.taxableIncomeCents).toBe(20_000_000 - 2_200_000);
    expect(high.solidarityCents).toBeGreaterThan(0);
  });

  it("taxes each bracket at its own rate, with no jump at the limits", () => {
    for (const [index, limit] of ANNUAL_IRS_BRACKETS_2026.slice(0, 8).entries()) {
      const atLimit = annualBracketTaxCents(limit.upToCents!);
      // The euro just past a limit is taxed at the next bracket's rate, and the table has no step.
      const nextRateBp = ANNUAL_IRS_BRACKETS_2026[index + 1].rateBp;
      expect(annualBracketTaxCents(limit.upToCents! + 100_000) - atLimit).toBe(10 * nextRateBp);
    }
    // The last bracket takes the rest, at 48 %.
    const top = ANNUAL_IRS_BRACKETS_2026[8];
    expect(top.upToCents).toBeNull();
    expect(annualBracketTaxCents(10_000_000) - annualBracketTaxCents(8_663_400)).toBe(
      Math.round(1_336_600 * 0.48),
    );
  });
});

describe("the deductions from tax", () => {
  it("caps each one at its legal limit", () => {
    const result = compute({
      grossAnnual: 60_000,
      socialSecurity: 6_600,
      dependantAges: [12, 14],
      generalExpenses: 100_000,
      health: 100_000,
      education: 100_000,
      rent: 100_000,
      mortgageInterest: 100_000,
      careHomes: 100_000,
      alimony: 100_000,
      invoiceIva: 100_000,
    });
    expect(result.deductions.dependantsCents).toBe(120_000);
    expect(result.deductions.generalExpensesCents).toBe(25_000);
    expect(result.deductions.healthCents).toBe(100_000);
    expect(result.deductions.educationCents).toBe(80_000);
    expect(result.deductions.rentCents).toBe(90_000);
    expect(result.deductions.mortgageInterestCents).toBe(29_600);
    expect(result.deductions.careHomesCents).toBe(40_375);
    expect(result.deductions.alimonyCents).toBe(2_000_000);
    expect(result.deductions.invoiceCents).toBe(25_000);
  });

  it("applies the rate, not the cap, on smaller expenses", () => {
    const result = compute({
      grossAnnual: 20_000,
      health: 1_000,
      education: 1_000,
      rent: 4_000,
      generalExpenses: 500,
      alimony: 1_000,
      invoiceIva: 100,
    });
    expect(result.deductions.healthCents).toBe(15_000);
    expect(result.deductions.educationCents).toBe(30_000);
    expect(result.deductions.rentCents).toBe(60_000);
    expect(result.deductions.generalExpensesCents).toBe(17_500);
    expect(result.deductions.alimonyCents).toBe(20_000);
    expect(result.deductions.invoiceCents).toBe(1_500);
  });

  it("gives each dependant 600 €, 126 € more under 3 and 300 € more for the second and later under 6", () => {
    // Art. 78.º-A, n.º 1 a), n.º 2 a) and n.º 3. The extras are not cumulative (n.º 4).
    expect(dependantDeductionCents([])).toBe(0);
    expect(dependantDeductionCents([9])).toBe(60_000);
    expect(dependantDeductionCents([2])).toBe(72_600);
    expect(dependantDeductionCents([2, 12])).toBe(60_000 + 90_000);
    expect(dependantDeductionCents([12, 4])).toBe(60_000 + 90_000);
    expect(dependantDeductionCents([12, 2])).toBe(60_000 + 90_000);
    // Children of 8, 5 and 1: the two under 6 take the 300 € each, whatever order they come in.
    expect(dependantDeductionCents([5, 8, 1])).toBe(60_000 + 90_000 + 90_000);
    // A missing age counts as over 6.
    expect(dependantDeductionCents([Number.NaN])).toBe(60_000);
    expect(compute({ grossAnnual: 30_000, dependantAges: [12, 3] }).deductions.dependantsCents).toBe(150_000);
    // The order the ages are typed in must not change the deduction: 1 500 € either way, the
    // higher of the two readings, because the article does not say which dependant is the second.
    expect(dependantDeductionCents([9, 2])).toBe(150_000);
    expect(dependantDeductionCents([2, 9])).toBe(150_000);
    expect(dependantDeductionCents([2, 9, 12])).toBe(150_000 + 60_000);
    expect(dependantDeductionCents([12, 9, 2])).toBe(150_000 + 60_000);
  });

  it("takes 45 % of the general expenses up to 335 € in a single-parent household (art. 78.º-B, n.º 9)", () => {
    expect(generalExpensesBand(false)).toEqual({ rateBp: 3500, limitCents: 25_000 });
    expect(generalExpensesBand(true)).toEqual({ rateBp: 4500, limitCents: 33_500 });
    expect(compute({ grossAnnual: 30_000, generalExpenses: 400 }).deductions.generalExpensesCents).toBe(14_000);
    expect(
      compute({ grossAnnual: 30_000, generalExpenses: 400, singleParent: true }).deductions.generalExpensesCents,
    ).toBe(18_000);
    expect(compute({ grossAnnual: 30_000, generalExpenses: 900 }).deductions.generalExpensesCents).toBe(25_000);
    expect(
      compute({ grossAnnual: 30_000, generalExpenses: 900, singleParent: true }).deductions.generalExpensesCents,
    ).toBe(33_500);
  });

  it("deducts 25 % of care homes up to 403,75 € (art. 84.º)", () => {
    expect(compute({ grossAnnual: 30_000, careHomes: 1_000 }).deductions.careHomesCents).toBe(25_000);
    expect(compute({ grossAnnual: 30_000, careHomes: 5_000 }).deductions.careHomesCents).toBe(40_375);
  });

  it("uses the rent cap of 2026, not the one the law reaches in 2027", () => {
    // Lei n.º 36/2024 raises art. 78.º-E, n.º 1 a) from 600 € to 800 € and n.º 4 a) from 900 € to
    // 1 100 €, at 50 % in 2025, 75 % in 2026 and 100 % in 2027 (its art. 3): 750 and 1 050 for 2026.
    expect(rentLimitCents(0)).toBe(105_000);
    expect(rentLimitCents(834_200)).toBe(105_000);
    // Decreto-Lei n.º 97/2026, art. 15, n.º 1 gives n.º 10's 1 000 € only from 2027 and sets 900 €
    // for 2026, so the taper (750 at 30 000 €) never falls below 900 €.
    expect(rentLimitCents(3_000_000)).toBe(90_000);
    expect(rentLimitCents(9_000_000)).toBe(90_000);
    // Halfway along the taper: halfway between 1 050 € and 750 € is 900 €, the floor exactly.
    const halfway = Math.round(834_200 + (3_000_000 - 834_200) / 2);
    expect(rentLimitCents(halfway)).toBe(90_000);
    // A quarter of the way in, the taper is still above the floor: 975 €.
    const quarter = Math.round(834_200 + (3_000_000 - 834_200) / 4);
    expect(rentLimitCents(quarter)).toBe(97_500);
    // The same income on the 2027 tables (800/1 100 with 1 000 floor) is a different figure, so a
    // stale year cannot pass: this is what the page would show if the phase-in were ignored.
    const tables2027: IrsAnnualTables = {
      ...IRS_ANNUAL_TABLES_2026,
      rent: { rateBp: 1500, limitCents: 80_000, lowIncomeLimitCents: 110_000, minimumLimitCents: 100_000 },
    };
    expect(rentLimitCents(3_000_000, tables2027)).toBe(100_000);
    expect(compute({ grossAnnual: 21_000, socialSecurity: 2_310, rent: 9_600 }).deductions.rentCents).toBe(93_820);
    expect(computeIrsAnnual({ ...base, grossAnnual: 21_000, socialSecurity: 2_310, rent: 9_600 }, tables2027))
      .toMatchObject({ ok: true, result: { deductions: { rentCents: 100_000 } } });
  });

  it("raises the mortgage-interest limit for lower incomes, with no floor (art. 78.º-E, n.º 5)", () => {
    expect(mortgageInterestLimitCents(0)).toBe(45_000);
    expect(mortgageInterestLimitCents(834_200)).toBe(45_000);
    expect(mortgageInterestLimitCents(3_000_000)).toBe(29_600);
    expect(mortgageInterestLimitCents(4_000_000)).toBe(29_600);
  });

  it("caps the whole group at art. 78.º, n.º 7, with 5 % more per dependant from the third", () => {
    expect(deductionLimitCents(834_200, 0)).toBeNull();
    expect(deductionLimitCents(8_342, 0)).toBeNull();
    expect(deductionLimitCents(8_000_000, 0)).toBe(100_000);
    expect(deductionLimitCents(20_000_000, 0)).toBe(100_000);
    // At the first bracket the taper starts from 2 500 €.
    expect(deductionLimitCents(834_201, 0)).toBe(250_000);
    expect(deductionLimitCents(4_417_100, 0)).toBe(175_000);
    // Three dependants: 15 % more; four: 20 % more.
    expect(deductionLimitCents(8_000_000, 2)).toBe(100_000);
    expect(deductionLimitCents(8_000_000, 3)).toBe(115_000);
    expect(deductionLimitCents(8_000_000, 4)).toBe(120_000);
  });

  it("cuts the group to the cap on a middle income", () => {
    const result = compute({
      grossAnnual: 40_000,
      health: 7_000,
      education: 3_000,
      rent: 8_000,
    });
    const limit = deductionLimitCents(result.taxableIncomeCents, 0)!;
    expect(result.deductions.cappedSumCents).toBeGreaterThan(limit);
    expect(result.deductions.appliedCents).toBe(limit);
  });

  it("never exceeds the tax itself, which only the withholding can refund (art. 78.º, n.º 3)", () => {
    const result = compute({ grossAnnual: 12_000, socialSecurity: 1_320, health: 10_000, withholding: 0 });
    expect(result.coletaCents).toBeGreaterThanOrEqual(0);
    expect(result.deductions.appliedCents).toBeLessThanOrEqual(result.coletaCents);
    expect(result.taxCents).toBe(0);
    expect(result.balanceCents).toBe(0);
  });
});

describe("the settlement", () => {
  it("signs the balance: negative is a refund, positive is still to pay", () => {
    const refund = compute({ grossAnnual: 20_000, socialSecurity: 2_200, withholding: 3_000, health: 5_000 });
    expect(refund.balanceCents).toBe(refund.taxCents - 300_000);
    expect(refund.balanceCents).toBeLessThan(0);
    expect(refund.monthlyBalanceCents).toBe(Math.round(refund.balanceCents / 12));

    const payable = compute({ grossAnnual: 20_000, socialSecurity: 2_200, withholding: 500 });
    expect(payable.balanceCents).toBeGreaterThan(0);
  });

  it("matches a hand-worked example", () => {
    const result = compute({
      grossAnnual: 21_000,
      socialSecurity: 2_310,
      withholding: 2_354.38,
      dependantAges: [9],
      generalExpenses: 8_000,
      health: 800,
      education: 600,
      rent: 9_600,
    });
    // Rendimento coletável: 21 000 − 4 587,09, with no minimum-existence abatement above 16 543,60 €.
    expect(result.specificDeductionCents).toBe(458_709);
    expect(result.minimumExistenceAbatementCents).toBe(0);
    expect(result.taxableIncomeCents).toBe(1_641_291);
    // 8 342 × 12,2 % + 4 245 × 15,2 % + 3 825,91 × 20,7 %, rounded once at the end.
    expect(result.coletaCents).toBe(Math.round(101_772.4 + 64_524 + 79_196.337));
    expect(result.coletaCents).toBe(245_493);
    // 600 € per dependant, 250 € of general expenses, 120 € of health, 180 € of education and
    // the rent: 15 % of 9 600 € cut to that income's own limit of 988,20 €.
    expect(result.deductions.dependantsCents).toBe(60_000);
    expect(result.deductions.generalExpensesCents).toBe(25_000);
    expect(result.deductions.healthCents).toBe(12_000);
    expect(result.deductions.educationCents).toBe(18_000);
    // The rent: 15 % of 9 600 € cut to that income's own cap, 938,20 € (art. 78.º-E, n.º 4 in 2026).
    expect(result.deductions.rentCents).toBe(93_820);
    expect(result.deductions.cuts).toEqual([
      // 35 % of 8 000 € cut to 250 €, and 15 % of 9 600 € cut to this income's 938,20 €.
      { field: "generalExpenses", requestedCents: 280_000, appliedCents: 25_000 },
      { field: "rent", requestedCents: 144_000, appliedCents: 93_820 },
    ]);
    expect(result.deductions.appliedCents).toBe(60_000 + 25_000 + 12_000 + 18_000 + 93_820);
    expect(result.taxCents).toBe(245_493 - 208_820);
    expect(result.balanceCents).toBe(36_673 - 235_438);
    expect(result.monthlyBalanceCents).toBe(-16_564);
    expect(result.effectiveRateBp).toBe(175);
  });

  it("keeps the page's own example valid", () => {
    expect(validateIrsAnnual(IRS_ANNUAL_EXAMPLE)).toEqual({});
  });
});

describe("invalid input", () => {
  it("rejects negative amounts, a missing income and a fractional or excessive number of dependants", () => {
    const errors = validateIrsAnnual({
      ...base, grossAnnual: -1, withholding: -1, socialSecurity: -1, health: -1, dependantAges: [2.5],
    });
    expect(errors.grossAnnual).toBe("negative");
    expect(errors.withholding).toBe("negative");
    expect(errors.socialSecurity).toBe("negative");
    expect(errors.health).toBe("negative");
    expect(errors.dependants).toBe("whole");
    expect(validateIrsAnnual({ ...base, grossAnnual: Number.NaN }).grossAnnual).toBe("required");
    expect(validateIrsAnnual({ ...base, grossAnnual: 0 }).grossAnnual).toBe("required");
    expect(
      validateIrsAnnual({ ...base, dependantAges: Array.from({ length: IRS_ANNUAL_LIMITS.dependants + 1 }, () => 8) })
        .dependants,
    ).toBe("tooLarge");
    expect(validateIrsAnnual({ ...base, dependantAges: [Number.NaN] }).dependants).toBeUndefined();
    expect(validateIrsAnnual({ ...base, rent: IRS_ANNUAL_LIMITS.amount + 1 }).rent).toBe("tooLarge");
  });

  it("reads a blank amount as zero and keeps the estimate alive", () => {
    const blank = { ...base, generalExpenses: Number.NaN, health: Number.NaN, rent: Number.NaN };
    expect(validateIrsAnnual(blank)).toEqual({});
    const result = computeIrsAnnual(blank);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.deductions.rentCents).toBe(0);
      expect(result.result.deductions.healthCents).toBe(0);
    }
    // The income itself is still the one number the page needs.
    expect(validateIrsAnnual({ ...base, grossAnnual: Number.NaN }).grossAnnual).toBe("required");
  });

  it("returns the errors instead of a result", () => {
    const result = computeIrsAnnual({ ...base, grossAnnual: -1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.grossAnnual).toBe("negative");
  });

  it("reports no tax and no balance on an income of zero, which it does not accept", () => {
    const zero = computeIrsAnnual({ ...base, grossAnnual: 0 });
    expect(zero.ok).toBe(false);
  });
});

/** One holder of a couple with nothing filled in but the income, so each test adds what it reads. */
function holder(grossAnnual: number, extra: Partial<IrsAnnualHolderInput> = {}): IrsAnnualHolderInput {
  return {
    grossAnnual,
    socialSecurity: 0,
    withholding: 0,
    generalExpenses: 0,
    health: 0,
    education: 0,
    rent: 0,
    mortgageInterest: 0,
    careHomes: 0,
    alimony: 0,
    invoiceIva: 0,
    ...extra,
  };
}

function couple(
  input: Partial<IrsAnnualCoupleInput> & Pick<IrsAnnualCoupleInput, "holders">,
): ReturnType<typeof compareCouple> {
  return compareCouple({ status: "married", dependantAges: [], ...input });
}

function compareCouple(input: IrsAnnualCoupleInput) {
  const computed = computeIrsAnnualCouple(input);
  if (!computed.ok) throw new Error(`invalid couple: ${JSON.stringify(computed.errors)}`);
  return computed.comparison;
}

describe("the couple's two regimes (arts. 13.º, 59.º, 69.º and 78.º)", () => {
  it("applies the brackets to half the couple's income and doubles the tax (art. 69.º)", () => {
    // 30 000 € each: 3 000 000 − 458 709 of specific deduction, and no abatement at this income.
    const taxOnHalf = Math.round(
      834_200 * 0.122 + 424_500 * 0.152 + 525_100 * 0.207 + 525_100 * 0.236 + 232_391 * 0.306,
    );
    expect(taxOnHalf).toBe(470_027);
    expect(annualBracketTaxCents(2_541_291)).toBe(taxOnHalf);

    const comparison = couple({ holders: [holder(30_000), holder(30_000)] });
    expect(comparison.separate.map((filing) => filing.taxableIncomeCents)).toEqual([2_541_291, 2_541_291]);
    // Two returns of their own: each pays the tax on its own income.
    expect(comparison.separate.map((filing) => filing.coletaCents)).toEqual([taxOnHalf, taxOnHalf]);
    expect(comparison.separate.map((filing) => filing.mode)).toEqual(["separate", "separate"]);
    // One return together: the same income halved, and what the brackets give doubled.
    expect(comparison.joint?.bracketIncomeCents).toBe(2_541_291);
    expect(comparison.joint?.taxableIncomeCents).toBe(5_082_582);
    expect(comparison.joint?.coletaCents).toBe(940_054);
    expect(comparison.joint?.mode).toBe("joint");
    // Two equal incomes are the case the quotient was built not to change.
    expect(comparison.differenceCents).toBe(0);
    expect(comparison.cheapest).toBe("tie");
  });

  it("saves the most where one holder earns and the other does not", () => {
    // 40 000 € alone: 4 000 000 − 458 709 = 3 541 291 of coletável, taking the first six brackets.
    const alone = Math.round(
      834_200 * 0.122 + 424_500 * 0.152 + 525_100 * 0.207 + 525_100 * 0.236 + 630_800 * 0.306 + 601_591 * 0.346,
    );
    expect(alone).toBe(800_091);
    // Together: half of it, through the same brackets, doubled.
    const half = Math.round(834_200 * 0.122 + 424_500 * 0.152 + 511_946 * 0.207);
    expect(annualBracketTaxCents(1_770_646)).toBe(half);

    const comparison = couple({ holders: [holder(40_000), holder(0)] });
    expect(comparison.separate.map((filing) => filing.taxCents)).toEqual([alone, 0]);
    expect(comparison.joint?.taxCents).toBe(half * 2);
    expect(comparison.joint?.taxCents).toBe(544_538);
    expect(comparison.differenceCents).toBe(544_538 - 800_091);
    expect(comparison.cheapest).toBe("joint");
  });

  it("halves every limit the Code refers to the household in a separate return (art. 78.º, n.º 14)", () => {
    const expenses: Partial<IrsAnnualHolderInput> = {
      generalExpenses: 2_000,
      health: 5_000,
      education: 5_000,
      rent: 20_000,
      mortgageInterest: 5_000,
      careHomes: 5_000,
      invoiceIva: 5_000,
    };
    const comparison = couple({ holders: [holder(20_000, expenses), holder(20_000, expenses)] });
    const [first, second] = comparison.separate;
    const joint = comparison.joint;
    if (!joint) throw new Error("joint");

    // 35 % of 250 € and 15 % of 1 000 € and so on: each holder's own caps are the household's halved.
    expect(first.deductions.generalExpensesCents).toBe(12_500);
    expect(first.deductions.healthCents).toBe(50_000);
    expect(first.deductions.educationCents).toBe(40_000);
    expect(first.deductions.invoiceCents).toBe(12_500);
    // 403,75 € halved is 201,875, kept to the cent.
    expect(first.deductions.careHomesCents).toBe(20_188);
    // The art. 78.º-E limits taper with the income and are halved after the taper: 952,06 € and
    // 399,72 € for a coletável of 15 412,91 €, halved.
    expect(first.deductions.rentCents).toBe(47_603);
    expect(first.deductions.mortgageInterestCents).toBe(19_986);
    expect(second.deductions).toEqual(first.deductions);

    // The joint return applies the household's limits whole, once, to the expense of the two.
    expect(joint.deductions.generalExpensesCents).toBe(25_000);
    expect(joint.deductions.healthCents).toBe(100_000);
    expect(joint.deductions.educationCents).toBe(80_000);
    expect(joint.deductions.invoiceCents).toBe(25_000);
    expect(joint.deductions.careHomesCents).toBe(40_375);
    expect(joint.deductions.rentCents).toBe(95_206);
    expect(joint.deductions.mortgageInterestCents).toBe(39_972);
    // Each holder's own cap cut the same expenses in their return, and the joint one cuts the sum.
    expect(first.deductions.cuts.map((cut) => cut.field)).toEqual([
      "generalExpenses",
      "health",
      "education",
      "rent",
      "mortgageInterest",
      "careHomes",
      "invoiceIva",
    ]);
  });

  it("counts the dependants once together and half to each alone (art. 78.º, n.º 9)", () => {
    // 4 and 2 years old: 600 € each and 300 € for the second of six or under, 1 500 € in all.
    const withChildren = couple({ holders: [holder(20_000), holder(20_000)], dependantAges: [7, 4] });
    expect(withChildren.joint?.deductions.dependantsCents).toBe(150_000);
    expect(withChildren.separate.map((filing) => filing.deductions.dependantsCents)).toEqual([75_000, 75_000]);

    // The extras of art. 78.º-A halve with it: 726 € and 900 € become 363 € and 450 €.
    const young = couple({ holders: [holder(20_000), holder(20_000)], dependantAges: [2, 4] });
    expect(young.joint?.deductions.dependantsCents).toBe(150_000);
    expect(young.separate.map((filing) => filing.deductions.dependantsCents)).toEqual([75_000, 75_000]);
  });

  it("works the cap on the deductions from tax on half the income, once (art. 78.º, n.º 7)", () => {
    // 60 000 € each: 5 541 291 of coletável each, 11 082 582 together. The taper of n.º 7 gives
    // 1 514,68 € on half of that and 757,34 € on each return's own income, halved again.
    const comparison = couple({ holders: [holder(60_000), holder(60_000)] });
    expect(comparison.joint?.deductions.limitCents).toBe(151_468);
    expect(comparison.separate.map((filing) => filing.deductions.limitCents)).toEqual([75_734, 75_734]);

    // Three dependants lift the limit 5 % each (n.º 8), before the separate return halves it.
    const boosted = couple({ holders: [holder(60_000), holder(60_000)], dependantAges: [3, 5, 8] });
    expect(boosted.joint?.deductions.limitCents).toBe(174_188);
    expect(boosted.separate.map((filing) => filing.deductions.limitCents)).toEqual([87_094, 87_094]);

    // Alimony has no cap of its own (art. 83.º-A), so it carries the sum over n.º 7's limit, which
    // is what the coleta then loses.
    const alimony = couple({
      holders: [holder(60_000, { alimony: 1_000_000 }), holder(60_000, { alimony: 1_000_000 })],
    });
    expect(alimony.joint?.deductions.cappedSumCents).toBe(40_000_000);
    expect(alimony.joint?.deductions.appliedCents).toBe(151_468);
    expect(alimony.separate.map((filing) => filing.deductions.appliedCents)).toEqual([75_734, 75_734]);
  });

  it("takes the minimum existence from both holders past 2,2 × 14 × IAS each (art. 70.º, n.º 4)", () => {
    // 12 000 € each: 6 243,73 € of abatement each, below the ceiling of 16 543,60 € a taxpayer.
    expect(minimumExistenceAbatementCents(1_200_000, 458_709)).toBe(624_373);
    const low = couple({ holders: [holder(12_000), holder(12_000)] });
    expect(low.separate.map((filing) => filing.minimumExistenceAbatementCents)).toEqual([624_373, 624_373]);

    // 12 000 + 22 000 €: the 22 000 alone is already past its own ceiling, and the 34 000 together
    // are past 2 × 16 543,60 €, so the low earner loses its 6 243,73 € too.
    const uneven = couple({ holders: [holder(12_000), holder(22_000)] });
    expect(uneven.separate.map((filing) => filing.minimumExistenceAbatementCents)).toEqual([0, 0]);
    expect(uneven.joint?.minimumExistenceAbatementCents).toBe(0);
  });

  it("applies the solidarity surcharge to half the income too (art. 68.º-A, n.º 3)", () => {
    // 100 000 € each: 95 412,91 € of coletável each, 190 825,82 € together. 2,5 % of the 15 412,91 €
    // above 80 000 €, doubled with the quotient, is the same as each paying it on its own.
    const high = couple({ holders: [holder(100_000), holder(100_000)] });
    expect(high.joint?.solidarityCents).toBe(77_064);
    expect(high.separate.map((filing) => filing.solidarityCents)).toEqual([38_532, 38_532]);
    expect(high.differenceCents).toBe(0);

    // At exactly 80 000 € of coletável a taxpayer there is no surcharge, on either side.
    const atTheStep = couple({ holders: [holder(84_587.09), holder(84_587.09)] });
    expect(atTheStep.separate.map((filing) => filing.taxableIncomeCents)).toEqual([8_000_000, 8_000_000]);
    expect(atTheStep.joint?.solidarityCents).toBe(0);
  });

  it("has no joint figure in the years the law does not allow the option", () => {
    expect(IRS_ANNUAL_HOUSEHOLD_STATUSES.map(jointFilingAvailable)).toEqual([true, true, true, false]);
    const separated = couple({ status: "separated", holders: [holder(30_000), holder(10_000)] });
    expect(separated.jointAvailable).toBe(false);
    expect(separated.joint).toBeNull();
    expect(separated.totals.joint).toBeNull();
    expect(separated.differenceCents).toBeNull();
    expect(separated.cheapest).toBeNull();
    // The two returns of their own are still there, with their tax and their settlement.
    expect(separated.separate).toHaveLength(2);
    expect(separated.totals.separate.taxCents).toBe(
      separated.separate[0].taxCents + separated.separate[1].taxCents,
    );
    expect(separated.totals.separate.balanceCents).toBe(
      separated.totals.separate.taxCents - separated.totals.separate.withholdingCents,
    );
    // The joint option exists for the year of a death, and only that one.
    expect(couple({ status: "widowedInYear", holders: [holder(30_000), holder(0)] }).joint).not.toBeNull();
    expect(couple({ status: "uniaoDeFacto", holders: [holder(30_000), holder(0)] }).joint).not.toBeNull();
  });

  it("reads a blank amount as zero, so a holder may have no income, and rejects the rest", () => {
    const blank = couple({
      holders: [{ ...holder(30_000) }, { ...holder(0), grossAnnual: Number.NaN, withholding: Number.NaN }],
    });
    expect(blank.separate[1].taxCents).toBe(0);
    expect(blank.separate[1].withholdingCents).toBe(0);
    // A household of two blanks pays nothing and the two regimes agree.
    const nothing = couple({ holders: [holder(Number.NaN), holder(Number.NaN)] });
    expect(nothing.totals.separate.taxCents).toBe(0);
    expect(nothing.differenceCents).toBe(0);
    expect(nothing.cheapest).toBe("tie");

    expect(validateIrsAnnualCouple({ status: "married", holders: [holder(-1), holder(0)], dependantAges: [] })).toEqual({
      holders: [{ grossAnnual: "negative" }, {}],
    });
    expect(
      validateIrsAnnualCouple({
        status: "married",
        holders: [holder(0), holder(0, { health: IRS_ANNUAL_LIMITS.amount + 1 })],
        dependantAges: [],
      }).holders[1],
    ).toEqual({ health: "tooLarge" });
    expect(
      validateIrsAnnualCouple({
        status: "married",
        holders: [holder(0), holder(0)],
        dependantAges: Array.from({ length: IRS_ANNUAL_LIMITS.dependants + 1 }, () => 8),
      }).dependants,
    ).toBe("tooLarge");
    expect(
      validateIrsAnnualCouple({ status: "married", holders: [holder(0), holder(0)], dependantAges: [4.5] }).dependants,
    ).toBe("whole");
    const rejected = computeIrsAnnualCouple({
      status: "married",
      holders: [holder(0), holder(0, { rent: -5 })],
      dependantAges: [],
    });
    expect(rejected.ok).toBe(false);
  });

  it("applies IRS Jovem to only the selected holder", () => {
    // IRS Jovem (#887) exempts a part of one holder's income: it comes off the income, not off the
    // specific deduction, and the gross income still counts for art. 70.º, n.º 4.
    const exempt = couple({ holders: [holder(30_000, { irsJovem: { age: 35, year: 10, conditionsMet: true } }), holder(10_000)] });
    const plain = couple({ holders: [holder(30_000), holder(10_000)] });
    expect(exempt.separate[0].taxableIncomeCents).toBe(plain.separate[0].taxableIncomeCents - 750_000);
    expect(exempt.separate[0].specificDeductionCents).toBe(plain.separate[0].specificDeductionCents);
    expect(exempt.separate[0].taxCents).toBeLessThan(plain.separate[0].taxCents);
    expect(exempt.separate[1]).toEqual(plain.separate[1]);
  });

  it("settles both ways from the page's own example", () => {
    const comparison = compareCouple(IRS_ANNUAL_COUPLE_EXAMPLE);
    expect(comparison.totals.separate.taxCents).toBe(255_327 + 6_550);
    expect(comparison.totals.separate.balanceCents).toBe(-168_123);
    expect(comparison.totals.joint?.taxCents).toBe(177_166);
    expect(comparison.totals.joint?.balanceCents).toBe(-252_834);
    expect(comparison.differenceCents).toBe(-84_711);
    expect(comparison.cheapest).toBe("joint");
    // The settlement moves by the same amount as the tax: the withholding is the same either way.
    expect(
      (comparison.totals.joint?.balanceCents ?? 0) - comparison.totals.separate.balanceCents,
    ).toBe(comparison.differenceCents);
    expect(comparison.totals.joint?.withholdingCents).toBe(comparison.totals.separate.withholdingCents);
  });

  it("keeps the single holder's settlement when the household is one person", () => {
    const single = computeIrsAnnual(IRS_ANNUAL_EXAMPLE);
    if (!single.ok) throw new Error("single");
    expect(single.result.mode).toBe("single");
    expect(single.result.bracketIncomeCents).toBe(single.result.taxableIncomeCents);
    expect(single.result.taxCents).toBe(36_673);
    expect(single.result.balanceCents).toBe(-198_765);
  });
});
