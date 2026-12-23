import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

import { useTransactionsLead } from './use-transactions-lead'

const mockRead = jest.fn()
jest.mock('@/components/providers/product-runtime-provider', () => ({
  useProductRuntime: () => ({ runtime: { epochId: 9, apiClient: { read: mockRead } } }),
}))

it('excludes transfers from the flows while leaving the ledger count independent', async () => {
  mockRead.mockImplementation((endpoint: { path: string }) => {
    if (endpoint.path.includes('unreviewedOnly=true')) return Promise.resolve({ total: 4, transactions: [] })
    if (endpoint.path.includes('excludeTransfers=true')) return Promise.resolve({ moneyIn: 10, moneyOut: 20, completeness: { currencyCode: 'EUR', isComplete: true }, transactions: [] })
    return Promise.resolve({ metrics: [{ inflowCurrentPeriod: 110, outflowCurrentPeriod: 120 }] })
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const hook = await renderHook(() => useTransactionsLead({ fromDate: '2026-07-01T00:00:00Z', toDate: '2026-07-31T23:59:59Z' }, true), { wrapper })
  await waitFor(() => expect(hook.result.current.flows).toEqual({ status: 'loaded', value: { moneyIn: 10, moneyOut: 20, completeness: { currencyCode: 'EUR', isComplete: true } } }))
  expect(hook.result.current.reviewCount).toEqual({ status: 'loaded', value: 4 })
  await hook.unmount()
  client.clear()
})
