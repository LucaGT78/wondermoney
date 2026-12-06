export const SIGNUP_ATTESTATION_CLEANUP_QUEUE = 'signup-attestation.cleanup';

/** Every hour at :25: removes the sign-up attestation's expired challenges, tokens and decode counts. */
export const SIGNUP_ATTESTATION_CLEANUP_CRON = '25 * * * *';

export const ensureSignupAttestationCleanupQueue = (boss: {
  createQueue: (queue: string, options?: Record<string, unknown>) => Promise<unknown>;
}) => boss.createQueue(SIGNUP_ATTESTATION_CLEANUP_QUEUE, {
  expireInSeconds: 600,
  policy: 'exclusive',
  retryBackoff: true,
  retryDelay: 300,
  retryLimit: 3,
});

/**
 * Registered whatever the sign-up settings say: with them off nothing writes these rows, and the
 * run deletes nothing.
 */
export const scheduleSignupAttestationCleanupJob = (boss: {
  schedule: (name: string, cron: string, data?: null | Record<string, unknown>, options?: Record<string, unknown>) => Promise<unknown>;
}) =>
  boss.schedule(SIGNUP_ATTESTATION_CLEANUP_QUEUE, SIGNUP_ATTESTATION_CLEANUP_CRON, {}, {
    key: SIGNUP_ATTESTATION_CLEANUP_QUEUE,
    singletonKey: SIGNUP_ATTESTATION_CLEANUP_QUEUE,
    tz: 'UTC',
  });
