import {
  createManualTransactionEndpoint,
  freezeManualTransaction,
  settlementCurrenciesEndpoint,
  settlementCurrenciesResponseSchema,
  transactionTypesEndpoint,
  transactionTypesResponseSchema,
} from './manual-transaction-contract'

describe('manual transaction contract', () => {
  const valid = {
    accountId: 7,
    transactionDate: '2026-07-19',
    transactionTypeId: 3,
    settlementAmount: '12.50',
    settlementCurrencyId: 151,
    categoryId: 4,
    description: '  Lunch  ',
    notes: '  Split with Ana  ',
  }

  it('freezes the exact mixed API body and accepts empty 201', () => {
    const frozen = freezeManualTransaction(valid, new Date('2026-07-20T10:00:00Z'))
    expect(frozen).toEqual({
      accountId: 7,
      payload: {
        transactionDate: '2026-07-19T12:00:00.000Z',
        transactionTypeId: '3',
        settlementAmount: '12.50',
        settlementCurrencyId: '151',
        categoryId: '4',
        description: 'Lunch',
        notes: 'Split with Ana',
      },
    })
    const endpoint = createManualTransactionEndpoint(7)
    expect(endpoint).toMatchObject({ method: 'POST', path: '/v1/account/7/transaction' })
    expect(endpoint.schema.parse(undefined)).toBeUndefined()
    expect(() => endpoint.schema.parse({ transactionKey: 1 })).toThrow()
  })

  it.each([
    ['future date', { ...valid, transactionDate: '2026-07-21' }],
    ['signed amount', { ...valid, settlementAmount: '-12.5' }],
    ['positive sign', { ...valid, settlementAmount: '+12.5' }],
    ['nonfinite amount', { ...valid, settlementAmount: 'Infinity' }],
    ['zero amount', { ...valid, settlementAmount: '0' }],
  ])('rejects %s before dispatch', (_label, draft) => {
    expect(() => freezeManualTransaction(draft, new Date('2026-07-20T10:00:00Z'))).toThrow()
  })

  it('omits a transfer category even if stale category state is provided', () => {
    const result = freezeManualTransaction({
      ...valid,
      destinationAccountId: 8,
      incomingDescription: 'From Everyday',
      outgoingDescription: 'To Savings',
    }, new Date('2026-07-20T10:00:00Z'))
    expect(result.payload).not.toHaveProperty('categoryId')
    expect(result.payload).toHaveProperty('destinationAccountId', 8)
  })

  it('does not include merchant fields in manual transaction requests', () => {
    const result = freezeManualTransaction(valid, new Date('2026-07-20T10:00:00Z'))
    expect(result.payload).not.toHaveProperty('transactionMerchantId')
    expect(result.payload).not.toHaveProperty('transactionMerchantName')
  })

  it('uses tolerant type and currency metadata schemas', () => {
    expect(transactionTypesEndpoint.path).toBe('/v1/account/transaction-types')
    expect(settlementCurrenciesEndpoint.path).toBe('/v1/account/currencies')
    expect(transactionTypesResponseSchema.parse({ transactionTypes: [{ transactionTypeKey: 1, name: 'payment' }] })).toBeTruthy()
    expect(settlementCurrenciesResponseSchema.parse({ currencies: [{ currencyKey: 151, code: 'EUR', description: 'Euro' }] })).toBeTruthy()
    expect(transactionTypesResponseSchema.parse({ transactionTypes: [{ transactionTypeKey: 1, name: 'payment', extra: true }] })).toEqual({ transactionTypes: [{ transactionTypeKey: 1, name: 'payment' }] })
    expect(settlementCurrenciesResponseSchema.parse({ currencies: [{ currencyKey: 151, code: 'EUR', description: 'Euro', symbol: '€' }], extra: 1 })).toEqual({ currencies: [{ currencyKey: 151, code: 'EUR', description: 'Euro' }] })
  })
})
