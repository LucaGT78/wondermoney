import { describe, expect, it, vi } from 'vitest';

import { OIDC_PROVIDER_ID } from '@service/auth/oidc-provider';

import { isSignupAllowed, resolveSignupMode, signupPolicy } from '../signup-policy';

const deps = (overrides: { hasAnyUser?: boolean; hasPendingInvite?: boolean; lockFirstUserSignup?: () => Promise<void> } = {}) => ({
  hasAnyUser: vi.fn().mockResolvedValue(overrides.hasAnyUser ?? true),
  hasPendingInvite: vi.fn().mockResolvedValue(overrides.hasPendingInvite ?? false),
  lockFirstUserSignup: vi.fn(overrides.lockFirstUserSignup ?? (() => Promise.resolve())),
});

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

  it('admits only an email with a pending household invite in invite mode', async () => {
    await expect(isSignupAllowed('a@example.com', deps({ hasPendingInvite: true }), { SIGNUP_MODE: 'invite' })).resolves.toBe(true);
    await expect(isSignupAllowed('a@example.com', deps({ hasPendingInvite: false }), { SIGNUP_MODE: 'invite' })).resolves.toBe(false);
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

  it('falls back to invite check for the loser of a concurrent first-user race in invite mode', async () => {
    const invited = deps({ hasPendingInvite: true });
    invited.hasAnyUser.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(isSignupAllowed('guest@example.com', invited, { SIGNUP_MODE: 'invite' })).resolves.toBe(true);
    expect(invited.hasPendingInvite).toHaveBeenCalledWith('guest@example.com');

    const uninvited = deps({ hasPendingInvite: false });
    uninvited.hasAnyUser.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(isSignupAllowed('stranger@example.com', uninvited, { SIGNUP_MODE: 'invite' })).resolves.toBe(false);
    expect(uninvited.hasPendingInvite).toHaveBeenCalledWith('stranger@example.com');
  });

  it('checks the invite against the normalised address', async () => {
    const d = deps({ hasPendingInvite: true });
    await isSignupAllowed('  Person@Example.COM ', d, { SIGNUP_MODE: 'invite' });
    expect(d.hasPendingInvite).toHaveBeenCalledWith('person@example.com');
  });
});

describe('signupPolicy OIDC auto-signup lock coordination', () => {
  const beforeHook = (options: Parameters<typeof signupPolicy>[0]) => {
    const plugin = signupPolicy(options);
    type InitFn = () => {
      options?: {
        databaseHooks?: {
          user?: {
            create?: {
              before?: (user: { email: string }, context: unknown) => Promise<unknown>;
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
