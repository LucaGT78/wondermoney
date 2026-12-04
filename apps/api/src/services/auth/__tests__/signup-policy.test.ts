import { describe, expect, it, vi } from 'vitest';

import { OIDC_PROVIDER_ID } from '@service/auth/oidc-provider';

import { isSignupAllowed, resolveSignupMode, signupPolicy } from '../signup-policy';

const INVITE_TOKEN = 'a'.repeat(64);
const OTHER_TOKEN = 'b'.repeat(64);

/**
 * `invites` maps a pending invite's token to its address, as the `household_invite` table would;
 * the doubles answer from it the way the SQL in better-auth.ts does.
 */
const deps = (overrides: { hasAnyUser?: boolean; invites?: Record<string, string>; lockFirstUserSignup?: () => Promise<void> } = {}) => {
  const invites = overrides.invites ?? {};
  return {
    hasAnyUser: vi.fn().mockResolvedValue(overrides.hasAnyUser ?? true),
    hasPendingInvite: vi.fn((email: string) => Promise.resolve(Object.values(invites).includes(email))),
    isPendingInviteFor: vi.fn((token: string, email: string) => Promise.resolve(invites[token] === email)),
    lockFirstUserSignup: vi.fn(overrides.lockFirstUserSignup ?? (() => Promise.resolve())),
  };
};

const PASSWORD = { emailVerified: false } as const;
const withToken = (inviteToken: string) => ({ emailVerified: false, inviteToken });
const PROVIDER_VERIFIED = { emailVerified: true } as const;

describe('resolveSignupMode', () => {
  it('is open unless configured otherwise', () => {
    expect(resolveSignupMode({})).toBe('open');
    expect(resolveSignupMode({ SIGNUP_MODE: 'invite' })).toBe('invite');
    expect(resolveSignupMode({ SIGNUP_MODE: 'closed' })).toBe('closed');
  });

  it('fails closed on a value it does not recognise', () => {
    expect(resolveSignupMode({ SIGNUP_MODE: 'opne' })).toBe('closed');
  });
});

describe('isSignupAllowed', () => {
  it('lets anyone sign up in open mode without touching the lock', async () => {
    const d = deps({ hasAnyUser: false });
    await expect(isSignupAllowed('a@example.com', d, { SIGNUP_MODE: 'open' })).resolves.toBe(true);
    expect(d.hasAnyUser).not.toHaveBeenCalled();
    expect(d.lockFirstUserSignup).not.toHaveBeenCalled();
  });

  it('refuses new accounts in closed mode without taking the first-user lock once a user exists', async () => {
    const d = deps({ hasAnyUser: true });
    await expect(isSignupAllowed('a@example.com', d, { SIGNUP_MODE: 'closed' })).resolves.toBe(false);
    expect(d.lockFirstUserSignup).not.toHaveBeenCalled();
  });

  describe('invite mode', () => {
    const env = { SIGNUP_MODE: 'invite' };
    const invited = () => deps({ invites: { [INVITE_TOKEN]: 'guest@example.com', [OTHER_TOKEN]: 'other@example.com' } });

    it('refuses a password sign-up as an invited address that carries no invite token', async () => {
      await expect(isSignupAllowed('guest@example.com', invited(), env, PASSWORD)).resolves.toBe(false);
      await expect(isSignupAllowed('guest@example.com', invited(), env)).resolves.toBe(false);
    });

    it('admits a password sign-up that carries the invite token sent to that address', async () => {
      await expect(isSignupAllowed('guest@example.com', invited(), env, withToken(INVITE_TOKEN))).resolves.toBe(true);
    });

    it('refuses a password sign-up whose token is unknown or was sent to another address', async () => {
      await expect(isSignupAllowed('guest@example.com', invited(), env, withToken('c'.repeat(64)))).resolves.toBe(false);
      await expect(isSignupAllowed('guest@example.com', invited(), env, withToken(OTHER_TOKEN))).resolves.toBe(false);
    });

    it('refuses an uninvited address whatever it carries', async () => {
      await expect(isSignupAllowed('stranger@example.com', invited(), env, PASSWORD)).resolves.toBe(false);
      await expect(isSignupAllowed('stranger@example.com', invited(), env, withToken(INVITE_TOKEN))).resolves.toBe(false);
      await expect(isSignupAllowed('stranger@example.com', invited(), env, PROVIDER_VERIFIED)).resolves.toBe(false);
    });

    it('admits an invited address that the identity provider verified, without a token', async () => {
      await expect(isSignupAllowed('guest@example.com', invited(), env, PROVIDER_VERIFIED)).resolves.toBe(true);
    });

    it('matches the invite against the normalised address', async () => {
      await expect(isSignupAllowed('  Guest@Example.COM ', invited(), env, withToken(INVITE_TOKEN))).resolves.toBe(true);
      await expect(isSignupAllowed('  Guest@Example.COM ', invited(), env, PROVIDER_VERIFIED)).resolves.toBe(true);
    });
  });

  it('always admits the first account on an empty instance after taking the first-user lock', async () => {
    const d = deps({ hasAnyUser: false });
    await expect(isSignupAllowed('owner@example.com', d, { SIGNUP_MODE: 'closed' })).resolves.toBe(true);
    expect(d.lockFirstUserSignup).toHaveBeenCalledOnce();
    expect(d.hasAnyUser).toHaveBeenCalledTimes(2);
    expect(d.hasPendingInvite).not.toHaveBeenCalled();
  });

  it('refuses the loser of a concurrent first-user race in closed mode', async () => {
    const d = deps();
    d.hasAnyUser.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    await expect(isSignupAllowed('late@example.com', d, { SIGNUP_MODE: 'closed' })).resolves.toBe(false);
    expect(d.lockFirstUserSignup).toHaveBeenCalledOnce();
    expect(d.hasAnyUser).toHaveBeenCalledTimes(2);
  });

  it('falls back to the invite check for the loser of a concurrent first-user race in invite mode', async () => {
    const lateInvitee = deps({ invites: { [INVITE_TOKEN]: 'guest@example.com' } });
    lateInvitee.hasAnyUser.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(isSignupAllowed('guest@example.com', lateInvitee, { SIGNUP_MODE: 'invite' }, withToken(INVITE_TOKEN))).resolves.toBe(true);

    const lateWithoutToken = deps({ invites: { [INVITE_TOKEN]: 'guest@example.com' } });
    lateWithoutToken.hasAnyUser.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(isSignupAllowed('guest@example.com', lateWithoutToken, { SIGNUP_MODE: 'invite' }, PASSWORD)).resolves.toBe(false);
  });
});

const beforeHook = (options: Parameters<typeof signupPolicy>[0]) => {
  const plugin = signupPolicy(options);
  type InitFn = () => {
    options?: {
      databaseHooks?: {
        user?: {
          create?: {
            before?: (user: { email: string; emailVerified?: boolean }, context: unknown) => Promise<unknown>;
          };
        };
      };
    };
  };
  const initialized = (plugin.init as InitFn | undefined)?.();
  const hook = initialized?.options?.databaseHooks?.user?.create?.before;
  if (!hook) throw new Error('Expected user.create.before hook');
  return hook;
};

describe('signupPolicy in invite mode', () => {
  const env = { SIGNUP_MODE: 'invite' };
  const invited = () => deps({ invites: { [INVITE_TOKEN]: 'guest@example.com' } });
  /** The endpoint context of `POST /sign-up/email`, with the request's headers. */
  const passwordSignUp = (headers: Record<string, string> = {}) => ({ headers: new Headers(headers), path: '/sign-up/email' });
  const guest = { email: 'guest@example.com', emailVerified: false };

  it('admits a password sign-up that sends the invite token in x-invite-token', async () => {
    const before = beforeHook({ deps: invited(), env });
    await expect(before(guest, passwordSignUp({ 'x-invite-token': INVITE_TOKEN }))).resolves.toEqual({ data: guest });
  });

  it.each([
    ['no token', {}],
    ['a token that is not an invite', { 'x-invite-token': OTHER_TOKEN }],
  ])('refuses a password sign-up as the invited address with %s', async (_label, headers) => {
    const before = beforeHook({ deps: invited(), env });
    await expect(before(guest, passwordSignUp(headers))).rejects.toMatchObject({ body: { code: 'SIGNUP_DISABLED' }, statusCode: 403 });
  });

  it('refuses a sign-up with no request context, which carries no token', async () => {
    const before = beforeHook({ deps: invited(), env });
    await expect(before(guest, undefined)).rejects.toMatchObject({ body: { code: 'SIGNUP_DISABLED' } });
  });

  it('admits an invited address that the identity provider verified', async () => {
    const before = beforeHook({ deps: invited(), env });
    const verified = { ...guest, emailVerified: true };
    await expect(before(verified, { params: { id: 'google' }, path: '/callback/:id' })).resolves.toEqual({ data: verified });
  });
});

describe('signupPolicy OIDC auto-signup lock coordination', () => {
  const oidcContext = { params: { id: OIDC_PROVIDER_ID }, path: '/callback/:id' };

  it('takes the first-user lock for OIDC auto-signup on an empty closed instance', async () => {
    const d = deps({ hasAnyUser: false });
    const before = beforeHook({ deps: d, env: { SIGNUP_MODE: 'closed' }, oidc: { autoSignup: true } });

    await expect(before({ email: 'sso@example.com' }, oidcContext)).resolves.toEqual({ data: { email: 'sso@example.com' } });
    expect(d.lockFirstUserSignup).toHaveBeenCalledOnce();
  });

  it('skips the first-user lock for OIDC auto-signup once a user already exists', async () => {
    const d = deps({ hasAnyUser: true });
    const before = beforeHook({ deps: d, env: { SIGNUP_MODE: 'closed' }, oidc: { autoSignup: true } });

    await expect(before({ email: 'sso@example.com' }, oidcContext)).resolves.toEqual({ data: { email: 'sso@example.com' } });
    expect(d.lockFirstUserSignup).not.toHaveBeenCalled();
  });
});
