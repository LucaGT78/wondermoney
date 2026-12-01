/**
 * Portuguese annual IRS settlement (liquidação do IRS), in integer cents, for a mainland tax
 * resident whose income is employment income (category A) only. Educational estimate only.
 *
 * The figures are the ones the annual return (Modelo 3) applies to the income of 2026, delivered
 * in 2027. Every rule below was read on the Portal das Finanças' consolidated CIRS on 2026-12-01
 * (see IRS_ANNUAL_SOURCE_URLS), and the IAS is the 2026 one (Portaria n.º 480-A/2025/1, de 30 de
 * dezembro, EUR 537,13; the constant lives in unemploymentBenefit.ts):
 *
 * 1. Rendimento coletável = gross employment income − specific deduction (art. 25.º: 8,54 × IAS,
 *    or the Social Security contributions when higher) − the minimum-existence abatement
 *    (art. 70.º, n.º 2, in its three income bands; none above 2,2 × 14 × IAS, n.º 4).
 * 2. Coleta = the 2026 annual brackets on it (art. 68.º, as amended by Decreto-Lei n.º 212/2026,
 *    the table kept in payroll.ts). The deductions of point 3 come off that coleta; the solidarity
 *    surcharge of art. 68.º-A (2,5 % above EUR 80 000, 5 % above EUR 250 000) is then added and is
 *    not reduced by them, so the panel can show both without the reader's sum going wrong.
 * 3. Deductions from tax, each with its cap: dependants by age (art. 78.º-A: 600 EUR each, 126 EUR
 *    more under 3 and 300 EUR more for the second and later under 6), general family expenses
 *    (art. 78.º-B: 35 % up to 250 EUR, 45 % up to 335 EUR in a single-parent household), health
 *    (art. 78.º-C), education (art. 78.º-D), rent and mortgage interest (art. 78.º-E, whose two
 *    limits rise for lower incomes), care homes (art. 84.º), alimony (art. 83.º-A) and the invoice
 *    deduction (art. 78.º-F). Their sum, except the first two, is capped by art. 78.º, n.º 7
 *    (no cap up to the first bracket, then a taper down to EUR 1 000 at EUR 80 000), lifted 5 % per
 *    dependant from the third (n.º 8); the total never exceeds the tax.
 * 4. To pay or to be refunded = tax due − the IRS withheld during the year (art. 78.º, n.º 2). Only
 *    the withholding, not the deductions, gives a refund when it is higher than the tax.
 *
 * Not supported, and said on the page: a couple's joint return and the household quotient
 * (art. 69.º), IRS Jovem, category B and other income, pensions, the regional parliaments'
 * rates, the disability and ascendant deductions, the EUR 300 for a dependant in shared custody
 * (art. 78.º-A, n.º 1 b)), PPR, donations and the other tax benefits of art. 78.º, n.º 1 k), the
 * payments on account on other income, and the withholding tables themselves (payroll.ts). The
 * engine takes the year's tables as one object so a later year, a joint comparison or IRS Jovem
 * can be added without touching the formulas.
 */

import {
  ANNUAL_IRS_BRACKETS_2026,
  annualBracketTaxCents,
  specificDeductionCents,
} from "./payroll";
import { IAS_2026_CENTS } from "./unemploymentBenefit";

const CIRS = "https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages";

/** The articles this settlement reads, each as the Portal das Finanças publishes it. */
export const IRS_ANNUAL_SOURCE_URLS = {
  art25: `${CIRS}/irs25.aspx`,
  art68: `${CIRS}/irs68.aspx`,
  art68a: `${CIRS}/irs68a.aspx`,
  art70: `${CIRS}/irs70.aspx`,
  art78: `${CIRS}/irs78.aspx`,
  art78a: `${CIRS}/irs78a.aspx`,
  art78b: `${CIRS}/irs78b.aspx`,
  art78c: `${CIRS}/irs78c.aspx`,
  art78d: `${CIRS}/irs78d.aspx`,
  art78e: `${CIRS}/irs78e.aspx`,
  art78f: `${CIRS}/irs78f.aspx`,
  art83a: `${CIRS}/irs83a.aspx`,
  art84: `${CIRS}/irs84.aspx`,
  ias: "https://diariodarepublica.pt/dr/detalhe/portaria/480-a-2025-993056222",
} as const;

/** The deduction from tax an expense gives: a rate of the expense, up to a limit. */
interface DeductionBand {
  /** Share of the expense deducted from tax, in basis points (1500 = 15 %). */
  readonly rateBp: number;
  /** Ceiling of the deduction itself, in cents. */
  readonly limitCents: number;
}

export interface IrsAnnualTables {
  readonly year: number;
  /** The day every figure below was read on the official texts. */
  readonly reviewed: string;
  readonly iasCents: number;
  /**
   * Mínimo de existência (art. 70.º, n.º 1): the reference value is the larger of EUR 12 880 and
   * 1,5 × 14 × IAS, and the abatement is not available at all above 2,2 × 14 × IAS per taxpayer
   * (n.º 4, alínea a)).
   */
  readonly minimumExistence: {
    readonly referenceCents: number;
    readonly exclusionPerTaxpayerCents: number;
  };
  readonly generalExpenses: DeductionBand;
  /** The same deduction in a single-parent household (art. 78.º-B, n.º 9). */
  readonly generalExpensesSingleParent: DeductionBand;
  readonly health: DeductionBand;
  readonly education: DeductionBand;
  /**
   * Rent (art. 78.º-E, n.º 1 a), n.º 4 and n.º 10), with its limit for lower incomes and the floor
   * n.º 10 puts under it.
   */
  readonly rent: DeductionBand & {
    readonly lowIncomeLimitCents: number;
    readonly minimumLimitCents: number;
  };
  /** Mortgage interest on loans of up to 2011 (art. 78.º-E, n.º 1 b)) and its raise (n.º 5). */
  readonly mortgageInterest: DeductionBand & { readonly lowIncomeLimitCents: number };
  readonly invoiceIva: DeductionBand;
  /** Care homes, home support and disability residences (art. 84.º). */
  readonly careHomes: DeductionBand;
  /** Alimony, which has a rate but no cap of its own (art. 83.º-A). */
  readonly alimony: { readonly rateBp: number };
  /** The fixed amount per dependant (art. 78.º-A, n.º 1 a)) and the extra amounts by age. */
  readonly dependantCents: number;
  readonly dependantUnder3ExtraCents: number;
  readonly dependantSecondUnder6ExtraCents: number;
  readonly dependantUnder3MaxAge: number;
  readonly dependantUnder6MaxAge: number;
  /**
   * The global cap on the deductions from tax (art. 78.º, n.º 7): none up to the first bracket,
   * a straight taper down to `floorCents` at `highFrom`, then the floor.
   */
  readonly deductionCap: {
    readonly highCents: number;
    readonly floorCents: number;
    readonly highFromCents: number;
  };
  /** The cap rises 5 % per dependant from the third one (art. 78.º, n.º 8), in basis points. */
  readonly capBoostPerDependantBp: number;
  readonly capBoostFromDependants: number;
  /** Solidarity surcharge (art. 68.º-A), on the part of the taxable income above each step. */
  readonly solidarity: {
    readonly fromCents: number;
    readonly topFromCents: number;
    readonly lowBp: number;
    readonly highBp: number;
  };
}

/** The first bracket of the annual table (art. 68.º), which several deductions are keyed to. */
export const FIRST_BRACKET_UP_TO_CENTS = ANNUAL_IRS_BRACKETS_2026[0].upToCents;
/** The rate of that first bracket, in basis points. */
export const FIRST_BRACKET_RATE_BP = ANNUAL_IRS_BRACKETS_2026[0].rateBp;
/** The income band over which the art. 78.º-E limits taper, and the one art. 78.º, n.º 7 uses. */
const LOW_INCOME_TAPER_CEILING_CENTS = 3_000_000;
const DEDUCTION_CAP_TAPER_START_CENTS = 8_000_000;

export const IRS_ANNUAL_TABLES_2026: IrsAnnualTables = {
  year: 2026,
  reviewed: "2026-12-01",
  iasCents: IAS_2026_CENTS,
  minimumExistence: {
    referenceCents: Math.max(1_288_000, 21 * IAS_2026_CENTS),
    exclusionPerTaxpayerCents: Math.round(30.8 * IAS_2026_CENTS),
  },
  generalExpenses: { rateBp: 3500, limitCents: 25_000 },
  generalExpensesSingleParent: { rateBp: 4500, limitCents: 33_500 },
  health: { rateBp: 1500, limitCents: 100_000 },
  education: { rateBp: 3000, limitCents: 80_000 },
  // Lei n.º 36/2024, de 7 de agosto, raises art. 78.º-E, n.º 1 a) from 600 to 800 EUR and n.º 4 a)
  // from 900 to 1 100 EUR, and its art. 3 phases that in at 50 % in 2025, 75 % in 2026 and 100 % in
  // 2027: 750 and 1 050 EUR for 2026 income (700 and 1 000 in 2025, 800 and 1 100 in 2027).
  // Decreto-Lei n.º 97/2026, de 20 de maio, adds n.º 10 (1 000 EUR), but its art. 15, n.º 1 applies
  // it from 2027 and sets 900 EUR for 2026; n.º 10 gives way to n.º 4 whenever that gives more, so
  // the 2026 cap is max(900, the n.º 4 taper). Both transitional norms are printed at the foot of
  // the consolidated art. 78.º-E on the Portal das Finanças, read on 2026-12-01.
  rent: { rateBp: 1500, limitCents: 75_000, lowIncomeLimitCents: 105_000, minimumLimitCents: 90_000 },
  mortgageInterest: { rateBp: 1500, limitCents: 29_600, lowIncomeLimitCents: 45_000 },
  invoiceIva: { rateBp: 1500, limitCents: 25_000 },
  careHomes: { rateBp: 2500, limitCents: 40_375 },
  alimony: { rateBp: 2000 },
  dependantCents: 60_000,
  dependantUnder3ExtraCents: 12_600,
  dependantSecondUnder6ExtraCents: 30_000,
  dependantUnder3MaxAge: 3,
  dependantUnder6MaxAge: 6,
  deductionCap: { highCents: 250_000, floorCents: 100_000, highFromCents: DEDUCTION_CAP_TAPER_START_CENTS },
  capBoostPerDependantBp: 500,
  capBoostFromDependants: 3,
  solidarity: { fromCents: 8_000_000, topFromCents: 25_000_000, lowBp: 250, highBp: 500 },
};

/**
 * The abatement for the minimum existence (art. 70.º, n.º 2), in cents: the reference value less
 * the specific deduction and the general-expenses limit at the first bracket's rate, taken down
 * by 2,60 (or 1,35 past the band's ceiling) for each euro above the reference value. It is never
 * negative and never more than what is left of the gross income after the specific deduction
 * (n.º 2, alínea d)), and it does not exist above 2,2 × 14 × IAS (n.º 4).
 */
export function minimumExistenceAbatementCents(
  grossCents: number,
  specificCents: number,
  tables: IrsAnnualTables = IRS_ANNUAL_TABLES_2026,
): number {
  const ceiling = grossCents - specificCents;
  if (ceiling <= 0) return 0;
  if (grossCents > tables.minimumExistence.exclusionPerTaxpayerCents) return 0;

  const reference = tables.minimumExistence.referenceCents;
  // The general-expenses limit expressed as income at the first bracket's rate (art. 70.º, n.º 2).
  const generalLimitIncome = (tables.generalExpenses.limitCents * 10_000) / FIRST_BRACKET_RATE_BP;
  const bandCeiling =
    reference - generalLimitIncome / 3.6 + FIRST_BRACKET_UP_TO_CENTS / 3.6;

  let abatement: number;
  if (grossCents <= reference) {
    abatement = reference - specificCents - generalLimitIncome;
  } else if (grossCents <= bandCeiling) {
    abatement = reference - 2.6 * (grossCents - reference) - specificCents - generalLimitIncome;
  } else {
    abatement = bandCeiling - FIRST_BRACKET_UP_TO_CENTS - 1.35 * (grossCents - bandCeiling) - specificCents;
  }

  return Math.max(0, Math.min(Math.round(abatement), ceiling));
}

/** A cap on a deduction from tax, raised for lower taxable incomes (art. 78.º-E, n.º 4 and 5). */
function raisedLimitCents(limitCents: number, lowIncomeLimitCents: number, coletavelCents: number): number {
  if (coletavelCents <= FIRST_BRACKET_UP_TO_CENTS) return lowIncomeLimitCents;
  if (coletavelCents >= LOW_INCOME_TAPER_CEILING_CENTS) return limitCents;
  const share =
    (lowIncomeLimitCents - limitCents) *
    ((coletavelCents - FIRST_BRACKET_UP_TO_CENTS) / (LOW_INCOME_TAPER_CEILING_CENTS - FIRST_BRACKET_UP_TO_CENTS));
  return Math.round(lowIncomeLimitCents - share);
}

/**
 * The deduction per dependant (art. 78.º-A), in cents, from each dependant's age at 31 December:
 * 600 EUR each, 126 EUR more for a dependant of 3 or under (n.º 2, alínea a)) and 300 EUR more for
 * the second and later ones of 6 or under (n.º 3), the two extras never cumulative (n.º 4). A
 * missing age counts as over 6.
 *
 * The article does not say which dependant is the "second", so the ages are ordered oldest first
 * before the reduction: that never loses the household money (an under-6 child then takes the
 * 300 EUR where it can) and leaves the result the same however the ages were typed.
 */
export function dependantDeductionCents(
  ages: readonly number[],
  tables: IrsAnnualTables = IRS_ANNUAL_TABLES_2026,
): number {
  const adult = (value: number) => (Number.isFinite(value) ? value : Number.POSITIVE_INFINITY);
  const ordered = [...ages].sort((a, b) => adult(b) - adult(a));
  return ordered.reduce((total, age, index) => {
    const known = Number.isFinite(age);
    const under3 = known && age <= tables.dependantUnder3MaxAge ? tables.dependantUnder3ExtraCents : 0;
    const secondUnder6 =
      known && index >= 1 && age <= tables.dependantUnder6MaxAge ? tables.dependantSecondUnder6ExtraCents : 0;
    return total + tables.dependantCents + Math.max(under3, secondUnder6);
  }, 0);
}

/**
 * The general family expenses band (art. 78.º-B): 35 % up to 250 EUR, and 45 % up to 335 EUR in a
 * single-parent household (n.º 9).
 */
export function generalExpensesBand(
  singleParent: boolean,
  tables: IrsAnnualTables = IRS_ANNUAL_TABLES_2026,
): DeductionBand {
  return singleParent ? tables.generalExpensesSingleParent : tables.generalExpenses;
}

/**
 * The cap on the rent deduction for the year's tables, in cents: the n.º 4 taper of art. 78.º-E
 * (1 050 EUR down to 750 EUR in 2026), raised to n.º 10's figure for the year whenever the taper
 * falls below it (900 EUR in 2026, 1 000 EUR from 2027, by Decreto-Lei n.º 97/2026, art. 15, n.º 1).
 * It is its own wrapper because, unlike the mortgage-interest pair, this cap has that floor.
 */
export function rentLimitCents(coletavelCents: number, tables: IrsAnnualTables = IRS_ANNUAL_TABLES_2026): number {
  const tapered = raisedLimitCents(tables.rent.limitCents, tables.rent.lowIncomeLimitCents, coletavelCents);
  return Math.max(tapered, tables.rent.minimumLimitCents);
}

/** The cap on the mortgage-interest deduction (art. 78.º-E, n.º 1 b) and n.º 5), in cents. */
export function mortgageInterestLimitCents(
  coletavelCents: number,
  tables: IrsAnnualTables = IRS_ANNUAL_TABLES_2026,
): number {
  return raisedLimitCents(tables.mortgageInterest.limitCents, tables.mortgageInterest.lowIncomeLimitCents, coletavelCents);
}

/**
 * The global cap on the health, education, housing, care-home, alimony and invoice deductions
 * together (art. 78.º, n.º 7): none up to the first bracket, a taper from EUR 2 500 down to EUR 1 000 at
 * EUR 80 000, EUR 1 000 above it, and 5 % more per dependant from the third (n.º 8). Null means
 * no cap. The dependant and general-expenses deductions stay outside it.
 */
export function deductionLimitCents(
  coletavelCents: number,
  dependants: number,
  tables: IrsAnnualTables = IRS_ANNUAL_TABLES_2026,
): number | null {
  if (coletavelCents <= FIRST_BRACKET_UP_TO_CENTS) return null;

  const { highCents, floorCents, highFromCents } = tables.deductionCap;
  const limit =
    coletavelCents >= highFromCents
      ? floorCents
      : floorCents +
        ((highCents - floorCents) * (highFromCents - coletavelCents)) / (highFromCents - FIRST_BRACKET_UP_TO_CENTS);

  const boosted = dependants >= tables.capBoostFromDependants;
  const boostBp = boosted ? dependants * tables.capBoostPerDependantBp : 0;
  return Math.round((limit * (10_000 + boostBp)) / 10_000);
}

/** The solidarity surcharge on a taxable income (art. 68.º-A), in cents. */
export function solidaritySurchargeCents(
  coletavelCents: number,
  tables: IrsAnnualTables = IRS_ANNUAL_TABLES_2026,
): number {
  const { fromCents, topFromCents, lowBp, highBp } = tables.solidarity;
  if (coletavelCents <= fromCents) return 0;
  const low = Math.min(coletavelCents, topFromCents) - fromCents;
  const high = Math.max(0, coletavelCents - topFromCents);
  return Math.round((low * lowBp) / 10_000 + (high * highBp) / 10_000);
}

// The ceiling for every amount is high enough to reach art. 68.º-A's 250 000 EUR step, so the top
// surcharge the guide describes can be seen from the page.
export const IRS_ANNUAL_LIMITS = { amount: 1_000_000, dependants: 10 } as const;

export type IrsAnnualField =
  | "grossAnnual" | "withholding" | "socialSecurity" | "dependants"
  | "generalExpenses" | "health" | "education" | "rent" | "mortgageInterest" | "careHomes" | "alimony" | "invoiceIva";
/** The fields that hold an amount in euros (the dependants are ages, held apart). */
export type IrsAnnualAmountField = Exclude<IrsAnnualField, "dependants">;
type FieldError = "required" | "negative" | "tooLarge" | "whole";

export interface IrsAnnualInput {
  /** Gross employment income of the year, in euros, before the specific deduction. */
  grossAnnual: number;
  /** The IRS actually withheld during the year (retenção na fonte), in euros. */
  withholding: number;
  /** The employee's Social Security contributions of the year, in euros (11 % for most). */
  socialSecurity: number;
  /** Each dependant's age at 31 December; a missing age counts as over 6. */
  dependantAges: number[];
  /** A single-parent household takes 45 % of the general expenses up to 335 EUR (art. 78.º-B, n.º 9). */
  singleParent: boolean;
  /** Expenses that give a deduction from tax, in euros, as the Portal das Finanças reports them. */
  generalExpenses: number;
  health: number;
  education: number;
  rent: number;
  mortgageInterest: number;
  careHomes: number;
  alimony: number;
  invoiceIva: number;
}

export interface IrsAnnualDeductions {
  dependantsCents: number;
  generalExpensesCents: number;
  healthCents: number;
  educationCents: number;
  rentCents: number;
  mortgageInterestCents: number;
  careHomesCents: number;
  alimonyCents: number;
  invoiceCents: number;
  /** The sum of the five capped ones, before art. 78.º, n.º 7. */
  cappedSumCents: number;
  /** That sum's cap for this income, or null when it has none. */
  limitCents: number | null;
  /** What the coleta actually loses: the sum above cut to the cap and to the coleta itself. */
  appliedCents: number;
  /** The deductions whose own cap cut them, with what the expense would have given uncapped. */
  cuts: ReadonlyArray<{ readonly field: CappedDeductionField; readonly requestedCents: number; readonly appliedCents: number }>;
}

/** The deductions with a cap of their own, which the page can name one by one. */
export type CappedDeductionField =
  | "generalExpenses" | "health" | "education" | "rent" | "mortgageInterest" | "careHomes" | "invoiceIva";

export interface IrsAnnualResult {
  grossCents: number;
  socialSecurityCents: number;
  specificDeductionCents: number;
  minimumExistenceAbatementCents: number;
  /** Rendimento coletável, the income the brackets are applied to. */
  taxableIncomeCents: number;
  /** Coleta: the art. 68.º brackets on it, before the deductions from tax. */
  coletaCents: number;
  deductions: IrsAnnualDeductions;
  /** The coleta less the deductions from tax: art. 68.º's tax for the year. */
  taxAfterDeductionsCents: number;
  /** The art. 68.º-A surcharge, which the deductions do not reduce. */
  solidarityCents: number;
  /** IRS devido: the art. 68.º tax plus the surcharge. */
  taxCents: number;
  withholdingCents: number;
  /** Positive: still to pay. Negative: refunded. */
  balanceCents: number;
  /** The balance spread over 12 months, rounded to the cent. */
  monthlyBalanceCents: number;
  /** The tax as a share of the gross income, in basis points. */
  effectiveRateBp: number;
}

/** The worked example the page starts from and its guide walks through. */
export const IRS_ANNUAL_EXAMPLE: IrsAnnualInput = {
  grossAnnual: 21_000,
  withholding: 2_354.38,
  socialSecurity: 2_310,
  dependantAges: [9],
  singleParent: false,
  generalExpenses: 8_000,
  health: 800,
  education: 600,
  rent: 9_600,
  mortgageInterest: 0,
  careHomes: 0,
  alimony: 0,
  invoiceIva: 0,
};

/** A blank amount reads as zero, as in the site's other calculators; only the income is required. */
const amountCents = (euros: number) => (Number.isFinite(euros) ? Math.round(euros * 100) : 0);

/** The income is the one field that must be a number; every other amount may be left blank. */
function checkIncome(value: number): FieldError | undefined {
  if (!Number.isFinite(value) || value === 0) return "required";
  if (value < 0) return "negative";
  return value > IRS_ANNUAL_LIMITS.amount ? "tooLarge" : undefined;
}

function checkAmount(value: number): FieldError | undefined {
  if (!Number.isFinite(value)) return undefined;
  if (value < 0) return "negative";
  return value > IRS_ANNUAL_LIMITS.amount ? "tooLarge" : undefined;
}

export function validateIrsAnnual(input: IrsAnnualInput): Partial<Record<IrsAnnualField, FieldError>> {
  const errors: Partial<Record<IrsAnnualField, FieldError>> = {};
  const set = (field: IrsAnnualField, error: FieldError | undefined) => {
    if (error) errors[field] = error;
  };

  set("grossAnnual", checkIncome(input.grossAnnual));
  for (const field of ["withholding", "socialSecurity"] as const) {
    set(field, checkAmount(input[field]));
  }
  if (input.dependantAges.length > IRS_ANNUAL_LIMITS.dependants) set("dependants", "tooLarge");
  // An age can be left empty (a dependant over 6), but not be fractional or beyond a lifetime.
  const badAge = input.dependantAges.some(
    (age) => Number.isFinite(age) && (!Number.isInteger(age) || age < 0 || age > 120),
  );
  if (badAge) set("dependants", "whole");
  for (const field of ["generalExpenses", "health", "education", "rent", "mortgageInterest", "careHomes", "alimony", "invoiceIva"] as const) {
    set(field, checkAmount(input[field]));
  }
  return errors;
}

export function computeIrsAnnual(input: IrsAnnualInput, tables: IrsAnnualTables = IRS_ANNUAL_TABLES_2026) {
  const errors = validateIrsAnnual(input);
  if (Object.keys(errors).length > 0) return { ok: false as const, errors };

  const grossCents = amountCents(input.grossAnnual);
  const socialSecurityCents = amountCents(input.socialSecurity);
  const withholdingCents = amountCents(input.withholding);

  // Art. 25.º: the deduction is taken up to the income's amount, never past it.
  const specificCents = Math.min(grossCents, specificDeductionCents(tables.iasCents, socialSecurityCents));
  const abatementCents = minimumExistenceAbatementCents(grossCents, specificCents, tables);
  const taxableIncomeCents = Math.max(0, grossCents - specificCents - abatementCents);

  // Art. 68.º alone: the deductions from tax come off this, and art. 68.º-A is added afterwards.
  const coletaCents = annualBracketTaxCents(taxableIncomeCents);

  const cuts: Array<{ field: CappedDeductionField; requestedCents: number; appliedCents: number }> = [];
  const deductionOf = (
    field: CappedDeductionField,
    valueCents: number,
    deduction: { rateBp: number; limitCents: number },
  ) => {
    const requestedCents = Math.round((valueCents * deduction.rateBp) / 10_000);
    const appliedCents = Math.min(requestedCents, deduction.limitCents);
    if (appliedCents < requestedCents) cuts.push({ field, requestedCents, appliedCents });
    return appliedCents;
  };

  const dependantsCents = dependantDeductionCents(input.dependantAges, tables);
  const generalExpensesCents = deductionOf("generalExpenses", amountCents(input.generalExpenses), generalExpensesBand(input.singleParent, tables));
  const healthCents = deductionOf("health", amountCents(input.health), tables.health);
  const educationCents = deductionOf("education", amountCents(input.education), tables.education);
  const rentCents = deductionOf("rent", amountCents(input.rent), {
    rateBp: tables.rent.rateBp,
    limitCents: rentLimitCents(taxableIncomeCents, tables),
  });
  const mortgageInterestCents = deductionOf("mortgageInterest", amountCents(input.mortgageInterest), {
    rateBp: tables.mortgageInterest.rateBp,
    limitCents: mortgageInterestLimitCents(taxableIncomeCents, tables),
  });
  const careHomesCents = deductionOf("careHomes", amountCents(input.careHomes), tables.careHomes);
  // Alimony has no cap of its own (art. 83.º-A), so it never appears in the capped lines.
  const alimonyCents = Math.round((amountCents(input.alimony) * tables.alimony.rateBp) / 10_000);
  const invoiceCents = deductionOf("invoiceIva", amountCents(input.invoiceIva), tables.invoiceIva);

  const cappedSumCents =
    healthCents + educationCents + rentCents + mortgageInterestCents + careHomesCents + alimonyCents + invoiceCents;
  const limitCents = deductionLimitCents(taxableIncomeCents, input.dependantAges.length, tables);
  const cappedCents = limitCents === null ? cappedSumCents : Math.min(cappedSumCents, limitCents);
  const deductionsWantedCents = dependantsCents + generalExpensesCents + cappedCents;
  const appliedCents = Math.min(deductionsWantedCents, coletaCents);
  const taxAfterDeductionsCents = coletaCents - appliedCents;
  const solidarityCents = solidaritySurchargeCents(taxableIncomeCents, tables);
  const taxCents = taxAfterDeductionsCents + solidarityCents;
  const balanceCents = taxCents - withholdingCents;

  return {
    ok: true as const,
    result: {
      grossCents,
      socialSecurityCents,
      specificDeductionCents: specificCents,
      minimumExistenceAbatementCents: abatementCents,
      taxableIncomeCents,
      coletaCents,
      deductions: {
        dependantsCents,
        generalExpensesCents,
        healthCents,
        educationCents,
        rentCents,
        mortgageInterestCents,
        careHomesCents,
        alimonyCents,
        invoiceCents,
        cappedSumCents,
        limitCents,
        appliedCents,
        cuts,
      },
      taxAfterDeductionsCents,
      solidarityCents,
      taxCents,
      withholdingCents,
      balanceCents,
      monthlyBalanceCents: Math.round(balanceCents / 12),
      effectiveRateBp: grossCents > 0 ? Math.round((taxCents * 10_000) / grossCents) : 0,
    } satisfies IrsAnnualResult,
  };
}
