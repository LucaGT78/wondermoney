import { useQuery } from '@tanstack/react-query'

import { useProductRuntime } from '@/components/providers/product-runtime-provider'
import type { AmountsCompleteness } from '@/lib/api/completeness'

import { transactionsKey, transactionsRootKey } from './query-keys'
import { createAggregateTransactionsEndpoint, createTransactionFlowsEndpoint, type TransactionFilters } from './transactions-contract'

export type FigureState<T> = Readonly<{ status: 'loading' } | { status: 'error' } | { status: 'loaded'; value: T }>

export type TransactionsLeadData = Readonly<{
  flows: FigureState<{ completeness?: AmountsCompleteness; moneyIn: number; moneyOut: number }>
  reviewCount: FigureState<number>
}>

/**
 * The figures above the all-accounts ledger, from the same endpoints web's
 * `TransactionsLead` reads: money in and out exclude transfers over the date
 * range (every account, whatever the filters), and the review
 * count is the server's total for unreviewed rows in that range.
 */
export function useTransactionsLead(range: Pick<TransactionFilters, 'fromDate' | 'toDate'>, enabled: boolean): TransactionsLeadData {
  const { runtime } = useProductRuntime()
  if (!runtime) throw new Error('The transactions lead requires an authenticated runtime')
  const scoped = Boolean(range.fromDate && range.toDate)
  const flowFilters: TransactionFilters = { fromDate: range.fromDate, toDate: range.toDate, excludeTransfers: true, limit: 1 }
  const flowQuery = useQuery({
    queryKey: [...transactionsRootKey(runtime.epochId), 'lead-flows', range.fromDate ?? null, range.toDate ?? null],
    queryFn: () => runtime.apiClient.read(createTransactionFlowsEndpoint(flowFilters)),
    enabled: enabled && scoped,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
  const reviewFilters: TransactionFilters = { fromDate: range.fromDate, toDate: range.toDate, needsReview: true }
  const review = useQuery({
    queryKey: transactionsKey(runtime.epochId, reviewFilters),
    queryFn: () => runtime.apiClient.read(createAggregateTransactionsEndpoint(reviewFilters)),
    enabled,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })

  const flows: TransactionsLeadData['flows'] = !scoped
    ? { status: 'error' }
    : flowQuery.data
      ? {
          status: 'loaded',
          value: { moneyIn: flowQuery.data.moneyIn, moneyOut: flowQuery.data.moneyOut, completeness: flowQuery.data.completeness },
        }
      : flowQuery.isError ? { status: 'error' } : { status: 'loading' }
  const reviewCount: TransactionsLeadData['reviewCount'] = review.data
    ? { status: 'loaded', value: review.data.total ?? review.data.transactions.filter((row) => row.transactionKey > 0).length }
    : review.isError ? { status: 'error' } : { status: 'loading' }
  return { flows, reviewCount }
}
