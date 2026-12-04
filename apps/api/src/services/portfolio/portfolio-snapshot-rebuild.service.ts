import { randomUUID } from 'node:crypto';

import { enqueuePortfolioSnapshotManualJob, portfolioSnapshotRebuildKey } from '@app/jobs/portfolio-snapshot.queue';
import type { Appuser } from '@entity/Appuser';
import { BackgroundOperationStatus } from '@entity/BackgroundOperation';
import backgroundOperationService from '@service/operations/background-operation.service';
import type { Enqueue } from '@service/queue/enqueue';
import { InternalServerError } from '@utils/errors';

const OPERATION_TYPE = 'portfolio.snapshot';

/**
 * Queues a full rebuild of a portfolio's snapshots on the worker and answers the correlation id
 * of the background operation that tracks it.
 *
 * One rebuild per portfolio waits at a time: while one is queued or running, the request joins it
 * instead of queuing another, and answers that rebuild's operation. Its own operation is closed
 * with the stage `portfolio.snapshot:coalesced`.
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
    const jobId = await enqueuePortfolioSnapshotManualJob({ correlationId, portfolioId }, { enqueue, singletonKey: portfolioSnapshotRebuildKey(portfolioId) });
    if (!jobId) {
      // Closed first, so the lookup below finds the rebuild this request joins, not itself.
      await backgroundOperationService.finish(correlationId, { stage: 'portfolio.snapshot:coalesced', status: BackgroundOperationStatus.SUCCEEDED });
      const open = await backgroundOperationService.findOpenOperation({ operationType: OPERATION_TYPE, resourceId, tenantKey });
      return open?.correlationId ?? correlationId;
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
