import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { DI } from '@app/database/di';
import { Appuser } from '@entity/Appuser';
import { AppuserTenant, HouseholdRole } from '@entity/AppuserTenant';
import { Currency } from '@entity/Currency';
import { deleteWonderMoneyAccount } from '@service/account/account-deletion.service';
import { getRef } from '@utils/em-helpers';

import { lockTenant } from '../household-membership.service';

/*
 * Someone joins at the moment the household's owner deletes their account. Every way into a
 * household writes the membership under the household's lock, and dissolving it takes the same
 * lock, so a join still in flight is either seen and ended by the deletion or, landing after it,
 * refused: the dissolved household never keeps a member. Contention needs a real server: PGlite is
 * a single backend (see `pg-test-db.ts`).
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('joining a household while its owner deletes their account', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'] });

  /** Whether another session is waiting on a row lock in this database. */
  async function someoneWaitsOnALock() {
    const rows = await db.em().getConnection().execute<{ n: number }[]>(
      `select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
    );
    return (rows[0]?.n ?? 0) > 0;
  }

  it('ends a membership whose join had not yet committed when the deletion began', async () => {
    const household = await seedHousehold(db.em());
    const joiner = db.em();
    const newcomer = joiner.create(Appuser, { currencyKey: getRef(joiner, Currency, household.currency.currencyKey), emailAddress: `joiner-${randomUUID()}@example.test`, externalUserId: randomUUID(), firstName: 'New' }, { partial: true });
    await joiner.flush();

    // A join that holds the household's lock and has written its membership, not yet committed.
    let commitJoin!: () => void;
    const joinMayCommit = new Promise<void>((resolve) => { commitJoin = resolve; });
    let joined!: () => void;
    const membershipWritten = new Promise<void>((resolve) => { joined = resolve; });
    const join = joiner.transactional(async (tx) => {
      const tenant = await lockTenant(tx, household.tenant.tenantKey);
      tx.create(AppuserTenant, { appuserKey: getRef(tx, Appuser, newcomer.appuserKey), recordActive: true, role: HouseholdRole.ADMIN, tenantKey: tenant }, { partial: true });
      await tx.flush();
      joined();
      await joinMayCommit;
    });
    await membershipWritten;

    const owner = await DI.em.findOneOrFail(Appuser, { appuserKey: household.appuser.appuserKey }, { filters: false });
    const progress = { deletionDone: false };
    const deletion = deleteWonderMoneyAccount(owner, { adminEmail: vi.fn(), authAdmin: { deleteUser: vi.fn() }, sentry: { captureException: vi.fn() } })
      .finally(() => { progress.deletionDone = true; });
    // The deletion either finishes on its own or queues behind the join.
    for (let tries = 0; tries < 200 && !progress.deletionDone && !(await someoneWaitsOnALock()); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    commitJoin();
    await Promise.all([join, deletion]);

    expect(await db.em().count(AppuserTenant, { deletedAt: null, recordActive: true, tenantKey: { tenantKey: household.tenant.tenantKey } }, { filters: false })).toBe(0);
  });
});
