import { createHash } from 'node:crypto';

import { JWT } from 'google-auth-library';

import type { PlayIntegrityConfiguration, PlayIntegrityServiceAccount } from '@config/signup-guard';
import type { AttestationCheck } from '@service/auth/app-attest';
import logger from '@utils/logger';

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
/** A standard integrity token is a JWE of a few kilobytes. */
const MAX_TOKEN_LENGTH = 16_384;

interface IntegrityVerdictPayload {
  appIntegrity?: { appRecognitionVerdict?: unknown; packageName?: unknown };
  deviceIntegrity?: { deviceRecognitionVerdict?: unknown };
  requestDetails?: { requestHash?: unknown; requestPackageName?: unknown; timestampMillis?: unknown };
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

/** Google's answer for one token: the verdict, a refusal of the token itself, or no answer. */
export type IntegrityTokenDecoder = (packageName: string, integrityToken: string) => Promise<IntegrityTokenDecoding>;

export type IntegrityTokenDecoding =
  | { status: 'decoded'; verdict: unknown }
  | { status: 'invalid' }
  | { status: 'unavailable' };

/** `decodeIntegrityToken` through Google's API, as the service account (access token from google-auth-library). */
export function googleIntegrityTokenDecoder(serviceAccount: PlayIntegrityServiceAccount): IntegrityTokenDecoder {
  const credentials = new JWT({
    email: serviceAccount.clientEmail,
    key: serviceAccount.privateKey,
    scopes: [PLAY_INTEGRITY_SCOPE],
    // Node's own fetch, as the rest of the API uses, rather than the node-fetch gaxios loads by
    // default; with a deadline, so a hanging token endpoint cannot hold a sign-up.
    transporterOptions: { fetchImplementation: (...args) => fetch(...args), timeout: DECODE_TIMEOUT_MS },
  });
  return async (packageName, integrityToken) => {
    let response: Response;
    try {
      const { token } = await credentials.getAccessToken();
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

/** The Android check for one sign-up: decode the token with Google, then hold the verdict to this app, the client data and `maxAgeMs`. */
export function createPlayIntegrityVerifier(
  config: Pick<PlayIntegrityConfiguration, 'packageName'>,
  decode: IntegrityTokenDecoder,
  { maxAgeMs, now = Date.now }: { maxAgeMs: number; now?: () => number },
): (input: { clientData: string; integrityToken: string }) => Promise<AttestationCheck> {
  return async ({ clientData, integrityToken }) => {
    if (integrityToken.length > MAX_TOKEN_LENGTH) return { ok: false, reason: 'token too large' };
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
