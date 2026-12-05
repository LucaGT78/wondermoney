import { DriverException } from '@mikro-orm/core';

/** A Postgres SQLSTATE: five digits or capital letters. */
const SQLSTATE_PATTERN = /^[0-9A-Z]{5}$/;

/**
 * Whether the database refused something: a MikroORM `DriverException` (the wrapper every query
 * and flush throws), or node-postgres' own error when one arrives unwrapped. Their message, `detail`
 * and the query they carry can quote a row's values (amounts, merchants).
 */
export function isDatabaseError(error: unknown): boolean {
  if (error instanceof DriverException) return true;
  if (!error || typeof error !== 'object') return false;
  const { code, severity } = error as { code?: unknown; severity?: unknown };
  return typeof severity === 'string' && typeof code === 'string' && SQLSTATE_PATTERN.test(code);
}

/**
 * What may be said of a failure without quoting a row: the error's name, its SQLSTATE, and the
 * constraint and column it names. Never its message or `detail`.
 */
export function safeErrorReason(error: unknown): string {
  const safe = error && typeof error === 'object' ? error as { code?: unknown; column?: unknown; constraint?: unknown; name?: unknown } : {};
  return [
    typeof safe.name === 'string' ? safe.name : 'error',
    typeof safe.code === 'string' ? `code ${safe.code}` : '',
    typeof safe.constraint === 'string' ? `constraint ${safe.constraint}` : '',
    typeof safe.column === 'string' ? `column ${safe.column}` : '',
  ].filter(Boolean).join(', ');
}

/**
 * A database error a bank sync hit, described by {@link safeErrorReason} only. The driver error is
 * not kept, not even as a `cause`: Sentry would send it along, and its message can quote the row.
 */
export class BankSyncDatabaseError extends Error {
  constructor(reason: string) {
    super(`Bank sync database error: ${reason}`);
    this.name = 'BankSyncDatabaseError';
  }
}

/**
 * The error a bank sync logs and reports in place of `error`: a database error as a
 * {@link BankSyncDatabaseError}, anything else as it is.
 */
export function reportableSyncError(error: unknown): unknown {
  return isDatabaseError(error) ? new BankSyncDatabaseError(safeErrorReason(error)) : error;
}
