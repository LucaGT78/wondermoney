import { verifyAttestation } from 'node-app-attest';

import type { AppAttestConfiguration } from '@config/signup-guard';

export interface AppAttestInput {
  /** The attestation object `DCAppAttestService.attestKey` returned, base64. */
  attestation: string;
  /** The client data the app attested: its SHA-256 is the `clientDataHash` Apple signed into the nonce. */
  clientData: string;
  /** The key identifier `DCAppAttestService.generateKey` returned, base64. */
  keyId: string;
}

/** What a platform check concluded. `unavailable`: the platform's own service could not answer. */
export type AttestationCheck = { ok: false; reason: string; unavailable?: boolean } | { ok: true };

/** An attestation object is a few kilobytes; anything far larger is not one. */
const MAX_ATTESTATION_BASE64_LENGTH = 16_384;

/**
 * Verify an Apple App Attest attestation for this server's app, following Apple's "Validating apps
 * that connect to your server" (developer.apple.com/documentation/devicecheck): `node-app-attest`
 * decodes the CBOR object and checks the certificate chain up to Apple's App Attestation Root CA,
 * the nonce (SHA-256 of the authenticator data and the client data hash) against the credential
 * certificate's extension, the key id against the certificate's public key and the credential id,
 * the RP ID hash against `<team id>.<bundle id>`, the counter (0 for a new key) and the AAGUID
 * (production, or development when `allowDevelopment`).
 *
 * The key is used once, for one sign-up, so nothing about it is stored: the single-use challenge in
 * the client data is what stops a replay.
 */
export function verifyAppAttestation(config: AppAttestConfiguration, input: AppAttestInput): AttestationCheck {
  if (input.attestation.length > MAX_ATTESTATION_BASE64_LENGTH) return { ok: false, reason: 'attestation too large' };
  try {
    verifyAttestation({
      allowDevelopmentEnvironment: config.allowDevelopment,
      attestation: Buffer.from(input.attestation, 'base64'),
      bundleIdentifier: config.bundleId,
      challenge: input.clientData,
      keyId: input.keyId,
      teamIdentifier: config.teamId,
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'invalid attestation' };
  }
}
