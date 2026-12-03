import { RequestContext } from '@mikro-orm/core';
import { describe, expect, it, vi } from 'vitest';

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { seedPortfolio } from '@app/__tests__/__helpers__/portfolio-fixtures';
import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { ADVISORY_LOCK_NAMESPACE } from '@app/database/advisory-locks';
import { Appuser } from '@entity/Appuser';
import { FinancialAsset } from '@entity/FinancialAsset';
import { FinancialAssetStockAdjustment } from '@entity/FinancialAssetStockAdjustment';
import { FinancialTransaction } from '@entity/FinancialTransaction';
import { BadRequestError } from '@utils/errors';

// As in a request, `DI.em` is the EntityManager of the request context the call runs in, so two
// calls running at once each have their own, on their own connection.
vi.mock('@app/app', async () => {
  const { DI } = await import('@app/database/di');
  const { RequestContext: Context } = await import('@mikro-orm/core');
  return {
    DI: new Proxy(DI, {
      get: (target, property, receiver) => (property === 'em' ? Context.getEntityManager() ?? target.em : Reflect.get(target, property, receiver) as unknown),
    }),
  };
});
vi.mock('../stock-split-sync.service', async (importOriginal) => ({ ...(await importOriginal<object>()), syncStockSplitsForAsset: vi.fn() }));
const backfillSnapshotsForPortfolio = vi.hoisted(() => vi.fn());
vi.mock('../portfolio-snapshot.service', () => ({ default: { backfillSnapshotsForPortfolio } }));
vi.mock('../asset-price.service', async (importOriginal) => {
  const original = (await importOriginal<{ default: object }>()).default;
  return { default: Object.assign(Object.create(original) as object, { ensureRecentAssetPrice: vi.fn() }) };
});

import portfolioTransactionService from '../portfolio-transaction.service';

/*
 * Two members changing the same holding at once, from two devices: each change checks the
 * holding and then writes, so without a lock both would pass the check against what was there
 * before the other, and the portfolio would end up oversold. Changes to one portfolio's trades
 * take turns on its advisory lock. Two sessions contending need a real server; PGlite is a single
 * backend (see `pg-test-db.ts`).
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('changing the same holding from two places at once', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'] });

  const waitingOnPortfolio = async (portfolioKey: number) => {
    const [row] = await db.em().getConnection().execute<{ count: string }[]>(
      `select count(*) from pg_locks where locktype = 'advisory' and not granted and objsubid = 2 and classid = ? and objid = ?
       and database = (select oid from pg_database where datname = current_database())`,
      [ADVISORY_LOCK_NAMESPACE.PORTFOLIO_TRADES, portfolioKey],
    );
    return Number(row?.count);
  };

  /**
   * Waits until every started change is waiting for the portfolio's lock. A change that fails
   * before it gets there (a 404 from the ownership check, say) is thrown at once, rather than
   * left unhandled behind a 5-second timeout on the waiter count: `vi.waitFor` retries whatever
   * its callback throws, so the callback stops polling and the error is thrown after it.
   */
  const untilQueued = async (portfolioKey: number, started: Promise<unknown>[]) => {
    const failures: unknown[] = [];
    for (const change of started) {
      void change.catch((error: unknown) => {
        failures.push(error);
      });
    }
    await vi.waitFor(async () => {
      if (failures.length > 0) return;
      expect(await waitingOnPortfolio(portfolioKey)).toBe(started.length);
    }, { interval: 10, timeout: 5_000 });
    if (failures.length > 0) throw failures[0];
  };

  /** Holds the portfolio's lock until `count` changes are waiting for it, so they overlap for certain. */
  const overlapping = async <T>(portfolioKey: number, start: () => Promise<T>[]): Promise<PromiseSettledResult<T>[]> => {
    const blocker = db.em();
    await blocker.begin();
    await blocker.getConnection().execute('select pg_advisory_xact_lock(?, ?)', [ADVISORY_LOCK_NAMESPACE.PORTFOLIO_TRADES, portfolioKey], 'all', blocker.getTransactionContext());
    const pending = start();
    try {
      await untilQueued(portfolioKey, pending);
    } finally {
      await blocker.commit();
      // Every started change finishes before the test goes on, also when one failed early.
      await Promise.allSettled(pending);
    }
    return Promise.allSettled(pending);
  };

  /**
   * Holds the portfolio's lock while the changes start one at a time, each after the one before
   * it is waiting for the lock, so they get it in that order once it is released.
   */
  const queuedInOrder = async <T>(portfolioKey: number, starts: (() => Promise<T>)[]): Promise<PromiseSettledResult<T>[]> => {
    const blocker = db.em();
    await blocker.begin();
    await blocker.getConnection().execute('select pg_advisory_xact_lock(?, ?)', [ADVISORY_LOCK_NAMESPACE.PORTFOLIO_TRADES, portfolioKey], 'all', blocker.getTransactionContext());
    const pending: Promise<T>[] = [];
    try {
      for (const start of starts) {
        pending.push(start());
        await untilQueued(portfolioKey, pending);
      }
    } finally {
      await blocker.commit();
      await Promise.allSettled(pending);
    }
    return Promise.allSettled(pending);
  };

  const seed = async () => {
    const household = await seedHousehold(db.em());
    const setup = await seedPortfolio(db.em(), household);
    const portfolioKey = setup.portfolio.portfolioKey;
    const trade = (type: number, quantity: number, day: string) => async () => {
      // Each trade runs in its own EntityManager, so on its own connection.
      const em = db.em();
      const appuser = await em.findOneOrFail(Appuser, { appuserKey: setup.appuser.appuserKey }, { filters: false, populate: ['currencyKey'] });
      const financialAsset = await em.findOneOrFail(FinancialAsset, { financialAssetKey: setup.asset.financialAssetKey });
      await portfolioTransactionService.createPortfolioTransaction(appuser, {
        assetSymbol: financialAsset.symbol,
        financialAsset,
        financialTransactionTypeId: type,
        portfolioId: portfolioKey,
        quantity,
        settlementCurrencyId: household.currency.currencyKey,
        skipMaintenance: true,
        tenantId: household.tenant.tenantKey,
        transactionDate: new Date(`${day}T00:00:00Z`),
        unitPrice: 100,
      }, em);
    };
    return { household, portfolioKey, setup, trade };
  };

  it('lets one of two sales of the whole holding through and refuses the other', async () => {
    const { portfolioKey, trade } = await seed();
    await trade(FINANCIAL_TRANSACTION_TYPES.BUY, 10, '2026-07-17')();

    const sales = await overlapping(portfolioKey, () => [
      trade(FINANCIAL_TRANSACTION_TYPES.SELL, 10, '2026-07-20')(),
      trade(FINANCIAL_TRANSACTION_TYPES.SELL, 10, '2026-07-20')(),
    ]);

    expect(sales.filter((sale) => sale.status === 'fulfilled')).toHaveLength(1);
    const [refused] = sales.filter((sale): sale is PromiseRejectedResult => sale.status === 'rejected');
    expect(refused?.reason).toBeInstanceOf(BadRequestError);
    const sells = await db.em().find(FinancialTransaction, { financialTransactionTypeKey: { financialTransactionTypeKey: FINANCIAL_TRANSACTION_TYPES.SELL } }, { filters: false });
    expect(sells).toHaveLength(1);
  });

  /*
   * A buy of 10 before a 2-for-1 split is 20 shares by a later sale of 10. Lowering it to 6 leaves
   * 12, and moving it after the split leaves 10: each edit alone still covers the sale. Both
   * together leave 6, so the second edit has to see the first and be refused.
   */
  it('checks the second of two edits of one buy against the first', async () => {
    const { household, portfolioKey, setup, trade } = await seed();
    setup.em.create(FinancialAssetStockAdjustment, { date: new Date('2026-07-15T00:00:00Z'), denominator: 1, financialAssetKey: setup.asset, name: 'AAPL 2:1', numerator: 2, splitRatio: 2 }, { partial: true });
    await setup.em.flush();
    await trade(FINANCIAL_TRANSACTION_TYPES.BUY, 10, '2026-07-10')();
    await trade(FINANCIAL_TRANSACTION_TYPES.SELL, 10, '2026-07-30')();
    const buy = await db.em().findOneOrFail(FinancialTransaction, { financialTransactionTypeKey: { financialTransactionTypeKey: FINANCIAL_TRANSACTION_TYPES.BUY } }, { filters: false });

    const edit = (params: { quantity?: number; transactionDate?: Date }) =>
      RequestContext.create(db.em(), async () => {
        const appuser = await db.em().findOneOrFail(Appuser, { appuserKey: setup.appuser.appuserKey }, { filters: false, populate: ['currencyKey'] });
        await portfolioTransactionService.updatePortfolioTransaction(
          appuser,
          portfolioKey,
          buy.transactionKey,
          params,
          { enqueue: { send: vi.fn(), sendAfter: vi.fn() } },
          household.tenant.tenantKey,
        );
      });
    const edits = await overlapping(portfolioKey, () => [
      edit({ quantity: 6 }),
      edit({ transactionDate: new Date('2026-07-20T00:00:00Z') }),
    ]);

    expect(edits.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const [refused] = edits.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    expect(refused?.reason).toBeInstanceOf(BadRequestError);
    const stored = await db.em().findOneOrFail(FinancialTransaction, { transactionKey: buy.transactionKey }, { filters: false });
    expect([
      { quantity: 6, transactionDate: new Date('2026-07-10T00:00:00Z') },
      { quantity: 10, transactionDate: new Date('2026-07-20T00:00:00Z') },
    ]).toContainEqual({ quantity: stored.quantity, transactionDate: stored.transactionDate });
  });

  /*
   * An edit moves a buy from 07-20 to 07-01 while a delete of it waits behind the edit. The edit
   * refreshes snapshots from 07-01 once it commits, which can be before the delete commits: those
   * snapshots still count the buy, so the delete has to refresh from 07-01 too, not from the
   * 07-20 the trade had when the delete was asked for.
   *
   * This guards against regressions only: it passes on the code before #1067 too, whose
   * pre-lock copy of the trade took the edit's date when the oversell check's find merged the
   * fresh row into it. The unit test 'refreshes snapshots after a delete from the trade as read
   * under the portfolio lock' in `portfolio-transaction.service.test.ts` pins the read itself.
   */
  it('refreshes snapshots from where an edit that went first moved the deleted trade', async () => {
    const { household, portfolioKey, setup, trade } = await seed();
    await trade(FINANCIAL_TRANSACTION_TYPES.BUY, 10, '2026-07-20')();
    const buy = await db.em().findOneOrFail(FinancialTransaction, { financialTransactionTypeKey: { financialTransactionTypeKey: FINANCIAL_TRANSACTION_TYPES.BUY } }, { filters: false });
    const asMember = <T>(run: (appuser: Appuser) => Promise<T>) =>
      RequestContext.create(db.em(), async () => {
        const appuser = await db.em().findOneOrFail(Appuser, { appuserKey: setup.appuser.appuserKey }, { filters: false, populate: ['currencyKey'] });
        return run(appuser);
      });
    backfillSnapshotsForPortfolio.mockClear();

    const results = await queuedInOrder(portfolioKey, [
      () => asMember((appuser) => portfolioTransactionService.updatePortfolioTransaction(
        appuser,
        portfolioKey,
        buy.transactionKey,
        { transactionDate: new Date('2026-07-01T00:00:00Z') },
        { enqueue: { send: vi.fn(), sendAfter: vi.fn() } },
        household.tenant.tenantKey,
      )),
      () => asMember((appuser) => portfolioTransactionService.deletePortfolioTransaction(appuser, portfolioKey, buy.transactionKey, household.tenant.tenantKey)),
    ]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    const stored = await db.em().findOneOrFail(FinancialTransaction, { transactionKey: buy.transactionKey }, { filters: false });
    expect(stored.deletedAt).toBeInstanceOf(Date);
    expect(backfillSnapshotsForPortfolio.mock.calls).toEqual([
      [portfolioKey, new Date('2026-07-01T00:00:00Z')],
      [portfolioKey, new Date('2026-07-01T00:00:00Z')],
    ]);
  });
});
