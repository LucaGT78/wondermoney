import type { DateRange, DividendEvent, MarketQuote, SecurityMatch } from './providers/types';
import { marketData, type MarketDataAnswer, type MarketDataRegistry } from './registry';

/**
 * Per-process memos of registry answers the API asks for again and again, so the market-data
 * provider is asked once per symbol rather than once per request:
 *
 * - `symbolListings`: the search for an exact symbol, which gives a quote its listing currency and
 *   the company card its profile. Listings hardly ever change: kept a week (an empty answer an hour).
 * - `latestQuote`: one quote shared by the requests that want it at the same moment (the quote and
 *   the company card of one asset screen), kept a minute; the routes cache their responses longer.
 * - `dividendsInRange`: the upcoming dividends the portfolio calendar asks for, per symbol and window,
 *   kept 12 hours, so every member and every reload of the calendar does not ask for each holding again.
 *
 * Concurrent callers of one key share a single request. Only answers are kept: a failure (including
 * a not-found) is never stored, so the next caller asks the registry again, with its fallbacks. The
 * answers are public market data, shared by every household. Each memo is bounded in entries and
 * drops its least recently used one; keys are symbols the routes validated or the household holds.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const LISTING_TTL_MS = 7 * DAY;
export const EMPTY_LISTING_TTL_MS = HOUR;
export const QUOTE_TTL_MS = MINUTE;
export const DIVIDENDS_TTL_MS = 12 * HOUR;

interface Entry<T> {
  expiresAt: number;
  value: T;
}

/** A bounded, expiring memo of async answers that shares one in-flight load per key. */
interface Memos {
  dividends: AnswerMemo<MarketDataAnswer<DividendEvent[]>>;
  listings: AnswerMemo<MarketDataAnswer<SecurityMatch[]>>;
  quotes: AnswerMemo<MarketDataAnswer<MarketQuote>>;
}

class AnswerMemo<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: (value: T) => number,
  ) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > Date.now()) {
      // A Map iterates in insertion order: re-inserting keeps the least recent first.
      this.entries.delete(key);
      this.entries.set(key, hit);
      return Promise.resolve(hit.value);
    }
    if (hit) this.entries.delete(key);

    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const request = (async () => load())()
      .then((value) => {
        this.store(key, value);
        return value;
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, request);
    return request;
  }

  private store(key: string, value: T): void {
    const ttl = this.ttlMs(value);
    if (ttl <= 0 || this.maxEntries < 1) return;
    this.entries.delete(key);
    this.entries.set(key, { expiresAt: Date.now() + ttl, value });
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.maxEntries) break;
      this.entries.delete(oldest);
    }
  }
}

function createMemos(): Memos {
  return {
    dividends: new AnswerMemo(2000, () => DIVIDENDS_TTL_MS),
    listings: new AnswerMemo(1000, (answer) => (answer.value.length > 0 ? LISTING_TTL_MS : EMPTY_LISTING_TTL_MS)),
    quotes: new AnswerMemo(500, () => QUOTE_TTL_MS),
  };
}

// One set per registry: a registry built for other providers (`MARKET_DATA_PROVIDERS` changed)
// starts with empty memos.
let memosByRegistry = new WeakMap<MarketDataRegistry, Memos>();

function memosOf(registry: MarketDataRegistry): Memos {
  let memos = memosByRegistry.get(registry);
  if (!memos) {
    memos = createMemos();
    memosByRegistry.set(registry, memos);
  }
  return memos;
}

/** The registry's search for `symbol` (trimmed and upper-cased), kept for a week. */
export function symbolListings(symbol: string): Promise<MarketDataAnswer<SecurityMatch[]>> {
  const registry = marketData();
  const key = symbol.trim().toUpperCase();
  return memosOf(registry).listings.get(key, () => registry.search(key));
}

/** The registry's quote for `symbol`, shared by concurrent callers and kept for a minute. */
export function latestQuote(symbol: string): Promise<MarketDataAnswer<MarketQuote>> {
  const registry = marketData();
  return memosOf(registry).quotes.get(symbol, () => registry.quote(symbol));
}

/** The registry's dividends for `symbol` within `range`, kept for 12 hours. */
export function dividendsInRange(symbol: string, range: Required<DateRange>): Promise<MarketDataAnswer<DividendEvent[]>> {
  const registry = marketData();
  return memosOf(registry).dividends.get(`${symbol}\n${range.from}\n${range.to}`, () => registry.dividends(symbol, range));
}

/** Forget every memo (tests). */
export function clearMarketDataMemos(): void {
  memosByRegistry = new WeakMap();
}
