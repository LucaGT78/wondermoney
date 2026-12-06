import type { EntityManager } from '@mikro-orm/postgresql';
import type { Job } from 'pg-boss';
import type { Logger } from 'pino';

import { DI } from '@app/database/di';
import { SIGNUP_ATTESTATION_CLEANUP_QUEUE } from '@app/jobs/signup-attestation-cleanup.queue';
import { deleteExpiredSignupAttestations, verificationQueryOf } from '@service/auth/signup-attestation-store';
import logger from '@utils/logger';

interface SignupAttestationCleanupDeps {
  em?: EntityManager;
  logger?: Pick<Logger, 'info'>;
  now?: () => Date;
}

/**
 * Delete the sign-up attestation's rows in better-auth's verification table whose `expiresAt` has
 * passed: challenges nobody attested, tokens no sign-up used, and past days' Play Integrity decode
 * counts (`services/auth/signup-attestation-store.ts`). better-auth deletes a value only when it
 * is used, so without this the ones never used would stay. Logs the count only.
 */
export const handleSignupAttestationCleanupJob = async (job: Job<Record<string, never>>, deps: SignupAttestationCleanupDeps = {}) => {
  const log = deps.logger ?? logger;
  const deleted = await deleteExpiredSignupAttestations(verificationQueryOf(deps.em ?? DI.em), deps.now?.() ?? new Date());
  log.info({ deleted, jobId: job.id, queue: SIGNUP_ATTESTATION_CLEANUP_QUEUE }, 'Expired sign-up attestation values deleted');
  return { deleted };
};
