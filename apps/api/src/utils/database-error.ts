import { DriverException } from '@mikro-orm/core';

/** A Postgres SQLSTATE: five digits or capital letters. */
const SQLSTATE_PATTERN = /^[0-9A-Z]{5}$/;

/**
 * Whether the database refused something: a MikroORM `DriverException` (the wrapper every query
 * and flush throws, `ConnectionException` included), or node-postgres' own error when one arrives
 * unwrapped. Their message, `detail` and the query they carry can quote a row's values (amounts,
 * merchants).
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

/** A V8 stack frame: `    at fn (file:line:col)` or `    at file:line:col`, nothing else. */
const V8_FRAME = /^ {4}at (?:[^\n]+ \()?[^\s()]+:\d+:\d+\)?$/;

/**
 * Every text the error carries that could quote a row: its message, `detail`, `hint`, `where`,
 * the query, and the same fields on its driver error (`previous`, `cause`).
 */
function quotedTextsOf(error: unknown): string[] {
  const texts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    for (const [key, value] of Object.entries(current as Record<string, unknown>)) if (key !== 'stack' && typeof value === 'string') texts.push(value);
    const { message } = current as { message?: unknown };
    if (typeof message === 'string') texts.push(message);
    const next = current as { cause?: unknown; previous?: unknown };
    current = next.previous ?? next.cause;
  }
  return texts;
}

/**
 * An error's stack frames, for locating it. A stack also repeats the message, and MikroORM's adds the
 * driver's `detail`, both of which can quote a row over several lines; a quoted value with a line
 * break and "at …" would pass for a frame. So only lines shaped exactly like a V8 frame are kept,
 * and none that appears in any text the error carries.
 */
function stackFramesOf(error: unknown): string {
  const stack = error && typeof error === 'object' ? (error as { stack?: unknown }).stack : undefined;
  if (typeof stack !== 'string') return '';
  const quoted = quotedTextsOf(error);
  return stack.split('\n').filter((line) => V8_FRAME.test(line) && !quoted.some((text) => text.includes(line.trim()))).join('\n');
}

/**
 * A database error described by {@link safeErrorReason} only, for Sentry and the logs. The driver
 * error's stack frames are appended to this error's own, as `DriverException` appends the driver's,
 * so Sentry still groups and locates it; they hold code locations, not values. Its message and
 * `detail` are never kept, nor the error itself, not even as a `cause`: Sentry would send it along.
 */
export class ScrubbedDatabaseError extends Error {
  constructor(error: unknown, label = 'Database error') {
    super(`${label}: ${safeErrorReason(error)}`);
    this.name = new.target.name;
    Error.captureStackTrace(this, new.target);
    const frames = stackFramesOf(error);
    if (frames) this.stack = `${this.stack ?? `${this.name}: ${this.message}`}\n\n${frames}`;
  }
}

/** `error` as it may be reported: a database error as a {@link ScrubbedDatabaseError}, anything else as it is. */
export function scrubDatabaseError(error: unknown): unknown {
  return isDatabaseError(error) ? new ScrubbedDatabaseError(error) : error;
}
