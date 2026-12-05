import type { JobWithMetadata } from 'pg-boss';
import type { Logger } from 'pino';

import type { BackgroundOperationStatus } from '@entity/BackgroundOperation';
import backgroundOperationService from '@service/operations/background-operation.service';
import { type JobLease, type JobLeaseClaim, JobLeaseError } from '@service/operations/job-lease';
import logger from '@utils/logger';

/**
 * What a job holding its operation through a `JobLease` reads of its pg-boss job. `retryCount`
 * is the delivery, so the queue's worker is registered with `includeMetadata: true`.
 */
export type LeasedJob<T> = Pick<JobWithMetadata<T>, 'data' | 'id' | 'retryCount' | 'retryLimit'>;

/** The background-operation methods a delivery holding a `JobLease` moves its operation with. */
export interface JobLeaseService {
  claimJobLease: (correlationId: string, queueJobId: string, queueAttempt: number, options?: { resume?: boolean }) => Promise<JobLeaseClaim>;
  finishJobLease: (lease: JobLease, input: { errorCode?: string; retryable?: boolean; stage?: string; status: BackgroundOperationStatus }) => Promise<boolean>;
  heartbeatJobLease: (lease: JobLease, input: { progress?: Record<string, unknown>; stage?: string }) => Promise<boolean>;
  releaseJobLease: (lease: JobLease, input: { errorCode?: string; stage?: string }) => Promise<'finished' | 'lost' | 'requeued'>;
}

interface LeasedJobRun {
  correlationId: string;
  job: Pick<LeasedJob<unknown>, 'id' | 'retryCount'>;
  /** Names the job in the log lines. */
  label: string;
  log?: Pick<Logger, 'warn'>;
  /** Take back an operation still running under this job from an earlier delivery (`claimJobLease`). */
  resume?: boolean;
  service?: JobLeaseService;
}

/**
 * Runs one delivery of a job on the background operation it claims through a `JobLease`, and
 * answers false without running it when the operation is not this delivery's: another job holds
 * it, it is finished, or an earlier delivery of this job that outlived its expiry still holds it.
 *
 * A delivery that loses the operation part-way (`work` throws `JobLeaseError`, as
 * `finishLeasedJob` and `releaseLeasedJob` do) leaves it alone and also answers false: the
 * operation is the other delivery's to finish.
 */
export async function runWithJobLease<T>(run: LeasedJobRun, work: (lease: JobLease) => Promise<T>): Promise<false | T> {
  const { correlationId, job, label } = run;
  const log = run.log ?? logger;
  const queueAttempt = job.retryCount + 1;
  const claim = await (run.service ?? backgroundOperationService).claimJobLease(correlationId, job.id, queueAttempt, { resume: run.resume });
  if (!claim.claimed) {
    if (claim.heldByEarlierAttempt) log.warn({ correlationId, jobId: job.id, queueAttempt }, `${label} is still held by an earlier attempt of its job; leaving it to that attempt`);
    return false;
  }
  try {
    return await work(claim.lease);
  } catch (error) {
    if (!(error instanceof JobLeaseError)) throw error;
    log.warn({ correlationId, jobId: job.id, queueAttempt }, `${label} attempt no longer holds its operation; leaving it to the attempt that does`);
    return false;
  }
}

/** Finishes the operation this delivery holds; throws `JobLeaseError` when it no longer holds it. */
export async function finishLeasedJob(service: Pick<JobLeaseService, 'finishJobLease'>, lease: JobLease, input: { errorCode?: string; retryable?: boolean; stage?: string; status: BackgroundOperationStatus }): Promise<void> {
  if (!(await service.finishJobLease(lease, input))) throw new JobLeaseError('lost');
}

/**
 * Hands the operation this delivery holds back to `queued` for pg-boss's retry, or, when that
 * retry has already been and gone, finishes it as a retryable failure (`releaseJobLease`).
 * Throws `JobLeaseError` when the delivery no longer holds it.
 */
export async function releaseLeasedJob(service: Pick<JobLeaseService, 'releaseJobLease'>, lease: JobLease, input: { errorCode?: string; stage?: string }): Promise<'finished' | 'requeued'> {
  const released = await service.releaseJobLease(lease, input);
  if (released === 'lost') throw new JobLeaseError('lost');
  return released;
}
