import { createHash } from 'node:crypto';

import { JWT } from 'google-auth-library';

import { type PlayIntegrityConfiguration, readPlayIntegrityServiceAccount } from '@config/signup-guard';
import type { AttestationCheck } from '@service/auth/app-attest';
import { reportPlayIntegrityDailyLimitReached } from '@service/auth/signup-guard-alerts';
import logger from '@utils/logger';
import { readSecretFile } from '@utils/read-secret-file';

/**
 * Google Play Integrity for sign-ups from the Android app, standard requests
 * (developer.android.com/google/play/integrity/standard). The app asks Google Play for a token
 * over a request hash; Google's servers decrypt it (`decodeIntegrityToken`, with a service account
 * of the Cloud project linked in Play Console) and this checks the verdict as
 * developer.android.com/google/play/integrity/verdicts says to: the request details first (package
 * name, request hash, freshness), then the app (`PLAY_RECOGNIZED`, this package) and the device
 * (`MEETS_DEVICE_INTEGRITY`). Google answers a token it already decoded with cleared verdicts, so
 * a replayed token fails the app and device checks.
 */

const PLAY_INTEGRITY_SCOPE = 'https://www.googleapis.com/auth/playintegrity';
const DECODE_TIMEOUT_MS = 10_000;
/** How far ahead of this server's clock a token's timestamp may be (clock skew). */
const FUTURE_SKEW_MS = 60_000;
/** A standard integrity token is a compact JWE of a few kilobytes. */
const MAX_TOKEN_LENGTH = 16_384;
const MIN_TOKEN_LENGTH = 100;
/** A compact JWE: header, encrypted key, IV, ciphertext and tag, base64url, joined by dots. */
const COMPACT_JWE = /^[\w-]+\.[\w-]*\.[\w-]+\.[\w-]+\.[\w-]+$/u;

interface IntegrityVerdictPayload {
  appIntegrity?: { appRecognitionVerdict?: unknown; packageName?: unknown };
  deviceIntegrity?: { deviceRecognitionVerdict?: unknown };
  requestDetails?: { requestHash?: unknown; requestPackageName?: unknown; timestampMillis?: unknown };
}

/** Whether `token` has the shape of an integrity token, so nothing else is sent to Google. */
export function isCompactJwe(token: string): boolean {
  return token.length >= MIN_TOKEN_LENGTH && token.length <= MAX_TOKEN_LENGTH && COMPACT_JWE.test(token);
}

/** The request hash the app sends with its integrity request: SHA-256 of the client data, hex (64 characters, under the 500-byte limit). */
export function integrityRequestHash(clientData: string): string {
  return createHash('sha256').update(clientData, 'utf8').digest('hex');
}

/** Whether a decoded verdict (`tokenPayloadExternal`) admits this sign-up. */
export function checkIntegrityVerdict(
  payload: unknown,
  expected: { maxAgeMs: number; now: number; packageName: string; requestHash: string },
): AttestationCheck {
  const verdict = (payload ?? {}) as IntegrityVerdictPayload;
  const request = verdict.requestDetails ?? {};
  if (request.requestPackageName !== expected.packageName) return { ok: false, reason: 'request package name' };
  if (request.requestHash !== expected.requestHash) return { ok: false, reason: 'request hash' };
  const issuedAt = Number(request.timestampMillis);
  if (!Number.isFinite(issuedAt) || expected.now - issuedAt > expected.maxAgeMs || issuedAt - expected.now > FUTURE_SKEW_MS) {
    return { ok: false, reason: 'stale token' };
  }
  const app = verdict.appIntegrity ?? {};
  if (app.appRecognitionVerdict !== 'PLAY_RECOGNIZED') return { ok: false, reason: 'app not recognized' };
  if (app.packageName !== expected.packageName) return { ok: false, reason: 'app package name' };
  const device = verdict.deviceIntegrity?.deviceRecognitionVerdict;
  if (!Array.isArray(device) || !device.includes('MEETS_DEVICE_INTEGRITY')) return { ok: false, reason: 'device integrity' };
  return { ok: true };
}

/** Asks Google to decode one token for a package. */
export type IntegrityTokenDecoder = (packageName: string, integrityToken: string) => Promise<IntegrityTokenDecoding>;

/** Google's answer for one token: the verdict, a refusal of the token itself, or no answer. */
export type IntegrityTokenDecoding =
  | { status: 'decoded'; verdict: unknown }
  | { status: 'invalid' }
  | { status: 'unavailable' };

/**
 * `decodeIntegrityToken` through Google's API, as the service account (access token from
 * google-auth-library). The key file is read on the first decode, not before: the worker imports
 * better-auth too, and starts whether or not it can read the API's key. An unreadable key answers
 * `unavailable` and is read again next time.
 */
export function googleIntegrityTokenDecoder(
  serviceAccountFile: string,
  readFile: (path: string) => string = readSecretFile,
): IntegrityTokenDecoder {
  let credentials: JWT | null = null;
  const client = (): JWT => {
    if (credentials) return credentials;
    const serviceAccount = readPlayIntegrityServiceAccount(serviceAccountFile, readFile);
    credentials = new JWT({
      email: serviceAccount.clientEmail,
      key: serviceAccount.privateKey,
      scopes: [PLAY_INTEGRITY_SCOPE],
      // Node's own fetch, as the rest of the API uses, rather than the node-fetch gaxios loads by
      // default; with a deadline, so a hanging token endpoint cannot hold a sign-up.
      transporterOptions: { fetchImplementation: (...args) => fetch(...args), timeout: DECODE_TIMEOUT_MS },
    });
    return credentials;
  };
  return async (packageName, integrityToken) => {
    let jwt: JWT;
    try {
      jwt = client();
    } catch (error) { // no-excuse-ok: catch -- a key the API can't read makes the check unavailable, never a crash
      logger.error({ error: error instanceof Error ? error.message : String(error) }, 'Play Integrity: cannot use the service account key');
      return { status: 'unavailable' };
    }
    let response: Response;
    try {
      const { token } = await jwt.getAccessToken();
      if (!token) return { status: 'unavailable' };
      response = await fetch(`https://playintegrity.googleapis.com/v1/${encodeURIComponent(packageName)}:decodeIntegrityToken`, {
        body: JSON.stringify({ integrity_token: integrityToken }),
        headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' },
        method: 'POST',
        signal: AbortSignal.timeout(DECODE_TIMEOUT_MS),
      });
    } catch (error) { // no-excuse-ok: catch -- Google's API being unreachable is an answer of its own (unavailable), not a crash
      logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'Play Integrity: could not reach Google to decode an integrity token');
      return { status: 'unavailable' };
    }
    // 400: the token is malformed, for another app, or expired. Anything else that is not a
    // verdict is Google or this server's service account (403: not linked in Play Console).
    if (response.status === 400) return { status: 'invalid' };
    if (!response.ok) {
      logger.error({ status: response.status }, 'Play Integrity: decodeIntegrityToken failed; check the service account and the Cloud project linked in Play Console');
      return { status: 'unavailable' };
    }
    const body = await response.json().catch(() => null) as null | { tokenPayloadExternal?: unknown };
    return body?.tokenPayloadExternal ? { status: 'decoded', verdict: body.tokenPayloadExternal } : { status: 'unavailable' };
  };
}

/**
 * The Android check for one sign-up: decode the token with Google, then hold the verdict to this
 * app, the client data and `maxAgeMs`. Only something shaped like an integrity token is sent, and
 * at most `dailyDecodeLimit` a day across the API (`countDecode` counts one and answers the day's
 * total), so a flood of tokens cannot spend the app's Play Integrity quota. The request that
 * crosses the limit reports it (`onDailyLimitReached`, to the log and Sentry), once a day.
 */
export function createPlayIntegrityVerifier(
  config: Pick<PlayIntegrityConfiguration, 'dailyDecodeLimit' | 'packageName'>,
  decode: IntegrityTokenDecoder,
  {
    countDecode,
    maxAgeMs,
    now = Date.now,
    onDailyLimitReached = reportPlayIntegrityDailyLimitReached,
  }: { countDecode: () => Promise<number>; maxAgeMs: number; now?: () => number; onDailyLimitReached?: (limit: number) => void },
): (input: { clientData: string; integrityToken: string }) => Promise<AttestationCheck> {
  return async ({ clientData, integrityToken }) => {
    if (!isCompactJwe(integrityToken)) return { ok: false, reason: 'not an integrity token' };
    const decodesToday = await countDecode();
    if (decodesToday > config.dailyDecodeLimit) {
      // Once a day is enough: every refusal after the first is the same news. The count is shared,
      // so exactly one request across the API sees the first refusal.
      if (decodesToday === config.dailyDecodeLimit + 1) onDailyLimitReached(config.dailyDecodeLimit);
      return { ok: false, reason: 'daily decode limit', unavailable: true };
    }
    const decoded = await decode(config.packageName, integrityToken);
    if (decoded.status === 'unavailable') return { ok: false, reason: 'Play Integrity unavailable', unavailable: true };
    if (decoded.status === 'invalid') return { ok: false, reason: 'token refused by Google' };
    return checkIntegrityVerdict(decoded.verdict, {
      maxAgeMs,
      now: now(),
      packageName: config.packageName,
      requestHash: integrityRequestHash(clientData),
    });
  };
}
