import type { EntityManager } from '@mikro-orm/postgresql';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { addAssetPrice, addExchangeRate, seedPortfolio } from '@app/__tests__/__helpers__/portfolio-fixtures';
import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { ADVISORY_LOCK_NAMESPACE } from '@app/database/advisory-locks';
import { Appuser } from '@entity/Appuser';
import { FinancialAsset } from '@entity/FinancialAsset';
import { Portfolio } from '@entity/Portfolio';
import { PortfolioSnapshot } from '@entity/PortfolioSnapshot';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('../stock-split-sync.service', async (importOriginal) => ({ ...(await importOriginal<object>()), syncStockSplitsForAsset: vi.fn() }));

import portfolioSnapshotService from '../portfolio-snapshot.service';
import portfolioTransactionService from '../portfolio-transaction.service';

const day = (value: string) => new Date(`${value}T00:00:00Z`);
const FROM = day('2026-01-01');
const TO = day('2026-01-03');

/*
 * Every trade change refreshes its portfolio's snapshots after it commits. Two changes in quick
 * succession (an import, edits one after another) start two refreshes of one portfolio. Each
 * reads the trades, computes every day's value and rewrites that range, so a refresh that read
 * before the second change committed and wrote after the second refresh would leave the history
 * without the second change. Refreshes of one portfolio take turns on its advisory lock. Two
 * sessions contending need a real server; PGlite is a single backend (see `pg-test-db.ts`).
 */
describe.runIf(process.env['TEST_POSTGRES_URL'])('refreshing one portfolio\'s snapshots from two places at once', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'] });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const waitingOnSnapshots = async (portfolioKey: number) => {
    const [row] = await db.em().getConnection().execute<{ count: string }[]>(
      `select count(*) from pg_locks where locktype = 'advisory' and not granted and objsubid = 2 and classid = ? and objid = ?
       and database = (select oid from pg_database where datname = current_database())`,
      [ADVISORY_LOCK_NAMESPACE.PORTFOLIO_SNAPSHOTS, portfolioKey],
    );
    return Number(row?.count);
  };

  /** A USD stock priced 10, 11 and 12 on the first three days of 2026, in a EUR portfolio at 1:1. */
  const seed = async () => {
    const household = await seedHousehold(db.em());
    const setup = await seedPortfolio(db.em(), household);
    await addExchangeRate(setup.em, setup.usd, household.currency, '2026-01-01', 1);
    for (const [date, price] of [['2026-01-01', 10], ['2026-01-02', 11], ['2026-01-03', 12]] as const) {
      await addAssetPrice(setup.em, setup.asset, date, price);
    }
    /** Records a buy, committed on its own connection, without refreshing snapshots. */
    const buy = async (portfolioKey: number, quantity: number, date: string) => {
      const em = db.em();
      const appuser = await em.findOneOrFail(Appuser, { appuserKey: setup.appuser.appuserKey }, { filters: false, populate: ['currencyKey'] });
      const financialAsset = await em.findOneOrFail(FinancialAsset, { financialAssetKey: setup.asset.financialAssetKey });
      await portfolioTransactionService.createPortfolioTransaction(appuser, {
        assetSymbol: financialAsset.symbol,
        financialAsset,
        financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY,
        portfolioId: portfolioKey,
        quantity,
        settlementCurrencyId: setup.usd.currencyKey,
        skipMaintenance: true,
        transactionDate: day(date),
        unitPrice: 10,
      }, em);
    };
    return { buy, household, portfolioKey: setup.portfolio.portfolioKey, setup };
  };

  /** Refreshes a portfolio's snapshots on its own connection, as a separate request or job would. */
  const refresh = (portfolioKey: number, em: EntityManager = db.em()) => portfolioSnapshotService.backfillSnapshotsForPortfolio(portfolioKey, FROM, TO, em);

  const values = async (portfolioKey: number) => (await db.em().find(
    PortfolioSnapshot,
    { portfolioKey: { portfolioKey } },
    { filters: false, orderBy: { snapshotDate: 'asc' } },
  )).map((snapshot) => Number(snapshot.totalValue));

  /** Makes the next refresh stop after computing, before it writes, until `release` is called. */
  const pauseNextRefreshBeforeWriting = () => {
    const compute = portfolioSnapshotService.computeSnapshotsForPortfolio.bind(portfolioSnapshotService);
    let reached!: () => void;
    let release!: () => void;
    const computed = new Promise<void>((resolve) => { reached = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(portfolioSnapshotService, 'computeSnapshotsForPortfolio').mockImplementationOnce(async (...args) => {
      const plan = await compute(...args);
      reached();
      await released;
      return plan;
    });
    return { computed, release };
  };

  /** Waits for the paused refresh to have computed, or fails with its own error if it threw first. */
  const untilComputed = async (paused: { computed: Promise<void> }, refreshing: Promise<void>) => {
    await Promise.race([paused.computed, refreshing]);
  };

  /** `promise`, or a failure saying `message` after `ms`: a refresh stuck on a lock fails instead of hanging the test. */
  const within = async <T>(promise: Promise<T>, ms: number, message: string): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { reject(new Error(message)); }, ms); });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      clearTimeout(timer);
    }
  };

  it('ends with snapshots that include a trade committed while an earlier refresh was computing', async () => {
    const { buy, portfolioKey } = await seed();
    await buy(portfolioKey, 2, '2026-01-01');

    const paused = pauseNextRefreshBeforeWriting();
    const first = refresh(portfolioKey);
    let second: Promise<void> | undefined;
    try {
      await untilComputed(paused, first);
      // The first refresh has read the trades. A second change commits and starts its own refresh.
      await buy(portfolioKey, 3, '2026-01-02');
      let secondSettled = false;
      second = refresh(portfolioKey).finally(() => { secondSettled = true; });
      // Either the second refresh finishes or it waits for the first one; then the first may write.
      await vi.waitFor(async () => {
        expect(secondSettled || (await waitingOnSnapshots(portfolioKey)) === 1).toBe(true);
      }, { interval: 10, timeout: 5_000 });
    } finally {
      paused.release();
      // Settled whatever happened above, so a refresh failing late is never an unhandled rejection.
      await Promise.allSettled([first, second]);
    }
    await Promise.all([first, second]);

    // 2 shares from the 1st, 5 from the 2nd: the second buy is in the history.
    expect(await values(portfolioKey)).toEqual([20, 55, 60]);
  });

  it('runs inside a caller\'s transaction without waiting on itself, and keeps the turn until that transaction commits', async () => {
    const { buy, portfolioKey } = await seed();
    await buy(portfolioKey, 2, '2026-01-01');

    const outer = db.em();
    await outer.begin();
    let other: Promise<void> | undefined;
    try {
      await refresh(portfolioKey, outer);
      await refresh(portfolioKey, outer);
      other = refresh(portfolioKey);
      await vi.waitFor(async () => {
        expect(await waitingOnSnapshots(portfolioKey)).toBe(1);
      }, { interval: 10, timeout: 5_000 });
    } finally {
      await outer.commit();
      await Promise.allSettled([other]);
    }
    await other;
    expect(await values(portfolioKey)).toEqual([20, 22, 24]);
  });

  it('refreshes another portfolio while one portfolio\'s refresh is under way', async () => {
    const { buy, household, portfolioKey, setup } = await seed();
    const other = setup.em.create(Portfolio, { currencyKey: household.currency, name: 'Other shares', portfolioOwnerAppuserKey: setup.appuser, tenantKey: household.tenant }, { partial: true });
    await setup.em.flush();
    await buy(portfolioKey, 2, '2026-01-01');
    await buy(other.portfolioKey, 4, '2026-01-01');

    const paused = pauseNextRefreshBeforeWriting();
    const first = refresh(portfolioKey);
    let otherRefresh: Promise<void> | undefined;
    try {
      await untilComputed(paused, first);
      // The other portfolio's refresh completes while the first one still holds its turn.
      otherRefresh = refresh(other.portfolioKey);
      await within(otherRefresh, 5_000, 'The other portfolio\'s refresh waited for the first portfolio\'s');
      expect(await values(other.portfolioKey)).toEqual([40, 44, 48]);
    } finally {
      paused.release();
      await Promise.allSettled([first, otherRefresh]);
    }
    await first;
    expect(await values(portfolioKey)).toEqual([20, 22, 24]);
  });
});
