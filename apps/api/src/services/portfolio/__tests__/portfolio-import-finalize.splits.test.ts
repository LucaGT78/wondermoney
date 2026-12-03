import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { type PortfolioSetup, seedPortfolio } from '@app/__tests__/__helpers__/portfolio-fixtures';
import { Appuser } from '@entity/Appuser';
import { FinancialAsset } from '@entity/FinancialAsset';
import { FinancialAssetStockAdjustment } from '@entity/FinancialAssetStockAdjustment';
import { FinancialTransaction } from '@entity/FinancialTransaction';
import { Portfolio } from '@entity/Portfolio';
import { PortfolioImportRow, PortfolioImportRowStatus } from '@entity/PortfolioImportRow';
import { PortfolioImportSession, PortfolioImportSessionStatus } from '@entity/PortfolioImportSession';
import { Tenant } from '@entity/Tenant';
import { getRef } from '@utils/em-helpers';

const { splits } = vi.hoisted(() => ({ splits: vi.fn() }));

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
// The market-data client answers splits only: any other request during finalize fails the test.
vi.mock('@service/market-data/registry', async (importOriginal) => ({ ...(await importOriginal<object>()), marketData: () => ({ splits }) }));
vi.mock('../portfolio-snapshot.service', () => ({ default: { backfillSnapshotsForPortfolio: vi.fn() } }));

import portfolioImportFinalizeService from '../portfolio-import-finalize.service';

/*
 * Finalize writes every row of an import in one transaction, and a sell row takes the portfolio's
 * trade lock until it commits. Stock splits come from the market-data provider over HTTP, so they
 * are fetched before that transaction opens, once per asset, and the transaction does database
 * work only.
 */
describe('finalizing a portfolio import fetches stock splits first', () => {
  // A real server when one is configured: telling whether the finalize transaction is open needs a
  // second session, and PGlite is a single backend.
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'] });
  let household: Household;
  let setup: PortfolioSetup;
  let msft: FinancialAsset;

  beforeEach(async () => {
    splits.mockReset();
    household = await seedHousehold(db.em());
    setup = await seedPortfolio(db.em(), household);
    const em = db.em();
    msft = em.create(FinancialAsset, { currencyKey: setup.usd, financialAssetTypeKey: setup.asset.financialAssetTypeKey, name: 'Microsoft', symbol: 'MSFT' }, { partial: true });
    await em.flush();
  });

  /** An import session the confirm step has handed to the worker, with one ready row per trade. */
  const importingSession = async (trades: { asset: FinancialAsset; date: string; quantity: number; type: 'BUY' | 'SELL' }[], status = PortfolioImportSessionStatus.IMPORTING) => {
    const em = db.em();
    const session = em.create(PortfolioImportSession, {
      appuserKey: getRef(em, Appuser, setup.appuser.appuserKey),
      correlationId: `splits-${Math.random()}`,
      portfolioKey: getRef(em, Portfolio, setup.portfolio.portfolioKey),
      s3Bucket: 'bucket',
      s3Key: 'key',
      status,
      tenantKey: getRef(em, Tenant, household.tenant.tenantKey),
    }, { partial: true });
    trades.forEach((trade, index) => {
      em.create(PortfolioImportRow, {
        financialAssetKey: getRef(em, FinancialAsset, trade.asset.financialAssetKey),
        internalTransactionId: `splits-row-${index + 1}`,
        normalizedJson: { date: trade.date, quantity: trade.quantity, settlementCurrencyCode: household.currency.code, transactionType: trade.type, unitPrice: 100 },
        portfolioImportSessionKey: session,
        rawJson: {},
        rowNumber: index + 1,
        status: PortfolioImportRowStatus.READY,
      }, { partial: true });
    });
    await em.flush();
    return session.portfolioImportSessionKey;
  };

  const trades = () => [
    { asset: setup.asset, date: '2026-01-02', quantity: 10, type: 'BUY' as const },
    { asset: msft, date: '2026-01-03', quantity: 5, type: 'BUY' as const },
    { asset: setup.asset, date: '2026-01-10', quantity: 4, type: 'SELL' as const },
    { asset: msft, date: '2026-01-11', quantity: 2, type: 'BUY' as const },
    { asset: setup.asset, date: '2026-01-12', quantity: 1, type: 'SELL' as const },
  ];

  /**
   * Whether another session finds the import session's row locked. Finalize locks that row first
   * thing in its transaction and holds it until it commits, so a locked row means the transaction
   * is open.
   */
  const sessionRowLocked = async (importSessionId: number) => {
    const em = db.em();
    await em.begin();
    try {
      await em.getConnection().execute('select 1 from portfolio_import_session where portfolio_import_session_key = ? for update nowait', [importSessionId], 'all', em.getTransactionContext());
      return false;
    } catch (error) {
      if ((error as { code?: string }).code === '55P03') return true;
      throw error;
    } finally {
      await em.rollback();
    }
  };

  it.runIf(process.env['TEST_POSTGRES_URL'])('fetches each asset\'s splits once, before the transaction opens', async () => {
    const importSessionId = await importingSession(trades());
    const fetches: { locked: boolean; symbol: string }[] = [];
    splits.mockImplementation(async (symbol: string) => {
      fetches.push({ locked: await sessionRowLocked(importSessionId), symbol });
      return { provider: 'eodhd', value: symbol === 'AAPL' ? [{ date: '2020-08-31', split: '4/1' }] : [] };
    });

    const result = await portfolioImportFinalizeService.finalizeImportSession({ importSessionId });

    expect(result).toMatchObject({ importedRows: 5, status: PortfolioImportSessionStatus.SUCCEEDED });
    expect(fetches.sort((a, b) => a.symbol.localeCompare(b.symbol))).toEqual([{ locked: false, symbol: 'AAPL' }, { locked: false, symbol: 'MSFT' }]);
    // The fetched split is stored, so the sync ran rather than being skipped.
    const stored = await db.em().find(FinancialAssetStockAdjustment, { financialAssetKey: { financialAssetKey: setup.asset.financialAssetKey } });
    expect(stored.map((adjustment) => adjustment.splitRatio)).toEqual([4]);
  });

  it('imports every row when the split fetch fails, asking once per asset', async () => {
    const importSessionId = await importingSession(trades());
    splits.mockRejectedValue(new Error('provider down'));

    const result = await portfolioImportFinalizeService.finalizeImportSession({ importSessionId });

    expect(result).toMatchObject({ failedRows: 0, importedRows: 5, status: PortfolioImportSessionStatus.SUCCEEDED });
    expect(await db.em().count(FinancialTransaction, { portfolioKey: { portfolioKey: setup.portfolio.portfolioKey } })).toBe(5);
    expect(splits.mock.calls.map(([symbol]) => symbol as string).sort()).toEqual(['AAPL', 'MSFT']);
  });

  it('asks for no splits when the session cannot be finalized', async () => {
    const importSessionId = await importingSession(trades(), PortfolioImportSessionStatus.READY_TO_IMPORT);

    await expect(portfolioImportFinalizeService.finalizeImportSession({ importSessionId })).rejects.toThrow('Import session cannot be finalized');

    expect(splits).not.toHaveBeenCalled();
  });
});
