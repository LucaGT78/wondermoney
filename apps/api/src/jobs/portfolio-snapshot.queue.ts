export const PORTFOLIO_SNAPSHOT_AUTO_QUEUE = 'portfolio.snapshot.auto';
/**
 * The rebuild queue before `portfolio.snapshot.rebuild`. Nothing sends to it any more; the worker
 * still works it so jobs queued before the upgrade run. Remove it, its `ensure` and its worker
 * registration in the release after the one that introduced `portfolio.snapshot.rebuild`, once
 * every instance has drained it (its jobs expire after an hour regardless).
 */
export const PORTFOLIO_SNAPSHOT_MANUAL_QUEUE = 'portfolio.snapshot.manual';
/**
 * On-demand rebuilds of one portfolio's history (the rebuild route, a cost-basis method change, a
 * manual price change, a restore). `stately`: per singleton key, one job waiting and one running.
 */
export const PORTFOLIO_SNAPSHOT_REBUILD_QUEUE = 'portfolio.snapshot.rebuild';
export const PORTFOLIO_SNAPSHOT_AUTO_CRON = '0 3 * * *';

export interface PortfolioSnapshotManualJobPayload {
  correlationId: string;
  portfolioId: number;
  startDate?: string;
}

/** Continuation payload for the paged nightly sweep. `cursor` is the last `portfolioKey` snapshotted; `runId` scopes the sweep to one night's root job. */
export interface PortfolioSnapshotAutoJobPayload {
  correlationId?: string;
  cursor?: number;
  runId?: string;
}

/**
 * `expireInSeconds` is explicit rather than pg-boss's 900 s default. The handler
 * pages, so one job is bounded by `PORTFOLIO_SNAPSHOT_PAGE_SIZE` portfolios, and
 * 20 minutes is generous for that page.
 */
export const ensurePortfolioSnapshotAutoQueue = (boss: { createQueue: (queue: string, options?: Record<string, unknown>) => Promise<unknown> }) =>
  boss.createQueue(PORTFOLIO_SNAPSHOT_AUTO_QUEUE, { expireInSeconds: 1_200, policy: 'exclusive', retryLimit: 0 });

export const ensurePortfolioSnapshotManualQueue = (boss: { createQueue: (queue: string, options?: Record<string, unknown>) => Promise<unknown> }) =>
  boss.createQueue(PORTFOLIO_SNAPSHOT_MANUAL_QUEUE, { expireInSeconds: 3_600, policy: 'exclusive', retryLimit: 0 });

/**
 * pg-boss never changes an existing queue's policy, which is why this is a new queue rather than
 * the manual one made `stately`. pg-boss learns which keys have a job running from a cache it
 * refreshes every `queueCacheIntervalSeconds` (60 s by default), so the next rebuild of a portfolio
 * can wait up to about a minute after the one before it ends.
 */
export const ensurePortfolioSnapshotRebuildQueue = (boss: { createQueue: (queue: string, options?: Record<string, unknown>) => Promise<unknown> }) =>
  boss.createQueue(PORTFOLIO_SNAPSHOT_REBUILD_QUEUE, { expireInSeconds: 3_600, policy: 'stately', retryLimit: 0 });

QUEUE_REGISTRY.set(PORTFOLIO_SNAPSHOT_AUTO_QUEUE, { ensure: ensurePortfolioSnapshotAutoQueue, name: PORTFOLIO_SNAPSHOT_AUTO_QUEUE });
QUEUE_REGISTRY.set(PORTFOLIO_SNAPSHOT_REBUILD_QUEUE, { ensure: ensurePortfolioSnapshotRebuildQueue, name: PORTFOLIO_SNAPSHOT_REBUILD_QUEUE });

/**
 * Enqueues the next page of the nightly sweep. The singleton key carries both the root
 * `runId` and the `cursor` so a page cannot be enqueued twice within one night's sweep,
 * while subsequent nights get distinct keys and never collide with completed operations.
 */
export const enqueuePortfolioSnapshotAutoContinuation = (
  deps: { enqueue: Enqueue },
  payload: Required<PortfolioSnapshotAutoJobPayload>,
) => deps.enqueue.send(PORTFOLIO_SNAPSHOT_AUTO_QUEUE, { ...payload }, { singletonKey: `${PORTFOLIO_SNAPSHOT_AUTO_QUEUE}:${payload.runId}:cursor:${payload.cursor}` });

export const schedulePortfolioSnapshotAutoJob = (boss: { schedule: (name: string, cron: string, data?: null | Record<string, unknown>, options?: Record<string, unknown>) => Promise<unknown> }) =>
  boss.schedule(PORTFOLIO_SNAPSHOT_AUTO_QUEUE, PORTFOLIO_SNAPSHOT_AUTO_CRON, {}, { key: PORTFOLIO_SNAPSHOT_AUTO_QUEUE, singletonKey: PORTFOLIO_SNAPSHOT_AUTO_QUEUE, tz: 'UTC' });

/**
 * The singleton key of a portfolio's on-demand rebuild. On the `stately` rebuild queue a portfolio
 * has at most one rebuild waiting and one running. A request while one is waiting queues nothing
 * (`send` answers null) and loses nothing: the waiting rebuild has not read anything yet. A
 * request while one is only running queues the next, which reads after the change.
 */
export const portfolioSnapshotRebuildKey = (portfolioId: number) => `${PORTFOLIO_SNAPSHOT_REBUILD_QUEUE}:portfolio:${portfolioId}`;

/** Queues a full rebuild of the portfolio's history, keyed by `portfolioSnapshotRebuildKey`. */
export const enqueuePortfolioSnapshotRebuildJob = (job: PortfolioSnapshotManualJobPayload, deps: { enqueue: Enqueue }) =>
  deps.enqueue.send(PORTFOLIO_SNAPSHOT_REBUILD_QUEUE, job, { singletonKey: portfolioSnapshotRebuildKey(job.portfolioId) });
import type { Enqueue } from '@service/queue/enqueue';
import { QUEUE_REGISTRY } from '@service/queue/queues';
