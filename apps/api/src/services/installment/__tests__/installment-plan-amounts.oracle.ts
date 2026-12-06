/**
 * This oracle owns the amounts of an installment plan: the total `createInstallmentPlan` and
 * `updateInstallmentPlan` store, the schedule's installment amounts, and whether a total is
 * refused. It owns how a total becomes cents and whether it splits (`totalInCents`,
 * `canSplitInstallments` in `services/installment/installment-split.ts`), and the total's rounding
 * and refusal in `services/installment/installment-plan.service.ts` (`roundCents`, `assertSplittable`).
 *
 * ```ts
 * createInstallmentPlan({ totalAmount: 100, installmentCount: 3 })     // → total 100, 33.33, 33.33, 33.34
 * createInstallmentPlan({ totalAmount: 10.075, installmentCount: 3 })  // → total 10.08 (was 10.07)
 * createInstallmentPlan({ totalAmount: 0.01, installmentCount: 2 })    // → 400 (was a 500 RangeError)
 * createInstallmentPlan({ totalAmount: 0.004, installmentCount: 2 })   // → 400 (was a 500 check violation)
 * ```
 *
 * A plan's total is counted in cents: the total entered, rounded once to the cent, half away from
 * zero on its decimal digits, the way the amount field rounds what a person types. Rounding the
 * double `total * 100` instead rounded 1.005 and 10.075 down but 1234.565 up. The installments
 * split that total: every one but the last is the total divided by the count, rounded down to the
 * cent, and the last takes the rest, so they sum to the total exactly. A total that cannot give
 * every installment a cent is refused as a bad request, never stored or thrown as a server error.
 *
 * The law:
 *
 * - The installments sum to the total. For every total from a ten-thousandth of a unit up to a
 *   million, with up to six decimals, and every count from 2 to 120, creating a plan, or
 *   rescheduling an existing one to that total and count, either stores the total rounded once to
 *   cents (half away from zero) and schedules installments that are the split above, or, when
 *   that total has fewer cents than installments, refuses it with a 400 and leaves the plan as it
 *   was. `installment-split.ts`: "the installments always sum to the total exactly"; the
 *   validator: "A positive purchase total; stored rounded to cents". Decision by nip10 (GitHub
 *   nip10), 2026-12-04: money is rounded once, half away from zero.
 *
 * The model works in integer cents read from the total's digits, never from a float. Histories are a
 * total (whole units and up to six decimals), a count, and whether the plan is created or
 * rescheduled from 100 in 2. Constructed histories reach a total that ties at half a cent, one
 * with fewer cents than installments, and one under half a cent. The driver seeds a household on
 * the in-process database, runs the service, and reads the plan and its schedule back.
 *
 * Limits. Totals in two-decimal currencies; a currency with three decimals or none is outside
 * (the plan counts cents for every currency). The validator's maximum and the dates of the
 * schedule are outside. `splitInstallmentAmounts` is checked through the schedule but not owned:
 * its own guards (a count that is not a positive integer, a total under a cent per installment)
 * protect the backup restore, which builds schedules from a file without the validator.
 */

import { differs, oracleProperty, pass } from '@tanstack/oracles';
import fc from 'fast-check';
import { vi } from 'vitest';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { Installment } from '@entity/Installment';
import { InstallmentPlan } from '@entity/InstallmentPlan';
import { createInstallmentPlan, updateInstallmentPlan } from '@service/installment/installment-plan.service';

/** A total as written: whole units and up to six decimal digits. */
type Expected = { amounts: number[]; total: number } | { refused: true };
interface PlanHistory { count: number; fraction: string; reschedule: boolean; units: number }

const db = useTestDatabase();

const historyArb: fc.Arbitrary<PlanHistory> = fc.record({
  count: fc.oneof({ arbitrary: fc.integer({ max: 12, min: 2 }), weight: 3 }, { arbitrary: fc.integer({ max: 120, min: 2 }), weight: 1 }),
  fraction: fc.oneof(
    { arbitrary: fc.stringMatching(/^\d{0,2}$/), weight: 3 },
    { arbitrary: fc.stringMatching(/^\d{3,6}$/), weight: 2 },
    { arbitrary: fc.stringMatching(/^\d{2}50{0,4}$/), weight: 1 },
  ),
  reschedule: fc.boolean(),
  units: fc.oneof({ arbitrary: fc.constant(0), weight: 1 }, { arbitrary: fc.integer({ max: 9999, min: 0 }), weight: 3 }, { arbitrary: fc.integer({ max: 999_999, min: 0 }), weight: 1 }),
});

const written = (h: PlanHistory) => (h.fraction === '' ? `${h.units}` : `${h.units}.${h.fraction}`);

/** The total in cents, rounded once, half away from zero, on its digits. */
function cents(h: PlanHistory): number {
  const digits = h.fraction.padEnd(3, '0');
  const whole = h.units * 100 + Number(digits.slice(0, 2));
  return digits[2] !== undefined && digits[2] >= '5' ? whole + 1 : whole;
}

/** Positive and not over a million: the totals the validator lets through. */
const accepted = (h: PlanHistory) => /[1-9]/.test(written(h));

const SUMS = 'the installments sum to the total';

oracleProperty<PlanHistory, Expected>({
  calibrations: [
    {
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'total' && typeof o.value === 'number' ? { ...o, value: o.value - 0.01 } : o)),
      history: { constructed: 'a tie at half a cent' },
      law: SUMS,
      name: 'a half-cent tie rounded down',
    },
  ],
  check: (h, observations, expected) => {
    const seen = (checkpoint: string) => observations.find((o) => o.checkpoint === checkpoint)?.value;
    if ('refused' in expected) {
      return differs('refused', SUMS, seen('refused'), 400) ?? (h.reschedule ? differs('kept', SUMS, seen('kept'), { amounts: [50, 50], total: 100 }) : undefined) ?? pass;
    }
    return differs('total', SUMS, seen('total'), expected.total) ?? differs('amounts', SUMS, seen('amounts'), expected.amounts) ?? pass;
  },
  driver: async (h, observe) => {
    try {
      const em = db.em();
      const owner = await seedHousehold(em);
      const context = { tenant: owner.tenant, tenantKey: owner.tenant.tenantKey, user: owner.appuser };
      const base = { accountKey: owner.account.accountKey, description: 'Purchase', purchaseDate: new Date('2026-01-10T00:00:00.000Z') };
      const total = Number(written(h));
      let planKey: number | undefined;
      const stored = async (key: number) => {
        const reader = db.em();
        const plan = await reader.findOneOrFail(InstallmentPlan, { installmentPlanKey: key }, { filters: false });
        const rows = await reader.find(Installment, { deletedAt: null, installmentPlanKey: { installmentPlanKey: key } }, { filters: false, orderBy: { installmentNumber: 'asc' } });
        return { amounts: rows.map((row) => row.amount), total: plan.totalAmount };
      };
      try {
        if (h.reschedule) {
          planKey = (await createInstallmentPlan(em, { ...base, installmentCount: 2, totalAmount: 100 }, context)).installmentPlanKey;
          const plan = await em.findOneOrFail(InstallmentPlan, { installmentPlanKey: planKey }, { populate: ['accountKey'] });
          await updateInstallmentPlan(em, plan, { installmentCount: h.count, totalAmount: total }, context);
        } else {
          planKey = (await createInstallmentPlan(em, { ...base, installmentCount: h.count, totalAmount: total }, context)).installmentPlanKey;
        }
      } catch (error) {
        observe('refused', (error as { status?: number }).status ?? (error as Error).constructor.name);
        // A refused reschedule leaves the plan as it was: 100 in 2.
        if (planKey !== undefined) observe('kept', await stored(planKey));
        return;
      }
      const after = await stored(planKey);
      observe('total', after.total);
      observe('amounts', after.amounts);
    } catch (error) {
      observe('total', { threw: String(error) });
    }
  },
  histories: {
    arbitrary: historyArb.filter(accepted),
    constructed: [
      {
        build: (g: PlanHistory): PlanHistory => ({ ...g, count: 3, fraction: '075', units: 10 }),
        enters: ['a tie at half a cent'],
        name: 'a tie at half a cent',
      },
      {
        build: (g: PlanHistory): PlanHistory => ({ ...g, count: 2, fraction: '01', units: 0 }),
        enters: ['fewer cents than installments'],
        name: 'fewer cents than installments',
      },
      {
        build: (g: PlanHistory): PlanHistory => ({ ...g, count: 2, fraction: '004', units: 0 }),
        enters: ['under half a cent', 'fewer cents than installments'],
        name: 'under half a cent',
      },
    ],
    fixedSeeds: [1, 2],
    measured: ['rescheduled'],
    runs: 40,
    states: ['a tie at half a cent', 'fewer cents than installments', 'under half a cent'],
  },
  id: 'installment plan amounts: the installments sum to the total',
  law: {
    authority:
      'services/installment/installment-split.ts: "the installments always sum to the total exactly"; validators/installment-plan.ts: "A positive purchase total; stored rounded to cents". Decision by nip10 (GitHub nip10), 2026-12-04: money is rounded once, half away from zero.',
    limits: 'Two-decimal currencies. Three- and zero-decimal currencies, the validator maximum, the schedule dates, and splitInstallmentAmounts\' own guards (they protect the backup restore) are outside.',
    statement:
      'For every positive total up to a million with up to six decimals and every count from 2 to 120, creating or rescheduling a plan either stores the total rounded once to cents, half away from zero, with installments that are that total divided by the count rounded down to the cent and the rest on the last, or, when the total has fewer cents than installments, refuses it with a 400.',
  },
  model: (h) => {
    const total = cents(h);
    const base = Math.floor(total / h.count);
    if (base < 1) return { refused: true };
    const last = total - base * (h.count - 1);
    return { amounts: Array.from({ length: h.count }, (_, i) => (i === h.count - 1 ? last : base) / 100), total: total / 100 };
  },
  owns: [
    'src/services/installment/installment-split.ts#totalInCents',
    'src/services/installment/installment-split.ts#canSplitInstallments',
    'src/services/installment/installment-plan.service.ts#roundCents',
    'src/services/installment/installment-plan.service.ts#assertSplittable',
  ],
  reached: (h) => {
    const states: string[] = [];
    const digits = h.fraction.padEnd(3, '0');
    if (/^\d\d50*$/.test(h.fraction) && h.fraction.length >= 3 && digits[2] === '5') states.push('a tie at half a cent');
    if (Math.floor(cents(h) / h.count) < 1) states.push('fewer cents than installments');
    if (cents(h) === 0) states.push('under half a cent');
    if (h.reschedule) states.push('rescheduled');
    return states;
  },
  timeout: 300_000,
});
