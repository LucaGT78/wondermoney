import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { useProductRuntime } from '@/components/providers/product-runtime-provider'

import { accountsEndpoint, type AccountsResponseDto } from './accounts-contract'
import { createdAccountKey } from './after-account-created'
import { accountsKey } from './query-keys'

/**
 * Finds the account a manual create added, so the next screen can open it on its first
 * transactions. `snapshot` reads the account list before the create; `find` reads it after (the
 * create's own refresh has refetched it; a list never read is fetched once) and compares the two
 * (`createdAccountKey`). Null whenever that is not one account for certain, or the list cannot be
 * read.
 */
export function useCreatedAccount() {
  const { runtime } = useProductRuntime()
  const queryClient = useQueryClient()

  const snapshot = useCallback(() => (
    runtime ? queryClient.getQueryData<AccountsResponseDto>(accountsKey(runtime.epochId))?.accounts : undefined
  ), [queryClient, runtime])

  const find = useCallback(async (before: readonly { accountKey: number }[] | undefined): Promise<number | null> => {
    if (!runtime) return null
    const key = accountsKey(runtime.epochId)
    const after = queryClient.getQueryData<AccountsResponseDto>(key)
      ?? await queryClient.fetchQuery({ queryKey: key, queryFn: () => runtime.apiClient.read(accountsEndpoint) }).catch(() => undefined)
    return createdAccountKey(before, after?.accounts)
  }, [queryClient, runtime])

  return { snapshot, find }
}
