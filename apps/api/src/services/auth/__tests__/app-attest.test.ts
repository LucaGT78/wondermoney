import { describe, expect, it } from 'vitest';

import { verifyAppAttestation } from '@service/auth/app-attest';

import { RECORDED_APP_ID, RECORDED_DEVELOPMENT_ATTESTATION, RECORDED_PRODUCTION_ATTESTATION } from './__fixtures__/app-attest-recorded';

const config = { ...RECORDED_APP_ID, allowDevelopment: false };

describe('App Attest verification on attestations Apple signed', () => {
  it('accepts a production attestation of this app for the client data it was made with', () => {
    expect(verifyAppAttestation(config, RECORDED_PRODUCTION_ATTESTATION)).toEqual({ ok: true });
  });

  it('refuses the attestation of another app: another bundle id, or the same bundle under another team', () => {
    expect(verifyAppAttestation({ ...config, bundleId: 'org.example.other' }, RECORDED_PRODUCTION_ATTESTATION)).toMatchObject({ ok: false });
    expect(verifyAppAttestation({ ...config, teamId: 'ABCDE12345' }, RECORDED_PRODUCTION_ATTESTATION)).toMatchObject({ ok: false });
  });

  it('refuses it for any other client data, so it cannot stand in for another challenge or address', () => {
    const outcome = verifyAppAttestation(config, { ...RECORDED_PRODUCTION_ATTESTATION, clientData: `${RECORDED_PRODUCTION_ATTESTATION.clientData}x` });

    expect(outcome).toMatchObject({ ok: false });
  });

  it('refuses it under another key id', () => {
    const outcome = verifyAppAttestation(config, { ...RECORDED_PRODUCTION_ATTESTATION, keyId: RECORDED_DEVELOPMENT_ATTESTATION.keyId });

    expect(outcome).toMatchObject({ ok: false });
  });

  it('refuses a development build\'s attestation unless development builds are allowed', () => {
    expect(verifyAppAttestation(config, RECORDED_DEVELOPMENT_ATTESTATION)).toMatchObject({ ok: false });
    expect(verifyAppAttestation({ ...config, allowDevelopment: true }, RECORDED_DEVELOPMENT_ATTESTATION)).toEqual({ ok: true });
  });

  it('refuses a tampered object and one that is no attestation at all', () => {
    const bytes = Buffer.from(RECORDED_PRODUCTION_ATTESTATION.attestation, 'base64');
    bytes[bytes.length - 40] = (bytes[bytes.length - 40] ?? 0) ^ 0xff;

    expect(verifyAppAttestation(config, { ...RECORDED_PRODUCTION_ATTESTATION, attestation: bytes.toString('base64') })).toMatchObject({ ok: false });
    expect(verifyAppAttestation(config, { ...RECORDED_PRODUCTION_ATTESTATION, attestation: 'bm90IGNib3I=' })).toMatchObject({ ok: false });
    expect(verifyAppAttestation(config, { ...RECORDED_PRODUCTION_ATTESTATION, attestation: 'A'.repeat(20_000) })).toMatchObject({ ok: false });
  });
});
