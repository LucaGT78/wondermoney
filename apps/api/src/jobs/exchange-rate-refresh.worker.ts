import { enqueueFxReconvertJob } from '@app/jobs/fx-reconvert.queue';
import { BackgroundOperationStatus } from '@entity/BackgroundOperation';
import exchangeRateRefreshService from '@service/market-data/exchange-rate-refresh.service';
import backgroundOperationService from '@service/operations/background-operation.service';
import { JobLeaseError } from '@service/operations/job-lease';
import { finishLeasedJob, type LeasedJob, releaseLeasedJob, runWithJobLease } from '@service/operations/leased-job';
import type { Enqueue } from '@service/queue/enqueue';
import logger from '@utils/logger';

function isDuplicate(error: unknown) { const err = error as { cause?: { code?: unknown }; code?: unknown; constructor?: { name?: string }; name?: unknown }; return err.code === '23505' || err.name === 'UniqueConstraintViolationException' || err.constructor?.name === 'UniqueConstraintViolationException' || err.cause?.code === '23505'; }

export const handleExchangeRateRefreshJob = async (job: LeasedJob<{ correlationId?: string }>, deps: { backgroundOperationService?: typeof backgroundOperationService; enqueue?: Enqueue; exchangeRateRefreshService?: typeof exchangeRateRefreshService } = {}) => {
  const bg = deps.backgroundOperationService ?? backgroundOperationService;
  const correlationId = job.data.correlationId ?? `exchange-rate.refresh:${job.id}`;
  try { await bg.createQueuedOperation({ correlationId, operationType: 'exchange-rate.refresh', resourceId: 'exchange-rate-refresh:scheduled-run', retryable: false }); } catch (error) { if (!isDuplicate(error)) throw error; }
  const refreshed = await runWithJobLease({ correlationId, job, label: 'Exchange-rate refresh', resume: true, service: bg }, async (lease) => {
    try {
      await bg.heartbeatJobLease(lease, { stage: 'exchange-rate.refresh:running' });
      const result = await (deps.exchangeRateRefreshService ?? exchangeRateRefreshService).refreshExchangeRates();
      await bg.heartbeatJobLease(lease, { progress: result, stage: 'exchange-rate.refresh:completed' });
      await finishLeasedJob(bg, lease, { retryable: false, stage: 'exchange-rate.refresh:succeeded', status: BackgroundOperationStatus.SUCCEEDED });
      return true;
    } catch (error) {
      if (error instanceof JobLeaseError) throw error;
      // Hand the operation back to `queued` rather than terminal-failing it, and rethrow so
      // pg-boss actually retries. Raising this queue's `retryLimit` alone would have done
      // nothing: after a terminal `FAILED` the retry finds no `queued` row to claim and silently
      // returns false. If pg-boss then exhausts its retries, the leftover `queued` row is
      // escalated by `background-operation.recovery` rather than re-enqueued in a loop.
      await releaseLeasedJob(bg, lease, { errorCode: 'exchange_rate_refresh_failed', stage: 'exchange-rate.refresh:failed' });
      throw error;
    }
  });
  if (!refreshed) return false;
  // Rows stored without a usable rate, and foreign-currency balances, catch up with the new rates.
  // Queued even when nothing new was inserted: an earlier attempt of this run may have inserted
  // them. A failure here leaves the refresh succeeded; the next refresh queues the pass again.
  if (deps.enqueue) {
    try { await enqueueFxReconvertJob({ correlationId: `fx.reconvert:${correlationId}` }, { enqueue: deps.enqueue }); } catch (error) { logger.error({ correlationId, error }, 'Could not queue fx.reconvert after the exchange-rate refresh'); }
  }
  return true;
};
