import type { Account } from '@entity/Account';

/** The history an initial sync asks the bank for, and the most a scheduled sync catches up. */
export const FULL_HISTORY_WINDOW_DAYS = 365;

/**
 * The scheduled sync's window: each account from its last transactions refresh
 * ({@link fetchWindowFor}), at least the last 5 days and at most what an initial sync asks for.
 */
export const SCHEDULED_SYNC_WINDOW = { fetchWindowDays: 5, maxFetchWindowDays: FULL_HISTORY_WINDOW_DAYS } as const;

/** Days before the last refresh a catch-up starts, so rows the bank booked late with an earlier date are still fetched. */
const CATCH_UP_OVERLAP_DAYS = 2;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * How far back to ask the bank for an account's transactions: `askedDays`, or the shorter window
 * the bank served the account after refusing a longer one (`Account.historyWindowDays`). An account
 * the bank never refused, or never served, keeps `askedDays`.
 */
export function historyWindowFor(account: Pick<Account, 'historyWindowDays'>, askedDays: number): number {
  const served = account.historyWindowDays;
  return served != null && Number.isInteger(served) && served > 0 && served < askedDays ? served : askedDays;
}

/**
 * How many days back a sync asks the bank for an account's transactions. Without `maxDays` it is a
 * fixed window of `minDays`, as an initial sync asks. With it, the sync catches the account up: from
 * its last successful transactions refresh, less {@link CATCH_UP_OVERLAP_DAYS}, counting a part day
 * as a whole one, at least `minDays` and at most `maxDays`; an account never refreshed asks for
 * `maxDays`. A refresh advances only when the bank answered and every row stored, so the days of
 * failed syncs stay inside the next window. Either is cut to the history the bank serves the account
 * ({@link historyWindowFor}).
 */
export function fetchWindowFor(account: Pick<Account, 'historyWindowDays' | 'transactionsRefreshedAt'>, window: { maxDays?: number; minDays: number }, now = new Date()): number {
  const maxDays = Math.max(window.minDays, window.maxDays ?? window.minDays);
  const refreshedAt = account.transactionsRefreshedAt ? new Date(account.transactionsRefreshedAt).getTime() : undefined;
  const sinceRefresh = refreshedAt === undefined || Number.isNaN(refreshedAt) ? maxDays : Math.ceil((now.getTime() - refreshedAt) / MS_PER_DAY) + CATCH_UP_OVERLAP_DAYS;
  return historyWindowFor(account, Math.min(maxDays, Math.max(window.minDays, sinceRefresh)));
}
