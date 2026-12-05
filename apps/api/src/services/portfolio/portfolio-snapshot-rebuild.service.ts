import { randomUUID } from 'node:crypto';

import { enqueuePortfolioSnapshotRebuildJob } from '@app/jobs/portfolio-snapshot.queue';
import type { Appuser } from '@entity/Appuser';
import { BackgroundOperationStatus } from '@entity/BackgroundOperation';
import backgroundOperationService from '@service/operations/background-operation.service';
import type { Enqueue } from '@service/queue/enqueue';
import { InternalServerError } from '@utils/errors';

const OPERATION_TYPE = 'portfolio.snapshot';

/**
 * Queues a full rebuild of a portfolio's snapshots on the worker and answers the correlation id
 * of the background operation that tracks it. Every producer of these rebuilds goes through here,
 * so each queued rebuild has an operation in the portfolio's household.
 *
 * A portfolio has at most one rebuild waiting (`portfolioSnapshotRebuildKey`). A request made
 * while one waits joins it, since that rebuild has read nothing yet, and closes its own operation
 * with the stage `portfolio.snapshot:coalesced`. It answers the waiting rebuild's operation when
 * that names the same person (an operation is visible only to them), else its own. A request made while a rebuild only runs queues the next
 * one, so a change the running one may have missed is not lost.
 */
export async function requestPortfolioSnapshotRebuild(input: {
  appuserKey: Appuser | number;
  enqueue: Enqueue;
  portfolioId: number;
  tenantKey: number;
}): Promise<string> {
  const { appuserKey, enqueue, portfolioId, tenantKey } = input;
  const correlationId = randomUUID();
  const resourceId = `portfolio:${portfolioId}`;
  await backgroundOperationService.createQueuedOperation({ appuserKey, correlationId, operationType: OPERATION_TYPE, resourceId, retryable: false, tenantKey });
  try {
    const jobId = await enqueuePortfolioSnapshotRebuildJob({ correlationId, portfolioId }, { enqueue });
    if (!jobId) {
      // Closed first, so the lookup below finds the waiting rebuild this request joins, not itself.
      await backgroundOperationService.finish(correlationId, { stage: 'portfolio.snapshot:coalesced', status: BackgroundOperationStatus.SUCCEEDED });
      const open = await backgroundOperationService.findOpenOperation({ operationType: OPERATION_TYPE, resourceId, tenantKey });
      // An operation is visible only to the person it names, so another person's is no answer here.
      const requester = typeof appuserKey === 'number' ? appuserKey : appuserKey.appuserKey;
      return open?.appuserKey?.appuserKey === requester ? open.correlationId : correlationId;
    }
    const attached = await backgroundOperationService.attachQueueJob(correlationId, String(jobId));
    if (!attached) {
      await backgroundOperationService.markNeedsAction(correlationId, 'portfolio.snapshot:attach-false', 'portfolio.snapshot:queueing');
      throw new InternalServerError('Portfolio snapshot job accepted but could not be attached');
    }
  } catch (error) {
    if (!(error instanceof InternalServerError)) await backgroundOperationService.markNeedsAction(correlationId, 'portfolio.snapshot:queue-error', 'portfolio.snapshot:queueing');
    throw error;
  }
  return correlationId;
}
