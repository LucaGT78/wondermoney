import { describe, expect, it, vi } from 'vitest';

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { seedPortfolio } from '@app/__tests__/__helpers__/portfolio-fixtures';
import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { ADVISORY_LOCK_NAMESPACE } from '@app/database/advisory-locks';
import { Appuser } from '@entity/Appuser';
import { FinancialAsset } from '@entity/FinancialAsset';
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

/*
 * Two members selling the same shares at once, from two devices: each sale checks the holding
 * and then writes, so without a lock both would pass the check and the portfolio would hold
 * minus ten. Sales on one portfolio take turns on its advisory lock. Two sessions contending need
 * a real server; PGlite is a single backend (see `pg-test-db.ts`).
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('selling the same holding from two places at once', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'] });

  const waitingOnPortfolio = async (portfolioKey: number) => {
    const [row] = await db.em().getConnection().execute<{ count: string }[]>(
      `select count(*) from pg_locks where locktype = 'advisory' and not granted and objsubid = 2 and classid = ? and objid = ?
       and database = (select oid from pg_database where datname = current_database())`,
      [ADVISORY_LOCK_NAMESPACE.PORTFOLIO_TRADES, portfolioKey],
    );
    return Number(row?.count);
  };

  it('lets one of two sales of the whole holding through and refuses the other', async () => {
    const household = await seedHousehold(db.em());
    const setup = await seedPortfolio(db.em(), household);
    const portfolioKey = setup.portfolio.portfolioKey;
    const trade = (type: number) => async () => {
      // Each sale runs in its own EntityManager, so on its own connection.
      const em = db.em();
      const appuser = await em.findOneOrFail(Appuser, { appuserKey: setup.appuser.appuserKey }, { filters: false, populate: ['currencyKey'] });
      const financialAsset = await em.findOneOrFail(FinancialAsset, { financialAssetKey: setup.asset.financialAssetKey });
      await portfolioTransactionService.createPortfolioTransaction(appuser, {
        assetSymbol: financialAsset.symbol,
        financialAsset,
        financialTransactionTypeId: type,
        portfolioId: portfolioKey,
        quantity: 10,
        settlementCurrencyId: household.currency.currencyKey,
        skipMaintenance: true,
        tenantId: household.tenant.tenantKey,
        transactionDate: new Date(type === FINANCIAL_TRANSACTION_TYPES.BUY ? '2026-07-17T00:00:00Z' : '2026-07-20T00:00:00Z'),
        unitPrice: 100,
      }, em);
    };
    await trade(FINANCIAL_TRANSACTION_TYPES.BUY)();

    // Hold the portfolio's lock until both sales are waiting for it, so they overlap for certain.
    const blocker = db.em();
    await blocker.begin();
    await blocker.getConnection().execute('select pg_advisory_xact_lock(?, ?)', [ADVISORY_LOCK_NAMESPACE.PORTFOLIO_TRADES, portfolioKey], 'all', blocker.getTransactionContext());
    const pending = [trade(FINANCIAL_TRANSACTION_TYPES.SELL)(), trade(FINANCIAL_TRANSACTION_TYPES.SELL)()];
    let sales: PromiseSettledResult<void>[];
    try {
      await vi.waitFor(async () => {
        expect(await waitingOnPortfolio(portfolioKey)).toBe(2);
      }, { interval: 10, timeout: 5_000 });
    } finally {
      await blocker.commit();
      sales = await Promise.allSettled(pending);
    }

    expect(sales.filter((sale) => sale.status === 'fulfilled')).toHaveLength(1);
    const [refused] = sales.filter((sale): sale is PromiseRejectedResult => sale.status === 'rejected');
    expect(refused?.reason).toBeInstanceOf(BadRequestError);
    const sells = await db.em().find(FinancialTransaction, { financialTransactionTypeKey: { financialTransactionTypeKey: FINANCIAL_TRANSACTION_TYPES.SELL } }, { filters: false });
    expect(sells).toHaveLength(1);
  });
});
