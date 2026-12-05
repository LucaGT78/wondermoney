import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'

import { useProductRuntime } from '@/components/providers/product-runtime-provider'
import { ApiError } from '@/lib/api/errors'

import { createStartBankConnectionEndpoint, ENABLE_BANKING_APPLICATION_NOT_ACTIVATED } from './start-connection-contract'

export type StartBankConnectionFailure = 'access' | 'application-inactive' | 'mfa' | 'not-found' | 'unavailable' | 'general'

/** The message for a failure, under `banking.connect.startError`. */
export function startBankConnectionFailureMessageKey(failure: StartBankConnectionFailure): string {
  if (failure === 'not-found') return 'banking.connect.startError.notFound'
  if (failure === 'application-inactive') return 'banking.connect.startError.applicationInactive'
  return `banking.connect.startError.${failure}`
}

export function classifyStartBankConnectionFailure(error: unknown): StartBankConnectionFailure {
  if (!(error instanceof ApiError)) return 'general'
  if (error.code === 'mfa-required') return 'mfa'
  if (error.serverCode === ENABLE_BANKING_APPLICATION_NOT_ACTIVATED) return 'application-inactive'
  // A household viewer may not link a bank: it adds accounts the whole household sees.
  if (error.code === 'household-read-only') return 'access'
  if (
    error.code === 'auth-session'
    || (error.code === 'http' && (error.status === 401 || error.status === 403))
  ) return 'access'
  if (error.code === 'http' && error.status === 404) return 'not-found'
  if (error.code === 'network' || error.code === 'invalid-response' || (error.code === 'http' && (error.status ?? 0) >= 500)) return 'unavailable'
  return 'general'
}

/**
 * Starts an Enable Banking authorization (`POST /v1/banking/bank/:bankId/start`). Each call
 * creates a new pending authorization server-side, so it is dispatched through useMutation (no
 * caching, no retry, no concurrent dispatch). The resolved `{ redirectUrl }` is a bearer-style,
 * single-use consent URL — callers must never log it. Nothing is cached from it, so the write
 * commits nothing.
 */
export function useStartBankConnection() {
  const { runtime, blockAccess } = useProductRuntime()
  if (!runtime) throw new Error('useStartBankConnection requires an authenticated runtime')
  const inFlight = useRef(false)

  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (bankId: string) => {
      if (inFlight.current) throw new Error('A bank connection is already starting.')
      inFlight.current = true
      try {
        return await runtime.apiClient.write(createStartBankConnectionEndpoint(bankId), { commit: () => undefined })
      } finally {
        inFlight.current = false
      }
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) return
      if (error.code === 'mfa-required') blockAccess('mfa-required')
    },
  })
}
