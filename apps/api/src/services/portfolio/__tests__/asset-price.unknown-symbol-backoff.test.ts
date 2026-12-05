import { beforeEach, describe, expect, it, vi } from 'vitest';

const eodhdClient = vi.hoisted(() => ({ getQuote: vi.fn() }));

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/auth/better-auth', async () => (await import('@app/__tests__/__helpers__/auth-session-double')).mockAuthSession());
vi.mock('@service/market-data/eodhd.service', () => ({ default: eodhdClient, handleEodhdError: (error: unknown) => { throw error; } }));
vi.mock('../stock-split-sync.service', async (importOriginal) => ({ ...(await importOriginal<object>()), syncStockSplitsForAsset: vi.fn() }));

import { EodhdError } from '@wondermoney/shared';

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { addAssetPrice, addExchangeRate, seedPortfolio } from '@app/__tests__/__helpers__/portfolio-fixtures';
import { tenantHttp, useRequestContextEm } from '@app/__tests__/__helpers__/tenant-http';
import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { DI } from '@app/database/di';
import { Appuser } from '@entity/Appuser';
import { Currency } from '@entity/Currency';
import { FinancialAsset } from '@entity/FinancialAsset';
import { FinancialAssetPrice } from '@entity/FinancialAssetPrice';
import { FinancialAssetPriceOverride } from '@entity/FinancialAssetPriceOverride';
import { FinancialTransaction } from '@entity/FinancialTransaction';
import { Portfolio } from '@entity/Portfolio';
import { Tenant } from '@entity/Tenant';
import portfolioRoutes from '@route/portfolio';
import { getRef } from '@utils/em-helpers';

import assetPriceRefreshService from '../asset-price-refresh.service';
import assetPriceService from '../asset-price.service';
import portfolioImportMaintenanceService from '../portfolio-import-maintenance.service';
import portfolioSnapshotService from '../portfolio-snapshot.service';
import portfolioTransactionService from '../portfolio-transaction.service';

/*
 * A symbol the market-data provider said it does not know is not asked for again for a week: the
 * nightly snapshot and the price refresh job keep its last stored price. A member's own trade in
 * the asset, or a new symbol, asks again; a quote clears the mark. Households see that the price
 * is stale on the holding.
 */
const DAY_MS = 86_400_000;
const UNKNOWN = 'GONE.US';
const ymd = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);
const notFound = () => new EodhdError('EODHD API Error (404): Ticker Not Found', 'client_error', 404);
const quote = (close: number) => ({ change: 0, change_p: 0, close, code: 'X', gmtoffset: 0, high: close, low: close, open: close, previousClose: close, timestamp: Math.floor(Date.now() / 1000), volume: 1 });
const askedFor = (symbol: string) => eodhdClient.getQuote.mock.calls.filter(([asked]) => asked === symbol).length;

/** The asset as stored now, outside any entity manager's cache. */
const stored = (financialAssetKey: number) => DI.em.fork().findOneOrFail(FinancialAsset, { financialAssetKey }, { filters: false });
const markNotFound = (financialAssetKey: number, daysAgo: number) => DI.em.fork().nativeUpdate(FinancialAsset, { financialAssetKey }, { symbolNotFoundAt: new Date(Date.now() - daysAgo * DAY_MS) });

describe('a symbol the market-data provider does not know', () => {
  const db = useTestDatabase();
  useRequestContextEm(db);
  const enqueue = { send: vi.fn().mockResolvedValue('queued-job'), sendAfter: vi.fn().mockResolvedValue('queued-job') };
  const http = tenantHttp('/v1/portfolio', portfolioRoutes, { enqueue });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** A euro portfolio: 10 shares of a known stock and 4 of one the provider no longer lists, both last priced days ago in dollars. */
  async function portfolioWithUnknownSymbol() {
    const household = await seedHousehold(db.em());
    const { appuser, asset, em, portfolio, usd } = await seedPortfolio(DI.em, household);
    const eur = await em.findOneOrFail(Currency, { currencyKey: household.currency.currencyKey });
    const gone = em.create(FinancialAsset, { currencyKey: usd, financialAssetTypeKey: asset.financialAssetTypeKey, name: 'Gone Corp', symbol: UNKNOWN }, { partial: true });
    await em.flush();
    await addExchangeRate(em, usd, eur, ymd(-10), 0.5);
    await addAssetPrice(em, asset, ymd(-5), 100, 'eodhd');
    await addAssetPrice(em, gone, ymd(-5), 40, 'eodhd');
    const trade = { financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: portfolio.portfolioKey, settlementCurrencyId: usd.currencyKey, skipMaintenance: true, transactionDate: new Date(`${ymd(-30)}T00:00:00Z`) };
    await portfolioTransactionService.createPortfolioTransaction(appuser, { ...trade, assetSymbol: asset.symbol, financialAsset: asset, quantity: 10, unitPrice: 90 }, em);
    await portfolioTransactionService.createPortfolioTransaction(appuser, { ...trade, assetSymbol: gone.symbol, financialAsset: gone, quantity: 4, unitPrice: 30 }, em);
    eodhdClient.getQuote.mockImplementation((symbol: string) => (symbol === UNKNOWN ? Promise.reject(notFound()) : Promise.resolve(quote(120))));
    return { appuser, asset, em, gone, household, portfolio, usd };
  }

  describe('back-off', () => {
    it('is marked when the provider says so, and is not asked for again by the snapshot or the refresh job within the week', async () => {
      const { gone, portfolio } = await portfolioWithUnknownSymbol();
      const before = Date.now();

      await portfolioSnapshotService.updateSnapshotForToday(portfolio.portfolioKey);

      expect(askedFor(UNKNOWN)).toBe(1);
      const marked = (await stored(gone.financialAssetKey)).symbolNotFoundAt;
      expect(marked?.getTime()).toBeGreaterThanOrEqual(before - 1000);

      // A later run, reading the asset afresh from the database.
      DI.em.clear();
      eodhdClient.getQuote.mockClear();
      const snapshot = await portfolioSnapshotService.updateSnapshotForToday(portfolio.portfolioKey);
      const refresh = await assetPriceRefreshService.refreshAllActiveAssets();

      expect(askedFor(UNKNOWN)).toBe(0);
      expect(refresh.failed).toBe(0);
      // 10 × $120 plus 4 × $40, its last stored price, is $1,360: €680 at 0.5.
      expect(Number(snapshot.totalValue)).toBeCloseTo(680, 2);
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).toEqual(marked);
    });

    it('asks again once the week is over, and a quote clears the mark and prices the holding', async () => {
      const { gone, portfolio } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 8);
      eodhdClient.getQuote.mockResolvedValue(quote(50));

      const snapshot = await portfolioSnapshotService.updateSnapshotForToday(portfolio.portfolioKey);

      expect(askedFor(UNKNOWN)).toBe(1);
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).toBeNull();
      // 10 × $50 plus 4 × $50 is $700: €350.
      expect(Number(snapshot.totalValue)).toBeCloseTo(350, 2);
    });

    it('marks it again, from now, when it is still unknown after the week', async () => {
      const { gone } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 8);
      const before = Date.now();

      const refresh = await assetPriceRefreshService.refreshAllActiveAssets();

      expect(askedFor(UNKNOWN)).toBe(1);
      expect(refresh.failed).toBe(0);
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
      const prices = await DI.em.fork().find(FinancialAssetPrice, { financialAssetKey: { financialAssetKey: gone.financialAssetKey } });
      expect(prices.map((price) => price.price)).toEqual([40]);
    });
  });

  describe('writing the mark', () => {
    const outage = () => new EodhdError('EODHD API Error (503): Service Unavailable', 'server_error', 503);

    it('does not write it back when the entity manager that read the asset flushes after another household cleared it', async () => {
      const { gone } = await portfolioWithUnknownSymbol();
      const asset = await DI.em.findOneOrFail(FinancialAsset, { financialAssetKey: gone.financialAssetKey }, { refresh: true });

      await assetPriceService.fetchAndSaveAssetPrice(asset);
      expect(asset.symbolNotFoundAt).not.toBeNull();
      // Meanwhile another household's trade finds the symbol known again.
      await DI.em.fork().nativeUpdate(FinancialAsset, { financialAssetKey: gone.financialAssetKey }, { symbolNotFoundAt: null });
      await DI.em.flush();

      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).toBeNull();
    });

    it('is neither set nor cleared by a provider outage, at night or on a member\'s trade or edit', async () => {
      const { appuser, em, gone, portfolio, usd } = await portfolioWithUnknownSymbol();
      eodhdClient.getQuote.mockImplementation((symbol: string) => (symbol === UNKNOWN ? Promise.reject(outage()) : Promise.resolve(quote(120))));

      const refresh = await assetPriceRefreshService.refreshAllActiveAssets();
      expect(refresh.failed).toBe(1);
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).toBeNull();

      await markNotFound(gone.financialAssetKey, 1);
      const marked = (await stored(gone.financialAssetKey)).symbolNotFoundAt;
      const asset = await em.findOneOrFail(FinancialAsset, { financialAssetKey: gone.financialAssetKey }, { refresh: true });
      await portfolioTransactionService.createPortfolioTransaction(appuser, {
        assetSymbol: UNKNOWN, financialAsset: asset, financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: portfolio.portfolioKey,
        quantity: 1, settlementCurrencyId: usd.currencyKey, transactionDate: new Date(`${ymd(-2)}T00:00:00Z`), unitPrice: 50,
      }, em, { enqueue });
      const trade = await DI.em.fork().findOneOrFail(FinancialTransaction, { financialAssetKey: { financialAssetKey: gone.financialAssetKey }, quantity: 1 }, { filters: false });
      await expect(portfolioTransactionService.updatePortfolioTransaction(appuser, portfolio.portfolioKey, trade.transactionKey, { quantity: 2 }, { enqueue })).resolves.toBeUndefined();

      expect(askedFor(UNKNOWN)).toBe(3);
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).toEqual(marked);
      expect((await DI.em.fork().findOneOrFail(FinancialTransaction, { transactionKey: trade.transactionKey }, { filters: false })).quantity).toBe(2);
    });

    it('asks again once for each imported asset whose symbol was unknown, whatever the back-off, and no other', async () => {
      const { asset, gone } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 1);
      eodhdClient.getQuote.mockResolvedValue(quote(60));

      await assetPriceService.reaskUnknownSymbols([gone.financialAssetKey, asset.financialAssetKey, gone.financialAssetKey]);

      expect(eodhdClient.getQuote.mock.calls).toEqual([[UNKNOWN]]);
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).toBeNull();
    });

    it('stops asking at the first failure that is not a not-found, and leaves the marks it did not reach', async () => {
      const { asset, em, gone } = await portfolioWithUnknownSymbol();
      // Three imported assets with unknown symbols, asked in key order: gone, then the outage, then one never reached.
      const failing = em.create(FinancialAsset, { currencyKey: asset.currencyKey, financialAssetTypeKey: asset.financialAssetTypeKey, name: 'Busy Corp', symbol: 'BUSY.US' }, { partial: true });
      const unreached = em.create(FinancialAsset, { currencyKey: asset.currencyKey, financialAssetTypeKey: asset.financialAssetTypeKey, name: 'Later Corp', symbol: 'LATER.US' }, { partial: true });
      await em.flush();
      for (const key of [gone.financialAssetKey, failing.financialAssetKey, unreached.financialAssetKey]) await markNotFound(key, 2);
      const markedBefore = await Promise.all([failing, unreached].map(async ({ financialAssetKey }) => (await stored(financialAssetKey)).symbolNotFoundAt));
      eodhdClient.getQuote.mockImplementation((symbol: string) => Promise.reject(symbol === 'BUSY.US' ? new EodhdError('EODHD API Error (429): Too Many Requests', 'rate_limit', 429) : notFound()));
      const before = Date.now();

      await expect(assetPriceService.reaskUnknownSymbols([unreached.financialAssetKey, failing.financialAssetKey, gone.financialAssetKey])).resolves.toBeUndefined();

      expect(eodhdClient.getQuote.mock.calls).toEqual([[UNKNOWN], ['BUSY.US']]);
      // The not-found was an answer: marked again from now. The others keep the mark they had.
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect((await stored(failing.financialAssetKey)).symbolNotFoundAt).toEqual(markedBefore[0]);
      expect((await stored(unreached.financialAssetKey)).symbolNotFoundAt).toEqual(markedBefore[1]);
    });

    it.each([
      ['a not-found marks it', () => Promise.reject(notFound()), (mark: Date | null | undefined) => { expect(mark).not.toBeNull(); }],
      ['a quote clears the mark', () => Promise.resolve(quote(70)), (mark: Date | null | undefined) => { expect(mark).toBeNull(); }],
    ])('keeps another change pending on the asset in the entity manager that holds it, when %s', async (_name, answer, expectMark) => {
      const { gone } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 8);
      const em = DI.em.fork();
      const held = await em.findOneOrFail(FinancialAsset, { financialAssetKey: gone.financialAssetKey });
      held.name = 'Gone Corporation (renamed)';
      eodhdClient.getQuote.mockImplementation(answer);

      await assetPriceService.fetchAndSaveAssetPrice(held, { force: true });
      expect(held.name).toBe('Gone Corporation (renamed)');
      await em.flush();

      const row = await stored(gone.financialAssetKey);
      expect(row.name).toBe('Gone Corporation (renamed)');
      expectMark(row.symbolNotFoundAt);
      expect(held.symbolNotFoundAt).toEqual(row.symbolNotFoundAt);
    });
  });

  describe('importing trades', () => {
    const backfill = { trigger: vi.fn().mockResolvedValue(undefined) };
    const maintain = (portfolioId: number, importedAssetKeys: number[]) => portfolioImportMaintenanceService.triggerPostImportMaintenance(
      { importedAssetKeys, portfolioId },
      { enqueue, historicalAssetPriceBackfillClient: backfill },
    );

    it('asks again about an imported asset whose symbol was unknown, and not about one the portfolio already held', async () => {
      const { appuser, asset, em, gone, portfolio, usd } = await portfolioWithUnknownSymbol();
      // The import adds a trade in a second unknown symbol; the portfolio already held `gone`.
      const imported = em.create(FinancialAsset, { currencyKey: usd, financialAssetTypeKey: asset.financialAssetTypeKey, name: 'Renamed Corp', symbol: 'RENAMED.US' }, { partial: true });
      await em.flush();
      await portfolioTransactionService.createPortfolioTransaction(appuser, {
        assetSymbol: imported.symbol, financialAsset: imported, financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: portfolio.portfolioKey,
        quantity: 1, settlementCurrencyId: usd.currencyKey, skipMaintenance: true, transactionDate: new Date(`${ymd(-3)}T00:00:00Z`), unitPrice: 10,
      }, em);
      await markNotFound(gone.financialAssetKey, 1);
      await markNotFound(imported.financialAssetKey, 1);
      eodhdClient.getQuote.mockClear().mockResolvedValue(quote(12));

      await maintain(portfolio.portfolioKey, [imported.financialAssetKey]);

      expect(eodhdClient.getQuote.mock.calls).toEqual([['RENAMED.US']]);
      expect((await stored(imported.financialAssetKey)).symbolNotFoundAt).toBeNull();
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).not.toBeNull();
    });
  });

  describe('clearing the mark', () => {
    it('asks again at once when a member adds a trade in the asset, and prices it when the symbol is known again', async () => {
      const { appuser, em, gone, portfolio, usd } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 1);
      const asset = await em.findOneOrFail(FinancialAsset, { financialAssetKey: gone.financialAssetKey }, { refresh: true });
      eodhdClient.getQuote.mockResolvedValue(quote(55));

      await portfolioTransactionService.createPortfolioTransaction(appuser, {
        assetSymbol: UNKNOWN, financialAsset: asset, financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: portfolio.portfolioKey,
        quantity: 1, settlementCurrencyId: usd.currencyKey, transactionDate: new Date(`${ymd(-2)}T00:00:00Z`), unitPrice: 50,
      }, em, { enqueue });

      expect(askedFor(UNKNOWN)).toBe(1);
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).toBeNull();
      const prices = await DI.em.fork().find(FinancialAssetPrice, { financialAssetKey: { financialAssetKey: gone.financialAssetKey } }, { orderBy: { date: 'asc' } });
      expect(prices.map((price) => price.price)).toEqual([40, 55]);
    });

    it('marks it again from now when a member\'s trade finds the symbol still unknown', async () => {
      const { appuser, em, gone, portfolio, usd } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 1);
      const asset = await em.findOneOrFail(FinancialAsset, { financialAssetKey: gone.financialAssetKey }, { refresh: true });
      const before = Date.now();

      await portfolioTransactionService.createPortfolioTransaction(appuser, {
        assetSymbol: UNKNOWN, financialAsset: asset, financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: portfolio.portfolioKey,
        quantity: 1, settlementCurrencyId: usd.currencyKey, transactionDate: new Date(`${ymd(-2)}T00:00:00Z`), unitPrice: 50,
      }, em, { enqueue });

      expect(askedFor(UNKNOWN)).toBe(1);
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
    });

    it('clears it when the asset\'s symbol changes, and not when another field does', async () => {
      const { gone } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 1);
      const em = DI.em.fork();
      const asset = await em.findOneOrFail(FinancialAsset, { financialAssetKey: gone.financialAssetKey });

      asset.name = 'Gone Corporation';
      await em.flush();
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).not.toBeNull();

      asset.symbol = 'BACK.US';
      await em.flush();
      expect((await stored(gone.financialAssetKey)).symbolNotFoundAt).toBeNull();
    });
  });

  describe('the holdings a household reads', () => {
    interface HoldingBody { currentPrice: null | number; financialAssetSymbol: string; priceStale?: boolean; symbolUnrecognised?: boolean }
    const bySymbol = (holdings: HoldingBody[]) => Object.fromEntries(holdings.map((holding) => [holding.financialAssetSymbol, holding]));

    it('say that the unknown symbol\'s price is stale, on one portfolio and across them, and nothing on the others', async () => {
      const { appuser, gone, portfolio } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 1);

      for (const path of [`/v1/portfolio/${portfolio.portfolioKey}/holdings`, '/v1/portfolio/holdings']) {
        const response = await http.as(appuser).get(path);
        expect(response.status).toBe(200);
        const holdings = bySymbol(response.body.holdings as HoldingBody[]);
        expect(holdings[UNKNOWN]).toMatchObject({ priceStale: true });
        expect(holdings['AAPL']).not.toHaveProperty('priceStale');
      }
    });

    /** Adds a trade in an asset that has never had a price stored, marked unknown or not. */
    async function holdUnpriced(setup: Awaited<ReturnType<typeof portfolioWithUnknownSymbol>>, symbol: string, marked: boolean) {
      const { appuser, asset, em, portfolio, usd } = setup;
      const unpriced = em.create(FinancialAsset, { currencyKey: usd, financialAssetTypeKey: asset.financialAssetTypeKey, name: `${symbol} Corp`, symbol }, { partial: true });
      await em.flush();
      await portfolioTransactionService.createPortfolioTransaction(appuser, {
        assetSymbol: symbol, financialAsset: unpriced, financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: portfolio.portfolioKey,
        quantity: 3, settlementCurrencyId: usd.currencyKey, skipMaintenance: true, transactionDate: new Date(`${ymd(-30)}T00:00:00Z`), unitPrice: 20,
      }, em);
      // Creating the trade may have priced it; this asset has no price at all.
      await DI.em.fork().nativeDelete(FinancialAssetPrice, { financialAssetKey: { financialAssetKey: unpriced.financialAssetKey } });
      if (marked) await markNotFound(unpriced.financialAssetKey, 1);
      return unpriced;
    }

    it('say the symbol is not recognised when there is no price at all, rather than that one is pending, on one portfolio and across them', async () => {
      const setup = await portfolioWithUnknownSymbol();
      await holdUnpriced(setup, 'NOPRICE.US', true);
      await holdUnpriced(setup, 'WAITING.US', false);

      for (const path of [`/v1/portfolio/${setup.portfolio.portfolioKey}/holdings`, '/v1/portfolio/holdings']) {
        const response = await http.as(setup.appuser).get(path);
        expect(response.status).toBe(200);
        const holdings = bySymbol(response.body.holdings as HoldingBody[]);
        expect(holdings['NOPRICE.US']).toMatchObject({ currentPrice: null, symbolUnrecognised: true });
        expect(holdings['NOPRICE.US']).not.toHaveProperty('priceStale');
        // Not marked: its price is still pending, as before.
        expect(holdings['WAITING.US']).toMatchObject({ currentPrice: null });
        expect(holdings['WAITING.US']).not.toHaveProperty('symbolUnrecognised');
        // Marked, but with a stored price: stale, not unrecognised.
        expect(holdings[UNKNOWN]).not.toHaveProperty('symbolUnrecognised');
        expect(holdings['AAPL']).not.toHaveProperty('symbolUnrecognised');
      }
    });

    it('say nothing about an unrecognised symbol to the household that priced it itself, and still say it to another household that did not', async () => {
      const setup = await portfolioWithUnknownSymbol();
      const unpriced = await holdUnpriced(setup, 'NOPRICE.US', true);
      // Household B holds the same unpriced asset and sets no price of its own.
      const other = await seedHousehold(db.em());
      const em = DI.em.fork();
      const otherUser = await em.findOneOrFail(Appuser, { appuserKey: other.appuser.appuserKey }, { filters: false, populate: ['currencyKey'] });
      const usd = await em.findOneOrFail(Currency, { currencyKey: setup.usd.currencyKey });
      const shared = await em.findOneOrFail(FinancialAsset, { financialAssetKey: unpriced.financialAssetKey });
      const otherPortfolio = em.create(Portfolio, { currencyKey: usd, name: 'Other shares', portfolioOwnerAppuserKey: otherUser, tenantKey: other.tenant }, { partial: true });
      await em.flush();
      await portfolioTransactionService.createPortfolioTransaction(otherUser, {
        assetSymbol: shared.symbol, financialAsset: shared, financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: otherPortfolio.portfolioKey,
        quantity: 2, settlementCurrencyId: usd.currencyKey, skipMaintenance: true, transactionDate: new Date(`${ymd(-30)}T00:00:00Z`), unitPrice: 20,
      }, em);
      // Household A prices it itself.
      em.create(FinancialAssetPriceOverride, {
        createdByAppuserKey: getRef(em, Appuser, setup.appuser.appuserKey),
        currencyKey: getRef(em, Currency, setup.usd.currencyKey),
        date: new Date(`${ymd(-1)}T00:00:00Z`),
        financialAssetKey: getRef(em, FinancialAsset, unpriced.financialAssetKey),
        price: 22,
        tenantKey: getRef(em, Tenant, setup.household.tenant.tenantKey),
      }, { partial: true });
      await em.flush();

      const priced = bySymbol((await http.as(setup.appuser).get('/v1/portfolio/holdings')).body.holdings as HoldingBody[])['NOPRICE.US'];
      expect(priced?.currentPrice).not.toBeNull();
      expect(priced).not.toHaveProperty('symbolUnrecognised');
      expect(priced).not.toHaveProperty('priceStale');

      const otherResponse = await http.as(otherUser).get('/v1/portfolio/holdings');
      expect(otherResponse.status).toBe(200);
      const unpricedForOther = bySymbol(otherResponse.body.holdings as HoldingBody[])['NOPRICE.US'];
      expect(unpricedForOther).toMatchObject({ currentPrice: null, symbolUnrecognised: true });
    });

    it('say nothing once the household priced it itself after the last market price', async () => {
      const { appuser, gone, household, usd } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 1);
      const em = DI.em.fork();
      em.create(FinancialAssetPriceOverride, {
        createdByAppuserKey: getRef(em, Appuser, appuser.appuserKey),
        currencyKey: getRef(em, Currency, usd.currencyKey),
        date: new Date(`${ymd(-1)}T00:00:00Z`),
        financialAssetKey: getRef(em, FinancialAsset, gone.financialAssetKey),
        price: 45,
        tenantKey: getRef(em, Tenant, household.tenant.tenantKey),
      }, { partial: true });
      await em.flush();

      const response = await http.as(appuser).get('/v1/portfolio/holdings');

      expect(bySymbol(response.body.holdings as HoldingBody[])[UNKNOWN]).not.toHaveProperty('priceStale');
    });

    it('carry no other household\'s holdings, and the mark only on the assets the household holds', async () => {
      const { gone } = await portfolioWithUnknownSymbol();
      await markNotFound(gone.financialAssetKey, 1);
      // Another household, holding only the known stock.
      const other = await seedHousehold(db.em());
      const em = DI.em.fork();
      const [otherUser, aapl, usd] = await Promise.all([
        em.findOneOrFail(Appuser, { appuserKey: other.appuser.appuserKey }, { filters: false, populate: ['currencyKey'] }),
        em.findOneOrFail(FinancialAsset, { symbol: 'AAPL' }),
        em.findOneOrFail(Currency, { code: 'USD' }),
      ]);
      const otherPortfolio = em.create(Portfolio, { currencyKey: usd, name: 'Other shares', portfolioOwnerAppuserKey: otherUser, tenantKey: other.tenant }, { partial: true });
      await em.flush();
      await portfolioTransactionService.createPortfolioTransaction(otherUser, {
        assetSymbol: 'AAPL', financialAsset: aapl, financialTransactionTypeId: FINANCIAL_TRANSACTION_TYPES.BUY, portfolioId: otherPortfolio.portfolioKey,
        quantity: 2, settlementCurrencyId: usd.currencyKey, skipMaintenance: true, transactionDate: new Date(`${ymd(-30)}T00:00:00Z`), unitPrice: 90,
      }, em);

      const response = await http.as(otherUser).get('/v1/portfolio/holdings');

      expect(response.status).toBe(200);
      const holdings = response.body.holdings as HoldingBody[];
      expect(holdings.map((holding) => holding.financialAssetSymbol)).toEqual(['AAPL']);
      expect(holdings[0]).not.toHaveProperty('priceStale');
    });
  });
});
