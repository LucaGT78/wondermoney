import { useQuery } from '@tanstack/react-query'

import { useProductRuntime } from '@/components/providers/product-runtime-provider'

import {
  settlementCurrenciesEndpoint,
  transactionTypesEndpoint,
} from './manual-transaction-contract'

export const transactionTypesKey = (epochId: number) => ['transaction-create', epochId, 'types'] as const
const settlementCurrenciesKey = (epochId: number) => ['transaction-create', epochId, 'currencies'] as const

const queryOptions = { retry: false, refetchOnReconnect: false, refetchOnWindowFocus: false } as const

export function useManualTransactionMetadata() {
  const { runtime } = useProductRuntime()
  if (!runtime) throw new Error('useManualTransactionMetadata requires an authenticated runtime')
  return {
    types: useQuery({ queryKey: transactionTypesKey(runtime.epochId), queryFn: () => runtime.apiClient.read(transactionTypesEndpoint), ...queryOptions }),
    currencies: useQuery({ queryKey: settlementCurrenciesKey(runtime.epochId), queryFn: () => runtime.apiClient.read(settlementCurrenciesEndpoint), ...queryOptions }),
  }
}
