import * as Sentry from '@sentry/node';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  checkIntegrityVerdict,
  createPlayIntegrityVerifier,
  integrityRequestHash,
  type IntegrityTokenDecoding,
} from '@service/auth/play-integrity';

vi.mock('@sentry/node', () => ({ captureMessage: vi.fn() }));

const PACKAGE = 'org.example.money';
const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
const CLIENT_DATA = 'wondermoney-signup:challenge:ana@example.test';
const MAX_AGE_MS = 5 * 60 * 1000;

/** A standard request's decoded verdict, as Google's `decodeIntegrityToken` answers it. */
const verdict = (overrides: { app?: object; device?: object; request?: object } = {}) => ({
  accountDetails: { appLicensingVerdict: 'LICENSED' },
  appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED', certificateSha256Digest: ['abc'], packageName: PACKAGE, versionCode: '42', ...overrides.app },
  deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'], ...overrides.device },
  requestDetails: { requestHash: integrityRequestHash(CLIENT_DATA), requestPackageName: PACKAGE, timestampMillis: String(NOW - 2000), ...overrides.request },
});

const expected = { maxAgeMs: MAX_AGE_MS, now: NOW, packageName: PACKAGE, requestHash: integrityRequestHash(CLIENT_DATA) };

describe('Play Integrity verdicts for a sign-up', () => {
  it('accepts a Play-recognized build of this app on a device that meets device integrity, for this request', () => {
    expect(checkIntegrityVerdict(verdict(), expected)).toEqual({ ok: true });
  });

  it.each([
    ['another app asked for it', { request: { requestPackageName: 'org.example.other' } }],
    ['it was made for another request', { request: { requestHash: integrityRequestHash('wondermoney-signup:other:ana@example.test') } }],
    ['it is older than the challenge lifetime', { request: { timestampMillis: String(NOW - MAX_AGE_MS - 1) } }],
    ['it claims to come from the future', { request: { timestampMillis: String(NOW + 10 * 60 * 1000) } }],
    ['Play does not recognize the build (sideloaded or re-signed)', { app: { appRecognitionVerdict: 'UNRECOGNIZED_VERSION' } }],
    ['the token was decoded before (Google clears the verdicts)', { app: { appRecognitionVerdict: 'UNEVALUATED' }, device: { deviceRecognitionVerdict: undefined } }],
    ['the recognized app is another package', { app: { packageName: 'org.example.other' } }],
    ['the device fails integrity (rooted, emulator)', { device: { deviceRecognitionVerdict: [] } }],
    ['the device meets only basic integrity', { device: { deviceRecognitionVerdict: ['MEETS_BASIC_INTEGRITY'] } }],
  ])('refuses a verdict when %s', (_case, overrides) => {
    expect(checkIntegrityVerdict(verdict(overrides), expected)).toMatchObject({ ok: false });
  });

  it('refuses something that is no verdict', () => {
    expect(checkIntegrityVerdict(null, expected)).toMatchObject({ ok: false });
    expect(checkIntegrityVerdict({ requestDetails: 'x' }, expected)).toMatchObject({ ok: false });
  });

  /** The shape of a standard integrity token: a compact JWE, five base64url parts. */
  const TOKEN = ['eyJhbGciOiJBMjU2S1ciLCJlbmMiOiJBMjU2R0NNIn0', 'a'.repeat(54), 'b'.repeat(16), 'c'.repeat(600), 'd'.repeat(22)].join('.');

  const verifierAnswering = (decoding: IntegrityTokenDecoding, { dailyDecodeLimit = 100, decodesToday = { count: 0 } } = {}) => {
    const decode = vi.fn((packageName: string) => Promise.resolve(packageName === PACKAGE ? decoding : { status: 'invalid' as const }));
    const verify = createPlayIntegrityVerifier({ dailyDecodeLimit, packageName: PACKAGE }, decode, {
      countDecode: () => Promise.resolve(++decodesToday.count),
      maxAgeMs: MAX_AGE_MS,
      now: () => NOW,
    });
    return { decode, verify };
  };

  it('decodes the token with Google for this package and checks the verdict against the client data', async () => {
    const { verify } = verifierAnswering({ status: 'decoded', verdict: verdict() });

    await expect(verify({ clientData: CLIENT_DATA, integrityToken: TOKEN })).resolves.toEqual({ ok: true });
    await expect(verify({ clientData: `${CLIENT_DATA}x`, integrityToken: TOKEN })).resolves.toMatchObject({ ok: false });
  });

  it('refuses a token Google refuses, and reports Google not answering as unavailable', async () => {
    await expect(verifierAnswering({ status: 'invalid' }).verify({ clientData: CLIENT_DATA, integrityToken: TOKEN })).resolves.toMatchObject({ ok: false });
    await expect(verifierAnswering({ status: 'unavailable' }).verify({ clientData: CLIENT_DATA, integrityToken: TOKEN })).resolves.toMatchObject({ ok: false, unavailable: true });
  });

  it.each([
    ['a short string', 'token'],
    ['four parts', TOKEN.split('.').slice(0, 4).join('.')],
    ['six parts', `${TOKEN}.e`],
    ['characters outside base64url', TOKEN.replace('a', '+')],
    ['far too long', `${TOKEN}${'c'.repeat(20_000)}`],
  ])('refuses %s as no integrity token, without counting it or asking Google', async (_case, integrityToken) => {
    const decodesToday = { count: 0 };
    const { decode, verify } = verifierAnswering({ status: 'decoded', verdict: verdict() }, { decodesToday });

    await expect(verify({ clientData: CLIENT_DATA, integrityToken })).resolves.toMatchObject({ ok: false });

    expect(decode).not.toHaveBeenCalled();
    expect(decodesToday.count).toBe(0);
  });

  it('sends Google no more than the daily limit, and answers unavailable past it', async () => {
    const { decode, verify } = verifierAnswering({ status: 'decoded', verdict: verdict() }, { dailyDecodeLimit: 2 });

    await expect(verify({ clientData: CLIENT_DATA, integrityToken: TOKEN })).resolves.toEqual({ ok: true });
    await expect(verify({ clientData: CLIENT_DATA, integrityToken: TOKEN })).resolves.toEqual({ ok: true });
    await expect(verify({ clientData: CLIENT_DATA, integrityToken: TOKEN })).resolves.toMatchObject({ ok: false, unavailable: true });

    expect(decode).toHaveBeenCalledTimes(2);
  });

  describe('when the daily limit is reached', () => {
    afterEach(() => {
      vi.mocked(Sentry.captureMessage).mockClear();
    });

    it('tells the operator in Sentry once, not on every refusal after it', async () => {
      const { verify } = verifierAnswering({ status: 'decoded', verdict: verdict() }, { dailyDecodeLimit: 1 });

      for (let i = 0; i < 4; i += 1) await verify({ clientData: CLIENT_DATA, integrityToken: TOKEN });

      expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
      expect(vi.mocked(Sentry.captureMessage).mock.calls[0]?.[0]).toContain('PLAY_INTEGRITY_DAILY_DECODE_LIMIT');
    });

    it('says nothing while the day stays under the limit', async () => {
      const { verify } = verifierAnswering({ status: 'decoded', verdict: verdict() }, { dailyDecodeLimit: 3 });

      for (let i = 0; i < 3; i += 1) await verify({ clientData: CLIENT_DATA, integrityToken: TOKEN });

      expect(Sentry.captureMessage).not.toHaveBeenCalled();
    });

    it('leaves the report to the process whose decode crossed the limit, when another one did', async () => {
      // Another API process counted the first refusal: this one sees the count past it.
      const { verify } = verifierAnswering({ status: 'decoded', verdict: verdict() }, { dailyDecodeLimit: 2, decodesToday: { count: 3 } });

      await expect(verify({ clientData: CLIENT_DATA, integrityToken: TOKEN })).resolves.toMatchObject({ ok: false, unavailable: true });

      expect(Sentry.captureMessage).not.toHaveBeenCalled();
    });
  });
});
