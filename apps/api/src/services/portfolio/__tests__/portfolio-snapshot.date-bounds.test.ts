import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { addAssetPrice, addExchangeRate, type PortfolioSetup, seedPortfolio } from '@app/__tests__/__helpers__/portfolio-fixtures';
import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { FinancialTransaction } from '@entity/FinancialTransaction';
import { PortfolioSnapshot } from '@entity/PortfolioSnapshot';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('../stock-split-sync.service', async (importOriginal) => ({ ...(await importOriginal<object>()), syncStockSplitsForAsset: vi.fn() }));

import portfolioSnapshotService, { SNAPSHOT_WRITE_CHUNK } from '../portfolio-snapshot.service';
import portfolioTransactionService from '../portfolio-transaction.service';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/*
 * A portfolio's history is one snapshot a day from its first trade. Trades and prices start at
 * 1900-01-01 now, but rows stored before that bound existed may be older: the history still
 * starts at 1900-01-01, with those trades and prices counted from that day.
 */
describe('portfolio snapshot date bounds', () => {
  const db = useTestDatabase();
  let household: Household;
  let setup: PortfolioSetup;

  beforeEach(async () => {
    household = await seedHousehold(db.em());
    setup = await seedPortfolio(db.em(), household);
    await addExchangeRate(setup.em, setup.usd, household.currency, '1850-01-01', 1);
  });

  /** A buy recorded through the service, then moved to `date` as a row stored before the bound would be. */
  const storedBuy = async (date: string, quantity: number) => {
    await portfolioTransactionService.createPortfolioTransaction(setup.appuser, {
      assetSymbol: setup.asset.symbol,
      financialAsset: setup.asset,
      financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY,
      portfolioId: setup.portfolio.portfolioKey,
      quantity,
      settlementCurrencyId: setup.usd.currencyKey,
      skipMaintenance: true,
      transactionDate: day('2026-01-01'),
      unitPrice: 10,
    }, setup.em);
    await db.em().nativeUpdate(FinancialTransaction, { portfolioKey: { portfolioKey: setup.portfolio.portfolioKey } }, { transactionDate: day(date) }, { filters: false });
  };

  const storedSnapshotDays = async () => (await db.em().find(
    PortfolioSnapshot,
    { portfolioKey: { portfolioKey: setup.portfolio.portfolioKey } },
    { filters: false, orderBy: { snapshotDate: 'ASC' } },
  )).map((snapshot) => isoDay(snapshot.snapshotDate));

  it('starts a history whose first trade is stored before 1900 on 1900-01-01, holding that trade and its price', async () => {
    await storedBuy('1850-06-01', 2);
    await addAssetPrice(setup.em, setup.asset, '1850-06-01', 10);

    const plan = await portfolioSnapshotService.computeSnapshotsForPortfolio(setup.portfolio.portfolioKey, undefined, day('1900-01-03'), db.em());

    expect(plan && isoDay(plan.startDate)).toBe('1900-01-01');
    expect(plan?.snapshots.map((snapshot) => [isoDay(snapshot.snapshotDate), Number(snapshot.totalValue)])).toEqual([
      ['1900-01-01', 20],
      ['1900-01-02', 20],
      ['1900-01-03', 20],
    ]);
  });

  it('starts a rebuild asked to begin before 1900 on 1900-01-01, and writes nothing earlier', async () => {
    await storedBuy('1850-06-01', 1);
    await addAssetPrice(setup.em, setup.asset, '1850-06-01', 10);

    await portfolioSnapshotService.backfillSnapshotsForPortfolio(setup.portfolio.portfolioKey, day('0100-01-01'), day('1900-01-02'), db.em());

    expect(await storedSnapshotDays()).toEqual(['1900-01-01', '1900-01-02']);
  });

  it('drops days stored before 1900 when the whole history is rebuilt, and keeps them on a partial one', async () => {
    await storedBuy('1850-06-01', 2);
    await addAssetPrice(setup.em, setup.asset, '1850-06-01', 10);
    const em = db.em();
    em.create(PortfolioSnapshot, { currencyKey: setup.portfolio.currencyKey, portfolioKey: setup.portfolio, snapshotDate: day('1850-06-01'), totalValue: 20 }, { partial: true });
    await em.flush();

    await portfolioSnapshotService.backfillSnapshotsForPortfolio(setup.portfolio.portfolioKey, day('1900-01-02'), day('1900-01-02'), db.em());
    expect(await storedSnapshotDays()).toEqual(['1850-06-01', '1900-01-02']);

    await portfolioSnapshotService.backfillSnapshotsForPortfolio(setup.portfolio.portfolioKey, undefined, day('1900-01-02'), db.em());
    expect(await storedSnapshotDays()).toEqual(['1900-01-01', '1900-01-02']);
  });

  it('writes a history longer than one write batch once, every day, and rewrites it whole', async () => {
    await storedBuy('2020-01-01', 1);
    await addAssetPrice(setup.em, setup.asset, '2020-01-01', 10);
    const to = day('2023-12-31');
    const days = (to.getTime() - day('2020-01-01').getTime()) / 86_400_000 + 1;
    expect(days).toBeGreaterThan(SNAPSHOT_WRITE_CHUNK);

    await portfolioSnapshotService.backfillSnapshotsForPortfolio(setup.portfolio.portfolioKey, undefined, to, db.em());
    await portfolioSnapshotService.backfillSnapshotsForPortfolio(setup.portfolio.portfolioKey, undefined, to, db.em());

    const stored = await storedSnapshotDays();
    expect(stored).toHaveLength(days);
    expect(new Set(stored).size).toBe(days);
    expect([stored[0], stored.at(-1)]).toEqual(['2020-01-01', '2023-12-31']);
  });
});
