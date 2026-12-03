import * as Application from 'expo-application'
import { useCallback, useState } from 'react'

import { useServerSwitch } from '@/components/providers/server-switch-provider'
import { exchangePairingCode, type PairingOutcome, type PairingPayload, type PairingStorage } from '@/lib/auth/pairing'

import { adoptSession } from './adopt-session'

export type PairingStatus = 'idle' | 'pairing' | 'paired' | Exclude<PairingOutcome['status'], 'paired'>

type PairingDeps = Readonly<{
  appVersion?: string
  fetchImpl?: typeof fetch
  platform?: string
  /** Injected in tests; defaults to the hardened SecureStore write. */
  storage?: PairingStorage
}>

/**
 * Turns a pairing payload into a signed-in session, once someone has confirmed the server.
 *
 * `request` only holds the payload: nothing is fetched, stored or said until `confirm`, so a
 * code that arrived through a deep link or a camera can't sign the phone in to a server its
 * owner never saw. `confirm` exchanges the code and `adoptSession` stores the session and opens
 * the app on that server. `cancel` drops the payload and does nothing else.
 */
export function usePairing(deps: PairingDeps = {}) {
  const serverSwitch = useServerSwitch()
  const [status, setStatus] = useState<PairingStatus>('idle')
  const [minAppVersion, setMinAppVersion] = useState<string | null>(null)
  const [pending, setPending] = useState<PairingPayload | null>(null)

  const completePairing = useCallback(
    async (payload: PairingPayload): Promise<PairingStatus> => {
      if (!serverSwitch) {
        setStatus('unavailable')
        return 'unavailable'
      }

      setStatus('pairing')
      setMinAppVersion(null)
      const outcome = await exchangePairingCode(payload, {
        appVersion: deps.appVersion ?? Application.nativeApplicationVersion ?? '0.0.0',
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        ...(deps.platform ? { platform: deps.platform } : {}),
      })

      if (outcome.status !== 'paired') {
        if (outcome.status === 'update-required') setMinAppVersion(outcome.minAppVersion)
        setStatus(outcome.status)
        return outcome.status
      }

      await adoptSession(serverSwitch, payload.server, outcome.session, deps.storage)
      setStatus('paired')
      return 'paired'
    },
    [deps.appVersion, deps.fetchImpl, deps.platform, deps.storage, serverSwitch],
  )

  /** Holds a payload for confirmation; it is the only way in, so no screen can pair directly. */
  const request = useCallback((payload: PairingPayload) => {
    setPending(payload)
  }, [])

  const cancel = useCallback(() => {
    setPending(null)
  }, [])

  const confirm = useCallback(async (): Promise<PairingStatus> => {
    if (!pending) return 'idle'
    setPending(null)
    return completePairing(pending)
  }, [completePairing, pending])

  const reset = useCallback(() => {
    setStatus('idle')
    setMinAppVersion(null)
  }, [])

  return { cancel, confirm, minAppVersion, pending, request, reset, status }
}
