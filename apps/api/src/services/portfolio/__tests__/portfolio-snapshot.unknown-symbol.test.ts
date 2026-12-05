import type { Job } from 'pg-boss';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const eodhdClient = vi.hoisted(() => ({ getQuote: vi.fn() }));

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/market-data/eodhd.service', () => ({ default: eodhdClient, handleEodhdError: (error: unknown) => { throw error; } }));
vi.mock('../stock-split-sync.service', async (importOriginal) => ({ ...(await importOriginal<object>()), syncStockSplitsForAsset: vi.fn() }));

import { EodhdError } from '@wondermoney/shared';

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { addAssetPrice, addExchangeRate, seedPortfolio } from '@app/__tests__/__helpers__/portfolio-fixtures';
import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { DI } from '@app/database/di';
import type { PortfolioSnapshotAutoJobPayload } from '@app/jobs/portfolio-snapshot.queue';
import { handlePortfolioSnapshotAutoJob } from '@app/jobs/portfolio-snapshot.worker';
import { BackgroundOperationStatus } from '@entity/BackgroundOperation';
import { Currency } from '@entity/Currency';
import { FinancialAsset } from '@entity/FinancialAsset';
import { PortfolioSnapshot } from '@entity/PortfolioSnapshot';

import portfolioSnapshotService from '../portfolio-snapshot.service';
import portfolioTransactionService from '../portfolio-transaction.service';

/*
 * A holding whose symbol the market-data provider no longer knows (delisted, renamed, mistyped)
 * keeps its last stored price in the nightly snapshot instead of failing the whole portfolio.
 * Any other provider failure still fails it, so an outage stays visible.
 */
describe('the nightly snapshot of a portfolio holding a symbol the provider does not know', () => {
  const db = useTestDatabase();
  const ymd = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
  const UNKNOWN = 'GONE.US';
  const notFound = () => new EodhdError('EODHD API Error (404): Ticker Not Found', 'client_error', 404);
  const freshQuote = (close: number) => ({ change: 0, change_p: 0, close, code: 'AAPL', gmtoffset: 0, high: close, low: close, open: close, previousClose: close, timestamp: Math.floor(Date.now() / 1000), volume: 1 });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** A euro portfolio: 10 shares of a known stock and 4 of one the provider no longer lists, both priced in dollars. */
  async function portfolioWithUnknownSymbol(options: { unknownLastPrice?: number } = {}) {
    const household = await seedHousehold(db.em());
    const { appuser, asset, em, portfolio, usd } = await seedPortfolio(DI.em, household);
    const eur = await em.findOneOrFail(Currency, { currencyKey: household.currency.currencyKey });
    const gone = em.create(FinancialAsset, { currencyKey: usd, financialAssetTypeKey: asset.financialAssetTypeKey, name: 'Gone Corp', symbol: UNKNOWN }, { partial: true });
    await em.flush();
    await addExchangeRate(em, usd, eur, ymd(-10), 0.5);
    // Both last priced days ago, so tonight's run asks the provider for each.
    await addAssetPrice(em, asset, ymd(-5), 100, 'eodhd');
    if (options.unknownLastPrice !== undefined) await addAssetPrice(em, gone, ymd(-5), options.unknownLastPrice, 'eodhd');
    const trade = { financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: portfolio.portfolioKey, settlementCurrencyId: usd.currencyKey, skipMaintenance: true, transactionDate: new Date(`${ymd(-30)}T00:00:00Z`) };
    await portfolioTransactionService.createPortfolioTransaction(appuser, { ...trade, assetSymbol: asset.symbol, financialAsset: asset, quantity: 10, unitPrice: 90 }, em);
    await portfolioTransactionService.createPortfolioTransaction(appuser, { ...trade, assetSymbol: gone.symbol, financialAsset: gone, quantity: 4, unitPrice: 30 }, em);
    eodhdClient.getQuote.mockImplementation((symbol: string) => (symbol === UNKNOWN ? Promise.reject(notFound()) : Promise.resolve(freshQuote(120))));
    return { portfolio };
  }

  const storedSnapshots = (portfolioKey: number) => DI.em.fork().find(PortfolioSnapshot, { portfolioKey: { portfolioKey } }, { filters: false });

  it('values the unknown holding at its last stored price and the other at tonight\'s', async () => {
    const { portfolio } = await portfolioWithUnknownSymbol({ unknownLastPrice: 40 });

    const snapshot = await portfolioSnapshotService.updateSnapshotForToday(portfolio.portfolioKey);

    // 10 × $120 tonight plus 4 × $40 from its last stored price, $1,360, is €680 at 0.5.
    expect(Number(snapshot.totalValue)).toBeCloseTo(680, 2);
    expect(eodhdClient.getQuote).toHaveBeenCalledWith(UNKNOWN);
    const [stored] = await storedSnapshots(portfolio.portfolioKey);
    expect(Number(stored?.totalValue)).toBeCloseTo(680, 2);
  });

  it('leaves an unknown holding with no stored price out of the value, as any unpriced holding', async () => {
    const { portfolio } = await portfolioWithUnknownSymbol();

    const snapshot = await portfolioSnapshotService.updateSnapshotForToday(portfolio.portfolioKey);

    // 10 × $120 is €600 at 0.5; nothing is made up for the unpriced holding.
    expect(Number(snapshot.totalValue)).toBeCloseTo(600, 2);
  });

  it('still fails the portfolio when the provider fails in any other way', async () => {
    const { portfolio } = await portfolioWithUnknownSymbol({ unknownLastPrice: 40 });
    const outage = new EodhdError('EODHD API Error (503): Service Unavailable', 'server_error', 503);
    eodhdClient.getQuote.mockImplementation((symbol: string) => (symbol === UNKNOWN ? Promise.reject(outage) : Promise.resolve(freshQuote(120))));

    await expect(portfolioSnapshotService.updateSnapshotForToday(portfolio.portfolioKey)).rejects.toBe(outage);
    expect(await storedSnapshots(portfolio.portfolioKey)).toEqual([]);
  });

  it('lets the nightly job finish without a failure when the only problem is an unknown symbol', async () => {
    const { portfolio } = await portfolioWithUnknownSymbol({ unknownLastPrice: 40 });
    const bg = {
      attachQueueJob: vi.fn().mockResolvedValue(true),
      claimJobStart: vi.fn().mockResolvedValue(true),
      createQueuedOperation: vi.fn().mockResolvedValue(true),
      finishJob: vi.fn().mockResolvedValue(true),
      heartbeatJob: vi.fn().mockResolvedValue(true),
    };
    const job = { data: { cursor: portfolio.portfolioKey - 1 }, id: 'nightly-1' } as Job<PortfolioSnapshotAutoJobPayload>;

    await expect(handlePortfolioSnapshotAutoJob(job, { backgroundOperationService: bg, pageSize: 1 })).resolves.toBe(true);

    expect(bg.finishJob).toHaveBeenCalledWith(expect.any(String), 'nightly-1', expect.objectContaining({ status: BackgroundOperationStatus.SUCCEEDED }));
    expect(await storedSnapshots(portfolio.portfolioKey)).toHaveLength(1);
  });
});
