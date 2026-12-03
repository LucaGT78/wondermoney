import { hasRealTransaction } from './real-transactions'

describe('hasRealTransaction', () => {
  it('reads an opening balance alone as no transaction of the household’s own', () => {
    expect(hasRealTransaction([{ transactionKey: -4 }])).toBe(false)
    expect(hasRealTransaction([])).toBe(false)
    expect(hasRealTransaction(undefined)).toBe(false)
  })

  it('reads any real row, beside opening balances or not, as one', () => {
    expect(hasRealTransaction([{ transactionKey: -4 }, { transactionKey: 81 }])).toBe(true)
    expect(hasRealTransaction([{ transactionKey: 81 }])).toBe(true)
  })
})
