import type { NextFunction, Request, Response } from 'express';
import { getReasonPhrase, StatusCodes } from 'http-status-codes';

import { ERROR_CODE } from '@utils/errors';

/**
 * The `/api/auth` checks and better-auth decide on the same path.
 *
 * Express hands each middleware the path as the client sent it (`req.path`). better-auth does not
 * route on that: its Node adapter (better-call's `toNodeHandler`) rebuilds the request as a WHATWG
 * `Request` from `<X-Forwarded-Proto, else the socket's protocol>://<Host><req.url>` and routes on
 * that URL's pathname. The URL parser resolves `.` and `..` segments (`%2e` in either case too),
 * reads `\` as `/` and drops tabs and newlines, and a `Host` or `X-Forwarded-Proto` value with a
 * `/`, `?` or `#` in it changes the pathname too. The checks in front of better-auth (the
 * auth rate limiters, matched on their mount path, and `blockDemoAuthAccountChanges`) must
 * classify the path better-auth will run, so a request under `/api/auth` whose rebuilt pathname
 * differs from the path it was sent with answers 400 before any of them. So does a path with a
 * percent-encoded `.`, `/` or `\`, which no better-auth route has.
 *
 * The query string is left alone: better-call reads it from the same URL, and nothing here
 * decides on it.
 */

const ENCODED_PATH_SEPARATOR = /%(?:2e|2f|5c)/i;

/** The pathname better-call's Node adapter will route, built the way it builds it; null when that URL does not parse. */
function routedPathname(req: Request): null | string {
  const encrypted = (req.socket as { encrypted?: boolean }).encrypted === true;
  const protocol = String(req.headers['x-forwarded-proto'] || (encrypted ? 'https' : 'http'));
  const host = String(req.headers[':authority'] || req.headers.host);
  try {
    return new URL(`${protocol}://${host}${req.originalUrl}`).pathname;
  } catch {
    return null;
  }
}

/** Whether better-auth will route exactly the path Express matched this request on. */
export function isCanonicalAuthPath(req: Request): boolean {
  const sentPath = req.originalUrl.split('?', 1)[0] ?? '';
  return routedPathname(req) === sentPath && !ENCODED_PATH_SEPARATOR.test(sentPath);
}

export function respondNonCanonicalAuthPath(res: Response): void {
  res.status(StatusCodes.BAD_REQUEST).json({ code: ERROR_CODE.BAD_REQUEST, message: getReasonPhrase(StatusCodes.BAD_REQUEST) });
}

/** Mounted first under `/api/auth`, ahead of the auth rate limiters and the demo guard. */
export function rejectNonCanonicalAuthPath(req: Request, res: Response, next: NextFunction): void {
  if (!isCanonicalAuthPath(req)) {
    respondNonCanonicalAuthPath(res);
    return;
  }
  next();
}
