export const ENABLE_BANKING_REVOCATION_QUEUE = 'enable-banking.revoke-sessions';
export const ENABLE_BANKING_REVOCATION_CRON = '*/5 * * * *';

export const ensureEnableBankingRevocationQueue = (boss: {
  createQueue: (queue: string, options?: Record<string, unknown>) => Promise<unknown>;
}) => boss.createQueue(ENABLE_BANKING_REVOCATION_QUEUE, {
  expireInSeconds: 600,
  policy: 'exclusive',
  retryBackoff: true,
  retryDelay: 60,
  retryLimit: 2,
});

export const scheduleEnableBankingRevocationJob = (boss: {
  schedule: (name: string, cron: string, data?: null | Record<string, unknown>, options?: Record<string, unknown>) => Promise<unknown>;
}) => boss.schedule(ENABLE_BANKING_REVOCATION_QUEUE, ENABLE_BANKING_REVOCATION_CRON, {}, {
  key: ENABLE_BANKING_REVOCATION_QUEUE,
  singletonKey: ENABLE_BANKING_REVOCATION_QUEUE,
  tz: 'UTC',
});
