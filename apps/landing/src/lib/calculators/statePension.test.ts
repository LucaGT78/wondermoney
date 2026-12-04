import { describe, expect, it } from "vitest";
import {
  IAS_2026_CENTS,
  NORMAL_AGE_2026_MONTHS,
  NORMAL_AGE_2027_MONTHS,
  PENSION_HORIZON_AGE_MONTHS,
  STATE_PENSION_COMPARISON_EXAMPLE,
  STATE_PENSION_EXAMPLE,
  STATE_PENSION_SOURCES,
  compareStatePension,
  computeStatePension,
  lateBonusBp,
  minimumPensionCents,
  statutoryPensionCents,
  validateComparisonDate,
  validateStatePension,
  type StatePensionInput,
} from "./statePension";
import { PUBLISHED_RETIREMENT_AGES } from "./data/retirementAges";

function run(overrides: Partial<StatePensionInput> = {}) {
  const outcome = computeStatePension({ ...STATE_PENSION_EXAMPLE, ...overrides });
  if (!outcome.ok) throw new Error(`expected a valid input: ${JSON.stringify(outcome.errors)}`);
  return outcome.result;
}

describe("2026 reference values", () => {
  it("reuses the IAS of the unemployment calculator and the published ages", () => {
    expect(IAS_2026_CENTS).toBe(53_713);
    expect(NORMAL_AGE_2026_MONTHS).toBe(801);
  });

  it("reads the normal ages and their portaria from the dated table the retirement date tool uses", () => {
    const row = (year: number) => PUBLISHED_RETIREMENT_AGES.find((entry) => entry.year === year);
    expect(NORMAL_AGE_2026_MONTHS).toBe(row(2026)?.months);
    expect(NORMAL_AGE_2027_MONTHS).toBe(row(2027)?.months);
    expect(STATE_PENSION_SOURCES.ages).toBe(row(2027)?.url);
    expect(row(2027)?.act).toBe("Portaria n.º 476/2025/1");
  });
});

describe("statutory pension (P2 whole-career formula)", () => {
  it("reproduces the published 40-year example: 1 500 EUR gives a 90.22% rate and 1 353.30", () => {
    const result = run({ grossMonthly: 1500, years: 40, ageYears: 66, ageMonths: 9 });
    expect(result.globalRateBp).toBe(9022);
    expect(result.statutoryCents).toBe(135_330);
    expect(result.monthlyCents).toBe(135_330);
  });

  it("applies each rate to its slice of the reference remuneration", () => {
    const iasHundredths = (n: number) => (IAS_2026_CENTS * n) / 100;
    // Entirely in the first band: 2.3% a year.
    expect(statutoryPensionCents(50_000, 30)).toBe(Math.round(50_000 * 0.023 * 30));
    // Up to 1.1 IAS at 2.3% and the rest at 2.25%.
    const reference = Math.round(iasHundredths(150));
    const expected = (iasHundredths(110) * 0.023 + (reference - iasHundredths(110)) * 0.0225) * 25;
    expect(statutoryPensionCents(reference, 25)).toBe(Math.round(expected));
  });

  it("uses a flat 2% a year up to 20 years and counts at most 40 years", () => {
    expect(statutoryPensionCents(100_000, 20)).toBe(40_000);
    expect(statutoryPensionCents(100_000, 21)).toBeGreaterThan(Math.round(100_000 * 0.02 * 21));
    expect(statutoryPensionCents(150_000, 45)).toBe(statutoryPensionCents(150_000, 40));
  });

  it("pays 2% on the slice above 8 IAS", () => {
    const high = 1_000_000;
    expect(statutoryPensionCents(high, 40) / high / 40).toBeGreaterThan(0.02);
    expect(statutoryPensionCents(high, 40) / high / 40).toBeLessThan(0.0225);
  });
});

describe("early and late retirement", () => {
  it("does not adjust at the normal age", () => {
    const result = run({ ageYears: 66, ageMonths: 9 });
    expect(result.adjustment).toBe("none");
    expect(result.monthlyCents).toBe(result.statutoryCents);
  });

  it("multiplies 0.5% a month and the 2026 sustainability factor before the normal age", () => {
    const result = run({ grossMonthly: 1800, years: 38, ageYears: 63, ageMonths: 0 });
    expect(result.statutoryCents).toBe(153_644);
    expect(result.adjustment).toBe("early");
    expect(result.adjustmentMonths).toBe(45);
    expect(result.penaltyBp).toBe(2250);
    expect(result.monthlyCents).toBe(98_081);
    expect(result.gapCents).toBe(result.netPayCents - result.netPensionCents);
  });

  it("cuts 40.5% plus the factor at 60", () => {
    const result = run({ grossMonthly: 1500, years: 38, ageYears: 60, ageMonths: 0 });
    expect(result.penaltyBp).toBe(4050);
    expect(result.monthlyCents).toBe(63_009);
  });

  it("does not apply the minimum pension to early retirement", () => {
    const result = run({ grossMonthly: 500, years: 16, ageYears: 60, ageMonths: 0 });
    expect(result.floor).toBe("none");
  });

  it("adds the monthly bonus after the normal age, capped at 92% of the reference pay", () => {
    const capped = run({ grossMonthly: 1800, years: 38, ageYears: 68, ageMonths: 0 });
    expect(capped.adjustment).toBe("late");
    expect(capped.adjustmentMonths).toBe(15);
    expect(capped.bonusCapped).toBe(true);
    expect(capped.monthlyCents).toBe(165_600);
    const uncapped = run({ grossMonthly: 1800, years: 38, ageYears: 67, ageMonths: 0 });
    // 3 months x 0.65%.
    expect(uncapped.bonusBp).toBe(195);
    expect(uncapped.monthlyCents).toBe(Math.round((153_644 * 10_195) / 10_000));
  });

  it("never lowers a pension that is already above the cap", () => {
    const result = run({ grossMonthly: 1000, years: 40, ageYears: 69, ageMonths: 0 });
    expect(result.monthlyCents).toBeGreaterThanOrEqual(result.statutoryCents);
  });
});

describe("minimum pensions", () => {
  it("looks up the 2026 amounts by years of contributions", () => {
    expect(minimumPensionCents(15)).toBe(35_780);
    expect(minimumPensionCents(20)).toBe(35_780);
    expect(minimumPensionCents(21)).toBe(39_482);
    expect(minimumPensionCents(30)).toBe(39_482);
    expect(minimumPensionCents(31)).toBe(49_352);
  });

  it("raises a low pension to the floor at the normal age", () => {
    const result = run({ grossMonthly: 600, years: 16, ageYears: 67, ageMonths: 0 });
    expect(result.floor).toBe("minimum");
    expect(result.monthlyCents).toBe(35_780);
  });
});

describe("bonus table", () => {
  it("steps with the years of contributions", () => {
    expect([15, 24, 25, 34, 35, 39, 40].map(lateBonusBp)).toEqual([33, 33, 50, 50, 65, 65, 100]);
  });
});

describe("replacement rate and gap", () => {
  it("compares the net pension (IRS withheld, no Social Security) with today's net pay", () => {
    const result = run();
    expect(result.replacementBp).toBe(Math.round((result.monthlyCents / 180_000) * 10_000));
    expect(result.netPayCents).toBe(136_153);
    // Pension 1132.68: table VIII, 15.7% x 1132.68 - 111.70 = 66.13.
    expect(result.monthlyCents).toBe(113_268);
    expect(result.pensionWithholdingCents).toBe(6613);
    expect(result.netPensionCents).toBe(113_268 - 6613);
    expect(result.gapCents).toBe(result.netPayCents - result.netPensionCents);
  });

  it("does not tax a pension of up to 920 euros", () => {
    const result = run({ grossMonthly: 700, years: 38, ageYears: 66, ageMonths: 9 });
    expect(result.monthlyCents).toBeLessThanOrEqual(92_000);
    expect(result.pensionWithholdingCents).toBe(0);
    expect(result.netPensionCents).toBe(result.monthlyCents);
  });

  it("reports no gap when the net pension exceeds net pay", () => {
    expect(run({ grossMonthly: 1500, years: 40, ageYears: 66, ageMonths: 9 }).gapCents).toBe(0);
  });
});

describe("validation", () => {
  const errors = (overrides: Partial<StatePensionInput>) => validateStatePension({ ...STATE_PENSION_EXAMPLE, ...overrides });

  it("rejects careers under 15 years, impossible careers and ages outside 60 to 70", () => {
    expect(errors({ years: 12 }).years).toBe("belowMinimum");
    expect(errors({ years: 50, ageYears: 62 }).years).toBe("tooLongForAge");
    expect(errors({ ageYears: 58 }).ageYears).toBe("tooSmall");
    expect(errors({ ageYears: 71 }).ageYears).toBe("tooLarge");
    expect(errors({ ageYears: 70, ageMonths: 4 }).ageMonths).toBe("tooLarge");
    expect(errors({ grossMonthly: Number.NaN }).grossMonthly).toBe("required");
    expect(errors({ grossMonthly: 0 }).grossMonthly).toBe("tooSmall");
    expect(errors({ years: 20.5 }).years).toBe("whole");
  });

  it("returns errors instead of a result", () => {
    expect(computeStatePension({ ...STATE_PENSION_EXAMPLE, years: 5 }).ok).toBe(false);
  });
});

describe("sources", () => {
  it("links the Diário da República act behind pension table VIII", () => {
    expect(STATE_PENSION_SOURCES.withholding).toBe("https://diariodarepublica.pt/dr/detalhe/despacho/233-a-2026-998488151");
  });

  it("links Segurança Social pages that still exist", () => {
    // www.seg-social.pt/pensao-de-velhice and /reforma now redirect to the portal home page.
    expect(STATE_PENSION_SOURCES.guide).toMatch(/^https:\/\/www\.seg-social\.pt\/ptss\/pssd\/documento\//);
    expect(STATE_PENSION_SOURCES.simulator).toBe("https://www.seg-social.pt/ptss/pssd/menu/simuladores/simulador-pensoes");
  });
});

describe("two retirement dates side by side", () => {
  const normal = { ageYears: 66, ageMonths: 9 };
  const compare = (overrides: Partial<StatePensionInput> = {}, age = normal) =>
    compareStatePension({ ...STATE_PENSION_EXAMPLE, ...overrides }, age);

  it("starts the comparison at the 2026 normal age", () => {
    expect(STATE_PENSION_COMPARISON_EXAMPLE).toEqual({ ageYears: 66, ageMonths: 9 });
    expect(PENSION_HORIZON_AGE_MONTHS).toBe(1020);
  });

  it("prices both dates on the same salary and the same years of contributions", () => {
    const outcome = compare();
    if (!outcome.ok) throw new Error("the example must compare");
    const { entered, alternative } = outcome.result;
    expect(entered.result.monthlyCents).toBe(run().monthlyCents);
    expect(alternative.result.monthlyCents).toBe(run({ ageYears: 66, ageMonths: 9 }).monthlyCents);
    expect(outcome.result.earlier).toBe("entered");
  });

  it("adds the 14 yearly payments from each date to age 85", () => {
    const outcome = compare();
    if (!outcome.ok) throw new Error("the example must compare");
    const { entered, alternative } = outcome.result;
    // The example retires at 65, so it receives 20 years of pension; the normal age, 18.25.
    expect(entered.receivingMonths).toBe(240);
    expect(alternative.receivingMonths).toBe(219);
    expect(entered.cumulativeCents).toBe(Math.round((entered.result.monthlyCents * 14 * 240) / 12));
    expect(alternative.cumulativeCents).toBe(
      Math.round((alternative.result.monthlyCents * 14 * 219) / 12),
    );
  });

  it("finds the age at which the later date has paid out as much as the earlier one", () => {
    const outcome = compare();
    if (!outcome.ok || outcome.result.breakEvenAgeMonths === null) {
      throw new Error("the example must break even");
    }
    const { entered, alternative, breakEvenAgeMonths } = outcome.result;
    const total = (side: typeof entered, ageMonths: number) =>
      side.result.monthlyCents * (ageMonths - side.ageInMonths);
    expect(total(alternative, breakEvenAgeMonths)).toBeGreaterThanOrEqual(total(entered, breakEvenAgeMonths));
    expect(total(alternative, breakEvenAgeMonths - 1)).toBeLessThan(total(entered, breakEvenAgeMonths - 1));
    // Retiring at 66 and 9 months takes about 4 years of the early pension's head start to work off.
    expect(breakEvenAgeMonths).toBeGreaterThan(66 * 12 + 9);
    expect(breakEvenAgeMonths).toBeLessThan(72 * 12);
    expect(outcome.result.ahead).toBe("alternative");
  });

  it("reports which date has paid out more by the horizon, either way round", () => {
    // A short career leaves room for the late bonus: waiting from 68 to 70 pays 11% more a month
    // but starts two years later, which 15 years of payments by 85 do not make up.
    const waited = compare({ grossMonthly: 1000, years: 25, ageYears: 68, ageMonths: 0 }, { ageYears: 70, ageMonths: 0 });
    if (!waited.ok) throw new Error("late dates must compare");
    expect(waited.result.alternative.result.monthlyCents).toBeGreaterThan(waited.result.entered.result.monthlyCents);
    expect(waited.result.ahead).toBe("entered");
    expect(waited.result.breakEvenAgeMonths).toBeNull();
  });

  it("has nothing to compare when both dates are the same", () => {
    const outcome = compare({ ageYears: 66, ageMonths: 9 });
    if (!outcome.ok) throw new Error("the same date must still be valid");
    expect(outcome.result.earlier).toBeNull();
    expect(outcome.result.breakEvenAgeMonths).toBeNull();
    expect(outcome.result.ahead).toBe("tie");
    expect(outcome.result.entered.cumulativeCents).toBe(outcome.result.alternative.cumulativeCents);
  });

  it("never breaks even when waiting does not raise the pension", () => {
    // Above the 92% cap the bonus stops: both dates pay the reference pension, so the earlier one
    // stays ahead for good.
    const outcome = compare({ grossMonthly: 1800, years: 40, ageYears: 67, ageMonths: 0 }, { ageYears: 69, ageMonths: 6 });
    if (!outcome.ok) throw new Error("capped dates must compare");
    expect(outcome.result.alternative.result.monthlyCents).toBe(outcome.result.entered.result.monthlyCents);
    expect(outcome.result.breakEvenAgeMonths).toBeNull();
    expect(outcome.result.ahead).toBe("entered");
  });

  it("rejects a comparison date the career cannot reach, and ages outside 60 to 70", () => {
    const career = { ...STATE_PENSION_EXAMPLE, years: 45 };
    expect(validateComparisonDate({ ageYears: 60, ageMonths: 0 }, career).compareAgeYears).toBe("tooLongForAge");
    expect(validateComparisonDate({ ageYears: 58, ageMonths: 0 }, STATE_PENSION_EXAMPLE).compareAgeYears).toBe("tooSmall");
    expect(validateComparisonDate({ ageYears: 71, ageMonths: 0 }, STATE_PENSION_EXAMPLE).compareAgeYears).toBe("tooLarge");
    expect(validateComparisonDate({ ageYears: 70, ageMonths: 4 }, STATE_PENSION_EXAMPLE).compareAgeMonths).toBe("tooLarge");
    expect(validateComparisonDate({ ageYears: Number.NaN, ageMonths: 0 }, STATE_PENSION_EXAMPLE).compareAgeYears).toBe("required");
    const outcome = compareStatePension(STATE_PENSION_EXAMPLE, { ageYears: 58, ageMonths: 0 });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.compareAgeYears).toBe("tooSmall");
  });
});
