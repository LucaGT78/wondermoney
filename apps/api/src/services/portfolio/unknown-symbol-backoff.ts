import { toDate } from '@app/database/sql';
import type { FinancialAsset } from '@entity/FinancialAsset';

/** How long a symbol no provider knew is left alone before the providers are asked again. */
export const UNKNOWN_SYMBOL_BACKOFF_DAYS = 7;
const HOUR_MS = 3_600_000;
/**
 * The jobs that ask run once a night at a fixed time, and a symbol is marked a little into one run.
 * An hour of slack makes the run `UNKNOWN_SYMBOL_BACKOFF_DAYS` nights later the one that asks again,
 * rather than that one or the next depending on how far into its run each ask came.
 */
const BACKOFF_MS = UNKNOWN_SYMBOL_BACKOFF_DAYS * 24 * HOUR_MS - HOUR_MS;

/**
 * Whether a provider answered, within the back-off (`UNKNOWN_SYMBOL_BACKOFF_DAYS`, less an hour)
 * before `now`, that it does not know the asset's symbol (`FinancialAsset.symbolNotFoundAt`): the
 * price refresh job and the nightly snapshot then skip it, and its last stored price stands.
 */
export function isBackingOffUnknownSymbol(asset: Pick<FinancialAsset, 'symbolNotFoundAt'>, now: Date = new Date()): boolean {
  const notFoundAt = asset.symbolNotFoundAt;
  if (notFoundAt == null) return false;
  return now.getTime() - toDate(notFoundAt).getTime() < BACKOFF_MS;
}
