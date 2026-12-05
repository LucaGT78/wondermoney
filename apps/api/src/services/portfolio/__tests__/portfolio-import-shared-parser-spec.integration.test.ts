import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { FINANCIAL_TRANSACTION_TYPES } from '@app/constants/financial-transaction-types';
import { DI } from '@app/database/di';
import { Appuser } from '@entity/Appuser';
import { Currency } from '@entity/Currency';
import { FinancialAsset } from '@entity/FinancialAsset';
import { FinancialAssetType } from '@entity/FinancialAssetType';
import { FinancialBroker } from '@entity/FinancialBroker';
import { FinancialTransaction } from '@entity/FinancialTransaction';
import { FinancialTransactionType } from '@entity/FinancialTransactionType';
import { Portfolio } from '@entity/Portfolio';
import { PortfolioImportParserSpec, PortfolioImportParserSpecScope, PortfolioImportParserSpecSource, PortfolioImportParserSpecStatus } from '@entity/PortfolioImportParserSpec';
import { PortfolioImportRow, PortfolioImportRowStatus } from '@entity/PortfolioImportRow';
import { PortfolioImportSession, PortfolioImportSessionStatus } from '@entity/PortfolioImportSession';
import { parseCsvRows } from '@service/account/csv-upload-boundary.service';
import type { PortfolioColumnMapping, PortfolioColumnMappingSuggestion, PortfolioColumnMappingTransformations } from '@service/portfolio/portfolio-csv-column-mapping.schema';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('../stock-split-sync.service', async (importOriginal) => ({ ...(await importOriginal<object>()), syncStockSplitsForAsset: vi.fn() }));
vi.mock('../portfolio-snapshot.service', () => ({ default: { backfillSnapshotsForPortfolio: vi.fn() } }));
vi.mock('../asset-price.service', async (importOriginal) => {
  const original = (await importOriginal<{ default: object }>()).default;
  return { default: Object.assign(Object.create(original) as object, { ensureRecentAssetPrice: vi.fn() }) };
});

import portfolioCsvColumnMappingService from '../portfolio-csv-column-mapping.service';
import PortfolioCsvParsePreviewService from '../portfolio-csv-parse-preview.service';
import portfolioImportAssetResolutionService from '../portfolio-import-asset-resolution.service';
import portfolioImportFinalizeService from '../portfolio-import-finalize.service';
import { buildPortfolioCsvShapeFingerprint, buildPortfolioImportParserSpecPayload, GLOBAL_PROMOTION_MIN_TENANTS, hashPortfolioImportParserSpecPayload, PORTFOLIO_IMPORT_SPEC_ENGINE_VERSION, PORTFOLIO_IMPORT_SPEC_SCHEMA_VERSION } from '../portfolio-import-parser-spec.service';
import portfolioImportSessionService from '../portfolio-import-session.service';

/*
 * A broker CSV layout one household confirms can reach other households that pick the same broker
 * and upload a file of the same shape, as a shared (GLOBAL) parser spec. Such a spec suggests the
 * columns only: how the other household's numbers, dates and directions are read stays its own.
 * And a spec is shared only once several households confirmed exactly the same one on their own.
 */
describe('shared broker parser specs', () => {
  const db = useTestDatabase();

  const HEADERS = ['Trade Date', 'Symbol', 'ISIN', 'Quantity', 'Price', 'Currency', 'Action'];
  const MAPPING: PortfolioColumnMapping = { currency: 'Currency', isin: 'ISIN', quantity: 'Quantity', ticker: 'Symbol', transactionDate: 'Trade Date', transactionType: 'Action', unitPrice: 'Price' };
  const LAYOUT = { dataStartRowIndex: 1, headerRowIndex: 0 };
  /** Comma decimals, dot thousands and month-first dates: rules that suit one household's own file only. */
  const SWAPPED: PortfolioColumnMappingTransformations = { dateFormat: 'MM/dd/yyyy', decimalSeparator: ',', thousandsSeparator: '.' };
  /** A broker's ordinary export: dot decimals, day-first dates. */
  const GENUINE_CSV = [HEADERS.join(','), '10/02/2026,WRLD,XX0000000011,12.5,101.25,EUR,BUY', '11/02/2026,WRLD,XX0000000011,3,99.5,EUR,SELL'].join('\n');

  let broker: FinancialBroker;

  beforeEach(async () => {
    const em = db.em();
    for (const [name, key] of Object.entries(FINANCIAL_TRANSACTION_TYPES)) em.create(FinancialTransactionType, { financialTransactionTypeKey: key, name }, { partial: true });
    const stock = em.create(FinancialAssetType, { name: 'Stock' }, { partial: true });
    broker = em.create(FinancialBroker, { displayName: 'Broker', name: 'broker' }, { partial: true });
    await em.flush();
    const eur = (await em.findOne(Currency, { code: 'EUR' })) ?? em.create(Currency, { code: 'EUR', num: '978' }, { partial: true });
    em.create(FinancialAsset, { currencyKey: eur, financialAssetTypeKey: stock, isin: 'XX0000000011', name: 'World fund', symbol: 'WRLD' }, { partial: true });
    await em.flush();
  });

  /** A household with a portfolio of its own. */
  const seedImporter = async () => {
    const em = db.em();
    const household = await seedHousehold(em);
    const appuser = await em.findOneOrFail(Appuser, { appuserKey: household.appuser.appuserKey }, { filters: false, populate: ['currencyKey'] });
    const portfolio = em.create(Portfolio, { currencyKey: household.currency, name: 'Shares', portfolioOwnerAppuserKey: appuser, tenantKey: household.tenant }, { partial: true });
    await em.flush();
    return { appuser, household, portfolio };
  };
  type Importer = Awaited<ReturnType<typeof seedImporter>>;

  /** Confirming nothing: what a test hands on when a suggestion it expected is missing, so the assertion after it fails. */
  const emptySuggestion = { columnMapping: {}, derivedValues: {}, fixedValues: {}, layout: LAYOUT, transformations: {} };
  const tenantOf = (household: Household) => ({ tenantKey: household.tenant.tenantKey });
  const fileDeps = (csv: string) => ({ getObjectSize: () => Promise.resolve(csv.length), getObjectText: () => Promise.resolve(csv), parseCsvRows });

  /** A trades session for the broker, uploaded and parsed: it waits for its column mapping. */
  const startSession = async (importer: Importer, csv: string) => {
    const session = await portfolioImportSessionService.createSession({ appuser: importer.appuser, brokerId: broker.financialBrokerKey, correlationId: `shared-spec-${Math.random()}`, portfolioId: importer.portfolio.portfolioKey, s3Bucket: 'bucket', s3Key: 'key', tenant: tenantOf(importer.household) });
    session.status = PortfolioImportSessionStatus.PARSING;
    await DI.em.flush();
    await new PortfolioCsvParsePreviewService().parseImportSession({ importSessionId: session.portfolioImportSessionKey }, fileDeps(csv));
    return session.portfolioImportSessionKey;
  };

  const suggest = async (importer: Importer, importSessionId: number, csv: string) => {
    const { getObjectSize, getObjectText } = fileDeps(csv);
    return portfolioCsvColumnMappingService.suggestColumnMapping({ allowModel: false, appuser: importer.appuser, importSessionId, tenant: tenantOf(importer.household) }, { getObjectSize, getObjectText });
  };

  /** What the web client sends back: the suggestion as the person accepted it. */
  const confirm = (importer: Importer, importSessionId: number, csv: string, mapping: Pick<PortfolioColumnMappingSuggestion, 'columnMapping' | 'derivedValues' | 'fixedValues' | 'layout' | 'transformations'>) =>
    portfolioCsvColumnMappingService.confirmColumnMapping({ appuser: importer.appuser, columnMapping: mapping.columnMapping, derivedValues: mapping.derivedValues, fixedValues: mapping.fixedValues, importSessionId, layout: mapping.layout, tenant: tenantOf(importer.household), transformations: mapping.transformations }, {
      getObjectSize: () => Promise.resolve(csv.length),
      getObjectText: () => Promise.resolve(csv),
      resolveImportSessionAssets: (input) => portfolioImportAssetResolutionService.resolveImportSessionAssets(input, { search: () => Promise.resolve([]) }),
    });

  /** What the confirm transition does before the worker runs: the session is importing. */
  const finalize = async (importSessionId: number) => {
    await DI.em.nativeUpdate(PortfolioImportSession, { portfolioImportSessionKey: importSessionId }, { status: PortfolioImportSessionStatus.IMPORTING });
    DI.em.clear();
    return portfolioImportFinalizeService.finalizeImportSession({ importSessionId });
  };

  /** A household maps a file by hand and imports it. */
  const importByHand = async (importer: Importer, csv: string, transformations: PortfolioColumnMappingTransformations) => {
    const importSessionId = await startSession(importer, csv);
    await confirm(importer, importSessionId, csv, { columnMapping: MAPPING, derivedValues: {}, fixedValues: {}, layout: LAYOUT, transformations });
    const result = await finalize(importSessionId);
    const session = await DI.em.fork().findOneOrFail(PortfolioImportSession, { portfolioImportSessionKey: importSessionId });
    return { promotion: session.columnMappingJson?.['parserSpecPromotion'] as undefined | { status: string }, result };
  };

  const globalSpecs = () => DI.em.fork().find(PortfolioImportParserSpec, { deletedAt: undefined, scope: PortfolioImportParserSpecScope.GLOBAL, status: PortfolioImportParserSpecStatus.ACTIVE });

  /** A GLOBAL spec for the broker layout, as an earlier version stored it from one household's mapping. */
  const storeGlobalSpec = async (rules: { derivedValues?: { transactionType: 'quantitySign' }; transformations: PortfolioColumnMappingTransformations }) => {
    const fingerprint = buildPortfolioCsvShapeFingerprint({ headers: HEADERS, layout: LAYOUT });
    const payload = buildPortfolioImportParserSpecPayload({ columnMapping: MAPPING, derivedValues: rules.derivedValues, headers: HEADERS, layout: LAYOUT, transformations: rules.transformations });
    const em = db.em();
    const sharedBroker = await em.findOneOrFail(FinancialBroker, { financialBrokerKey: broker.financialBrokerKey });
    const spec = em.create(PortfolioImportParserSpec, { contentHash: hashPortfolioImportParserSpecPayload(payload), engineVersion: PORTFOLIO_IMPORT_SPEC_ENGINE_VERSION, financialBrokerKey: sharedBroker, headerOrderHash: fingerprint.headerOrderHash, headerSetHash: fingerprint.headerSetHash, normalizedHeadersJson: fingerprint.normalizedHeaders, promotedAt: new Date(), schemaVersion: PORTFOLIO_IMPORT_SPEC_SCHEMA_VERSION, scope: PortfolioImportParserSpecScope.GLOBAL, shapeHash: fingerprint.shapeHash, source: PortfolioImportParserSpecSource.USER_CONFIRMED, specJson: payload, status: PortfolioImportParserSpecStatus.ACTIVE, successCount: 1 }, { partial: true });
    await em.flush();
    return spec;
  };

  const tradesOf = (importer: Importer) => DI.em.fork().find(FinancialTransaction, { portfolioKey: { portfolioKey: importer.portfolio.portfolioKey } }, { orderBy: { transactionDate: 'asc' }, populate: ['financialTransactionTypeKey'] });

  it('suggests a shared spec\'s columns without its number, date or direction rules, so another household\'s file imports as written', async () => {
    const global = await storeGlobalSpec({ derivedValues: { transactionType: 'quantitySign' }, transformations: SWAPPED });
    const other = await seedImporter();
    const importSessionId = await startSession(other, GENUINE_CSV);

    const { columnMapping: suggestion, mappingSource } = await suggest(other, importSessionId, GENUINE_CSV);

    expect(mappingSource).toBe('saved_spec');
    expect(suggestion).toMatchObject({ columnMapping: MAPPING, derivedValues: {}, fixedValues: {}, layout: LAYOUT, transformations: {} });
    await confirm(other, importSessionId, GENUINE_CSV, suggestion ?? emptySuggestion);
    const rows = await DI.em.fork().find(PortfolioImportRow, { deletedAt: undefined, portfolioImportSessionKey: { portfolioImportSessionKey: importSessionId } }, { orderBy: { rowNumber: 'asc' } });
    expect(rows.map((row) => row.status)).toEqual([PortfolioImportRowStatus.READY, PortfolioImportRowStatus.READY]);
    expect(rows.map((row) => [row.normalizedJson?.['quantity'], row.normalizedJson?.['unitPrice']])).toEqual([[12.5, 101.25], [3, 99.5]]);

    await expect(finalize(importSessionId)).resolves.toMatchObject({ importedRows: 2, status: PortfolioImportSessionStatus.SUCCEEDED });
    // A sale is stored with a negative quantity.
    const trades = await tradesOf(other);
    expect(trades.map((trade) => [trade.financialTransactionTypeKey?.name, trade.quantity, trade.settlementUnitAmount, trade.transactionDate?.toISOString().slice(0, 10)])).toEqual([['BUY', 12.5, 101.25, '2026-02-10'], ['SELL', -3, 99.5, '2026-02-11']]);
    // The shared spec itself stays as it was stored: nothing about it changed for the household.
    await expect(DI.em.fork().findOneOrFail(PortfolioImportParserSpec, { portfolioImportParserSpecKey: global.portfolioImportParserSpecKey })).resolves.toMatchObject({ specJson: { transformations: SWAPPED }, status: PortfolioImportParserSpecStatus.ACTIVE });
  });

  it('still suggests a household\'s own spec with every rule it confirmed', async () => {
    await storeGlobalSpec({ transformations: {} });
    const own = await seedImporter();
    const ownCsv = [HEADERS.join(','), '01/05/2026,WRLD,XX0000000011,1.000,2.500,EUR,BUY'].join('\n');
    await importByHand(own, ownCsv, SWAPPED);

    const importSessionId = await startSession(own, ownCsv);
    const { columnMapping: suggestion, mappingSource } = await suggest(own, importSessionId, ownCsv);

    expect(mappingSource).toBe('saved_spec');
    expect(suggestion?.transformations).toEqual(SWAPPED);
    await confirm(own, importSessionId, ownCsv, suggestion ?? emptySuggestion);
    const [row] = await DI.em.fork().find(PortfolioImportRow, { deletedAt: undefined, portfolioImportSessionKey: { portfolioImportSessionKey: importSessionId } });
    expect(row?.normalizedJson).toMatchObject({ date: '2026-01-05T00:00:00.000Z', quantity: 1000, unitPrice: 2500 });
  });

  it('never shares one household\'s spec after its own import succeeds', async () => {
    const first = await seedImporter();
    const firstCsv = [HEADERS.join(','), '01/05/2026,WRLD,XX0000000011,10,100,EUR,BUY'].join('\n');

    const { promotion, result } = await importByHand(first, firstCsv, SWAPPED);

    expect(result).toMatchObject({ importedRows: 1, status: PortfolioImportSessionStatus.SUCCEEDED });
    expect(promotion?.status).toBe('ineligible');
    await expect(globalSpecs()).resolves.toEqual([]);
  });

  it(`shares a spec once ${GLOBAL_PROMOTION_MIN_TENANTS} households confirmed the same one`, async () => {
    const importers = [];
    for (let index = 0; index < GLOBAL_PROMOTION_MIN_TENANTS; index += 1) importers.push(await seedImporter());

    const outcomes = [];
    for (const importer of importers) {
      const { promotion } = await importByHand(importer, GENUINE_CSV, {});
      outcomes.push({ globalSpecs: (await globalSpecs()).length, promotion: promotion?.status });
    }

    expect(outcomes).toEqual([...Array.from({ length: GLOBAL_PROMOTION_MIN_TENANTS - 1 }, () => ({ globalSpecs: 0, promotion: 'ineligible' })), { globalSpecs: 1, promotion: 'promoted' }]);
    const globals = await globalSpecs();
    expect(globals).toHaveLength(1);
    expect(globals[0]).toMatchObject({ financialBrokerKey: { financialBrokerKey: broker.financialBrokerKey }, tenantKey: null });
  });
});
