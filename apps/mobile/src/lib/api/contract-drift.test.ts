import { z } from 'zod'

import { createQuoteEndpoint } from '@/features/markets/markets-contract'
import { createRulePresetPreviewEndpoint } from '@/features/rules/rule-presets-contract'

import { describeContractDrift, routeTemplate } from './contract-drift'
import { readEndpoint } from './runtime-schema'

const failureOf = (schema: z.ZodType, body: unknown): z.ZodError => {
  const parsed = schema.safeParse(body)
  if (parsed.success) throw new Error('Expected the fixture to fail its schema')
  return parsed.error
}

describe('routeTemplate', () => {
  it.each([
    ['GET', '/v1/account', 'GET /v1/account'],
    ['GET', '/v1/loan/12/repayments', 'GET /v1/loan/:param/repayments'],
    ['PATCH', '/v1/loan/12/repayments/7', 'PATCH /v1/loan/:param/repayments/:param'],
    ['GET', '/v1/account/cashflow?fromDate=2026-11-01T00%3A00%3A00.000Z&memberKeys=4', 'GET /v1/account/cashflow'],
    ['GET', '/v1/insights?month=2026-11#top', 'GET /v1/insights'],
    ['GET', '/v1/financial-markets/ticker/AAPL.US/quote', 'GET /v1/financial-markets/ticker/:param/quote'],
    ['GET', '/v1/financial-markets/ticker/alice/quote', 'GET /v1/financial-markets/ticker/:param/quote'],
    ['GET', '/v1/household/invites/alice/accept', 'GET /v1/household/invites/:param/accept'],
    ['GET', '/v1/user/1f0c6a2e-4b7d-4c1e-9a3f-2b6d8e0c4a71', 'GET /v1/user/:param'],
    ['DELETE', '/v1/user/me/push-devices/ExponentPushToken%5Bxyz%5D', 'DELETE /v1/user/me/push-devices/:param'],
    ['POST', '/v1/household/invites/qwertyuiopasdfghjklzxcvbnmqwertyu/accept', 'POST /v1/household/invites/:param/accept'],
    ['GET', '/v1/account/cashflow', 'GET /v1/account/cashflow'],
    ['GET', '/v1/account/', 'GET /v1/account'],
    ['GET', '/v1/alice/private-notes?email=alice@example.test', 'GET (unknown route)'],
    ['alice', '/v1/account', 'UNKNOWN /v1/account'],
  ])('%s %s is named %s', (method, path, expected) => {
    expect(routeTemplate(method, path)).toBe(expected)
  })

  it('uses the declared route for endpoint factories accepting lowercase parameters', () => {
    for (const [endpoint, expected] of [
      [createQuoteEndpoint('sample'), 'GET /v1/financial-markets/ticker/:param/quote'],
      [createRulePresetPreviewEndpoint('pt-pt'), 'GET /v1/rule/presets/:param'],
    ] as const) {
      expect(describeContractDrift(endpoint).route).toBe(expected)
    }
  })

  it('maps every sign-in, home-screen, and import-session route without degrading to (unknown route)', () => {
    const routes: readonly [string, string, string][] = [
      ['POST', '/v1/auth/callback', 'POST /v1/auth/callback'],
      ['GET', '/v1/user/me/service-analytics', 'GET /v1/user/me/service-analytics'],
      ['GET', '/v1/user/me/profile', 'GET /v1/user/me/profile'],
      ['GET', '/v1/user/me/preferences', 'GET /v1/user/me/preferences'],
      ['GET', '/v1/user/me/onboarding', 'GET /v1/user/me/onboarding'],
      ['GET', '/v1/user/me/push-preferences', 'GET /v1/user/me/push-preferences'],
      ['GET', '/v1/banking/alerts', 'GET /v1/banking/alerts'],
      ['GET', '/v1/household', 'GET /v1/household'],
      ['GET', '/v1/account', 'GET /v1/account'],
      ['GET', '/v1/account/transaction', 'GET /v1/account/transaction'],
      ['GET', '/v1/account/transaction/review-summary', 'GET /v1/account/transaction/review-summary'],
      ['GET', '/v1/account/cashflow?fromDate=1780272000000&toDate=1795219199999&timezone=Europe%2FLisbon', 'GET /v1/account/cashflow'],
      ['GET', '/v1/account/transaction/category-spending?fromDate=1793491200000&toDate=1795183200000&timezone=Europe%2FLisbon&limit=1', 'GET /v1/account/transaction/category-spending'],
      ['GET', '/v1/insights', 'GET /v1/insights'],
      ['GET', '/v1/portfolio', 'GET /v1/portfolio'],
      ['GET', '/v1/net-worth', 'GET /v1/net-worth'],
      ['GET', '/v1/net-worth/history?granularity=monthly&months=12', 'GET /v1/net-worth/history'],
      ['GET', '/v1/budget/full', 'GET /v1/budget/full'],
      ['GET', '/v1/budget/2/2026/11', 'GET /v1/budget/:param/:param/:param'],
      ['GET', '/v1/loan', 'GET /v1/loan'],
      ['GET', '/v1/instance', 'GET /v1/instance'],
      ['GET', '/v1/financial-markets/screener?limit=25', 'GET /v1/financial-markets/screener'],
      ['GET', '/v1/portfolio-import-sessions/42?limit=25', 'GET /v1/portfolio-import-sessions/:param'],
      ['POST', '/v1/portfolio-import-sessions/42/parse', 'POST /v1/portfolio-import-sessions/:param/parse'],
      ['POST', '/v1/portfolio-import-sessions/42/column-mapping/suggest', 'POST /v1/portfolio-import-sessions/:param/column-mapping/suggest'],
      ['PATCH', '/v1/portfolio-import-sessions/42/column-mapping', 'PATCH /v1/portfolio-import-sessions/:param/column-mapping'],
      ['PATCH', '/v1/portfolio-import-sessions/42/asset-mappings', 'PATCH /v1/portfolio-import-sessions/:param/asset-mappings'],
      ['POST', '/v1/portfolio-import-sessions/42/confirm', 'POST /v1/portfolio-import-sessions/:param/confirm'],
      ['POST', '/v1/transaction-import-sessions', 'POST /v1/transaction-import-sessions'],
      ['GET', '/v1/transaction-import-sessions/550e8400-e29b-41d4-a716-446655440000?page=1&pageSize=25', 'GET /v1/transaction-import-sessions/:param'],
      ['PATCH', '/v1/transaction-import-sessions/550e8400-e29b-41d4-a716-446655440000/rows', 'PATCH /v1/transaction-import-sessions/:param/rows'],
      ['PATCH', '/v1/transaction-import-sessions/550e8400-e29b-41d4-a716-446655440000/account-mapping', 'PATCH /v1/transaction-import-sessions/:param/account-mapping'],
      ['POST', '/v1/transaction-import-sessions/550e8400-e29b-41d4-a716-446655440000/parse', 'POST /v1/transaction-import-sessions/:param/parse'],
      ['POST', '/v1/transaction-import-sessions/550e8400-e29b-41d4-a716-446655440000/commit', 'POST /v1/transaction-import-sessions/:param/commit'],
      ['POST', '/v1/transaction-import-sessions/550e8400-e29b-41d4-a716-446655440000/cancel', 'POST /v1/transaction-import-sessions/:param/cancel'],
    ]
    for (const [method, path, expected] of routes) {
      expect(routeTemplate(method, path)).toBe(expected)
    }
  })
})

describe('describeContractDrift', () => {
  const schema = z.object({
    portfolios: z.array(z.object({
      balance: z.number().finite(),
      currencyKey: z.object({ code: z.string().regex(/^[A-Z]{3}$/) }),
      name: z.string(),
    })),
    totals: z.record(z.string(), z.object({ amount: z.number() })),
  })
  const endpoint = readEndpoint({ method: 'GET', path: '/v1/portfolio/42?member=7', schema })

  it('names the route and the failing fields by the schema keys, with array items as []', () => {
    const error = failureOf(schema, {
      portfolios: [{ balance: null, currencyKey: { code: 'EUR' }, name: 'Pension' }],
      totals: {},
    })

    expect(describeContractDrift(endpoint, error)).toEqual({
      route: 'GET /v1/portfolio/:param',
      schemaIssues: ['portfolios[].balance (invalid_type, expected number)'],
    })
  })

  it('never carries a received value or a record key, which is data', () => {
    const error = failureOf(schema, {
      portfolios: [{ balance: 'Maria Silva 1234.56', currencyKey: { code: 'maria@example.com' }, name: 'Pension' }],
      totals: { 'Maria Silva savings': { amount: 'IBAN PT50 0002' } },
    })

    const drift = describeContractDrift(endpoint, error)
    const text = JSON.stringify(drift)

    expect(drift.schemaIssues).toEqual([
      'portfolios[].balance (invalid_type, expected number)',
      'portfolios[].currencyKey.code (invalid_format)',
      'totals[*].amount (invalid_type, expected number)',
    ])
    for (const value of ['Maria', '1234.56', 'example.com', 'IBAN', 'PT50', 'Pension', '42', 'member']) {
      expect(text).not.toContain(value)
    }
  })

  it('follows optional, nullable, union, pipe and lazy schemas to the declared keys', () => {
    const nested = z.object({
      outer: z.lazy(() => z.object({
        choice: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('a'), amount: z.number() }),
          z.object({ kind: z.literal('b'), label: z.string() }),
        ]),
      })).nullable().optional(),
    }).transform((value) => value)
    const error = failureOf(nested, { outer: { choice: { kind: 'a', amount: 'x' } } })

    expect(describeContractDrift(readEndpoint({ method: 'GET', path: '/v1/nested', schema: nested }), error).schemaIssues)
      .toEqual(['outer.choice.amount (invalid_type, expected number)'])
  })

  it('redacts dynamic record keys even when another schema field has the same name', () => {
    const record = z.object({
      name: z.string(),
      totals: z.record(z.string(), z.object({ amount: z.number() })),
    })
    const error = failureOf(record, { name: 'Example', totals: { name: { amount: 'invalid' } } })

    expect(describeContractDrift(readEndpoint({ method: 'GET', path: '/v1/account', schema: record }), error).schemaIssues)
      .toEqual(['totals[*].amount (invalid_type, expected number)'])
  })

  it('redacts invalid record keys and catchall keys at their own position', () => {
    const records = z.object({
      name: z.string(),
      totals: z.record(z.string().regex(/^[A-Z]{3}$/), z.number()),
      extra: z.object({}).catchall(z.number()),
    })
    const error = failureOf(records, { name: 'Example', totals: { name: 1 }, extra: { name: 'private' } })

    expect(describeContractDrift({ method: 'GET', path: '/v1/account', schema: records }, error).schemaIssues).toEqual([
      'totals[*] (invalid_key)',
      'extra[*] (invalid_type, expected number)',
    ])
  })

  it('follows intersections and tuple items without treating numeric record keys as indices', () => {
    const composed = z.intersection(
      z.object({ name: z.string() }),
      z.object({ values: z.tuple([z.record(z.string(), z.object({ amount: z.number() }))]) }),
    )
    const error = failureOf(composed, { name: 'Example', values: [{ 0: { amount: 'private' } }] })

    expect(describeContractDrift({ method: 'GET', path: '/v1/account', schema: composed }, error).schemaIssues)
      .toEqual(['values[][*].amount (invalid_type, expected number)'])
  })

  it('never copies free-form expected types, messages or custom paths from refinements', () => {
    const custom = z.string().superRefine((value, context) => {
      context.addIssue({ code: 'invalid_type', expected: value, message: value, path: [value] })
    })
    const error = failureOf(custom, 'alice')

    expect(describeContractDrift({ method: 'GET', path: '/v1/account', schema: custom }, error).schemaIssues)
      .toEqual(['[*] (invalid_type)'])
  })

  it('names three issues and counts the rest', () => {
    const flat = z.object({ a: z.string(), b: z.string(), c: z.string(), d: z.string(), e: z.string() })
    const error = failureOf(flat, {})

    expect(describeContractDrift(readEndpoint({ method: 'GET', path: '/v1/flat', schema: flat }), error).schemaIssues).toEqual([
      'a (invalid_type, expected string)',
      'b (invalid_type, expected string)',
      'c (invalid_type, expected string)',
      '+2 more',
    ])
  })

  it('names the root when the whole body is wrong, and only the route without a schema failure', () => {
    const error = failureOf(schema, '<html>Bad gateway</html>')

    expect(describeContractDrift(endpoint, error).schemaIssues).toEqual(['(root) (invalid_type, expected object)'])
    expect(describeContractDrift(endpoint)).toEqual({ route: 'GET /v1/portfolio/:param', schemaIssues: [] })
  })
})
