import { beforeEach, describe, expect, it, vi } from 'vitest';

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { type PortfolioSetup, seedPortfolio } from '@app/__tests__/__helpers__/portfolio-fixtures';
import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { FinancialTransaction } from '@entity/FinancialTransaction';
import { BadRequestError } from '@utils/errors';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('../stock-split-sync.service', async (importOriginal) => ({ ...(await importOriginal<object>()), syncStockSplitsForAsset: vi.fn() }));
vi.mock('../portfolio-snapshot.service', () => ({ default: { backfillSnapshotsForPortfolio: vi.fn() } }));
vi.mock('../asset-price.service', async (importOriginal) => {
  const original = (await importOriginal<{ default: object }>()).default;
  return { default: Object.assign(Object.create(original) as object, { ensureRecentAssetPrice: vi.fn() }) };
});

import portfolioTransactionService from '../portfolio-transaction.service';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

/*
 * Trades start at 1900-01-01 whoever records them: the request validator refuses earlier dates,
 * and the service refuses them too for the callers that skip it, such as a CSV import's rows.
 */
describe('recording a portfolio trade before 1900', () => {
  const db = useTestDatabase();
  const deps = { enqueue: { send: vi.fn(), sendAfter: vi.fn() } };
  let setup: PortfolioSetup;

  beforeEach(async () => {
    setup = await seedPortfolio(db.em(), await seedHousehold(db.em()));
  });

  const buy = (transactionDate: Date) => portfolioTransactionService.createPortfolioTransaction(setup.appuser, {
    assetSymbol: setup.asset.symbol,
    financialAsset: setup.asset,
    financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY,
    portfolioId: setup.portfolio.portfolioKey,
    quantity: 1,
    settlementCurrencyId: setup.usd.currencyKey,
    skipMaintenance: true,
    transactionDate,
    unitPrice: 10,
  }, setup.em);

  const stored = () => db.em().find(FinancialTransaction, { portfolioKey: { portfolioKey: setup.portfolio.portfolioKey } }, { filters: false });

  it('refuses a buy dated before 1900 and stores nothing', async () => {
    await expect(buy(day('1899-12-31'))).rejects.toBeInstanceOf(BadRequestError);
    await expect(buy(day('0100-01-01'))).rejects.toThrow('Date cannot be before 1900-01-01');
    expect(await stored()).toHaveLength(0);

    await buy(day('1900-01-01'));
    expect(await stored()).toHaveLength(1);
  });

  it('refuses moving a trade before 1900, and still lets one stored there earlier be edited', async () => {
    await buy(day('2026-01-01'));
    const [trade] = await stored();
    if (!trade) throw new Error('The buy was not stored');
    const update = (params: { notes?: string; transactionDate?: Date }) =>
      portfolioTransactionService.updatePortfolioTransaction(setup.appuser, setup.portfolio.portfolioKey, trade.transactionKey, params, deps);

    await expect(update({ transactionDate: day('1899-12-31') })).rejects.toBeInstanceOf(BadRequestError);
    expect((await stored())[0]?.transactionDate).toEqual(day('2026-01-01'));

    await db.em().nativeUpdate(FinancialTransaction, { transactionKey: trade.transactionKey }, { transactionDate: day('1850-06-01') }, { filters: false });
    await update({ notes: 'from the old ledger' });
    expect(await stored()).toMatchObject([{ notes: 'from the old ledger', transactionDate: day('1850-06-01') }]);
  });
});
