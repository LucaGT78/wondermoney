import type { EntityManager } from '@mikro-orm/postgresql';

import { DI } from '@app/database/di';
import type { AccountRecalculatePayload } from '@app/jobs/account-recalculate.queue';
import { BackgroundOperationStatus } from '@entity/BackgroundOperation';
import { runAccountRecalculation } from '@service/account/account-recalculation.service';
import backgroundOperationService from '@service/operations/background-operation.service';
import { JobLeaseError } from '@service/operations/job-lease';
import { finishLeasedJob, type LeasedJob, releaseLeasedJob, runWithJobLease } from '@service/operations/leased-job';

/**
 * Work one `account.recalculate` run (`services/account/account-recalculation.service.ts`). The
 * rebuild is one database transaction, so a failed attempt changes nothing: while pg-boss has
 * retries left the operation goes back to `queued` and the error is rethrown so pg-boss retries;
 * on the last attempt the run is recorded as failed. A delivery of the job after one that died
 * or outlived its expiry takes the run over (`resume`).
 */
export const handleAccountRecalculateJob = async (
  job: LeasedJob<Partial<AccountRecalculatePayload>>,
  deps: { em?: EntityManager; run?: typeof runAccountRecalculation } = {},
) => {
  const { correlationId } = job.data;
  if (typeof correlationId !== 'string' || correlationId.length === 0) return false;
  return runWithJobLease({ correlationId, job, label: 'Account recalculation', resume: true }, async (lease) => {
    try {
      return await (deps.run ?? runAccountRecalculation)(deps.em ?? DI.em, lease);
    } catch (error) {
      if (error instanceof JobLeaseError) throw error;
      if (job.retryCount < job.retryLimit) await releaseLeasedJob(backgroundOperationService, lease, { errorCode: 'account.recalculate:failed', stage: 'account.recalculate:retrying' });
      else await finishLeasedJob(backgroundOperationService, lease, { errorCode: 'account.recalculate:failed', stage: 'account.recalculate:failed', status: BackgroundOperationStatus.FAILED });
      throw error;
    }
  });
};
