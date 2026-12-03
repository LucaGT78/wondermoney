import { describe, expect, it } from "vitest";
import { computeRecibosVerdes, RECIBOS_VERDES_EXAMPLE, recibosVerdesSchedule } from "./recibosVerdes";

const calculate = (patch: Partial<typeof RECIBOS_VERDES_EXAMPLE> = {}) => {
  const calculation = computeRecibosVerdes({ ...RECIBOS_VERDES_EXAMPLE, ...patch });
  if (!calculation.ok) throw new Error(JSON.stringify(calculation.errors));
  return calculation.result;
};

describe("2026 quarterly Recibos Verdes contributions", () => {
  it("reproduces the ISS service example and reserves three rounded payments", () => {
    expect(calculate()).toMatchObject({ relevantCents: 420000, baseCents: 140000, monthlyCents: 29960, reserveCents: 29960, totalCents: 89880 });
  });
  it("weights goods and declared hospitality at 20%, including mixed income", () => {
    expect(calculate({ services: 0, goods: 6000 }).monthlyCents).toBe(8560);
    expect(calculate({ services: 3000, goods: 3000 }).monthlyCents).toBe(19260);
  });
  it("uses 25.2% for sole traders without changing the income coefficient", () => {
    expect(calculate({ category: "soleTrader" }).monthlyCents).toBe(35280);
  });
  it("applies the €20 minimum, the 12 IAS cap, and 5% adjustment steps", () => {
    expect(calculate({ services: 0 }).monthlyCents).toBe(2000);
    expect(calculate({ services: 1 }).monthlyCents).toBe(2000);
    expect(calculate({ services: 60000 }).baseCents).toBe(644556);
    expect(calculate({ services: 60000, adjustment: 25 }).monthlyCents).toBe(137935);
    expect(calculate({ adjustment: -25 }).monthlyCents).toBe(22470);
    expect(calculate({ adjustment: 25 }).monthlyCents).toBe(37450);
  });
  it("applies the eligible employment excess and €5 disregard instead of the €20 floor", () => {
    expect(calculate({ situation: "employment" }).monthlyCents).toBe(0);
    expect(calculate({ services: 24000, situation: "employment" }).monthlyCents).toBe(73862);
    expect(calculate({ services: 9300, situation: "employment" }).monthlyCents).toBe(0);
    expect(calculate({ services: 9308.1, situation: "employment" }).monthlyCents).toBe(500);
  });
  it.each(["initial", "pension", "lowIncome"] as const)("shows a confirmed %s scenario as zero without removing the ordinary comparison", (situation) => {
    expect(calculate({ situation })).toMatchObject({ monthlyCents: 0, reserveCents: 0, ordinaryCents: 29960 });
  });
  it.each([NaN, Infinity, -1, 1000001])("rejects invalid receipts %s without a plausible output", (services) => {
    expect(computeRecibosVerdes({ ...RECIBOS_VERDES_EXAMPLE, services }).ok).toBe(false);
  });
  it("rejects unsupported years, declaration months, enum values and adjustment steps", () => {
    for (const patch of [{ year: 2027 }, { declarationMonth: 2 }, { adjustment: 7 }, { adjustment: 30 }, { situation: "unknown" }, { category: "unknown" }, { situation: "employment", adjustment: 5 }]) {
      expect(computeRecibosVerdes({ ...RECIBOS_VERDES_EXAMPLE, ...patch } as typeof RECIBOS_VERDES_EXAMPLE).ok).toBe(false);
    }
  });
});

describe("reporting, contribution and payment periods", () => {
  it.each([1, 4, 7, 10])("keeps declaration month %s separate from the next month's payment", (month) => {
    const schedule = recibosVerdesSchedule(2026, month);
    expect(schedule.payments.map((entry) => entry.contributionMonth)).toEqual([month, month + 1, month + 2]);
    expect(schedule.payments.map((entry) => entry.paymentMonth)).toEqual([month + 1, month + 2, month === 10 ? 1 : month + 3]);
    expect(schedule.payments.every((entry) => entry.fromDay === 10 && entry.toDay === 20)).toBe(true);
  });
  it("reports the preceding year in January and pays December in the following January", () => {
    expect(recibosVerdesSchedule(2026, 1)).toMatchObject({ incomeYear: 2025, incomeFromMonth: 10, incomeToMonth: 12 });
    expect(recibosVerdesSchedule(2026, 10).payments[2]).toMatchObject({ contributionYear: 2026, contributionMonth: 12, paymentYear: 2027, paymentMonth: 1 });
  });
});
