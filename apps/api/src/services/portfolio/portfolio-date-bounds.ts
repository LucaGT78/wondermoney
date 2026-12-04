/**
 * The earliest day a portfolio holds anything on: a trade's date, a household's manual price and
 * the start of a snapshot rebuild. Snapshots are one row per day from the first trade, so this
 * day also bounds how many rows a rebuild writes.
 *
 * The validators refuse earlier dates; the snapshot service clamps to it, for rows stored before
 * the bound existed.
 */
export const MIN_PORTFOLIO_DAY = '1900-01-01';

export const MIN_PORTFOLIO_DATE = new Date(`${MIN_PORTFOLIO_DAY}T00:00:00.000Z`);

export const BEFORE_MIN_PORTFOLIO_DAY_MESSAGE = `Date cannot be before ${MIN_PORTFOLIO_DAY}`;

/** A `YYYY-MM-DD` day or an ISO timestamp on or after {@link MIN_PORTFOLIO_DAY} (as a UTC day). */
export function isOnOrAfterMinPortfolioDay(value: Date | string): boolean {
  if (value instanceof Date) return value.getTime() >= MIN_PORTFOLIO_DATE.getTime();
  return value.slice(0, 10) >= MIN_PORTFOLIO_DAY;
}
