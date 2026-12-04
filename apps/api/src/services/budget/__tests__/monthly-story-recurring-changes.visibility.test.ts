import type { EntityManager } from '@mikro-orm/postgresql';
import { describe, expect, it, vi } from 'vitest';

import { addAccount, addPartner, addShare, type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import type { Account } from '@entity/Account';
import { RecurringOccurrence } from '@entity/RecurringOccurrence';
import { RecurringSeries } from '@entity/RecurringSeries';
import { RecurringSeriesStatus } from '@service/recurring/recurring-types';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));

import { computeMonthlyRecurringChanges } from '../monthly-story-recurring-changes';

const JULY = { end: new Date('2026-08-01T00:00:00Z'), start: new Date('2026-07-01T00:00:00Z') };
const MID_JULY = new Date('2026-07-15T12:00:00Z');

async function addNewSeries(em: EntityManager, household: Household, displayName: string, account: Account | null) {
  const series = em.create(RecurringSeries, {
    accountKey: account ?? undefined,
    displayName,
    firstSeenAt: MID_JULY,
    normalizedMerchantKey: displayName.toLowerCase(),
    status: RecurringSeriesStatus.confirmed,
    tenantKey: household.tenant,
  }, { partial: true });
  em.create(RecurringOccurrence, { amount: 9.99, occurrenceDate: MID_JULY, recurringSeriesKey: series }, { partial: true });
  await em.flush();
  return series;
}

/*
 * The monthly story's recurring changes are read in the worker, where the tenant filter is not
 * armed: the query itself has to keep another member's private account out, as the API would.
 */
describe('monthly story recurring changes, as one member sees them', () => {
  const db = useTestDatabase();

  async function household() {
    const em = db.em();
    const seeded = await seedHousehold(em);
    const partner = await addPartner(em, seeded);
    const ownerPrivate = await addAccount(em, seeded, { isPrivate: true, name: 'Owner private' });
    const ownerSharedWithPartner = await addAccount(em, seeded, { isPrivate: true, name: 'Owner private, shared' });
    await addShare(em, seeded, ownerSharedWithPartner, partner);
    const partnerPrivate = await addAccount(em, seeded, { isPrivate: true, name: 'Partner private', owner: partner });
    await addNewSeries(em, seeded, 'Household stream', seeded.account);
    await addNewSeries(em, seeded, 'Owner private stream', ownerPrivate);
    await addNewSeries(em, seeded, 'Shared private stream', ownerSharedWithPartner);
    await addNewSeries(em, seeded, 'Partner private stream', partnerPrivate);
    await addNewSeries(em, seeded, 'Accountless stream', null);
    return { partner, seeded };
  }

  const names = (changes: { displayName: string }[]) => changes.map((change) => change.displayName).sort();

  it('leaves out a series on another member\'s private account that is not shared with the reader', async () => {
    const { partner, seeded } = await household();

    const changes = await computeMonthlyRecurringChanges(db.em(), seeded.tenant.tenantKey, partner.appuserKey, JULY);

    expect(names(changes)).toEqual(['Accountless stream', 'Household stream', 'Partner private stream', 'Shared private stream']);
  });

  it('keeps every series of the reader\'s own private accounts, and none of the other member\'s private ones', async () => {
    const { seeded } = await household();

    const changes = await computeMonthlyRecurringChanges(db.em(), seeded.tenant.tenantKey, seeded.appuser.appuserKey, JULY);

    expect(names(changes)).toEqual(['Accountless stream', 'Household stream', 'Owner private stream', 'Shared private stream']);
  });

  it('reads nothing from another household', async () => {
    const { seeded } = await household();
    const other = await seedHousehold(db.em());

    await expect(computeMonthlyRecurringChanges(db.em(), other.tenant.tenantKey, other.appuser.appuserKey, JULY)).resolves.toEqual([]);
    expect(names(await computeMonthlyRecurringChanges(db.em(), seeded.tenant.tenantKey, seeded.appuser.appuserKey, JULY))).toHaveLength(4);
  });
});
