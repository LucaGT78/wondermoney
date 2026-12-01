import { describe, expect, it } from "vitest";
import {
  computeAllowance,
  computeAllowancePair,
  workedInYear,
  validateAllowance,
  ALLOWANCE_EXAMPLE,
  type AllowanceInput,
  type AllowancePairInput,
} from "./allowance";
import { PAYROLL_LIMITS, computeWithholdingCents } from "./payroll";

const base: AllowanceInput = { ...ALLOWANCE_EXAMPLE };
const run = (patch: Partial<AllowanceInput>) => {
  const out = computeAllowance({ ...base, ...patch });
  if (!out.ok) throw new Error(JSON.stringify(out.errors));
  return out.result;
};

describe("computeAllowance", () => {
  it("withholds a lump-sum Christmas allowance on its own with the monthly table", () => {
    const r = run({});
    expect(r.total.grossCents).toBe(150_000);
    expect(r.total.withholdingCents).toBe(computeWithholdingCents(150_000, { region: "mainland", status: "single", dependants: 0 }));
    expect(r.total.socialSecurityCents).toBe(16_500);
    expect(r.total.netCents).toBe(150_000 - r.total.withholdingCents - 16_500);
    expect(r.twelfth).toBeNull();
    expect(r.holidayDays).toBeNull();
  });

  it("pays a full-year holiday allowance of one month's pay for 22 days", () => {
    const r = run({ kind: "holiday" });
    expect(r.total.grossCents).toBe(150_000);
    expect(r.holidayDays).toBe(22);
  });

  it("prorates the Christmas allowance by calendar days in the hiring year", () => {
    expect(run({ startDate: "2026-07-01" }).total.grossCents).toBe(Math.round((150_000 * 184) / 365));
    expect(run({ startDate: "2026-01-01" }).total.grossCents).toBe(150_000);
    expect(run({ startDate: "2025-03-10" }).total.grossCents).toBe(150_000);
    expect(run({ startDate: "2026-12-31" }).total.grossCents).toBe(Math.round(150_000 / 365));
  });

  it("gives 2 holiday days per complete month in the hiring year, capped at 20", () => {
    expect(workedInYear("2026-03-15").completeMonths).toBe(9);
    expect(workedInYear("2026-03-01").completeMonths).toBe(10);
    expect(run({ kind: "holiday", startDate: "2026-03-15" }).holidayDays).toBe(18);
    expect(run({ kind: "holiday", startDate: "2026-03-15" }).total.grossCents).toBe(Math.round((150_000 * 18) / 22));
    expect(run({ kind: "holiday", startDate: "2026-01-01" }).holidayDays).toBe(20);
    expect(run({ kind: "holiday", startDate: "2026-12-10" })).toMatchObject({ holidayDays: 0, total: { grossCents: 0, netCents: 0 } });
  });

  it("withholds each twelfth at the effective rate of the whole allowance", () => {
    const r = run({ mode: "twelfths" });
    const lump = run({});
    expect(r.twelfth).toMatchObject({ grossCents: 12_500, payments: 12 });
    expect(r.twelfth!.withholdingCents).toBeGreaterThan(0);
    expect(r.twelfth!.withholdingCents).toBe(Math.round((12_500 * lump.total.withholdingCents) / 150_000));
    expect(Math.abs(r.total.withholdingCents - lump.total.withholdingCents)).toBeLessThanOrEqual(12);
    expect(r.total.grossCents).toBe(150_000);
    expect(r.total.netCents).toBe(150_000 - r.total.withholdingCents - r.total.socialSecurityCents);
  });

  it("takes the rate from the full prorated allowance in a partial year", () => {
    const lump = run({ startDate: "2026-03-15" });
    const r = run({ mode: "twelfths", startDate: "2026-03-15" });
    expect(r.twelfth!.payments).toBe(10);
    expect(r.total.grossCents).toBe(lump.total.grossCents);
    expect(r.twelfth!.withholdingCents).toBe(
      Math.round((r.twelfth!.grossCents * lump.total.withholdingCents) / lump.total.grossCents),
    );
    expect(Math.abs(r.total.withholdingCents - lump.total.withholdingCents)).toBeLessThanOrEqual(10);
  });

  it("uses the dependants, status and region tables", () => {
    const ctx = { region: "madeira", status: "marriedOneEarner", dependants: 3 } as const;
    const r = run({ ...ctx, grossMonthly: 3000 });
    expect(r.total.withholdingCents).toBe(computeWithholdingCents(300_000, ctx));
  });
});

describe("validateAllowance", () => {
  it("rejects empty, zero, huge, fractional dependants and bad or future dates", () => {
    expect(validateAllowance({ ...base, grossMonthly: NaN }).grossMonthly).toBe("required");
    expect(validateAllowance({ ...base, grossMonthly: 0 }).grossMonthly).toBe("tooSmall");
    expect(validateAllowance({ ...base, grossMonthly: 1e9 }).grossMonthly).toBe("tooLarge");
    expect(validateAllowance({ ...base, dependants: 1.5 }).dependants).toBe("whole");
    expect(validateAllowance({ ...base, startDate: "2026-02-30" }).startDate).toBe("invalidDate");
    expect(validateAllowance({ ...base, startDate: "2027-01-02" }).startDate).toBe("afterYear");
    expect(validateAllowance({ ...base, startDate: "" })).toEqual({});
  });
  it("returns errors instead of a result", () => {
    expect(computeAllowance({ ...base, grossMonthly: 0 }).ok).toBe(false);
  });
});

// The annual view of the pair reuses `computeAllowance` for each allowance, so its figures must
// match the two single-allowance results exactly, to the cent.
const pair = (patch: Partial<AllowanceInput>) => {
  const input: AllowancePairInput = { ...base, ...patch };
  const out = computeAllowancePair(input);
  if (!out.ok) throw new Error(JSON.stringify(out.errors));
  return out.result;
};

const pairCases: Array<[string, Partial<AllowanceInput>]> = [
  ["a full year as a lump sum", {}],
  ["a full year in twelfths", { mode: "twelfths" }],
  ["the hiring year", { startDate: "2026-03-15" }],
  ["the hiring year in twelfths", { startDate: "2026-03-15", mode: "twelfths" }],
  ["a start date with no complete month yet", { startDate: "2026-12-10" }],
  ["the smallest salary", { grossMonthly: 0.01 }],
  ["the largest salary", { grossMonthly: PAYROLL_LIMITS.grossMonthly }],
  ["the most dependants in another region", { region: "azores", status: "marriedTwoEarners", dependants: PAYROLL_LIMITS.dependants }],
  ["a salary at the top of the 0% withholding band", { grossMonthly: 920 }],
  ["a salary one cent into the 12.5% withholding band", { grossMonthly: 920.01 }],
  ["a salary at the last withholding band edge", { grossMonthly: 20_221 }],
];

describe("computeAllowancePair", () => {
  it.each(pairCases)("adds the two allowances to the cent (%s)", (_name, patch) => {
    const r = pair(patch);
    const christmas = run({ ...patch, kind: "christmas" });
    const holiday = run({ ...patch, kind: "holiday" });
    // The annual view does not fork the engine: each side is the single-allowance result.
    expect(r.christmas).toEqual(christmas);
    expect(r.holiday).toEqual(holiday);
    expect(r.combined.grossCents).toBe(christmas.total.grossCents + holiday.total.grossCents);
    expect(r.combined.withholdingCents).toBe(christmas.total.withholdingCents + holiday.total.withholdingCents);
    expect(r.combined.socialSecurityCents).toBe(christmas.total.socialSecurityCents + holiday.total.socialSecurityCents);
    expect(r.combined.netCents).toBe(christmas.total.netCents + holiday.total.netCents);
    expect(r.combined.netCents).toBe(
      r.combined.grossCents - r.combined.withholdingCents - r.combined.socialSecurityCents,
    );
  });

  it.each(pairCases)("keeps each allowance's own share of the year (%s)", (_name, patch) => {
    const r = pair(patch);
    expect(r.christmas.proportionBp).toBe(run({ ...patch, kind: "christmas" }).proportionBp);
    expect(r.holiday.proportionBp).toBe(run({ ...patch, kind: "holiday" }).proportionBp);
  });

  it("keeps the year of admission's two different pro-ratings side by side", () => {
    const hiring = pair({ startDate: "2026-03-15" });
    // Christmas by calendar days worked, holiday by 18 of the 22 reference days.
    expect(hiring.christmas.total.grossCents).toBe(Math.round((150_000 * 292) / 365));
    expect(hiring.holiday.holidayDays).toBe(18);
    expect(hiring.holiday.total.grossCents).toBe(Math.round((150_000 * 18) / 22));

    // The 20-day cap and the 22-day reference at the year's own boundaries.
    expect(pair({ startDate: "2026-03-01" }).holiday.holidayDays).toBe(20);
    expect(pair({ startDate: "2026-01-01" }).holiday.holidayDays).toBe(20);
    expect(pair({ startDate: "" }).holiday.holidayDays).toBe(22);
    expect(pair({ startDate: "2025-12-31" }).holiday.holidayDays).toBe(22);

    // No complete month yet: the holiday side is nothing, the Christmas side is not.
    const early = pair({ startDate: "2026-12-10" });
    expect(early.holiday.total).toEqual({ grossCents: 0, withholdingCents: 0, socialSecurityCents: 0, netCents: 0 });
    expect(early.combined.netCents).toBe(early.christmas.total.netCents);
    expect(early.combined.grossCents).toBe(early.christmas.total.grossCents);
  });

  it("gives the regular monthly equivalent for the selected payment schedule", () => {
    const lumps = pair({});
    expect(lumps.monthlyFromTwelfths).toBe(false);
    expect(lumps.monthlyCents).toBe(Math.round(lumps.combined.netCents / 12));

    const twelfths = pair({ mode: "twelfths" });
    expect(twelfths.monthlyFromTwelfths).toBe(true);
    expect(twelfths.monthlyCents).toBe(twelfths.christmas.twelfth!.netCents + twelfths.holiday.twelfth!.netCents);
    // Within a cent of the annual total over the twelve months, from either schedule.
    expect(Math.abs(twelfths.monthlyCents * 12 - twelfths.combined.netCents)).toBeLessThanOrEqual(12);
    expect(Math.abs(lumps.monthlyCents * 12 - lumps.combined.netCents)).toBeLessThanOrEqual(6);

    // A partial year is spread over the twelfths the person is paid, not always twelve.
    expect(pair({ mode: "twelfths", startDate: "2026-03-15" }).christmas.twelfth!.payments).toBe(10);

    // Two cents of allowance round to no monthly equivalent at all.
    const tiny = pair({ grossMonthly: 0.01 });
    expect(tiny.combined.netCents).toBe(2);
    expect(tiny.monthlyCents).toBe(0);
  });

  it("rejects the same inputs as the single-allowance calculators", () => {
    expect(computeAllowancePair({ ...base, grossMonthly: NaN })).toMatchObject({ ok: false, errors: { grossMonthly: "required" } });
    expect(computeAllowancePair({ ...base, grossMonthly: 0 })).toMatchObject({ ok: false, errors: { grossMonthly: "tooSmall" } });
    expect(computeAllowancePair({ ...base, grossMonthly: 1e9 })).toMatchObject({ ok: false, errors: { grossMonthly: "tooLarge" } });
    expect(computeAllowancePair({ ...base, dependants: -1 })).toMatchObject({ ok: false, errors: { dependants: "tooSmall" } });
    expect(computeAllowancePair({ ...base, dependants: 1.5 })).toMatchObject({ ok: false, errors: { dependants: "whole" } });
    expect(computeAllowancePair({ ...base, startDate: "2026-02-30" })).toMatchObject({ ok: false, errors: { startDate: "invalidDate" } });
    expect(computeAllowancePair({ ...base, startDate: "2027-01-02" })).toMatchObject({ ok: false, errors: { startDate: "afterYear" } });
  });
});
