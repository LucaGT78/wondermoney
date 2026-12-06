import * as Sentry from '@sentry/node';

import logger from '@utils/logger';

/**
 * The sign-up protection's server-wide limits, when one is reached: each turns away people who
 * may be genuine until its window ends, so the operator hears about it in Sentry, not only in the
 * log. The callers count in the database, across every API process, and report only the request
 * that crossed the limit, so each limit sends one event per window however many requests follow.
 */

/** The day's Play Integrity decodes reached `PLAY_INTEGRITY_DAILY_DECODE_LIMIT` (once a UTC day). */
export function reportPlayIntegrityDailyLimitReached(limit: number): void {
  report(
    'play-integrity-daily-decode-limit',
    'Sign-up protection: the daily Play Integrity decode limit is reached (PLAY_INTEGRITY_DAILY_DECODE_LIMIT); Android sign-up attestation is refused until the next UTC day',
    limit,
  );
}

/** The hour's app sign-ups without an attestation reached `SIGNUP_APP_UNATTESTED_HOURLY_LIMIT` (once a UTC hour). */
export function reportUnattestedAppSignupLimitReached(limit: number): void {
  report(
    'unattested-app-signup-hourly-limit',
    'Sign-up protection: the hourly limit on app sign-ups without an attestation is reached (SIGNUP_APP_UNATTESTED_HOURLY_LIMIT); they are refused until the next UTC hour',
    limit,
  );
}

function report(limitName: string, message: string, limit: number): void {
  logger.warn({ limit, limitName }, message);
  // One Sentry issue per limit, however many windows and processes reach it.
  Sentry.captureMessage(message, {
    extra: { limit },
    fingerprint: ['signup-guard', limitName],
    level: 'error',
    tags: { signupGuardLimit: limitName },
  });
}
