import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
  deleteBetterAuthUser: vi.fn<(userId: string) => Promise<void>>(() => Promise.resolve()),
  sessionCreatedAt: new Date(),
  totpValid: true,
  twoFactorEnabled: false,
}));

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/auth/better-auth', async () => {
  const { mockAuthSession } = await import('@app/__tests__/__helpers__/auth-session-double');
  const base = mockAuthSession();
  return {
    ...base,
    deleteBetterAuthUser: authState.deleteBetterAuthUser,
    getAuthSession: async (headers: Record<string, string | string[] | undefined>) => {
      const session = await base.getAuthSession(headers);
      if (!session) return null;
      return {
        session: { ...session.session, createdAt: authState.sessionCreatedAt },
        user: { ...session.user, twoFactorEnabled: authState.twoFactorEnabled },
      };
    },
    verifyTotpForSession: () => {
      if (!authState.totpValid) return Promise.reject(new Error('invalid code'));
      return Promise.resolve();
    },
  };
});
vi.mock('@service/email/email', () => ({
  sendAccountDeletedConfirmationEmail: vi.fn(() => Promise.resolve({ type: 'sent' })),
  sendAccountDeletedEmail: vi.fn(() => Promise.resolve()),
}));

import { addPartner, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { tenantHttp, useRequestContextEm } from '@app/__tests__/__helpers__/tenant-http';
import { Appuser } from '@entity/Appuser';
import { AppuserTenant, HouseholdRole } from '@entity/AppuserTenant';
import { resetSensitiveSessionTotpFailures, SENSITIVE_SESSION_MAX_AGE_MS } from '@middleware/sensitive-session';
import userRoutes from '@route/user';

describe('DELETE /v1/user/me', () => {
  const db = useTestDatabase();
  useRequestContextEm(db);
  const http = tenantHttp('/v1/user', userRoutes);

  beforeEach(async () => {
    authState.deleteBetterAuthUser.mockClear();
    authState.sessionCreatedAt = new Date();
    authState.totpValid = true;
    authState.twoFactorEnabled = false;
    await resetSensitiveSessionTotpFailures();
  });

  afterEach(async () => {
    await resetSensitiveSessionTotpFailures();
  });

  it('rejects a stale session without deleting the account', async () => {
    const { appuser } = await seedHousehold(db.em());
    authState.sessionCreatedAt = new Date(Date.now() - SENSITIVE_SESSION_MAX_AGE_MS - 60_000);

    const response = await http.as(appuser).delete('/v1/user/me');

    expect(response.status).toBe(403);
    expect(response.body.code).toBe('session_not_fresh');
    expect(authState.deleteBetterAuthUser).not.toHaveBeenCalled();

    const stored = await db.em().fork().findOneOrFail(Appuser, { appuserKey: appuser.appuserKey });
    expect(stored.recordActive).toBe(true);
    expect(stored.deletedAt).toBeNull();
  });

  it('requires a valid TOTP code when two-factor authentication is enabled', async () => {
    const { appuser } = await seedHousehold(db.em());
    const originalExternalId = appuser.externalUserId;
    authState.twoFactorEnabled = true;

    const missing = await http.as(appuser).delete('/v1/user/me');
    expect(missing.status).toBe(403);
    expect(missing.body.code).toBe('totp_required');

    authState.totpValid = false;
    const wrong = await http.as(appuser).delete('/v1/user/me').set('x-totp-code', '000000');
    expect(wrong.status).toBe(403);
    expect(wrong.body.code).toBe('invalid_totp');
    expect(authState.deleteBetterAuthUser).not.toHaveBeenCalled();

    const stillActive = await db.em().fork().findOneOrFail(Appuser, { appuserKey: appuser.appuserKey });
    expect(stillActive.recordActive).toBe(true);

    authState.totpValid = true;
    const deleted = await http.as(appuser).delete('/v1/user/me').set('x-totp-code', '123456');
    expect(deleted.status).toBe(204);
    expect(authState.deleteBetterAuthUser).toHaveBeenCalledWith(originalExternalId);

    const anonymized = await db.em().fork().findOneOrFail(Appuser, { appuserKey: appuser.appuserKey });
    expect(anonymized.recordActive).toBe(false);
    expect(anonymized.deletedAt).toBeInstanceOf(Date);
  });

  it('deletes the account and tears down the owned household for a fresh session without two-factor', async () => {
    const household = await seedHousehold(db.em());
    const partner = await addPartner(db.em(), household, { role: HouseholdRole.MEMBER });
    const originalExternalId = household.appuser.externalUserId;

    const response = await http.as(household.appuser).delete('/v1/user/me');

    expect(response.status).toBe(204);
    expect(authState.deleteBetterAuthUser).toHaveBeenCalledWith(originalExternalId);

    const em = db.em().fork();
    const owner = await em.findOneOrFail(Appuser, { appuserKey: household.appuser.appuserKey });
    expect(owner.recordActive).toBe(false);
    expect(owner.deletedAt).toBeInstanceOf(Date);

    const partnerMembership = await em.findOneOrFail(
      AppuserTenant,
      { appuserKey: { appuserKey: partner.appuserKey }, tenantKey: { tenantKey: household.tenant.tenantKey } },
      { filters: false },
    );
    expect(partnerMembership.recordActive).toBe(false);
    expect(partnerMembership.deletedAt).toBeInstanceOf(Date);
  });
});
