import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/email/email', () => ({ sendRenderedEmail: vi.fn(() => Promise.resolve()) }));

import { addPartner, type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { DI } from '@app/database/di';
import { Account } from '@entity/Account';
import { Appuser } from '@entity/Appuser';
import { AppuserTenant, HouseholdRole } from '@entity/AppuserTenant';
import { HouseholdInvite, HouseholdInviteStatus } from '@entity/HouseholdInvite';
import { Tenant } from '@entity/Tenant';
import { deleteWonderMoneyAccount } from '@service/account/account-deletion.service';
import { eraseDeletedAccounts } from '@service/privacy/deleted-account-erasure';
import type { RetentionStorage } from '@service/privacy/retention-storage';
import { ERROR_CODE } from '@utils/errors';

import { acceptInviteAsExistingUser, consumeInvite, createHouseholdInvite, validateInviteForEmail } from '../household-invite.service';
import { leaveOrRemoveMember } from '../household-membership.service';

/*
 * A pending invite admits someone into the household as it is when they accept. When the owner's
 * account deletion dissolves the household, nobody may join it any more: its invites are revoked
 * with it, an invite claimed anyway is refused, and thirty days on it is erased. When a member who
 * sent invites leaves, is removed or deletes their account, the invites they sent go with them;
 * the ones the owner and the other managers sent stay.
 */
describe('pending household invites when their household or their sender goes', () => {
  // The erasure relies on the real foreign keys, so the schema comes from the migrations.
  const db = useTestDatabase({ schema: 'migrations' });
  const DAY_MS = 24 * 60 * 60 * 1000;
  const storage: RetentionStorage = { deleteObject: () => Promise.resolve(), filesBucket: () => 'files', isEnabled: () => true };
  let sequence = 0;

  const user = (appuser: Appuser) => db.em().findOneOrFail(Appuser, { appuserKey: appuser.appuserKey }, { filters: false });
  const tenantOf = (household: Household) => db.em().findOneOrFail(Tenant, { tenantKey: household.tenant.tenantKey }, { filters: false });
  const inviteRow = (created: HouseholdInvite) => db.em().findOneOrFail(HouseholdInvite, { householdInviteKey: created.householdInviteKey }, { filters: false });

  async function invite(from: Appuser, role: HouseholdRole, household: Household, email: string, inviteRole: HouseholdRole) {
    const em = db.em();
    const inviter = await em.findOneOrFail(Appuser, { appuserKey: from.appuserKey });
    const tenant = await em.findOneOrFail(Tenant, { tenantKey: household.tenant.tenantKey });
    return createHouseholdInvite(em, inviter, role, tenant, email, inviteRole);
  }

  const statusOf = async (created: HouseholdInvite) => (await inviteRow(created)).status;

  async function deleteAccount(member: Appuser) {
    // Loaded by the manager the deletion's transaction forks from, as the request's own user is.
    const appuser = await DI.em.findOneOrFail(Appuser, { appuserKey: member.appuserKey }, { filters: false });
    await deleteWonderMoneyAccount(appuser, { adminEmail: vi.fn(), authAdmin: { deleteUser: vi.fn() }, sentry: { captureException: vi.fn() } });
  }

  /** Someone who has signed up for the invited address, with no household of their own yet. */
  async function signedUp(household: Household, email: string) {
    const em = db.em();
    const appuser = em.create(Appuser, { currencyKey: household.currency, emailAddress: email, externalUserId: `signup-${++sequence}`, firstName: 'New' }, { partial: true });
    await em.flush();
    return appuser;
  }

  /** An existing user whose own household holds nothing, so they may accept an invite to another one. */
  async function withEmptyHousehold() {
    const home = await seedHousehold(db.em());
    const em = db.em();
    (await em.findOneOrFail(Account, { accountKey: home.account.accountKey }, { filters: false })).deletedAt = new Date();
    await em.flush();
    return home;
  }

  const activeMembershipsIn = (tenantKey: number) => db.em().count(AppuserTenant, { deletedAt: null, recordActive: true, tenantKey: { tenantKey } }, { filters: false });

  /** As if the invite had been sent while the deletion was running: pending in a dissolved household. */
  async function reopen(created: HouseholdInvite) {
    await db.em().getConnection().execute('update household_invite set status = ? where household_invite_key = ?', [HouseholdInviteStatus.PENDING, created.householdInviteKey]);
    return db.em().findOneOrFail(HouseholdInvite, { householdInviteKey: created.householdInviteKey }, { filters: false, populate: ['tenantKey'] });
  }

  describe('when the owner deletes their account', () => {
    async function dissolvedHousehold() {
      const household = await seedHousehold(db.em());
      const admin = await addPartner(db.em(), household, { role: HouseholdRole.ADMIN });
      const existing = await withEmptyHousehold();
      const fromOwner = await invite(household.appuser, HouseholdRole.OWNER, household, `newcomer${++sequence}@example.test`, HouseholdRole.ADMIN);
      const fromAdmin = await invite(admin, HouseholdRole.ADMIN, household, existing.appuser.emailAddress, HouseholdRole.MEMBER);
      await deleteAccount(household.appuser);
      return { admin, existing, fromAdmin, fromOwner, household };
    }

    it('revokes every pending invite of the household, whoever sent it', async () => {
      const { fromAdmin, fromOwner } = await dissolvedHousehold();

      expect(await statusOf(fromOwner)).toBe(HouseholdInviteStatus.REVOKED);
      expect(await statusOf(fromAdmin)).toBe(HouseholdInviteStatus.REVOKED);
    });

    it('lets nobody join through them, at signup or as an existing user', async () => {
      const { existing, fromAdmin, fromOwner, household } = await dissolvedHousehold();
      const newcomer = await signedUp(household, fromOwner.emailAddress);

      await expect(validateInviteForEmail(db.em(), fromOwner.token, fromOwner.emailAddress)).rejects.toMatchObject({ code: ERROR_CODE.INVITE_INVALID });
      await expect(consumeInvite(db.em(), await inviteRow(fromOwner), newcomer))
        .rejects.toMatchObject({ code: ERROR_CODE.INVITE_INVALID });
      await expect(acceptInviteAsExistingUser(db.em(), await user(existing.appuser), await tenantOf(existing), fromAdmin.token))
        .rejects.toMatchObject({ code: ERROR_CODE.INVITE_INVALID });

      expect(await activeMembershipsIn(household.tenant.tenantKey)).toBe(0);
      expect(await activeMembershipsIn(existing.tenant.tenantKey)).toBe(1);
    });

    it('refuses an invite still pending in the dissolved household, on both ways in', async () => {
      const { existing, fromAdmin, fromOwner, household } = await dissolvedHousehold();
      const newcomer = await signedUp(household, fromOwner.emailAddress);

      await expect(consumeInvite(db.em(), await reopen(fromOwner), newcomer)).rejects.toMatchObject({ code: ERROR_CODE.INVITE_INVALID, status: 400 });
      await reopen(fromAdmin);
      await expect(acceptInviteAsExistingUser(db.em(), await user(existing.appuser), await tenantOf(existing), fromAdmin.token))
        .rejects.toMatchObject({ code: ERROR_CODE.INVITE_INVALID, status: 400 });

      expect(await activeMembershipsIn(household.tenant.tenantKey)).toBe(0);
      expect(await activeMembershipsIn(existing.tenant.tenantKey)).toBe(1);
      // A refused claim leaves the invite as it was rather than burning it.
      expect(await statusOf(fromOwner)).toBe(HouseholdInviteStatus.PENDING);
    });

    it('is erased thirty days on, though its invitees tried to join it', async () => {
      const { existing, fromAdmin, fromOwner, household } = await dissolvedHousehold();
      const newcomer = await signedUp(household, fromOwner.emailAddress);
      const signupJoin = await Promise.allSettled([validateInviteForEmail(db.em(), fromOwner.token, fromOwner.emailAddress).then((invite) => consumeInvite(db.em(), invite, newcomer))]);
      const existingJoin = await Promise.allSettled([acceptInviteAsExistingUser(db.em(), await user(existing.appuser), await tenantOf(existing), fromAdmin.token)]);
      expect([...signupJoin, ...existingJoin].map((attempt) => attempt.status)).toEqual(['rejected', 'rejected']);

      const result = await eraseDeletedAccounts({ em: db.em(), now: new Date(Date.now() + 31 * DAY_MS), storage });

      expect(result).toMatchObject({ failed: 0, households: 1, keptHouseholds: 0 });
      const left = await db.em().getConnection().execute('select 1 from tenant where tenant_key = ?', [household.tenant.tenantKey]);
      expect(left).toHaveLength(0);
    });
  });

  describe('when a manager who sent invites goes', () => {
    async function householdWithInvites() {
      const household = await seedHousehold(db.em());
      const leaving = await addPartner(db.em(), household, { role: HouseholdRole.ADMIN });
      const staying = await addPartner(db.em(), household, { role: HouseholdRole.ADMIN });
      const invites = {
        fromLeaving: await invite(leaving, HouseholdRole.ADMIN, household, `planted${++sequence}@example.test`, HouseholdRole.MEMBER),
        fromOwner: await invite(household.appuser, HouseholdRole.OWNER, household, `owner-sent${++sequence}@example.test`, HouseholdRole.VIEWER),
        fromStaying: await invite(staying, HouseholdRole.ADMIN, household, `admin-sent${++sequence}@example.test`, HouseholdRole.MEMBER),
      };
      return { household, invites, leaving };
    }

    const statuses = async (invites: Awaited<ReturnType<typeof householdWithInvites>>['invites']) => ({
      fromLeaving: await statusOf(invites.fromLeaving),
      fromOwner: await statusOf(invites.fromOwner),
      fromStaying: await statusOf(invites.fromStaying),
    });
    const onlyTheirsRevoked = { fromLeaving: HouseholdInviteStatus.REVOKED, fromOwner: HouseholdInviteStatus.PENDING, fromStaying: HouseholdInviteStatus.PENDING };

    it('revokes the invites a removed admin sent, so they cannot come back through one', async () => {
      const { household, invites, leaving } = await householdWithInvites();

      await leaveOrRemoveMember(db.em(), await tenantOf(household), await user(household.appuser), HouseholdRole.OWNER, leaving.appuserKey, { endSessions: () => Promise.resolve() });

      expect(await statuses(invites)).toEqual(onlyTheirsRevoked);
      const comeback = await signedUp(household, invites.fromLeaving.emailAddress);
      await expect(validateInviteForEmail(db.em(), invites.fromLeaving.token, invites.fromLeaving.emailAddress)).rejects.toMatchObject({ code: ERROR_CODE.INVITE_INVALID });
      await expect(consumeInvite(db.em(), await inviteRow(invites.fromLeaving), comeback)).rejects.toBeDefined();
      expect(await activeMembershipsIn(household.tenant.tenantKey)).toBe(2);
    });

    it('revokes the invites of an admin who leaves', async () => {
      const { household, invites, leaving } = await householdWithInvites();

      await leaveOrRemoveMember(db.em(), await tenantOf(household), await user(leaving), HouseholdRole.ADMIN, leaving.appuserKey);

      expect(await statuses(invites)).toEqual(onlyTheirsRevoked);
    });

    it('revokes the invites of an admin who deletes their account', async () => {
      const { invites, leaving } = await householdWithInvites();

      await deleteAccount(leaving);

      expect(await statuses(invites)).toEqual(onlyTheirsRevoked);
    });

    it('revokes the invites of an admin who moves to another household', async () => {
      const { household, invites, leaving } = await householdWithInvites();
      const elsewhere = await seedHousehold(db.em());
      const away = await invite(elsewhere.appuser, HouseholdRole.OWNER, elsewhere, (await user(leaving)).emailAddress, HouseholdRole.MEMBER);
      // Joining from a household needs it to hold nothing.
      await db.em().getConnection().execute('update account set deleted_at = now() where tenant_key = ?', [household.tenant.tenantKey]);

      await acceptInviteAsExistingUser(db.em(), await user(leaving), await tenantOf(household), away.token);

      expect(await statuses(invites)).toEqual(onlyTheirsRevoked);
    });

    it('refuses an invite from someone whose place in the household ended while their request was on its way', async () => {
      const { household, leaving } = await householdWithInvites();
      const em = db.em();
      // The request resolved their role before they were removed.
      const inviter = await em.findOneOrFail(Appuser, { appuserKey: leaving.appuserKey });
      const tenant = await em.findOneOrFail(Tenant, { tenantKey: household.tenant.tenantKey });
      await leaveOrRemoveMember(db.em(), await tenantOf(household), await user(household.appuser), HouseholdRole.OWNER, leaving.appuserKey, { endSessions: () => Promise.resolve() });

      await expect(createHouseholdInvite(em, inviter, HouseholdRole.ADMIN, tenant, `late${++sequence}@example.test`, HouseholdRole.MEMBER))
        .rejects.toMatchObject({ code: ERROR_CODE.HOUSEHOLD_ROLE_REQUIRED, status: 403 });
      expect(await db.em().count(HouseholdInvite, { inviterAppuserKey: { appuserKey: leaving.appuserKey }, status: HouseholdInviteStatus.PENDING }, { filters: false })).toBe(0);
    });
  });
});
