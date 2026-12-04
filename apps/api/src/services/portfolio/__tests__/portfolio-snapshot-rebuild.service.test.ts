import type { Job } from 'pg-boss';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { DI } from '@app/database/di';
import { type PortfolioSnapshotManualJobPayload } from '@app/jobs/portfolio-snapshot.queue';
import { handlePortfolioSnapshotManualJob } from '@app/jobs/portfolio-snapshot.worker';
import { Appuser } from '@entity/Appuser';
import { BackgroundOperation, BackgroundOperationStatus } from '@entity/BackgroundOperation';
import { Portfolio } from '@entity/Portfolio';
import type { Enqueue } from '@service/queue/enqueue';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));

import { requestPortfolioSnapshotRebuild } from '../portfolio-snapshot-rebuild.service';
import type portfolioSnapshotService from '../portfolio-snapshot.service';

interface QueuedJob { id: string; key: string; payload: PortfolioSnapshotManualJobPayload }

/**
 * The manual snapshot queue as pg-boss runs it under its `exclusive` policy: a send whose
 * singleton key already has a job waiting or running queues nothing and answers null.
 */
function exclusiveQueue() {
  const open = new Map<string, QueuedJob>();
  const sent: QueuedJob[] = [];
  const send = vi.fn((_queue: string, payload: unknown, options?: { singletonKey?: string }) => {
    const key = options?.singletonKey ?? `job-${sent.length + 1}`;
    if (open.has(key)) return Promise.resolve(null);
    const job = { id: `job-${sent.length + 1}`, key, payload: payload as PortfolioSnapshotManualJobPayload };
    open.set(key, job);
    sent.push(job);
    return Promise.resolve(job.id);
  });
  const enqueue = { send, sendAfter: vi.fn() } as unknown as Enqueue;
  return {
    enqueue,
    /** Runs a job through the real worker handler (without the rebuild itself), then frees its key as pg-boss would. */
    async run(job: QueuedJob) {
      await handlePortfolioSnapshotManualJob({ data: job.payload, id: job.id } as Job<PortfolioSnapshotManualJobPayload>, { portfolioSnapshotService: { backfillSnapshotsForPortfolio: vi.fn() } as unknown as typeof portfolioSnapshotService });
      open.delete(job.key);
    },
    sent,
  };
}

/*
 * A portfolio's rebuild rewrites its whole history, so a second request while one is waiting or
 * running has nothing to add: it joins that rebuild and answers its operation, and repeated
 * requests never stack up work on the worker every household shares.
 */
describe('requesting a portfolio snapshot rebuild', () => {
  const db = useTestDatabase();
  let household: Household;
  let portfolio: Portfolio;
  let other: Portfolio;

  beforeEach(async () => {
    const em = db.em();
    household = await seedHousehold(em);
    const owner = await em.findOneOrFail(Appuser, { appuserKey: household.appuser.appuserKey }, { filters: false });
    portfolio = em.create(Portfolio, { currencyKey: household.currency, name: 'Shares', portfolioOwnerAppuserKey: owner, tenantKey: household.tenant }, { partial: true });
    other = em.create(Portfolio, { currencyKey: household.currency, name: 'Pension', portfolioOwnerAppuserKey: owner, tenantKey: household.tenant }, { partial: true });
    await em.flush();
  });

  const request = (queue: ReturnType<typeof exclusiveQueue>, target: Portfolio) => requestPortfolioSnapshotRebuild({
    appuserKey: household.appuser.appuserKey,
    enqueue: queue.enqueue,
    portfolioId: target.portfolioKey,
    tenantKey: household.tenant.tenantKey,
  });

  const operation = (correlationId: string) => db.em().findOneOrFail(BackgroundOperation, { correlationId }, { filters: false });

  it('queues one job for two requests for one portfolio, and answers the same operation to both', async () => {
    const queue = exclusiveQueue();

    const first = await request(queue, portfolio);
    const second = await request(queue, portfolio);

    expect(queue.sent).toHaveLength(1);
    expect(second).toBe(first);
    expect(await operation(first)).toMatchObject({ queueJobId: queue.sent[0]?.id, status: BackgroundOperationStatus.QUEUED });
    // The joining request leaves no operation behind that nothing will ever run.
    expect(await db.em().count(BackgroundOperation, { status: BackgroundOperationStatus.QUEUED }, { filters: false })).toBe(1);
  });

  it('queues a rebuild of another portfolio on its own', async () => {
    const queue = exclusiveQueue();

    await request(queue, portfolio);
    await request(queue, other);

    expect(queue.sent.map((job) => job.payload.portfolioId)).toEqual([portfolio.portfolioKey, other.portfolioKey]);
  });

  it('queues a new rebuild once the one it would have joined has finished', async () => {
    const queue = exclusiveQueue();
    const first = await request(queue, portfolio);
    const [job] = queue.sent;
    if (!job) throw new Error('The first request queued no job');
    await queue.run(job);
    expect(await operation(first)).toMatchObject({ status: BackgroundOperationStatus.SUCCEEDED });

    const next = await request(queue, portfolio);

    expect(next).not.toBe(first);
    expect(queue.sent).toHaveLength(2);
    expect(await operation(next)).toMatchObject({ queueJobId: queue.sent[1]?.id, status: BackgroundOperationStatus.QUEUED });
  });

  it('does not answer another household\'s operation on a portfolio with the same resource', async () => {
    const queue = exclusiveQueue();
    const stranger = await seedHousehold(db.em());
    const first = await request(queue, portfolio);
    // Another household's operation naming the same resource, and newer: the lookup keeps to the
    // requesting household all the same.
    DI.em.create(BackgroundOperation, {
      attemptCount: 0, correlationId: 'other-household', createdAt: new Date(Date.now() + 60_000), operationType: 'portfolio.snapshot', queueProvider: 'pg-boss',
      resourceId: `portfolio:${portfolio.portfolioKey}`, retryable: false, status: BackgroundOperationStatus.QUEUED, tenantKey: stranger.tenant,
    }, { partial: true });
    await DI.em.flush();

    expect(await request(queue, portfolio)).toBe(first);
  });
});
