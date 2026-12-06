import * as Crypto from 'expo-crypto'

import type { AppIntegrityPort } from './app-integrity'

/**
 * Proves a password sign-up comes from this app on a genuine device, for a server that asks for
 * it (`SIGNUP_RECAPTCHA_ENABLED` with App Attest or Play Integrity configured; the API's
 * `services/auth/signup-attestation.ts` holds the protocol):
 *
 * 1. `POST /app-attestation/challenge` answers a single-use challenge, or `null` when the server
 *    asks for nothing on this platform (a server from before attestation answers 404).
 * 2. The device attests `wondermoney-signup:<challenge>:<email>`: App Attest over its SHA-256 with a
 *    new key, or a Play Integrity token whose request hash is its SHA-256 in hex.
 * 3. `POST /app-attestation/verify` checks it and answers a one-time token for that address, which
 *    the sign-up sends in `x-app-attestation`.
 *
 * Any failure answers null and the sign-up goes ahead without a token: the server decides whether
 * that is enough. Only hashes leave the device for Apple or Google, never the address.
 */

export type AttestationRequest = (path: string, options: {
  method: 'POST'
  body: Record<string, unknown>
  throw: false
}) => Promise<Readonly<{ data: unknown; error: unknown }>>

export type SignupAttestation = (email: string) => Promise<string | null>

const sha256Hex = (value: string): Promise<string> =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value, { encoding: Crypto.CryptoEncoding.HEX })

/** What the device attests for one sign-up; the API builds the same string to check it. */
export function signupAttestationClientData(challenge: string, email: string): string {
  return `wondermoney-signup:${challenge}:${email.trim().toLowerCase()}`
}

type Challenge = Readonly<{ challenge: string; cloudProjectNumber?: string }>

function readChallenge(data: unknown): Challenge | null {
  if (typeof data !== 'object' || data === null) return null
  const { challenge, cloudProjectNumber } = data as { challenge?: unknown; cloudProjectNumber?: unknown }
  if (typeof challenge !== 'string' || challenge.length === 0) return null
  return { challenge, ...(typeof cloudProjectNumber === 'string' ? { cloudProjectNumber } : {}) }
}

export function createSignupAttestation(
  request: AttestationRequest | undefined,
  integrity: AppIntegrityPort | null,
  hash: (value: string) => Promise<string> = sha256Hex,
): SignupAttestation {
  return async (email) => {
    if (!request || !integrity) return null
    if (integrity.platform === 'ios' && !integrity.isSupported()) return null
    try {
      const issued = await request('/app-attestation/challenge', { method: 'POST', body: { platform: integrity.platform }, throw: false })
      const challenge = issued.error ? null : readChallenge(issued.data)
      if (!challenge) return null
      const clientData = signupAttestationClientData(challenge.challenge, email)

      let proof: Record<string, string>
      if (integrity.platform === 'ios') {
        // A new key per sign-up: Apple asks that a key not serve more than one person.
        const keyId = await integrity.generateKey()
        proof = { keyId, attestation: await integrity.attestKey(keyId, clientData) }
      } else {
        if (!challenge.cloudProjectNumber) return null
        await integrity.prepareProvider(challenge.cloudProjectNumber)
        proof = { integrityToken: await integrity.requestToken(await hash(clientData)) }
      }

      const verified = await request('/app-attestation/verify', {
        method: 'POST',
        body: { platform: integrity.platform, challenge: challenge.challenge, email: email.trim(), ...proof },
        throw: false,
      })
      const token = (verified.data as { token?: unknown } | null)?.token
      return !verified.error && typeof token === 'string' ? token : null
    } catch {
      return null
    }
  }
}
