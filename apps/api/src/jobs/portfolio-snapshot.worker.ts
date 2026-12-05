import type { Job } from 'pg-boss';

import { DI } from '@app/database/di';
import {
  enqueuePortfolioSnapshotAutoContinuation,
  type PortfolioSnapshotAutoJobPayload,
  type PortfolioSnapshotManualJobPayload,
} from '@app/jobs/portfolio-snapshot.queue';
import { BackgroundOperationStatus } from '@entity/BackgroundOperation';
import { Portfolio } from '@entity/Portfolio';
import backgroundOperationService from '@service/operations/background-operation.service';
import portfolioSnapshotService from '@service/portfolio/portfolio-snapshot.service';
import { createWorkerEnqueueAdapter, type PartialBossLike } from '@service/queue/enqueue';
import logger from '@utils/logger';

interface BgDeps { attachQueueJob?: (correlationId: string, queueJobId: string) => Promise<boolean>; claimJobStart: (correlationId: string, queueJobId: string) => Promise<boolean>; createQueuedOperation: (input: { correlationId: string; operationType: string; resourceId: string; retryable?: boolean }) => Promise<unknown>; finishJob: (correlationId: string, queueJobId: string, input: { retryable?: boolean; stage?: string; status: BackgroundOperationStatus }) => Promise<boolean>; heartbeatJob: (correlationId: string, queueJobId: string, input: { progress?: Record<string, unknown>; stage?: string }) => Promise<boolean>; }

const OPERATION_TYPE = 'portfolio.snapshot';

/**
 * Portfolios snapshotted per job. A single job processing every portfolio serially
 * would, past some portfolio count, expire mid-run, and every portfolio after that
 * point would silently lose that day's snapshot. Snapshots are date-keyed, so
 * tomorrow's run does not backfill: the gap is permanent.
 */
const PAGE_SIZE = 200;
/**
 * One heartbeat UPDATE per portfolio was a write amplification of 1:1 on a job whose
 * actual work is already write-heavy. Batching it keeps the liveness signal (the
 * recovery sweep's staleness cutoff is minutes, not seconds) at a fraction of the cost.
 */
const HEARTBEAT_EVERY = 25;

interface AutoDeps {
  backgroundOperationService?: BgDeps;
  boss?: Pick<PartialBossLike, 'send' | 'sendAfter'>;
  pageSize?: number;
  portfolioSnapshotService?: typeof portfolioSnapshotService;
}

function isDuplicate(error: unknown) { const m = String(error instanceof Error ? error.message : error).toLowerCase(); return m.includes('unique') || m.includes('duplicate') || m.includes('constraint'); }

const readCursor = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return 0;
  return value;
};

export const handlePortfolioSnapshotAutoJob = async (job: Job<PortfolioSnapshotAutoJobPayload>, deps: AutoDeps = {}) => {
  const bg = deps.backgroundOperationService ?? backgroundOperationService;
  const cursor = readCursor(job.data.cursor);
  const runId = typeof job.data.runId === 'string' && job.data.runId.length > 0 ? job.data.runId : job.id;
  // The correlation id carries both the root run id and cursor so each page is its own
  // operation within a nightly sweep and subsequent nights never collide with completed rows.
  const correlationId = job.data.correlationId ?? `portfolio.snapshot.auto:${runId}`;
  const pageSize = Math.min(Math.max(deps.pageSize ?? PAGE_SIZE, 1), 1_000);
  try { await bg.createQueuedOperation({ correlationId, operationType: OPERATION_TYPE, resourceId: `portfolio-snapshot:auto:cursor:${cursor}`, retryable: false }); } catch (error) { if (!isDuplicate(error)) throw error; }
  if (!(await bg.claimJobStart(correlationId, job.id))) return false;
  if (bg.attachQueueJob) await bg.attachQueueJob(correlationId, job.id);
  try {
    // Every live portfolio, those excluded from the aggregate dashboard too: the switch leaves a
    // portfolio out of the combined figures, and its own chart still needs each day's value.
    const portfolios = await DI.em.find(
      Portfolio,
      { deletedAt: undefined, portfolioKey: { $gt: cursor } },
      { limit: pageSize, orderBy: { portfolioKey: 'asc' } },
    );
    let processed = 0;
    let nextCursor = cursor;
    // The queue does not retry, so a portfolio that throws is logged and passed over: the rest of
    // the page and the later pages still get tonight's row, and the page fails once it is done.
    const failures: { error: unknown; portfolioKey: number }[] = [];
    for (const portfolio of portfolios) {
      try {
        await (deps.portfolioSnapshotService ?? portfolioSnapshotService).updateSnapshotForToday(portfolio.portfolioKey);
      } catch (error) {
        failures.push({ error, portfolioKey: portfolio.portfolioKey });
        logger.error({ error, portfolioKey: portfolio.portfolioKey }, 'Nightly portfolio snapshot failed');
      }
      processed += 1;
      nextCursor = portfolio.portfolioKey;
      if (processed % HEARTBEAT_EVERY === 0) {
        await bg.heartbeatJob(correlationId, job.id, { progress: { cursor: nextCursor, processed, total: portfolios.length }, stage: 'portfolio.snapshot:auto:running' });
      }
    }
    // A full page means there is very likely another one. Chaining a continuation job
    // keeps every individual job inside its `expireInSeconds` budget, and means a
    // failure loses one page rather than the rest of the night.
    const continued = portfolios.length >= pageSize;
    if (continued && deps.boss) {
      await enqueuePortfolioSnapshotAutoContinuation(
        { enqueue: createWorkerEnqueueAdapter(deps.boss) },
        { correlationId: `portfolio.snapshot.auto:${runId}:cursor:${nextCursor}`, cursor: nextCursor, runId },
      );
    }
    await bg.heartbeatJob(correlationId, job.id, { progress: { continued, cursor: nextCursor, failed: failures.length, processed }, stage: 'portfolio.snapshot:auto:page-complete' });
    if (failures.length > 0) {
      throw new Error(
        `Nightly snapshot failed for ${failures.length} of ${portfolios.length} portfolios (${failures.map((failure) => failure.portfolioKey).join(', ')})`,
        { cause: failures[0]?.error },
      );
    }
    return await finish(bg, correlationId, job.id, BackgroundOperationStatus.SUCCEEDED, false, 'portfolio.snapshot:auto:completed');
  } catch (error) {
    await finish(bg, correlationId, job.id, BackgroundOperationStatus.FAILED, false, 'portfolio.snapshot:auto:failed');
    throw error;
  }
};

/**
 * Runs a queued rebuild of one portfolio's history.
 *
 * `rebuildUnclaimed` (the `stately` rebuild queue): a job whose operation cannot be claimed is
 * rebuilt all the same, without touching the operation. Requests made while it waited joined it,
 * and its operation can be unclaimable for reasons of its own (the request that queued it failed
 * to attach it), so skipping it would drop their changes. A rebuild is safe to repeat.
 */
export const handlePortfolioSnapshotManualJob = async (job: Job<PortfolioSnapshotManualJobPayload>, deps: { backgroundOperationService?: BgDeps; portfolioSnapshotService?: typeof portfolioSnapshotService; rebuildUnclaimed?: boolean } = {}) => {
  const bg = deps.backgroundOperationService ?? backgroundOperationService;
  const snapshots = deps.portfolioSnapshotService ?? portfolioSnapshotService;
  const { correlationId, portfolioId } = job.data;
  const startDate = job.data.startDate ? new Date(`${job.data.startDate}T00:00:00.000Z`) : undefined;
  try { await bg.createQueuedOperation({ correlationId, operationType: OPERATION_TYPE, resourceId: `portfolio:${portfolioId}`, retryable: false }); } catch (error) { if (!isDuplicate(error)) throw error; }
  if (!(await bg.claimJobStart(correlationId, job.id))) {
    if (!deps.rebuildUnclaimed) return false;
    logger.warn({ correlationId, portfolioId, queueJobId: job.id }, 'Portfolio snapshot rebuild runs without its operation, which could not be claimed');
    await snapshots.backfillSnapshotsForPortfolio(portfolioId, startDate);
    return false;
  }
  if (bg.attachQueueJob) await bg.attachQueueJob(correlationId, job.id);
  try {
    await bg.heartbeatJob(correlationId, job.id, { stage: 'portfolio.snapshot:manual:running' });
    await snapshots.backfillSnapshotsForPortfolio(portfolioId, startDate);
    return await finish(bg, correlationId, job.id, BackgroundOperationStatus.SUCCEEDED, false, 'portfolio.snapshot:manual:completed');
  } catch (error) {
    await finish(bg, correlationId, job.id, BackgroundOperationStatus.FAILED, false, 'portfolio.snapshot:manual:failed');
    throw error;
  }
};

async function finish(bg: BgDeps, correlationId: string, queueJobId: string, status: BackgroundOperationStatus, retryable: boolean, stage: string) { const finished = await bg.finishJob(correlationId, queueJobId, { retryable, stage, status }); if (!finished) throw new Error('portfolio snapshot job failed to finish'); return true; }
