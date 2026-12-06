import { describe, expect, it } from 'vitest';

import {
  checkIntegrityVerdict,
  createPlayIntegrityVerifier,
  integrityRequestHash,
  type IntegrityTokenDecoding,
} from '@service/auth/play-integrity';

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

  const verifierAnswering = (decoding: IntegrityTokenDecoding) =>
    createPlayIntegrityVerifier({ packageName: PACKAGE }, (packageName) => Promise.resolve(packageName === PACKAGE ? decoding : { status: 'invalid' }), { maxAgeMs: MAX_AGE_MS, now: () => NOW });

  it('decodes the token with Google for this package and checks the verdict against the client data', async () => {
    await expect(verifierAnswering({ status: 'decoded', verdict: verdict() })({ clientData: CLIENT_DATA, integrityToken: 'token' })).resolves.toEqual({ ok: true });
    await expect(verifierAnswering({ status: 'decoded', verdict: verdict() })({ clientData: `${CLIENT_DATA}x`, integrityToken: 'token' })).resolves.toMatchObject({ ok: false });
  });

  it('refuses a token Google refuses, and reports Google not answering as unavailable', async () => {
    await expect(verifierAnswering({ status: 'invalid' })({ clientData: CLIENT_DATA, integrityToken: 'token' })).resolves.toMatchObject({ ok: false });
    await expect(verifierAnswering({ status: 'unavailable' })({ clientData: CLIENT_DATA, integrityToken: 'token' })).resolves.toMatchObject({ ok: false, unavailable: true });
  });
});
