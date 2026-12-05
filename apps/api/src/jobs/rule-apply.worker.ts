import type { EntityManager } from '@mikro-orm/postgresql';

import { DI } from '@app/database/di';
import type { RuleApplyPayload } from '@app/jobs/rule-apply.queue';
import { BackgroundOperationStatus } from '@entity/BackgroundOperation';
import backgroundOperationService from '@service/operations/background-operation.service';
import { JobLeaseError } from '@service/operations/job-lease';
import { finishLeasedJob, type LeasedJob, releaseLeasedJob, runWithJobLease } from '@service/operations/leased-job';
import { runRuleRun } from '@service/rules/rule-run.service';

/**
 * Work one `rule.apply` run (`services/rules/rule-run.service.ts`). A failed attempt rolls back
 * only its open batch: while pg-boss has retries left the operation goes back to `queued` and the
 * error is rethrown so pg-boss retries, carrying on from the last committed batch; on the last
 * attempt the run is recorded as failed. A worker that dies outright, or outlives the job's
 * expiry, never reaches this catch in time: pg-boss hands the same job back, the new delivery
 * takes the run over and resumes it the same way, and the earlier one can no longer move it.
 */
export const handleRuleApplyJob = async (
  job: LeasedJob<Partial<RuleApplyPayload>>,
  deps: { em?: EntityManager; run?: typeof runRuleRun } = {},
) => {
  const { correlationId } = job.data;
  if (typeof correlationId !== 'string' || correlationId.length === 0) return false;
  return runWithJobLease({ correlationId, job, label: 'Rule run', resume: true }, async (lease) => {
    try {
      return await (deps.run ?? runRuleRun)(deps.em ?? DI.em, lease);
    } catch (error) {
      if (error instanceof JobLeaseError) throw error;
      if (job.retryCount < job.retryLimit) await releaseLeasedJob(backgroundOperationService, lease, { errorCode: 'rule.apply:failed', stage: 'rule.apply:retrying' });
      else await finishLeasedJob(backgroundOperationService, lease, { errorCode: 'rule.apply:failed', stage: 'rule.apply:failed', status: BackgroundOperationStatus.FAILED });
      throw error;
    }
  });
};
