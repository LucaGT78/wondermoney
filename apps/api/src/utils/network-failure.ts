import { isDatabaseError } from './database-error';

/** Codes for a request that timed out below HTTP: Node's socket, Axios's own and undici's. */
const NETWORK_TIMEOUT_CODES = new Set([
  'ECONNABORTED',
  'ERR_SOCKET_CONNECTION_TIMEOUT',
  'ETIMEDOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
]);

/**
 * Codes a request carries when it failed below HTTP: Node's socket and DNS errors, undici's (what
 * `fetch` wraps as `TypeError: fetch failed`, with the real error as its `cause`) and Axios's own
 * name for a failed connection.
 */
const NETWORK_ERROR_CODES = new Set([
  ...NETWORK_TIMEOUT_CODES,
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETDOWN',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ERR_NETWORK',
  'UND_ERR_CLOSED',
  'UND_ERR_SOCKET',
]);

/** How far down a chain of `cause`s to look: `fetch` nests the socket error one or two deep. */
const MAX_CAUSE_DEPTH = 4;

/** The first code in `codes` on the error or one of its causes, if any. */
function networkCodeOf(error: unknown, codes: ReadonlySet<string>): string | undefined {
  // The database's own connection failing (MikroORM's `ConnectionException` copies the driver's
  // `ECONNREFUSED`) is our failure, never a provider's network.
  if (isDatabaseError(error)) return undefined;
  let current: unknown = error;
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current && typeof current === 'object'; depth += 1) {
    if (isDatabaseError(current)) return undefined;
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && codes.has(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * Whether a request failed because the network did (a reset connection, a failed DNS lookup, a
 * socket that timed out), judged by the error's code or that of one of its causes. A `TypeError`
 * with no such cause is a programming error, not a network failure, and a database error is never
 * one, whatever code it copied from its driver.
 */
export function isNetworkFailure(error: unknown): boolean {
  return networkCodeOf(error, NETWORK_ERROR_CODES) !== undefined;
}

/** Whether a request failed because a socket or a connection attempt timed out ({@link isNetworkFailure}). */
export function isNetworkTimeout(error: unknown): boolean {
  return networkCodeOf(error, NETWORK_TIMEOUT_CODES) !== undefined;
}
