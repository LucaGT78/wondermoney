import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MarketDataProviderId } from '@config/market-data-providers';
import { FeatureDisabledError } from '@utils/errors';

const current = vi.hoisted((): { registry?: MarketDataRegistry } => ({}));

vi.mock('@utils/logger', () => ({ default: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock('@service/market-data/eodhd.service', () => ({ default: {} }));
vi.mock('../registry', async (importOriginal) => ({ ...(await importOriginal<typeof import('../registry')>()), marketData: () => current.registry }));

import { MarketDataProviderError } from '../errors';
import { AnswerMemo, clearMarketDataMemos, EMPTY_LISTING_TTL_MS, latestQuote, LISTING_TTL_MS, symbolListings } from '../market-data-memo';
import type { MarketDataProvider, MarketQuote, SecurityMatch } from '../providers/types';
import { createMarketDataRegistry, type MarketDataRegistry } from '../registry';

const T0 = new Date('2026-11-29T18:50:00.000Z').getTime();

const quote = (close: number): MarketQuote => ({ change: null, change_p: null, close, code: 'AAPL.US', high: null, low: null, open: null, previousClose: null, timestamp: 1_700_000_000, volume: null });
const listing = (Code: string, Exchange: string, Currency: string): SecurityMatch => ({ Code, Country: '', Currency, Exchange, ISIN: '', Name: `${Code} listing`, Type: 'Common Stock' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

function fake(id: MarketDataProviderId, overrides: Partial<MarketDataProvider> = {}): MarketDataProvider {
  return { capabilities: ['search', 'quote', 'dailyHistory', 'dividends', 'splits'], covers: () => true, id, isConfigured: () => true, label: id, ...overrides };
}

/** Builds the registry `marketData()` answers with, over these providers in order. */
function useProviders(...providers: MarketDataProvider[]) {
  const byId = Object.fromEntries(providers.map((provider) => [provider.id, () => provider])) as Record<MarketDataProviderId, () => MarketDataProvider>;
  current.registry = createMarketDataRegistry(providers.map((provider) => provider.id), byId);
}

beforeEach(() => {
  clearMarketDataMemos();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the answer memo', () => {
  it('drops the least recently used entry past its cap, keeping one read since', async () => {
    const memo = new AnswerMemo<string>(2, () => LISTING_TTL_MS);
    const load = vi.fn((key: string) => Promise.resolve(`value of ${key}`));
    const get = (key: string) => memo.get(key, () => load(key));

    await get('a');
    await get('b');
    await get('a'); // read: now the most recent
    await get('c'); // over the cap: drops b, the least recently used
    expect(load.mock.calls.map(([key]) => key)).toEqual(['a', 'b', 'c']);

    await expect(get('a')).resolves.toBe('value of a');
    await expect(get('c')).resolves.toBe('value of c');
    expect(load).toHaveBeenCalledTimes(3);

    await get('b');
    expect(load.mock.calls.map(([key]) => key)).toEqual(['a', 'b', 'c', 'b']);
  });
});

describe('a quote asked for by two requests at once', () => {
  it('asks the provider once and gives both requests its answer', async () => {
    const pending = deferred<MarketQuote>();
    const providerQuote = vi.fn(() => pending.promise);
    useProviders(fake('eodhd', { quote: providerQuote }));

    const first = latestQuote('AAPL.US');
    const second = latestQuote('AAPL.US');
    pending.resolve(quote(101));

    await expect(first).resolves.toEqual({ provider: 'eodhd', value: quote(101) });
    await expect(second).resolves.toEqual({ provider: 'eodhd', value: quote(101) });
    expect(providerQuote).toHaveBeenCalledTimes(1);
  });

  it('gives both requests the failure, and the next request asks the provider again', async () => {
    const pending = deferred<MarketQuote>();
    const failure = new MarketDataProviderError('eodhd', 'server_error', 'HTTP 503', 503);
    const providerQuote = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(quote(102));
    useProviders(fake('eodhd', { quote: providerQuote }));

    const first = latestQuote('AAPL.US');
    const second = latestQuote('AAPL.US');
    pending.reject(failure);

    await expect(first).rejects.toBe(failure);
    await expect(second).rejects.toBe(failure);
    expect(providerQuote).toHaveBeenCalledTimes(1);

    await expect(latestQuote('AAPL.US')).resolves.toMatchObject({ value: { close: 102 } });
    expect(providerQuote).toHaveBeenCalledTimes(2);
  });
});

describe("a symbol's listings", () => {
  it('keeps a backup provider’s listings an hour only, and the first provider’s a week', async () => {
    const eodhdSearch = vi.fn().mockRejectedValueOnce(new MarketDataProviderError('eodhd', 'server_error', 'HTTP 503', 503)).mockResolvedValue([listing('BTC', 'US', 'USD')]);
    const coingeckoSearch = vi.fn().mockResolvedValue([listing('BTC', 'CC', 'USD')]);
    useProviders(fake('eodhd', { search: eodhdSearch }), fake('coingecko', { search: coingeckoSearch }));

    // EODHD failed once: CoinGecko's answer stands in, for an hour.
    await expect(symbolListings('BTC')).resolves.toMatchObject({ provider: 'coingecko', value: [{ Exchange: 'CC' }] });
    vi.setSystemTime(T0 + EMPTY_LISTING_TTL_MS - 1);
    await expect(symbolListings('BTC')).resolves.toMatchObject({ provider: 'coingecko' });
    expect(eodhdSearch).toHaveBeenCalledTimes(1);

    vi.setSystemTime(T0 + EMPTY_LISTING_TTL_MS + 1);
    await expect(symbolListings('BTC')).resolves.toMatchObject({ provider: 'eodhd', value: [{ Exchange: 'US' }] });
    expect(eodhdSearch).toHaveBeenCalledTimes(2);

    // EODHD's own answer is kept for the week.
    vi.setSystemTime(T0 + EMPTY_LISTING_TTL_MS + LISTING_TTL_MS - 1);
    await expect(symbolListings('BTC')).resolves.toMatchObject({ provider: 'eodhd' });
    expect(eodhdSearch).toHaveBeenCalledTimes(2);
    expect(coingeckoSearch).toHaveBeenCalledTimes(1);
  });

  it('keeps the listings a week when the provider that gave them is the first one set up', async () => {
    const coingeckoSearch = vi.fn().mockResolvedValue([listing('BTC', 'CC', 'USD')]);
    useProviders(
      fake('eodhd', { isConfigured: () => false, search: () => Promise.reject(new FeatureDisabledError('Market data')) }),
      fake('coingecko', { search: coingeckoSearch }),
    );

    await symbolListings('BTC');
    vi.setSystemTime(T0 + LISTING_TTL_MS - 1);
    await expect(symbolListings('BTC')).resolves.toMatchObject({ provider: 'coingecko' });
    expect(coingeckoSearch).toHaveBeenCalledTimes(1);
  });

  it('cannot be changed in place by one caller for the others', async () => {
    useProviders(fake('eodhd', { search: () => Promise.resolve([listing('EXMP', 'US', 'USD'), listing('EXMP', 'LSE', 'GBP')]) }));

    const { value } = await symbolListings('EXMP');
    expect(() => value.sort((a, b) => a.Exchange.localeCompare(b.Exchange))).toThrow(TypeError);
    expect(() => {
      (value[0] as { Currency: string }).Currency = 'EUR';
    }).toThrow(TypeError);

    await expect(symbolListings('EXMP')).resolves.toMatchObject({ value: [{ Currency: 'USD', Exchange: 'US' }, { Currency: 'GBP', Exchange: 'LSE' }] });
  });
});
