import type { EntityManager } from '@mikro-orm/postgresql';
import type { Big as BigType } from 'big.js';
import { isAfter } from 'date-fns';

import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { PortfolioCostBasisMethod } from '@app/constants/portfolio-cost-basis';
import { ADVISORY_LOCK_NAMESPACE } from '@app/database/advisory-locks';
import { DI } from '@app/database/di';
import { anyOf, toDate as parseDatabaseDate, sqlQuery } from '@app/database/sql';
import { Appuser } from '@entity/Appuser';
import { Currency } from '@entity/Currency';
import { ExchangeRate } from '@entity/ExchangeRate';
import { FinancialAsset } from '@entity/FinancialAsset';
import { FinancialAssetStockAdjustment } from '@entity/FinancialAssetStockAdjustment';
import { FinancialTransaction } from '@entity/FinancialTransaction';
import { Portfolio } from '@entity/Portfolio';
import { PortfolioSnapshot } from '@entity/PortfolioSnapshot';
import { convertAtLatestRate, FEED_RATES_ONLY } from '@service/currency/exchange-rate';
import { MIN_PORTFOLIO_DATE } from '@service/portfolio/portfolio-date-bounds';
import logger from '@utils/logger';
import { big, roundDisplay } from '@utils/money';

/**
 * How long the nightly update waits for a portfolio's snapshot lock. A rebuild left holding it in
 * a transaction nobody closes would otherwise stall the job's whole page until the job expires.
 */
const NIGHTLY_SNAPSHOT_LOCK_TIMEOUT_MS = 30_000;

/** Postgres's `lock_not_available`: a lock wait ran past `lock_timeout`. */
const LOCK_NOT_AVAILABLE = '55P03';

/**
 * Rows a rebuild inserts per statement batch. The rows go in with `insertMany`, outside the unit
 * of work, so a long history never sits in the identity map waiting for one flush.
 */
export const SNAPSHOT_WRITE_CHUNK = 1_000;

/**
 * Service for managing portfolio snapshots (daily value records)
 */
class PortfolioSnapshotService {
  /**
   * Rebuilds a portfolio's daily snapshots from `fromDate` (default: its first trade) to `toDate`
   * (default: today). `em` defaults to the request's; code that runs outside one (a seeder under
   * the MikroORM CLI, which sets no `DI.em`) passes its own.
   *
   * Rebuilds of one portfolio take turns: each holds the portfolio's snapshot lock from reading
   * the trades to committing the rows, so one that waited reads every trade committed before it
   * and is the last to write. Without it, a rebuild that read before a trade change committed
   * could write after that change's own rebuild and leave it out of the history. Inside a caller's
   * transaction the lock lasts until that transaction ends; other portfolios never wait.
   *
   * The rebuild reads in a cleared fork, and when its transaction ends MikroORM merges what it read
   * (the portfolio, its owner, trades, assets, currencies) back over the same entities in `em`: a
   * caller flushes its pending changes to those entities before calling, or they are overwritten.
   */
  async backfillSnapshotsForPortfolio(portfolioId: number, fromDate?: Date, toDate?: Date, em: EntityManager = DI.em): Promise<void> {
    // `clear: true`: the fork reads the trades again instead of reusing copies the caller's
    // EntityManager loaded before another change committed.
    await em.transactional(async (tx) => {
      await this.takeSnapshotTurn(tx, portfolioId);
      // A full rebuild replaces the whole history, so it also drops days before the first one a
      // history can have, written before rebuilds started there.
      if (fromDate === undefined) {
        await tx.nativeDelete(PortfolioSnapshot, { portfolioKey: { portfolioKey: portfolioId }, snapshotDate: { $lt: MIN_PORTFOLIO_DATE } });
      }
      const plan = await this.computeSnapshotsForPortfolio(portfolioId, fromDate, toDate, tx);
      if (!plan) return;
      const { endDate, snapshots, startDate } = plan;

      await tx.nativeDelete(PortfolioSnapshot, {
        portfolioKey: { portfolioKey: portfolioId },
        snapshotDate: { $gte: startDate, $lte: endDate },
      });

      for (let index = 0; index < snapshots.length; index += SNAPSHOT_WRITE_CHUNK) {
        await tx.insertMany(snapshots.slice(index, index + SNAPSHOT_WRITE_CHUNK));
      }
    }, { clear: true });
  }

  /**
   * The daily snapshots a backfill would write, without writing them: every day from `fromDate`
   * (default: the first trade) to `toDate` (default: today) with a positive value. It never starts
   * before `MIN_PORTFOLIO_DATE`: a trade or price stored before the validators refused earlier
   * dates counts from that day, as if made on it. Reads stored
   * prices and exchange rates only; it never calls the market-data provider. Null when the range
   * is empty. `em` as for `backfillSnapshotsForPortfolio`.
   */
  async computeSnapshotsForPortfolio(portfolioId: number, fromDate?: Date, toDate?: Date, em: EntityManager = DI.em): Promise<null | { endDate: Date; snapshots: PortfolioSnapshot[]; startDate: Date }> {
    const portfolio = await this.getPortfolio(em, portfolioId);
    const today = startOfUtcDay(new Date());
    const endDate = startOfUtcDay(toDate ?? today);

    const transactions = await em.find(
      FinancialTransaction,
      {
        deletedAt: undefined,
        portfolioKey: { portfolioKey: portfolioId },
      },
      {
        orderBy: { transactionDate: 'asc' },
        populate: ['financialAssetKey.currencyKey', 'financialAssetKey.financialAssetTypeKey', 'financialTransactionTypeKey', 'settlementCurrencyKey', 'feeCurrencyKey'],
      },
    );

    const buySellTransactions = transactions.filter((tx) => {
      const name = tx.financialTransactionTypeKey?.name;
      return name === 'BUY' || name === 'SELL';
    });

    const stockSplits = await em.find(
      FinancialAssetStockAdjustment,
      {
        adjustmentType: 'SPLIT',
        deletedAt: undefined,
        financialAssetKey: {
          financialAssetKey: {
            $in: [
              ...new Set(
                buySellTransactions
                  .map((tx) => tx.financialAssetKey?.financialAssetKey)
                  .filter((k): k is number => k != null),
              ),
            ],
          },
        },
      },
      { orderBy: { date: 'asc' }, populate: ['financialAssetKey'] },
    );

    const earliestTransactionDate = buySellTransactions[0]?.transactionDate
      ? startOfUtcDay(buySellTransactions[0].transactionDate)
      : null;
    const requestedStart = startOfUtcDay(fromDate ?? earliestTransactionDate ?? today);
    // Trades and prices before it still count: the day loop applies every earlier event on its
    // first day, and the price cursor carries the last earlier price forward.
    const startDate = isAfter(MIN_PORTFOLIO_DATE, requestedStart) ? new Date(MIN_PORTFOLIO_DATE) : requestedStart;
    if (isAfter(startDate, endDate)) return null;

    const snapshotsToPersist: PortfolioSnapshot[] = [];
    if (buySellTransactions.length) {
      const assetKeys = Array.from(
        new Set(
          buySellTransactions
            .map((tx) => tx.financialAssetKey?.financialAssetKey)
            .filter((assetKey): assetKey is number => assetKey != null),
        ),
      );
      const pricesByAsset = await this.loadHistoricalPrices(em, assetKeys, endDate, portfolio.tenantKey.tenantKey);
      const sameCurrency =
        portfolio.currencyKey.currencyKey === portfolio.portfolioOwnerAppuserKey.currencyKey.currencyKey;
      const exchangeRateCache = new Map<string, Map<string, number>>();
      const getExchangeRates = async (fromCurrency: Currency, toCurrency: Currency) => {
        const cacheKey = `${fromCurrency.currencyKey}:${toCurrency.currencyKey}`;
        let rates = exchangeRateCache.get(cacheKey);
        if (!rates) {
          rates = await this.loadExchangeRates(em, endDate, fromCurrency, toCurrency);
          exchangeRateCache.set(cacheKey, rates);
        }
        return rates;
      };
      const portfolioToAppuserRates = sameCurrency
        ? new Map<string, number>()
        : await getExchangeRates(portfolio.currencyKey, portfolio.portfolioOwnerAppuserKey.currencyKey);
      const holdings = new Map<number, { assetCurrency?: Currency; lots: { quantity: number; totalCost: BigType }[] }>();
      const assetToPortfolioRatesByCurrency = new Map<number, Map<string, number>>();
      const priceCursors = new Map<number, number>();
      const latestPrices = new Map<number, number>();
      const events = [
        ...buySellTransactions.map((tx) => ({
          date: startOfUtcDay(tx.transactionDate ?? new Date(0)),
          order: 1,
          transaction: tx,
          type: 'TX' as const,
        })),
        ...stockSplits.map((split) => ({ date: startOfUtcDay(split.date), order: 0, split, type: 'SPLIT' as const })),
      ].sort((a, b) => a.date.getTime() - b.date.getTime() || a.order - b.order);
      let eventIdx = 0;

      for (let currentDate = startDate; !isAfter(currentDate, endDate); currentDate = addUtcDays(currentDate, 1)) {
        while (eventIdx < events.length) {
          const event = events[eventIdx];
          if (!event || isAfter(event.date, currentDate)) break;
          eventIdx++;
          if (event.type === 'SPLIT') {
            const ratio = this.getSplitRatio(event.split);
            if (ratio == null) continue;
            const assetKey = event.split.financialAssetKey.financialAssetKey;
            const holding = holdings.get(assetKey);
            if (!holding) continue;
            for (const lot of holding.lots) {
              lot.quantity *= ratio;
            }
            holdings.set(assetKey, holding);
            continue;
          }
          const tx = event.transaction;
          if (!tx.transactionDate) continue;
          if (!tx.financialAssetKey) continue;
          const assetKey = tx.financialAssetKey.financialAssetKey;
          const typeName = tx.financialTransactionTypeKey?.name;
          if (!assetKey || !typeName) continue;
          const holding = holdings.get(assetKey) ?? { assetCurrency: tx.financialAssetKey.currencyKey, lots: [] };
          if (typeName === 'BUY') {
            // Settlement first: a lot with no settlement rate is skipped, as it was before fees
            // counted, rather than failing the whole backfill on its fee.
            let settlementCost = big(Math.abs(tx.settlementAmount));
            const settlementCurrency = tx.settlementCurrencyKey as Currency | undefined;
            if (settlementCurrency && settlementCurrency.currencyKey !== portfolio.currencyKey.currencyKey) {
              const rates = await getExchangeRates(settlementCurrency, portfolio.currencyKey);
              const rate = this.getCarryForwardRate(rates, tx.transactionDate);
              if (rate == null) continue;
              settlementCost = settlementCost.times(big(rate));
            }
            const isSavingsCertificate = tx.financialAssetKey.financialAssetTypeKey?.name === 'Savings Certificate';
            const feeAmount = isSavingsCertificate ? 0 : Math.abs(tx.feeAmount ?? 0);
            let feeCost = big(0);
            if (feeAmount > 0) {
              // A fee we cannot convert counts as zero, as in holdings: one bad fee must not
              // abort the backfill (or the transaction edit that triggers it).
              const feeCurrency = tx.feeCurrencyKey;
              if (feeCurrency?.currencyKey === portfolio.currencyKey.currencyKey) feeCost = big(feeAmount);
              else {
                const rate = feeCurrency ? this.getCarryForwardRate(await getExchangeRates(feeCurrency, portfolio.currencyKey), tx.transactionDate) : undefined;
                if (isValidFeeExchangeRate(rate)) feeCost = big(feeAmount).times(big(rate));
                else {
                  logger.warn(
                    { feeCurrency: feeCurrency?.code ?? null, portfolioId, transactionKey: tx.transactionKey },
                    'Portfolio fee left out of snapshot cost basis: it cannot be converted to the portfolio currency',
                  );
                }
              }
            }
            holding.lots.push({ quantity: tx.quantity, totalCost: settlementCost.plus(feeCost) });
          } else if (typeName === 'SELL' && holding.lots.length > 0) {
            if (portfolio.costBasisMethod === PortfolioCostBasisMethod.AVERAGE) {
              relieveAtAverageCost(holding.lots, Math.abs(tx.quantity));
            } else {
              let sellQuantity = Math.abs(tx.quantity);
              while (sellQuantity > 0 && holding.lots.length > 0) {
                const lot = holding.lots[0];
                if (!lot) break;
                const consumed = Math.min(sellQuantity, lot.quantity);
                const available = lot.quantity;
                const lotCostPerShare = lot.totalCost.div(big(lot.quantity));
                lot.quantity = available - consumed;
                lot.totalCost = consumed === available
                  ? big(0)
                  : lot.totalCost.minus(lotCostPerShare.times(big(consumed)));
                sellQuantity -= consumed;
                if (lot.quantity <= 0) holding.lots.shift();
              }
            }
          }
          holdings.set(assetKey, holding);
        }

        // Exact decimal arithmetic throughout (no float accumulation of the per-holding
        // multiply); rounded once on write.
        let totalValue = big(0);
        let costBasis = big(0);
        for (const [assetKey, holding] of holdings) {
          const quantity = holding.lots.reduce((sum, lot) => sum + lot.quantity, 0);
          const costBasisForAsset = holding.lots.reduce<BigType>((sum, lot) => sum.plus(lot.totalCost), big(0));
          if (quantity <= 0) continue;
          const prices = pricesByAsset.get(assetKey);
          if (!prices?.length) continue;
          let price = latestPrices.get(assetKey) ?? null;
          let cursor = priceCursors.get(assetKey) ?? 0;
          while (cursor < prices.length) {
            const priceRow = prices[cursor];
            if (!priceRow || isAfter(startOfUtcDay(priceRow.date), currentDate)) break;
            price = priceRow.price;
            cursor++;
          }
          priceCursors.set(assetKey, cursor);
          if (price !== null) latestPrices.set(assetKey, price);
          if (price === null) continue;
          const assetCurrency = holding.assetCurrency ?? portfolio.currencyKey;
          let assetToPortfolioRate = 1;
          if (assetCurrency.currencyKey !== portfolio.currencyKey.currencyKey) {
            let rates = assetToPortfolioRatesByCurrency.get(assetCurrency.currencyKey);
            if (!rates) {
              rates = await getExchangeRates(assetCurrency, portfolio.currencyKey);
              assetToPortfolioRatesByCurrency.set(assetCurrency.currencyKey, rates);
            }
            const rate = this.getCarryForwardRate(rates, currentDate);
            if (rate == null) continue;
            assetToPortfolioRate = rate;
          }
          totalValue = totalValue.plus(big(quantity).times(big(price)).times(big(assetToPortfolioRate)));
          costBasis = costBasis.plus(costBasisForAsset);
        }
        if (totalValue.lte(0)) continue;
        const appuserRate = sameCurrency ? 1 : this.getCarryForwardRate(portfolioToAppuserRates, currentDate);
        if (appuserRate == null) {
          throw new Error(
            `Missing exchange rate for ${portfolio.currencyKey.code} to ${portfolio.portfolioOwnerAppuserKey.currencyKey.code} on ${currentDate.toISOString()}`,
          );
        }
        const appuserCurrencyTotalValue = roundDisplay(totalValue.times(big(appuserRate)));
        const appuserCurrencyCostBasis = roundDisplay(costBasis.times(big(appuserRate)));
        const newSnapshot = new PortfolioSnapshot();
        newSnapshot.portfolioKey = portfolio;
        newSnapshot.snapshotDate = currentDate;
        newSnapshot.currencyKey = portfolio.currencyKey;
        newSnapshot.totalValue = roundDisplay(totalValue);
        newSnapshot.costBasis = roundDisplay(costBasis);
        newSnapshot.appuserCurrencyTotalValue = appuserCurrencyTotalValue;
        newSnapshot.appuserCurrencyCostBasis = appuserCurrencyCostBasis;
        newSnapshot.appuserCurrencyKey = portfolio.portfolioOwnerAppuserKey.currencyKey;
        snapshotsToPersist.push(newSnapshot);
      }
    }

    return { endDate, snapshots: snapshotsToPersist, startDate };
  }

  private getCarryForwardRate(exchangeRates: Map<string, number>, date: Date): null | number {
    for (const [rateDate, value] of exchangeRates) {
      if (rateDate <= startOfUtcDay(date).toISOString()) return value;
    }
    return null;
  }

  private async getPortfolio(em: EntityManager, portfolioId: number): Promise<Portfolio> {
    const portfolio = await em.findOne(
      Portfolio,
      { portfolioKey: portfolioId },
      { populate: ['portfolioOwnerAppuserKey.currencyKey', 'currencyKey', 'tenantKey'] },
    );

    if (!portfolio) throw new Error(`Portfolio ${portfolioId} not found`);
    return portfolio;
  }

  private getSplitRatio(split: FinancialAssetStockAdjustment): null | number {
    const numerator = Number(split.numerator);
    const denominator = Number(split.denominator);
    if (Number.isFinite(numerator) && Number.isFinite(denominator) && numerator > 0 && denominator > 0)
      return numerator / denominator;
    const ratio = Number(split.splitRatio);
    return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
  }

  private async loadExchangeRates(em: EntityManager, toDate: Date, fromCurrency: Currency, toCurrency: Currency) {
    if (fromCurrency.currencyKey === toCurrency.currencyKey) return new Map<string, number>();

    const rates = await em.find(
      ExchangeRate,
      {
        date: { $lte: toDate },
        fromCurrency,
        toCurrency,
      },
      { orderBy: { date: 'desc' } },
    );

    return new Map(rates.map((rate) => [startOfUtcDay(rate.date).toISOString(), rate.rate]));
  }

  private async loadHistoricalPrices(em: EntityManager, assetKeys: number[], toDate: Date, tenantKey?: number) {
    if (!assetKeys.length) return new Map<number, { date: Date; price: number }[]>();

    const prices = (await sqlQuery(em)
      .selectFrom('financial_asset_price')
      .select(['financial_asset_key', 'date', 'price'])
      .where(anyOf('financial_asset_key', assetKeys))
      .where('date', '<=', toDate)
      .orderBy('date', 'asc')
      .execute()) as { date: Date | string; financial_asset_key: number; price: number }[];

    // The household's overrides replace the market price on their own day. Raw SQL bypasses the
    // tenant filter, so the tenant and soft-delete predicates are explicit.
    const overrides = tenantKey === undefined ? [] : (await sqlQuery(em)
      .selectFrom('financial_asset_price_override')
      .select(['financial_asset_key', 'date', 'price'])
      .where(anyOf('financial_asset_key', assetKeys))
      .where('tenant_key', '=', tenantKey)
      .where('deleted_at', 'is', null)
      .where('date', '<=', toDate)
      .execute()) as { date: Date | string; financial_asset_key: number; price: number }[];
    const effective = new Map<string, { date: Date | string; financial_asset_key: number; price: number }>();
    for (const row of [...prices, ...overrides]) effective.set(`${row.financial_asset_key}:${parseDatabaseDate(row.date).toISOString().slice(0, 10)}`, row);

    return [...effective.values()].sort((a, b) => parseDatabaseDate(a.date).getTime() - parseDatabaseDate(b.date).getTime()).reduce((map, price) => {
      const assetKey = price.financial_asset_key;
      const bucket = map.get(assetKey) ?? [];
      bucket.push({ date: parseDatabaseDate(price.date), price: price.price });
      map.set(assetKey, bucket);
      return map;
    }, new Map<number, { date: Date; price: number }[]>());
  }

  /**
   * Waits for the portfolio's snapshot lock and holds it until `tx`'s transaction ends. Every
   * write of a portfolio's snapshots takes it before reading the trades it values.
   */
  private async takeSnapshotTurn(tx: EntityManager, portfolioId: number): Promise<void> {
    await tx.getConnection().execute(
      'select pg_advisory_xact_lock(?, ?)',
      [ADVISORY_LOCK_NAMESPACE.PORTFOLIO_SNAPSHOTS, portfolioId],
      'run',
      tx.getTransactionContext(),
    );
  }

  /**
   * Ensure all assets in a portfolio have fresh prices
   */
  private async ensureFreshPricesForPortfolio(portfolioId: number): Promise<void> {
    // Get distinct assets in this portfolio
    const assets = (await sqlQuery(DI.em)
      .selectFrom('financial_transaction')
      .select('financial_asset_key')
      .distinct()
      .where('portfolio_key', '=', portfolioId)
      .where('financial_transaction_type_key', 'in', [
        FINANCIAL_TRANSACTION_TYPES.BUY,
        FINANCIAL_TRANSACTION_TYPES.SELL,
      ])
      .execute()) as { financial_asset_key: number }[];

    // Fetch fresh prices for each asset
    for (const { financial_asset_key } of assets) {
      const financialAsset = await DI.em.findOne(FinancialAsset, { financialAssetKey: financial_asset_key });
      if (financialAsset) {
        const { default: assetPriceService } = await import('./asset-price.service');
        await assetPriceService.ensureRecentAssetPrice(financialAsset, 1); // 1 day threshold for snapshots
      }
    }
  }

  /**
   * Calculate portfolio value and cost basis from holdings (under the portfolio's method).
   */
  private async calculatePortfolioMetrics(
    appuser: Appuser,
    portfolioId: number,
    tenantKey: number,
    em: EntityManager,
  ): Promise<{ costBasis: number; totalValue: number }> {
    const { default: portfolioHoldingsService } = await import('./portfolio-holdings.service');
    // Priced with the household's own overrides, like the backfilled days before it.
    const holdings = await portfolioHoldingsService.getPortfolioHoldings(appuser, portfolioId, undefined, tenantKey, em);

    const totalValue = holdings.reduce((sum, h) => sum + (h.currentValue || 0), 0);
    const costBasis = holdings.reduce((sum, h) => sum + h.averageBuyPrice * h.quantity, 0);

    return { costBasis, totalValue };
  }

  /**
   * Writes today's snapshot of a portfolio from its current holdings: the nightly job's update.
   *
   * Stale market prices are fetched first, outside any lock, so a slow provider never holds up
   * the portfolio's rebuilds. Then, like `backfillSnapshotsForPortfolio`, it takes the
   * portfolio's snapshot lock and reads the trades, values them and writes the row in one
   * transaction. A rebuild that holds the lock finishes first, and this update reads its trade
   * change; a rebuild that starts meanwhile waits, then rewrites today's row. Without the lock
   * both could write today's row at once: a duplicate-key failure, or a row valued from trades
   * read before a change committed.
   *
   * It waits at most `lockTimeoutMs` for the lock (rebuilds wait as long as it takes), then fails
   * this portfolio alone with an error that says so; the job goes on to the next one.
   *
   * Every read inside goes through the transaction. The cleared fork's reads are merged back into
   * `DI.em` when it commits, as for a rebuild.
   */
  async updateSnapshotForToday(portfolioId: number, lockTimeoutMs = NIGHTLY_SNAPSHOT_LOCK_TIMEOUT_MS): Promise<PortfolioSnapshot> {
    await this.ensureFreshPricesForPortfolio(portfolioId);

    return DI.em.transactional(async (tx) => {
      // For this transaction only: it also bounds the wait for today's row, which only a writer
      // that skipped the lock could hold.
      await tx.getConnection().execute(
        'select set_config(\'lock_timeout\', ?, true)',
        [`${Math.max(1, Math.trunc(lockTimeoutMs))}ms`],
        'run',
        tx.getTransactionContext(),
      );
      try {
        await this.takeSnapshotTurn(tx, portfolioId);
      } catch (error) {
        if ((error as { code?: unknown }).code !== LOCK_NOT_AVAILABLE) throw error;
        throw new Error(
          `Portfolio ${portfolioId}'s snapshot lock was still taken after ${lockTimeoutMs} ms: a rebuild of it is running or stuck, so today's snapshot was left for the next run`,
          { cause: error },
        );
      }
      const today = startOfUtcDay(new Date());
      const portfolio = await this.getPortfolio(tx, portfolioId);

      // Calculate metrics from holdings under the portfolio's cost basis method. Holdings are
      // valued in the owner's currency, so these are the user-currency figures; the
      // portfolio-currency ones are converted from them.
      // Converting them again, portfolio to owner, counted a foreign-currency portfolio twice, and
      // an exact-date rate lookup valued it at nothing on days without a rate.
      const { costBasis: appuserCurrencyCostBasis, totalValue: appuserCurrencyTotalValue } = await this.calculatePortfolioMetrics(
        portfolio.portfolioOwnerAppuserKey,
        portfolioId,
        portfolio.tenantKey.tenantKey,
        tx,
      );

      const appuserCurrency = portfolio.portfolioOwnerAppuserKey.currencyKey;
      const portfolioCurrency = portfolio.currencyKey;
      const totalValue = await convertAtLatestRate(tx, appuserCurrencyTotalValue, appuserCurrency, portfolioCurrency, today, FEED_RATES_ONLY);
      const costBasis = await convertAtLatestRate(tx, appuserCurrencyCostBasis, appuserCurrency, portfolioCurrency, today, FEED_RATES_ONLY);

      // Read under the lock: a rebuild that went first may have replaced today's row.
      let snapshot = await tx.findOne(PortfolioSnapshot, {
        portfolioKey: { portfolioKey: portfolioId },
        snapshotDate: today,
      });

      if (snapshot) {
        snapshot.totalValue = totalValue ?? undefined;
        snapshot.costBasis = costBasis ?? undefined;
        snapshot.appuserCurrencyTotalValue = appuserCurrencyTotalValue;
        snapshot.appuserCurrencyCostBasis = appuserCurrencyCostBasis;
        snapshot.appuserCurrencyKey = appuserCurrency;
      } else {
        snapshot = new PortfolioSnapshot();
        snapshot.portfolioKey = portfolio;
        snapshot.snapshotDate = today;
        snapshot.totalValue = totalValue ?? undefined;
        snapshot.costBasis = costBasis ?? undefined;
        snapshot.currencyKey = portfolio.currencyKey;
        snapshot.appuserCurrencyTotalValue = appuserCurrencyTotalValue;
        snapshot.appuserCurrencyCostBasis = appuserCurrencyCostBasis;
        snapshot.appuserCurrencyKey = appuserCurrency;
        tx.persist(snapshot);
      }

      await tx.flush();
      return snapshot;
    }, { clear: true });
  }

  /**
   * Update snapshots for all portfolios belonging to a user
   */
  async updateAllSnapshotsForUser(appuserKey: number): Promise<void> {
    const portfolios = await DI.em.find(Portfolio, {
      deletedAt: undefined,
      portfolioOwnerAppuserKey: { appuserKey },
    });

    for (const portfolio of portfolios) {
      await this.updateSnapshotForToday(portfolio.portfolioKey);
    }
  }
}

function addUtcDays(date: Date | string, days: number): Date {
  const utcDate = startOfUtcDay(date);
  return new Date(Date.UTC(utcDate.getUTCFullYear(), utcDate.getUTCMonth(), utcDate.getUTCDate() + days));
}

function isValidFeeExchangeRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0;
}

/**
 * Relieves `quantity` from the lots at the running average of the open position, which the sale
 * leaves unchanged: scaling every lot's quantity and cost by the same factor keeps each lot's
 * cost per unit (and so the pool's average) constant. Only the totals are read afterwards.
 */
function relieveAtAverageCost(lots: { quantity: number; totalCost: BigType }[], quantity: number): void {
  const totalQuantity = lots.reduce((sum, lot) => sum + lot.quantity, 0);
  if (totalQuantity <= 0) return;
  const consumed = Math.min(Math.abs(quantity), totalQuantity);
  if (consumed <= 0) return;
  const factor = big(totalQuantity - consumed).div(big(totalQuantity));
  for (const lot of lots) {
    lot.quantity *= Number(factor.toString());
    lot.totalCost = lot.totalCost.times(factor);
  }
  for (let index = lots.length - 1; index >= 0; index--) {
    if ((lots[index]?.quantity ?? 0) <= 1e-12) lots.splice(index, 1);
  }
}

function startOfUtcDay(date: Date | string): Date {
  const parsedDate = date instanceof Date ? date : new Date(date);
  return new Date(Date.UTC(parsedDate.getUTCFullYear(), parsedDate.getUTCMonth(), parsedDate.getUTCDate()));
}

export default new PortfolioSnapshotService();
