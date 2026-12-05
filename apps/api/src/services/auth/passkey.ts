import { defineRequestState } from '@better-auth/core/context';
import { passkey, PASSKEY_ERROR_CODES } from '@better-auth/passkey';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';

import { clientIpFromHeaders } from '@middleware/client-ip';
import { checkTotpStepUp } from '@service/auth/totp-step-up';

/**
 * Passkeys (WebAuthn) through better-auth's passkey plugin, plus the two things WonderMoney
 * adds on top: a last-used date and a 404 for anyone else's passkey.
 *
 * Where a passkey belongs. A passkey is bound to a relying-party ID, a hostname, and the
 * browser only offers it on pages under that hostname. The ceremony runs on the web app, not
 * on the API (the web app calls the API, but `navigator.credentials` runs in the page), so
 * the relying party is the web app's address: `APP_URL`'s hostname, with `APP_URL`'s origin as
 * the only origin an assertion may come from. That holds whether the API sits on a sibling
 * hostname (`api.money.example.com`) or behind the same one (`money.example.com/v1`, the
 * one-hostname setup), so no new variable is needed. Moving the web app to another hostname
 * orphans every registered passkey: the browser will not offer them there.
 *
 * The mobile app uses the same relying party. Its passkeys work only when the web app on that
 * hostname vouches for the app (`/.well-known/apple-app-site-association` and
 * `/.well-known/assetlinks.json`, served by the web app) and the app build lists the hostname
 * among its associated domains, so in practice only for the server the app was built for.
 *
 * Why a passkey sign-in is a full session for a two-factor account. A passkey is
 * phishing-resistant by construction (the browser signs only for the relying party's origin),
 * and with `userVerification: 'required'` every assertion proves both possession of the device
 * and the PIN or biometric that unlocks it. That is two factors, so asking for a TOTP code
 * afterwards would add friction without adding a factor. Nothing has to be switched off for
 * it: the `twoFactor` plugin only gates `/sign-in/email|username|phone-number`, and
 * `twoFactorOAuthGuard` only gates the social paths, so `/passkey/verify-authentication`
 * already issues a full session. The integration test pins that.
 *
 * Why adding one needs the authenticator code. Because a passkey signs in past the second
 * factor, adding one to a two-factor account hands out a credential like an API token or a
 * pairing code does, so it takes the same step-up (`passkeyRegistrationStepUp`): a fresh
 * session, which the plugin checks, and the current TOTP code in `x-totp-code` on the options
 * request.
 */

/** The web app's relying party: its hostname and its origin. */
export interface PasskeyRelyingParty {
  origin: string;
  rpID: string;
}

/** Derive the relying party from `APP_URL`. A path on `APP_URL` does not change it. */
export function passkeyRelyingParty(appUrl: string): PasskeyRelyingParty {
  const url = new URL(appUrl);
  return { origin: url.origin, rpID: url.hostname };
}

const COLON_FINGERPRINT = /^[\dA-F]{2}(?::[\dA-F]{2}){31}$/i;
const BARE_FINGERPRINT = /^[\dA-F]{64}$/i;

/**
 * The SHA-256 fingerprints of the Android app's signing certificates
 * (`ANDROID_APP_CERT_SHA256`, comma-separated), as `keytool` and the Play Console print them
 * (`AB:CD:…`, 32 bytes) or as bare hex. Anything else is left out, so a typo turns Android
 * passkeys off rather than accepting some other app.
 */
export function androidCertFingerprints(value: string | undefined): string[] {
  const hex = (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => COLON_FINGERPRINT.test(entry) || BARE_FINGERPRINT.test(entry))
    .map((entry) => entry.replaceAll(':', '').toUpperCase());
  return [...new Set(hex)];
}

/**
 * The origin an Android app's passkey assertion reports. Android's Credential Manager does not
 * report the website's origin for a native app: it reports `android:apk-key-hash:` and the
 * unpadded base64url of the app's signing-certificate SHA-256, after checking the relying
 * party's `/.well-known/assetlinks.json` lists that certificate.
 */
export function androidApkKeyHashOrigin(fingerprintHex: string): string {
  return `android:apk-key-hash:${Buffer.from(fingerprintHex, 'hex').toString('base64url')}`;
}

/**
 * Every origin a passkey ceremony may come from: the web app's, and one per Android signing
 * certificate the operator listed. The iOS app needs nothing here: Apple's AuthenticationServices
 * reports `https://<rpID>`, which is the web app's origin when `APP_URL` has no port.
 */
export function passkeyOrigins(appUrl: string, androidFingerprints: readonly string[] = []): string[] {
  return [passkeyRelyingParty(appUrl).origin, ...androidFingerprints.map(androidApkKeyHashOrigin)];
}

const OWNED_PASSKEY_PATHS = new Set(['/passkey/delete-passkey', '/passkey/update-passkey']);

/**
 * Adds `lastUsedAt` to the plugin's `passkey` table and answers 404 when a signed-in user
 * renames or deletes a passkey that is not theirs.
 *
 * The plugin itself answers 401 for another user's passkey and 404 for a missing one, which
 * tells a caller that an id exists. Answering 404 for both, before the plugin runs, gives
 * nothing away and keeps a 401 meaning "not signed in". The session is read as the endpoint
 * reads it (`getSession`), so a bearer token gets the same answers as a cookie. A request without
 * a session falls through to the plugin, which answers 401.
 */
const passkeyAccountRules = (getSession: PasskeyStepUpDeps['getSession']): BetterAuthPlugin => ({
  hooks: {
    before: [
      {
        handler: createAuthMiddleware(async (ctx) => {
          const id = (ctx.body as undefined | { id?: unknown })?.id;
          if (typeof id !== 'string' || !id) return;
          const session = await getSession(ctx.headers ?? new Headers());
          if (!session) return;
          const owned = await ctx.context.adapter.findOne<{ userId: string }>({
            model: 'passkey',
            where: [{ field: 'id', value: id }],
          });
          if (owned?.userId !== session.user.id) throw APIError.from('NOT_FOUND', PASSKEY_ERROR_CODES.PASSKEY_NOT_FOUND);
        }),
        matcher: (context) => OWNED_PASSKEY_PATHS.has(context.path ?? ''),
      },
    ],
  },
  id: 'passkey-account-rules',
  schema: {
    passkey: {
      fields: {
        // Set on every successful sign-in with the passkey; null until the first one.
        lastUsedAt: { input: false, required: false, type: 'date' },
      },
    },
  },
});

const REGISTRATION_OPTIONS_PATH = '/passkey/generate-register-options';
const REGISTRATION_VERIFY_PATH = '/passkey/verify-registration';

/**
 * How long a passed step-up lets the session finish one registration: the plugin's own
 * challenge lifetime (five minutes), so a slow passkey prompt (a QR code, a security key)
 * cannot outlive it while the challenge is still good.
 */
const STEP_UP_LIFETIME_MS = 5 * 60 * 1000;

/** The verification row that records a passed step-up, one per session. */
const stepUpIdentifier = (sessionId: string) => `passkey-registration-step-up:${sessionId}`;

/** Within one options request: the session whose code the before-hook accepted, for the after-hook. */
const passedStepUp = defineRequestState<null | { sessionId: string; userId: string }>(() => null);

/** What the registration step-up reads of a session. */
export interface PasskeyStepUpSession {
  session: { createdAt: Date | string; id: string };
  user: { id: string; twoFactorEnabled?: boolean | null };
}

/**
 * What the registration step-up needs from the better-auth instance it is part of. Both are
 * called once a request is under way, through `auth.api`, so they run the instance's own hooks.
 */
export interface PasskeyStepUpDeps {
  /**
   * The session `headers` carry, as an endpoint sees it: from the session cookie or a bearer
   * token. A before-hook cannot read it with `getSessionFromCtx`, which does not see the cookie
   * `bearer()`'s own before-hook makes from a token (hooks' header changes reach only the endpoint).
   * It must not refresh the session: the cookie a refresh sets would be lost.
   */
  getSession: (headers: Headers) => Promise<null | PasskeyStepUpSession>;
  /** Throws unless `code` is the signed-in person's current TOTP code (better-auth's `/two-factor/verify-totp`). */
  verifyTotp: (headers: Headers, code: string) => Promise<void>;
}

function refuse(status: 'FORBIDDEN' | 'TOO_MANY_REQUESTS', body: Record<string, number | string>, headers?: Record<string, string>): never {
  throw new APIError(status, body, headers);
}

const TOTP_REQUIRED = { code: 'totp_required', message: 'Enter your authenticator code to continue.' };

/**
 * Adding a passkey to an account with two-factor on needs its authenticator code, as pairing a
 * phone or creating an API token does (`requireSensitiveSession`).
 *
 * The code is checked once, on the options request (`x-totp-code`): a missing one answers 403
 * `totp_required`, a wrong one 403 `invalid_totp`, and wrong codes count against the same
 * per-person and per-address budgets (`services/auth/totp-step-up.ts`), past which the request
 * answers 429 with `Retry-After`. A right one is recorded for the session, once the plugin has
 * issued the challenge, in better-auth's verification table (so any API replica sees it), for as
 * long as that challenge lives.
 * The verification request then needs that record and uses it up: without it, or after it
 * expired, it answers 403 `totp_required`. It asks for no second code, so a passkey prompt that
 * outlives the code's 30 seconds does not fail after the device already stored the credential.
 *
 * A session too old to add a passkey is left to the plugin, which answers `SESSION_NOT_FRESH`, so
 * nobody types a code only to be told to sign in again.
 */
const passkeyRegistrationStepUp = (deps: PasskeyStepUpDeps): BetterAuthPlugin => ({
  hooks: {
    after: [
      {
        // Only an options request that issued a challenge records the step-up: one the plugin
        // refused (bad parameters) leaves nothing a verification could use.
        handler: createAuthMiddleware(async (ctx) => {
          const passed = await passedStepUp.get();
          if (!passed) return;
          const returned = ctx.context.returned;
          if (returned instanceof Error || (returned instanceof Response && !returned.ok)) return;
          const identifier = stepUpIdentifier(passed.sessionId);
          await ctx.context.internalAdapter.deleteVerificationByIdentifier(identifier);
          await ctx.context.internalAdapter.createVerificationValue({
            expiresAt: new Date(Date.now() + STEP_UP_LIFETIME_MS),
            identifier,
            value: passed.userId,
          });
        }),
        matcher: (context) => context.path === REGISTRATION_OPTIONS_PATH,
      },
    ],
    before: [
      {
        handler: createAuthMiddleware(async (ctx) => {
          const headers = ctx.headers ?? new Headers();
          const session = await deps.getSession(headers);
          // Both endpoints need a session: without one they answer 401 anyway, and refusing here
          // keeps a session this hook could not see from getting past it unchecked.
          if (!session) throw APIError.from('UNAUTHORIZED', { code: 'UNAUTHORIZED', message: 'Unauthorized' });
          const freshAgeMs = ctx.context.sessionConfig.freshAge * 1000;
          if (freshAgeMs !== 0 && Date.now() - new Date(session.session.createdAt).getTime() >= freshAgeMs) return;
          if (!session.user.twoFactorEnabled) return;

          const identifier = stepUpIdentifier(session.session.id);
          const { internalAdapter } = ctx.context;

          if (ctx.path === REGISTRATION_VERIFY_PATH) {
            // Single use: a second verification needs a new options request, and a new code.
            const passed = await internalAdapter.consumeVerificationValue(identifier);
            if (passed?.value !== session.user.id) refuse('FORBIDDEN', TOTP_REQUIRED);
            return;
          }

          const code = headers.get('x-totp-code')?.trim();
          if (!code) refuse('FORBIDDEN', TOTP_REQUIRED);
          const outcome = await checkTotpStepUp({
            subject: { ip: clientIpFromHeaders(headers), userId: session.user.id },
            verify: () => deps.verifyTotp(headers, code),
            where: { method: ctx.request?.method ?? 'GET', mount: '/api/auth', path: ctx.path },
          });
          if (outcome.status === 'over-budget') {
            refuse('TOO_MANY_REQUESTS', outcome.refusal.body, { 'Retry-After': String(outcome.refusal.retryAfter) });
          }
          if (outcome.status === 'invalid') refuse('FORBIDDEN', { code: 'invalid_totp', message: 'That authenticator code is not valid.' });
          // Recorded by the after-hook, once the plugin has issued the challenge.
          await passedStepUp.set({ sessionId: session.session.id, userId: session.user.id });
        }),
        matcher: (context) => context.path === REGISTRATION_OPTIONS_PATH || context.path === REGISTRATION_VERIFY_PATH,
      },
    ],
  },
  id: 'passkey-registration-step-up',
});

/**
 * The plugins that give better-auth passkeys for this instance's web app, and for the mobile
 * app when `androidCertFingerprints` names its Android signing certificates (see
 * `passkeyOrigins`). `stepUp` reads the session, for the registration step-up and for the 404 on
 * anyone else's passkey, and checks the code a two-factor account adds a passkey with.
 */
export function passkeyPlugins({ androidCertFingerprints: fingerprints = [], appName, appUrl, stepUp }: {
  androidCertFingerprints?: readonly string[];
  appName: string;
  appUrl: string;
  stepUp: PasskeyStepUpDeps;
}): BetterAuthPlugin[] {
  const { rpID } = passkeyRelyingParty(appUrl);
  const origin = passkeyOrigins(appUrl, fingerprints);
  return [
    passkey({
      authentication: {
        afterVerification: async ({ clientData, ctx }) => {
          await ctx.context.adapter.update({
            model: 'passkey',
            update: { lastUsedAt: new Date() },
            where: [{ field: 'credentialID', value: clientData.id }],
          });
        },
      },
      // A discoverable credential is what lets the browser offer it from the email field
      // (conditional UI) and sign in without typing an address first; required user
      // verification is what makes one passkey count as two factors (see above).
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      origin,
      rpID,
      rpName: appName,
    }),
    passkeyAccountRules(stepUp.getSession),
    passkeyRegistrationStepUp(stepUp),
  ];
}
