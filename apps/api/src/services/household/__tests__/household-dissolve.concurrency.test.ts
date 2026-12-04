import { randomUUID } from 'node:crypto';

import type { EntityManager } from '@mikro-orm/postgresql';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));

import { type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { DI } from '@app/database/di';
import { Appuser } from '@entity/Appuser';
import { AppuserTenant, HouseholdRole } from '@entity/AppuserTenant';
import { Currency } from '@entity/Currency';
import { HouseholdInvite, HouseholdInviteStatus } from '@entity/HouseholdInvite';
import type { Tenant } from '@entity/Tenant';
import { deleteWonderMoneyAccount } from '@service/account/account-deletion.service';
import { getRef } from '@utils/em-helpers';

import { lockTenant } from '../household-membership.service';

/*
 * Someone joins, or an invite is sent, at the moment the household's owner deletes their account.
 * Every change to who is in a household runs under the household's lock, and the deletion takes
 * that lock before the owner's own record, so the two queue instead of deadlocking: a join still in
 * flight is seen and ended by the deletion, an invite still in flight is revoked with the household,
 * and the dissolved household never keeps a member. Contention needs a real server: PGlite is a
 * single backend (see `pg-test-db.ts`).
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('changing a household while its owner deletes their account', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'] });

  /** Whether another session is waiting on a row lock in this database. */
  async function someoneWaitsOnALock() {
    const rows = await db.em().getConnection().execute<{ n: number }[]>(
      `select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
    );
    return (rows[0]?.n ?? 0) > 0;
  }

  type Step = (tx: EntityManager, tenant: Tenant) => Promise<void>;

  /**
   * A request that takes the household's lock and runs `first`, then, once the owner's deletion has
   * started and either finished or queued behind it, runs `then` and commits. Both outcomes are
   * returned, so a deadlock the server broke shows as a rejection.
   */
  async function deleteOwnerDuring(household: Household, steps: { first?: Step; then?: Step }) {
    let mayGoOn!: () => void;
    const goOn = new Promise<void>((resolve) => { mayGoOn = resolve; });
    let holding!: () => void;
    const holds = new Promise<void>((resolve) => { holding = resolve; });
    const request = db.em().transactional(async (tx) => {
      const tenant = await lockTenant(tx, household.tenant.tenantKey);
      await steps.first?.(tx, tenant);
      holding();
      await goOn;
      await steps.then?.(tx, tenant);
    });
    await holds;

    const owner = await DI.em.findOneOrFail(Appuser, { appuserKey: household.appuser.appuserKey }, { filters: false });
    const progress = { deletionDone: false };
    const deletion = deleteWonderMoneyAccount(owner, { adminEmail: vi.fn(), authAdmin: { deleteUser: vi.fn() }, sentry: { captureException: vi.fn() } })
      .finally(() => { progress.deletionDone = true; });
    for (let tries = 0; tries < 200 && !progress.deletionDone && !(await someoneWaitsOnALock()); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    mayGoOn();
    return Promise.allSettled([request, deletion]);
  }

  const activeMembers = (household: Household) =>
    db.em().count(AppuserTenant, { deletedAt: null, recordActive: true, tenantKey: { tenantKey: household.tenant.tenantKey } }, { filters: false });

  it('ends a membership whose join had not yet committed when the deletion began', async () => {
    const household = await seedHousehold(db.em());
    const em = db.em();
    const newcomer = em.create(Appuser, { currencyKey: getRef(em, Currency, household.currency.currencyKey), emailAddress: `joiner-${randomUUID()}@example.test`, externalUserId: randomUUID(), firstName: 'New' }, { partial: true });
    await em.flush();

    const outcomes = await deleteOwnerDuring(household, {
      first: async (tx, tenant) => {
        tx.create(AppuserTenant, { appuserKey: getRef(tx, Appuser, newcomer.appuserKey), recordActive: true, role: HouseholdRole.ADMIN, tenantKey: tenant }, { partial: true });
        await tx.flush();
      },
    });

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await activeMembers(household)).toBe(0);
  });

  it('revokes an invite the owner sends from another device while their deletion runs', async () => {
    const household = await seedHousehold(db.em());
    const token = randomUUID();

    // The invite is written once the household is locked, as sending one does, and points at its sender.
    const outcomes = await deleteOwnerDuring(household, {
      then: async (tx, tenant) => {
        tx.create(HouseholdInvite, {
          emailAddress: `invited-${randomUUID()}@example.test`, expiresAt: new Date(Date.now() + 86_400_000), inviterAppuserKey: getRef(tx, Appuser, household.appuser.appuserKey),
          role: HouseholdRole.MEMBER, status: HouseholdInviteStatus.PENDING, tenantKey: tenant, token,
        }, { partial: true });
        await tx.flush();
      },
    });

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    expect((await db.em().findOneOrFail(HouseholdInvite, { token }, { filters: false })).status).toBe(HouseholdInviteStatus.REVOKED);
    expect((await db.em().findOneOrFail(Appuser, { appuserKey: household.appuser.appuserKey }, { filters: false })).deletedAt).toBeInstanceOf(Date);
  });
});
