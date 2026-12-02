import { useMutation, useQueryClient } from '@tanstack/react-query'

import { useProductRuntime } from '@/components/providers/product-runtime-provider'
import { netWorthKey } from '@/features/net-worth/query-keys'
import { ApiError } from '@/lib/api/errors'

import { createDeletePortfolioEndpoint } from './portfolios-contract'
import { isPortfolioContentQueryForEpoch } from './query-keys'

export function useDeletePortfolio() {
  const { runtime, blockAccess } = useProductRuntime()
  if (!runtime) throw new Error('useDeletePortfolio requires an authenticated runtime')
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ predicate: (query) => isPortfolioContentQueryForEpoch(query.queryKey, runtime.epochId) })
    void queryClient.invalidateQueries({ queryKey: netWorthKey(runtime.epochId) })
  }

  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (id: number) => {
      try {
        await runtime.apiClient.write(createDeletePortfolioEndpoint(id), { commit: invalidate })
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'http' || error.status !== 404) throw error
        // A retry after a lost response may find the portfolio already deleted.
        invalidate()
      }
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'mfa-required') blockAccess('mfa-required')
    },
  })
}
