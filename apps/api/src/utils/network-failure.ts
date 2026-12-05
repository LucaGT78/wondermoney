/**
 * Codes a request carries when it failed below HTTP: Node's socket and DNS errors, undici's (what
 * `fetch` wraps as `TypeError: fetch failed`, with the real error as its `cause`) and Axios's own
 * name for a failed connection.
 */
const NETWORK_ERROR_CODES = new Set([
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETDOWN',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ERR_NETWORK',
  'ERR_SOCKET_CONNECTION_TIMEOUT',
  'ETIMEDOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CLOSED',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
]);

/** How far down a chain of `cause`s to look: `fetch` nests the socket error one or two deep. */
const MAX_CAUSE_DEPTH = 4;

/**
 * Whether a request failed because the network did (a reset connection, a failed DNS lookup, a
 * socket that timed out), judged by the error's code or that of one of its causes. A `TypeError`
 * with no such cause is a programming error, not a network failure.
 */
export function isNetworkFailure(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current && typeof current === 'object'; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && NETWORK_ERROR_CODES.has(code)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
