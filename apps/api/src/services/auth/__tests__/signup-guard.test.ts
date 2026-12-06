import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SIGNUP_GUARD_OFF, type SignupGuardConfiguration } from '@config/signup-guard';
import {
  issueAttestationChallenge,
  type PlatformVerifiers,
  type VerificationStore,
  verifyAttestationSubmission,
} from '@service/auth/signup-attestation';
import { signupGuard, type SignupGuardContext } from '@service/auth/signup-guard';

/*
 * The sign-up check as better-auth runs it: `onRequest` on the incoming request, before the
 * endpoint. A response means refused; nothing means the sign-up goes on. reCAPTCHA is better-auth's
 * own captcha plugin, talking to a stubbed `siteverify`.
 */

function memoryStore(): VerificationStore {
  const rows = new Map<string, { expiresAt: Date; value: string }>();
  return {
    consumeVerificationValue: (identifier) => {
      const row = rows.get(identifier);
      rows.delete(identifier);
      return Promise.resolve(row && row.expiresAt.getTime() > Date.now() ? { value: row.value } : null);
    },
    createVerificationValue: ({ expiresAt, identifier, value }) => {
      rows.set(identifier, { expiresAt, value });
      return Promise.resolve();
    },
  };
}

const RECAPTCHA_ON: SignupGuardConfiguration = { ...SIGNUP_GUARD_OFF, recaptcha: { secretKey: 'recaptcha-secret' } };
const EMAIL = 'ana@example.test';
const passingVerifiers: PlatformVerifiers = { android: () => Promise.resolve({ ok: true }), ios: () => Promise.resolve({ ok: true }) };

/** Google's siteverify answer for any token: a v3 verdict with this score and action. */
function signUpRequest({ email = EMAIL, headers = {}, path = '/api/auth/sign-up/email' }: { email?: string; headers?: Record<string, string>; path?: string } = {}): Request {
  return new Request(`https://api.example.test${path}`, {
    body: JSON.stringify({ email, name: 'ana', password: 'correct horse battery staple' }),
    headers: { 'content-type': 'application/json', ...headers },
    method: 'POST',
  });
}

function siteverifyAnswers(verdict: { action?: string; score?: number; success?: boolean }) {
  const fetchMock = vi.fn((_url: string | URL, _init?: RequestInit) => Promise.resolve(new Response(
    JSON.stringify({ action: 'signup', challenge_ts: new Date().toISOString(), hostname: 'app.example.test', score: 0.9, success: true, ...verdict }),
    { headers: { 'content-type': 'application/json' } },
  )));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const BROWSER = { origin: 'https://app.example.test' };
const APP = { 'expo-origin': 'wondermoney://' };

describe('sign-up guard', () => {
  let store: VerificationStore;
  let context: SignupGuardContext & { logger: { error: () => void } };

  beforeEach(() => {
    store = memoryStore();
    context = { internalAdapter: store, logger: { error: vi.fn() }, options: { basePath: '/api/auth' } };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const check = async (config: SignupGuardConfiguration, request: Request, verifiers = passingVerifiers) => {
    const plugin = signupGuard({ config, verifiers });
    const result = await plugin.onRequest?.(request, context as unknown as Parameters<NonNullable<typeof plugin.onRequest>>[1]) as undefined | { response: Response };
    return result?.response ?? null;
  };

  /** A token the app earned for `email` by attesting a challenge. */
  async function attestationToken(email = EMAIL): Promise<string> {
    const { challenge } = await issueAttestationChallenge(store, 'ios');
    const outcome = await verifyAttestationSubmission(store, passingVerifiers, { attestation: 'b2s=', challenge, email, keyId: 'a2V5', platform: 'ios' });
    if (!outcome.ok) throw new Error('attestation failed');
    return outcome.token;
  }

  describe('with nothing configured', () => {
    it('lets every sign-up through as before, web or app, with or without a token', async () => {
      const fetchMock = siteverifyAnswers({ success: false });

      expect(await check(SIGNUP_GUARD_OFF, signUpRequest({ headers: BROWSER }))).toBeNull();
      expect(await check(SIGNUP_GUARD_OFF, signUpRequest({ headers: APP }))).toBeNull();
      expect(await check(SIGNUP_GUARD_OFF, signUpRequest())).toBeNull();
      expect(await check(SIGNUP_GUARD_OFF, signUpRequest({ headers: { ...BROWSER, 'x-captcha-response': 'junk' } }))).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('with reCAPTCHA on', () => {
    it('admits a web sign-up whose token Google verifies with a good score for the signup action', async () => {
      const fetchMock = siteverifyAnswers({ score: 0.9 });

      expect(await check(RECAPTCHA_ON, signUpRequest({ headers: { ...BROWSER, 'x-captcha-response': 'token-1' } }))).toBeNull();
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe('https://www.google.com/recaptcha/api/siteverify');
      expect(new URLSearchParams(String(init?.body)).get('secret')).toBe('recaptcha-secret');
      expect(new URLSearchParams(String(init?.body)).get('response')).toBe('token-1');
    });

    it('refuses a sign-up without a token, from a browser or from a client that names neither', async () => {
      siteverifyAnswers({});

      expect((await check(RECAPTCHA_ON, signUpRequest({ headers: BROWSER })))?.status).toBe(400);
      expect((await check(RECAPTCHA_ON, signUpRequest()))?.status).toBe(400);
    });

    it.each([
      ['Google rejects the token', { success: false }],
      ['the score is under 0.5', { score: 0.3 }],
      ['the token was minted for another action', { action: 'contact' }],
    ])('refuses a sign-up when %s', async (_case, verdict) => {
      siteverifyAnswers(verdict);

      const refused = await check(RECAPTCHA_ON, signUpRequest({ headers: { ...BROWSER, 'x-captcha-response': 'token-1' } }));

      expect(refused?.status).toBe(403);
    });

    it('checks every spelling of the sign-up path, and nothing else', async () => {
      siteverifyAnswers({});

      for (const path of ['/api/auth/sign-up/email/', '/api/auth//sign-up/email', '/api/auth/Sign-Up/Email']) {
        expect((await check(RECAPTCHA_ON, signUpRequest({ headers: BROWSER, path })))?.status).toBe(400);
      }
      expect(await check(RECAPTCHA_ON, signUpRequest({ headers: BROWSER, path: '/api/auth/sign-in/email' }))).toBeNull();
    });

    it('lets the app sign up without either while attestation is not required, so older builds keep working', async () => {
      const fetchMock = siteverifyAnswers({});

      expect(await check(RECAPTCHA_ON, signUpRequest({ headers: APP }))).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('admits the app with an attestation token for the address being signed up, once', async () => {
      const token = await attestationToken();

      expect(await check(RECAPTCHA_ON, signUpRequest({ headers: { ...APP, 'x-app-attestation': token } }), passingVerifiers)).toBeNull();
      // Used up: the same token on a second sign-up counts as none.
      const required = { ...RECAPTCHA_ON, appAttestationRequired: true };
      expect((await check(required, signUpRequest({ headers: { ...APP, 'x-app-attestation': token } })))?.status).toBe(403);
    });
  });

  describe('with reCAPTCHA on and app attestation required', () => {
    const REQUIRED: SignupGuardConfiguration = { ...RECAPTCHA_ON, appAttestationRequired: true };

    it('refuses an app sign-up without an attestation token, with a code the app can explain', async () => {
      const refused = await check(REQUIRED, signUpRequest({ headers: APP }));

      expect(refused?.status).toBe(403);
      expect(await refused?.json()).toMatchObject({ code: 'APP_ATTESTATION_REQUIRED' });
    });

    it('admits an app sign-up with a valid attestation token', async () => {
      const token = await attestationToken();

      expect(await check(REQUIRED, signUpRequest({ headers: { ...APP, 'x-app-attestation': token } }))).toBeNull();
    });

    it('refuses a token earned for another address, an unknown token, and a token on a body it cannot read', async () => {
      const elsewhere = await attestationToken('someone.else@example.test');
      const unreadable = await attestationToken();

      expect((await check(REQUIRED, signUpRequest({ headers: { ...APP, 'x-app-attestation': elsewhere } })))?.status).toBe(403);
      expect((await check(REQUIRED, signUpRequest({ headers: { ...APP, 'x-app-attestation': 'A'.repeat(43) } })))?.status).toBe(403);
      const notJson = new Request('https://api.example.test/api/auth/sign-up/email', { body: 'email=ana', headers: { ...APP, 'x-app-attestation': unreadable }, method: 'POST' });
      expect((await check(REQUIRED, notJson))?.status).toBe(403);
    });

    it('does not let a request skip the captcha by claiming to be the app, or by dropping the claim', async () => {
      siteverifyAnswers({ success: false });

      expect((await check(REQUIRED, signUpRequest({ headers: APP })))?.status).toBe(403);
      expect((await check(REQUIRED, signUpRequest({ headers: { ...APP, 'x-captcha-response': 'forged' } })))?.status).toBe(403);
      expect((await check(REQUIRED, signUpRequest()))?.status).toBe(400);
    });

    it('still admits a web sign-up with a verified captcha', async () => {
      siteverifyAnswers({ score: 0.7 });

      expect(await check(REQUIRED, signUpRequest({ headers: { ...BROWSER, 'x-captcha-response': 'token-1' } }))).toBeNull();
    });
  });

  it('leaves the request body for the endpoint to read', async () => {
    const token = await attestationToken();
    const request = signUpRequest({ headers: { ...APP, 'x-app-attestation': token } });

    await check({ ...RECAPTCHA_ON, appAttestationRequired: true }, request);

    await expect(request.json()).resolves.toMatchObject({ email: EMAIL });
  });
});
