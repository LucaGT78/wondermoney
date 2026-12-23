import { useQuery } from '@tanstack/react-query'

import { useProductRuntime } from '@/components/providers/product-runtime-provider'

import { preferencesEndpoint } from './preview-features-contract'
import { userPreferencesQueryKey } from './use-user-preferences'

export function useHideSystemCategories(): boolean {
  const { runtime } = useProductRuntime()
  const query = useQuery({
    enabled: Boolean(runtime),
    queryFn: () => {
      if (!runtime) throw new Error('Category preferences require an authenticated runtime')
      return runtime.apiClient.read(preferencesEndpoint)
    },
    queryKey: userPreferencesQueryKey(runtime?.epochId ?? 0),
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
  })
  return query.data?.hideSystemCategories === true
}
