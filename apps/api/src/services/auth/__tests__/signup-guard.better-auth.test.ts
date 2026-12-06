import { createHash, randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The real better-auth, against a real database built from the migrations, with sign-up protection
// configured the way the hosted instance will run it once the attesting app build is out. Its
// configuration is read when the module is first imported, so it is imported once the test
// database and the settings exist.
vi.unmock('@service/auth/better-auth');

const PACKAGE = 'org.example.money';
const CLOUD_PROJECT = '123456789012';

// No test can mint an attestation Apple signs over a fresh challenge (app-attest.test.ts runs the
// real check on recorded ones), so the device is simulated: its "attestation" is the SHA-256 of the
// client data it was asked to attest, which is what Apple's nonce commits to.
vi.mock('@service/auth/app-attest', () => ({
  verifyAppAttestation: (_config: unknown, input: { attestation: string; clientData: string }) =>
    input.attestation === createHash('sha256').update(input.clientData).digest('base64')
      ? { ok: true }
      : { ok: false, reason: 'nonce does not match' },
}));

// Google's decodeIntegrityToken, simulated: the "token" is shaped like a compact JWE whose
// ciphertext is the verdict itself, as base64url JSON. The service account key file is never
// read (the path below is mounted nowhere), as on a worker.
vi.mock('@service/auth/play-integrity', async (importOriginal) => ({
  ...await importOriginal<object>(),
  googleIntegrityTokenDecoder: () => (_packageName: string, token: string) => {
    try {
      return Promise.resolve({ status: 'decoded', verdict: JSON.parse(Buffer.from(token.split('.')[3] ?? '', 'base64url').toString()) });
    } catch {
      return Promise.resolve({ status: 'invalid' });
    }
  },
}));

const integrityTokenFor = (verdict: object): string =>
  ['eyJhbGciOiJBMjU2S1ciLCJlbmMiOiJBMjU2R0NNIn0', 'a'.repeat(54), 'b'.repeat(16), Buffer.from(JSON.stringify(verdict)).toString('base64url'), 'c'.repeat(22)].join('.');

import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { integrityRequestHash } from '@service/auth/play-integrity';
import { SIGNUP_ATTESTATION_LIFETIME_MS, signupAttestationClientData } from '@service/auth/signup-attestation';

type BetterAuthModule = typeof import('@service/auth/better-auth');

const APP_ORIGIN = 'https://app.example.test';
const PASSWORD = 'correct horse battery staple';

describe.runIf(process.env['TEST_POSTGRES_URL'])('sign-up protection in better-auth (reCAPTCHA on, app attestation required)', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'], schema: 'migrations' });
  let auth: BetterAuthModule;
  let app: express.Express;
  const siteverify = vi.fn();

  beforeAll(async () => {
    const server = new URL(process.env['TEST_POSTGRES_URL'] ?? '');
    Object.assign(process.env, {
      BETTER_AUTH_SECRET: 'signup-guard-test-secret-0123456789abcdef',
      DB_DATABASE: String(db.orm.config.get('dbName')),
      DB_HOST: server.hostname,
      DB_PASSWORD: decodeURIComponent(server.password),
      DB_PORT: server.port || '5432',
      DB_USERNAME: decodeURIComponent(server.username),
    });
    for (const [key, value] of Object.entries({
      ANDROID_APP_PACKAGE: PACKAGE,
      IOS_APP_BUNDLE_ID: 'org.example.money',
      IOS_APP_TEAM_ID: 'ABCDE12345',
      PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: CLOUD_PROJECT,
      PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE: '/run/secrets/play-integrity.json',
      RECAPTCHA_SECRET_KEY: 'recaptcha-secret',
      SIGNUP_APP_ATTESTATION_REQUIRED: 'true',
      // The web app on its own hostname and on a www one.
      SIGNUP_RECAPTCHA_ALLOWED_HOSTNAMES: 'app.example.test, www.example.test',
      SIGNUP_RECAPTCHA_ENABLED: 'true',
    })) {
      vi.stubEnv(key, value);
    }
    auth = await import('@service/auth/better-auth');
    app = express();
    app.all('/api/auth/*splat', auth.authHandler);
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await auth.closeBetterAuthPool();
  });

  beforeEach(() => {
    // Google's siteverify: a token named `human` passes with a good score for the signup action,
    // issued on app.example.test; `human@<hostname>` the same, issued on that hostname.
    siteverify.mockImplementation((_url: string, init?: RequestInit) => {
      const [name, hostname = 'app.example.test'] = (new URLSearchParams(String(init?.body)).get('response') ?? '').split('@');
      return Promise.resolve(new Response(JSON.stringify(name === 'human'
        ? { action: 'signup', challenge_ts: new Date().toISOString(), hostname, score: 0.9, success: true }
        : { 'error-codes': ['invalid-input-response'], success: false }), { headers: { 'content-type': 'application/json' } }));
    });
    vi.stubGlobal('fetch', siteverify);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    siteverify.mockReset();
  });

  const userExists = async (email: string) => {
    const rows = await db.em().getConnection().execute<{ id: string }[]>('select id from better_auth."user" where email = ?', [email]);
    return rows.length > 0;
  };

  const webSignUp = (email: string, captchaToken?: string) => {
    const call = request(app).post('/api/auth/sign-up/email').set('Origin', APP_ORIGIN);
    return (captchaToken ? call.set('x-captcha-response', captchaToken) : call).send({ email, name: 'ana', password: PASSWORD });
  };

  /** What the Expo client sends: no browser `Origin`, its scheme as `expo-origin`. */
  const appRequest = (path: string) => request(app).post(`/api/auth${path}`).set('expo-origin', 'wondermoney://');
  const appSignUp = (email: string, attestationToken?: string) => {
    const call = appRequest('/sign-up/email');
    return (attestationToken ? call.set('x-app-attestation', attestationToken) : call).send({ email, name: 'ana', password: PASSWORD });
  };

  const challengeFor = async (platform: 'android' | 'ios') => {
    const response = await appRequest('/app-attestation/challenge').send({ platform });
    expect(response.status).toBe(200);
    return response.body as { challenge: string; cloudProjectNumber?: string; expiresAt: string };
  };

  /** A genuine iPhone attesting the challenge for `email`. */
  const iosAttestation = (challenge: string, email: string) => ({
    attestation: createHash('sha256').update(signupAttestationClientData(challenge, email)).digest('base64'),
    challenge,
    email,
    keyId: 'a2V5LWlk',
    platform: 'ios',
  });

  /** A Play-recognized build on a certified device, asking for a token over the client data. */
  const androidAttestation = (challenge: string, email: string, overrides: { packageName?: string } = {}) => ({
    challenge,
    email,
    integrityToken: integrityTokenFor({
      appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED', packageName: overrides.packageName ?? PACKAGE },
      deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
      requestDetails: { requestHash: integrityRequestHash(signupAttestationClientData(challenge, email)), requestPackageName: overrides.packageName ?? PACKAGE, timestampMillis: String(Date.now()) },
    }),
    platform: 'android',
  });

  it('refuses a web sign-up without a captcha token, and one whose token Google rejects, creating no account', async () => {
    const email = `${randomUUID()}@example.test`;

    const missing = await webSignUp(email);
    const rejected = await webSignUp(email, 'bot');

    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ code: 'MISSING_RESPONSE' });
    expect(rejected.status).toBe(403);
    expect(await userExists(email)).toBe(false);
  });

  it('creates the account for a web sign-up with a verified captcha token', async () => {
    const email = `${randomUUID()}@example.test`;

    const response = await webSignUp(email, 'human');

    expect(response.status).toBe(200);
    expect(await userExists(email)).toBe(true);
  });

  it('accepts a captcha token from each hostname the operator lists, and from no other', async () => {
    const www = `${randomUUID()}@example.test`;
    const elsewhere = `${randomUUID()}@example.test`;

    const fromWww = await webSignUp(www, 'human@www.example.test');
    const fromElsewhere = await webSignUp(elsewhere, 'human@elsewhere.example.test');

    expect(fromWww.status).toBe(200);
    expect(fromElsewhere.status).toBe(403);
    expect(fromElsewhere.body).toMatchObject({ code: 'VERIFICATION_FAILED' });
    expect(await userExists(elsewhere)).toBe(false);
  });

  it('signs up from an iPhone that attests the challenge for its address', async () => {
    const email = `${randomUUID()}@example.test`;
    const { challenge } = await challengeFor('ios');

    const verified = await appRequest('/app-attestation/verify').send(iosAttestation(challenge, email));
    expect(verified.status).toBe(200);
    const signUp = await appSignUp(email, (verified.body as { token: string }).token);

    expect(signUp.status).toBe(200);
    expect(await userExists(email)).toBe(true);
    expect(siteverify).not.toHaveBeenCalled();
  });

  it('signs up from an Android phone with a Play Integrity verdict, after preparing for the linked Cloud project', async () => {
    const email = `${randomUUID()}@example.test`;
    const { challenge, cloudProjectNumber } = await challengeFor('android');
    expect(cloudProjectNumber).toBe(CLOUD_PROJECT);

    const verified = await appRequest('/app-attestation/verify').send(androidAttestation(challenge, email));
    expect(verified.status).toBe(200);
    const signUp = await appSignUp(email, (verified.body as { token: string }).token);

    expect(signUp.status).toBe(200);
    expect(await userExists(email)).toBe(true);
    // Counted against the day's Play Integrity limit, in a row every API process shares.
    const [counted] = await db.em().getConnection().execute<{ value: string }[]>(
      'select value from better_auth.verification where id = ?',
      [`signup-attestation-decodes:${new Date().toISOString().slice(0, 10)}`],
    );
    expect(Number(counted?.value)).toBeGreaterThanOrEqual(1);
  });

  it('gives each address a few Android checks an hour, and sends Google nothing past them', async () => {
    const fromAddress = (path: string) => appRequest(path).set('x-wondermoney-client-ip', '198.51.100.77');
    const decodesToday = async () => {
      const [row] = await db.em().getConnection().execute<{ value: string }[]>(
        'select value from better_auth.verification where id = ?',
        [`signup-attestation-decodes:${new Date().toISOString().slice(0, 10)}`],
      );
      return Number(row?.value ?? 0);
    };
    const check = async () => {
      const email = `${randomUUID()}@example.test`;
      const { challenge } = (await fromAddress('/app-attestation/challenge').send({ platform: 'android' })).body as { challenge: string };
      return fromAddress('/app-attestation/verify').send(androidAttestation(challenge, email));
    };

    for (let i = 0; i < 5; i += 1) expect((await check()).status).toBe(200);
    const decodedBefore = await decodesToday();
    const refused = await check();

    expect(refused.status).toBe(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(await decodesToday()).toBe(decodedBefore);
    // Another address still checks.
    const email = `${randomUUID()}@example.test`;
    const { challenge } = await challengeFor('android');
    expect((await appRequest('/app-attestation/verify').set('x-wondermoney-client-ip', '198.51.100.78').send(androidAttestation(challenge, email))).status).toBe(200);
  });

  it('sends Google nothing that is not shaped like an integrity token', async () => {
    const email = `${randomUUID()}@example.test`;
    const { challenge } = await challengeFor('android');

    const verified = await appRequest('/app-attestation/verify').send({ ...androidAttestation(challenge, email), integrityToken: 'not-a-token' });

    expect(verified.status).toBe(403);
  });

  it('refuses another app\'s integrity verdict', async () => {
    const email = `${randomUUID()}@example.test`;
    const { challenge } = await challengeFor('android');

    const verified = await appRequest('/app-attestation/verify').send(androidAttestation(challenge, email, { packageName: 'org.example.other' }));

    expect(verified.status).toBe(403);
    expect(verified.body).toMatchObject({ code: 'APP_ATTESTATION_FAILED' });
  });

  it('refuses a replayed challenge', async () => {
    const email = `${randomUUID()}@example.test`;
    const { challenge } = await challengeFor('ios');
    await appRequest('/app-attestation/verify').send(iosAttestation(challenge, email));

    const replay = await appRequest('/app-attestation/verify').send(iosAttestation(challenge, email));

    expect(replay.status).toBe(403);
  });

  it('refuses a challenge attested after it expired', async () => {
    const email = `${randomUUID()}@example.test`;
    const { challenge } = await challengeFor('ios');
    vi.useFakeTimers({ now: Date.now() + SIGNUP_ATTESTATION_LIFETIME_MS + 1000, toFake: ['Date'] });

    const late = await appRequest('/app-attestation/verify').send(iosAttestation(challenge, email));

    expect(late.status).toBe(403);
  });

  it('refuses an attestation of the challenge for another address', async () => {
    const { challenge } = await challengeFor('ios');
    const attested = iosAttestation(challenge, 'someone.else@example.test');

    const verified = await appRequest('/app-attestation/verify').send({ ...attested, email: `${randomUUID()}@example.test` });

    expect(verified.status).toBe(403);
  });

  it('refuses an app sign-up with no attestation token, or one earned for another address, creating no account', async () => {
    const email = `${randomUUID()}@example.test`;
    const other = `${randomUUID()}@example.test`;
    const { challenge } = await challengeFor('ios');
    const verified = await appRequest('/app-attestation/verify').send(iosAttestation(challenge, other));

    const without = await appSignUp(email);
    const borrowed = await appSignUp(email, (verified.body as { token: string }).token);

    expect(without.status).toBe(403);
    expect(without.body).toMatchObject({ code: 'APP_ATTESTATION_REQUIRED' });
    expect(borrowed.status).toBe(403);
    expect(await userExists(email)).toBe(false);
  });

  it('refuses a token used a second time', async () => {
    const email = `${randomUUID()}@example.test`;
    const { challenge } = await challengeFor('ios');
    const verified = await appRequest('/app-attestation/verify').send(iosAttestation(challenge, email));
    const token = (verified.body as { token: string }).token;
    await appSignUp(email, token);
    await db.em().getConnection().execute('delete from better_auth."user" where email = ?', [email]);

    const again = await appSignUp(email, token);

    expect(again.status).toBe(403);
    expect(await userExists(email)).toBe(false);
  });

  it('leaves the server\'s own sign-ups (seeds, tests) alone', async () => {
    const email = `${randomUUID()}@example.test`;

    await auth.createBetterAuthUser({ email, password: PASSWORD });

    expect(await userExists(email)).toBe(true);
  });
});
