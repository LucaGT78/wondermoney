export const PORTFOLIO_SNAPSHOT_AUTO_QUEUE = 'portfolio.snapshot.auto';
export const PORTFOLIO_SNAPSHOT_MANUAL_QUEUE = 'portfolio.snapshot.manual';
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

QUEUE_REGISTRY.set(PORTFOLIO_SNAPSHOT_AUTO_QUEUE, { ensure: ensurePortfolioSnapshotAutoQueue, name: PORTFOLIO_SNAPSHOT_AUTO_QUEUE });
QUEUE_REGISTRY.set(PORTFOLIO_SNAPSHOT_MANUAL_QUEUE, { ensure: ensurePortfolioSnapshotManualQueue, name: PORTFOLIO_SNAPSHOT_MANUAL_QUEUE });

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
 * The singleton key of a portfolio's on-demand rebuild. The manual queue is `exclusive`, so while
 * one rebuild of a portfolio is queued or running, another request for it queues nothing (`send`
 * answers null): a queued rebuild reads every change committed before it starts.
 */
export const portfolioSnapshotRebuildKey = (portfolioId: number) => `${PORTFOLIO_SNAPSHOT_MANUAL_QUEUE}:portfolio:${portfolioId}`;

export const enqueuePortfolioSnapshotManualJob = (
  job: PortfolioSnapshotManualJobPayload,
  deps: { enqueue: Enqueue; singletonKey?: string },
) => deps.enqueue.send(PORTFOLIO_SNAPSHOT_MANUAL_QUEUE, job, { singletonKey: deps.singletonKey ?? job.correlationId });
import type { Enqueue } from '@service/queue/enqueue';
import { QUEUE_REGISTRY } from '@service/queue/queues';
