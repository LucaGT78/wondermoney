import { describe, expect, it, vi } from 'vitest';

import type { AttestationCheck } from '@service/auth/app-attest';
import {
  consumeAttestationToken,
  issueAttestationChallenge,
  type PlatformVerifiers,
  SIGNUP_ATTESTATION_LIFETIME_MS,
  signupAttestationClientData,
  type VerificationStore,
  verifyAttestationSubmission,
} from '@service/auth/signup-attestation';

/** better-auth's verification values in memory: consuming deletes, and an expired value reads as none. */
function memoryStore(clock: { now: number }): VerificationStore & { size: () => number } {
  const rows = new Map<string, { expiresAt: Date; value: string }>();
  return {
    consumeVerificationValue: (identifier) => {
      const row = rows.get(identifier);
      rows.delete(identifier);
      return Promise.resolve(row && row.expiresAt.getTime() > clock.now ? { value: row.value } : null);
    },
    createVerificationValue: ({ expiresAt, identifier, value }) => {
      rows.set(identifier, { expiresAt, value });
      return Promise.resolve();
    },
    size: () => rows.size,
  };
}

const EMAIL = 'ana@example.test';
const passing = (): PlatformVerifiers => ({
  android: vi.fn((): Promise<AttestationCheck> => Promise.resolve({ ok: true })),
  ios: vi.fn((): Promise<AttestationCheck> => Promise.resolve({ ok: true })),
});

async function attestedToken(store: VerificationStore, clock: { now: number }, verifiers = passing()) {
  const { challenge } = await issueAttestationChallenge(store, 'ios', new Date(clock.now));
  const outcome = await verifyAttestationSubmission(store, verifiers, { attestation: 'b2s=', challenge, email: EMAIL, keyId: 'a2V5', platform: 'ios' }, new Date(clock.now));
  if (!outcome.ok) throw new Error(`attestation failed: ${outcome.reason}`);
  return outcome.token;
}

describe('sign-up attestation challenges', () => {
  it('passes a genuine attestation of the challenge and address, and the token admits that sign-up once', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const verifiers = passing();
    const { challenge } = await issueAttestationChallenge(store, 'ios', new Date(clock.now));

    const outcome = await verifyAttestationSubmission(store, verifiers, { attestation: 'b2s=', challenge, email: 'Ana@Example.test ', keyId: 'a2V5', platform: 'ios' });

    expect(outcome).toMatchObject({ ok: true });
    // What the app attested: the challenge and the address the sign-up will carry.
    expect(verifiers.ios).toHaveBeenCalledWith(expect.objectContaining({ clientData: signupAttestationClientData(challenge, EMAIL) }));
    const token = outcome.ok ? outcome.token : '';
    await expect(consumeAttestationToken(store, token, EMAIL)).resolves.toBe(true);
    await expect(consumeAttestationToken(store, token, EMAIL)).resolves.toBe(false);
  });

  it('passes an Android integrity token the same way', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const verifiers = passing();
    const { challenge } = await issueAttestationChallenge(store, 'android');

    const outcome = await verifyAttestationSubmission(store, verifiers, { challenge, email: EMAIL, integrityToken: 'token', platform: 'android' });

    expect(outcome).toMatchObject({ ok: true });
    expect(verifiers.android).toHaveBeenCalledWith({ clientData: signupAttestationClientData(challenge, EMAIL), integrityToken: 'token' });
  });

  it('refuses an attestation the platform check rejects (another app, a tampered object) and issues no token', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const { challenge } = await issueAttestationChallenge(store, 'ios');
    const verifiers: PlatformVerifiers = { ios: () => Promise.resolve({ ok: false, reason: 'appId does not match' }) };

    const outcome = await verifyAttestationSubmission(store, verifiers, { attestation: 'b2s=', challenge, email: EMAIL, keyId: 'a2V5', platform: 'ios' });

    expect(outcome).toEqual({ ok: false, reason: 'appId does not match' });
    expect(store.size()).toBe(0);
  });

  it('refuses a replayed challenge, even after a failed first try', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const { challenge } = await issueAttestationChallenge(store, 'ios');
    const submission = { attestation: 'b2s=', challenge, email: EMAIL, keyId: 'a2V5', platform: 'ios' } as const;
    await verifyAttestationSubmission(store, { ios: () => Promise.resolve({ ok: false, reason: 'nonce does not match' }) }, submission);

    const replay = await verifyAttestationSubmission(store, passing(), submission);

    expect(replay).toEqual({ ok: false, reason: 'challenge' });
  });

  it('refuses a challenge that has expired, and one nobody issued', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const { challenge } = await issueAttestationChallenge(store, 'ios', new Date(clock.now));
    clock.now += SIGNUP_ATTESTATION_LIFETIME_MS + 1;

    const expired = await verifyAttestationSubmission(store, passing(), { attestation: 'b2s=', challenge, email: EMAIL, keyId: 'a2V5', platform: 'ios' });
    const unknown = await verifyAttestationSubmission(store, passing(), { attestation: 'b2s=', challenge: 'A'.repeat(43), email: EMAIL, keyId: 'a2V5', platform: 'ios' });

    expect(expired).toEqual({ ok: false, reason: 'challenge' });
    expect(unknown).toEqual({ ok: false, reason: 'challenge' });
  });

  it('refuses a challenge issued for the other platform', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const { challenge } = await issueAttestationChallenge(store, 'android');

    const outcome = await verifyAttestationSubmission(store, passing(), { attestation: 'b2s=', challenge, email: EMAIL, keyId: 'a2V5', platform: 'ios' });

    expect(outcome).toEqual({ ok: false, reason: 'challenge' });
  });

  it('reports a platform service that could not answer as unavailable, and one this server does not check as unsupported', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const first = await issueAttestationChallenge(store, 'android');
    const second = await issueAttestationChallenge(store, 'android');

    const down = await verifyAttestationSubmission(store, { android: () => Promise.resolve({ ok: false, reason: 'down', unavailable: true }) }, { challenge: first.challenge, email: EMAIL, integrityToken: 't', platform: 'android' });
    const unconfigured = await verifyAttestationSubmission(store, {}, { challenge: second.challenge, email: EMAIL, integrityToken: 't', platform: 'android' });

    expect(down).toEqual({ ok: false, reason: 'unavailable' });
    expect(unconfigured).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('admits a sign-up only for the address the token was issued for', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const token = await attestedToken(store, clock);

    await expect(consumeAttestationToken(store, token, 'someone.else@example.test')).resolves.toBe(false);
    // Used up by the refused try too.
    await expect(consumeAttestationToken(store, token, EMAIL)).resolves.toBe(false);
  });

  it('refuses a token that has expired, and one that is not a token', async () => {
    const clock = { now: Date.now() };
    const store = memoryStore(clock);
    const token = await attestedToken(store, clock);
    clock.now += SIGNUP_ATTESTATION_LIFETIME_MS + 1;

    await expect(consumeAttestationToken(store, token, EMAIL)).resolves.toBe(false);
    await expect(consumeAttestationToken(store, 'not-a-token', EMAIL)).resolves.toBe(false);
  });
});
