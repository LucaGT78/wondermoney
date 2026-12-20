import { useQuery } from '@tanstack/react-query'

import { useProductRuntime } from '@/components/providers/product-runtime-provider'

import { createAccountTypesEndpoint } from './accounts-contract'

export function useAccountTypes() {
  const { runtime } = useProductRuntime()
  if (!runtime) throw new Error('useAccountTypes requires an authenticated runtime')

  return useQuery({
    queryKey: ['account-types', runtime.epochId],
    queryFn: () => runtime.apiClient.read(createAccountTypesEndpoint()),
    staleTime: Infinity,
  })
}
