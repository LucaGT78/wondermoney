import { describe, expect, it } from 'vitest';

import {
  parsePortfolioTaxReview,
  type PortfolioTaxReviewFile,
} from '../lib/portfolio-tax-review';

const report: PortfolioTaxReviewFile = {
  format: 'wondermoney-portfolio-tax-review',
  version: 1,
  year: 2026,
  reportCurrency: 'EUR',
  sales: [
    {
      transactionKey: 10,
      portfolioKey: 2,
      symbol: 'EXAMPLE',
      portfolioName: 'Investments',
      date: '2026-03-10T00:00:00.000Z',
      holdingPeriodStart: null,
      quantity: 2,
      costBasis: 400.25,
      proceeds: 500.5,
      currencyCode: 'EUR',
      feeConversionIncomplete: false,
    },
  ],
};

describe('portfolio tax review file', () => {
  it('round trips the accounting amounts without applying a tax treatment', () => {
    expect(parsePortfolioTaxReview(JSON.stringify(report))).toEqual(report);
  });
  it.each([
    { version: 2 },
    { sales: [] },
    { year: 2025 },
    { sales: [report.sales[0], report.sales[0]] },
    { sales: [{ ...report.sales[0], proceeds: null }] },
    { sales: [{ ...report.sales[0], date: '2026-02-30' }] },
    { sales: [{ ...report.sales[0], date: '2025-03-10' }] },
  ])('rejects invalid or ambiguous review files: %j', (patch) => {
    expect(() =>
      parsePortfolioTaxReview(JSON.stringify({ ...report, ...patch })),
    ).toThrow();
  });
});
