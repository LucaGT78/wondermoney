import type { Job } from 'pg-boss';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findMock } = vi.hoisted(() => ({ findMock: vi.fn() }));
vi.mock('@app/database/di', () => ({ DI: { em: { find: findMock } } }));

import { PORTFOLIO_SNAPSHOT_AUTO_QUEUE, type PortfolioSnapshotAutoJobPayload } from '@app/jobs/portfolio-snapshot.queue';
import { handlePortfolioSnapshotAutoJob } from '@app/jobs/portfolio-snapshot.worker';
import { BackgroundOperationStatus } from '@entity/BackgroundOperation';

type SnapshotService = NonNullable<NonNullable<Parameters<typeof handlePortfolioSnapshotAutoJob>[1]>['portfolioSnapshotService']>;

const bg = () => ({
  attachQueueJob: vi.fn().mockResolvedValue(true),
  claimJobStart: vi.fn().mockResolvedValue(true),
  createQueuedOperation: vi.fn().mockResolvedValue(true),
  finishJob: vi.fn().mockResolvedValue(true),
  heartbeatJob: vi.fn().mockResolvedValue(true),
});

const portfolios = (keys: number[]) => keys.map((portfolioKey) => ({ portfolioKey }));

describe('portfolio snapshot auto job', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('pages with a cursor instead of loading every portfolio', async () => {
    // An unbounded `em.find(Portfolio, {...})` followed by a serial loop inside one job would,
    // past some portfolio count, expire mid-run, and every portfolio after that point would
    // permanently lose that day's snapshot (snapshots are date-keyed; tomorrow does not backfill).
    findMock.mockResolvedValue(portfolios([11, 12]));
    const snapshots = { backfillSnapshotsForPortfolio: vi.fn(), updateSnapshotForToday: vi.fn().mockResolvedValue(undefined) };

    await handlePortfolioSnapshotAutoJob({ data: { cursor: 10 }, id: 'job-1' } as Job<{ cursor?: number }>, {
      backgroundOperationService: bg(),
      pageSize: 2,
      portfolioSnapshotService: snapshots as unknown as SnapshotService,
    });

    const [, where, options] = findMock.mock.calls[0] as [unknown, Record<string, unknown>, Record<string, unknown>];
    expect(where['portfolioKey']).toEqual({ $gt: 10 });
    expect(options['limit']).toBe(2);
    expect(options['orderBy']).toEqual({ portfolioKey: 'asc' });
  });

  it('chains a continuation job when the page is full', async () => {
    findMock.mockResolvedValue(portfolios([1, 2]));
    const send = vi.fn().mockResolvedValue('next-job');
    const snapshots = { backfillSnapshotsForPortfolio: vi.fn(), updateSnapshotForToday: vi.fn().mockResolvedValue(undefined) };

    await handlePortfolioSnapshotAutoJob({ data: {}, id: 'job-1' } as Job<{ cursor?: number }>, {
      backgroundOperationService: bg(),
      boss: { send },
      pageSize: 2,
      portfolioSnapshotService: snapshots as unknown as SnapshotService,
    });

    expect(send).toHaveBeenCalledWith(
      PORTFOLIO_SNAPSHOT_AUTO_QUEUE,
      expect.objectContaining({ correlationId: 'portfolio.snapshot.auto:job-1:cursor:2', cursor: 2, runId: 'job-1' }),
      expect.objectContaining({ singletonKey: 'portfolio.snapshot.auto:job-1:cursor:2' }),
    );
  });

  it('gives each nightly sweep distinct continuation keys so day 2 does not collide with day 1 completed operations', async () => {
    const operations = new Map<string, BackgroundOperationStatus>();
    const statefulBg = {
      attachQueueJob: vi.fn().mockResolvedValue(true),
      claimJobStart: vi.fn((correlationId: string) => {
        if (operations.get(correlationId) !== BackgroundOperationStatus.QUEUED) return Promise.resolve(false);
        operations.set(correlationId, BackgroundOperationStatus.RUNNING);
        return Promise.resolve(true);
      }),
      createQueuedOperation: vi.fn(({ correlationId }: { correlationId: string }) => {
        if (operations.has(correlationId)) return Promise.reject(new Error('duplicate key value violates unique constraint'));
        operations.set(correlationId, BackgroundOperationStatus.QUEUED);
        return Promise.resolve();
      }),
      finishJob: vi.fn((correlationId: string, _jobId: string, input: { status: BackgroundOperationStatus }) => {
        operations.set(correlationId, input.status);
        return Promise.resolve(true);
      }),
      heartbeatJob: vi.fn().mockResolvedValue(true),
    };

    const runSweep = async (rootJobId: string) => {
      const queued: { data: PortfolioSnapshotAutoJobPayload; singletonKey?: string }[] = [];
      const send = vi.fn((_queue: string, data: null | object, options?: { singletonKey?: string }) => {
        queued.push({ data: data ?? {}, singletonKey: options?.singletonKey });
        return Promise.resolve(`${rootJobId}-cont`);
      });
      const snapshots = { backfillSnapshotsForPortfolio: vi.fn(), updateSnapshotForToday: vi.fn().mockResolvedValue(undefined) };

      findMock.mockResolvedValueOnce(portfolios([1, 2])).mockResolvedValueOnce(portfolios([3]));
      await handlePortfolioSnapshotAutoJob({ data: {}, id: rootJobId } as Job<PortfolioSnapshotAutoJobPayload>, {
        backgroundOperationService: statefulBg,
        boss: { send },
        pageSize: 2,
        portfolioSnapshotService: snapshots as unknown as SnapshotService,
      });

      const [continuation] = queued;
      expect(continuation).toBeDefined();
      if (!continuation) throw new Error('Expected a continuation job');
      const claimed = await handlePortfolioSnapshotAutoJob(
        { data: continuation.data, id: `${rootJobId}-page-2` } as Job<PortfolioSnapshotAutoJobPayload>,
        {
          backgroundOperationService: statefulBg,
          boss: { send },
          pageSize: 2,
          portfolioSnapshotService: snapshots as unknown as SnapshotService,
        },
      );
      expect(claimed).toBe(true);
      expect(snapshots.updateSnapshotForToday).toHaveBeenCalledWith(3);
      return continuation;
    };

    const day1 = await runSweep('nightly-day-1');
    const day2 = await runSweep('nightly-day-2');

    expect(day1.data.correlationId).not.toBe(day2.data.correlationId);
    expect(day1.singletonKey).not.toBe(day2.singletonKey);
  });

  it('does not chain when the page is short — that is the end of the sweep', async () => {
    findMock.mockResolvedValue(portfolios([1]));
    const send = vi.fn();
    const snapshots = { backfillSnapshotsForPortfolio: vi.fn(), updateSnapshotForToday: vi.fn().mockResolvedValue(undefined) };

    await handlePortfolioSnapshotAutoJob({ data: {}, id: 'job-1' } as Job<{ cursor?: number }>, {
      backgroundOperationService: bg(),
      boss: { send },
      pageSize: 5,
      portfolioSnapshotService: snapshots as unknown as SnapshotService,
    });

    expect(send).not.toHaveBeenCalled();
  });

  it('batches the heartbeat instead of writing one row per portfolio', async () => {
    findMock.mockResolvedValue(portfolios(Array.from({ length: 30 }, (_, index) => index + 1)));
    const operations = bg();
    const snapshots = { backfillSnapshotsForPortfolio: vi.fn(), updateSnapshotForToday: vi.fn().mockResolvedValue(undefined) };

    await handlePortfolioSnapshotAutoJob({ data: {}, id: 'job-1' } as Job<{ cursor?: number }>, {
      backgroundOperationService: operations,
      pageSize: 30,
      portfolioSnapshotService: snapshots as unknown as SnapshotService,
    });

    expect(snapshots.updateSnapshotForToday).toHaveBeenCalledTimes(30);
    // One at the 25-portfolio mark plus one page-completion heartbeat — not 30.
    expect(operations.heartbeatJob).toHaveBeenCalledTimes(2);
  });

  it('snapshots the rest of the page and chains the next one when one portfolio fails, then fails the page', async () => {
    // The queue never retries (`retryLimit: 0`), so a portfolio that threw used to cost every
    // portfolio after it, on this page and every later one, that night's row.
    findMock.mockResolvedValue(portfolios([1, 2, 3]));
    const send = vi.fn().mockResolvedValue('next-job');
    const operations = bg();
    const broken = new Error('Missing exchange rate for USD to EUR');
    const snapshots = {
      backfillSnapshotsForPortfolio: vi.fn(),
      updateSnapshotForToday: vi.fn((portfolioKey: number) => (portfolioKey === 2 ? Promise.reject(broken) : Promise.resolve())),
    };

    const run = handlePortfolioSnapshotAutoJob({ data: {}, id: 'job-1' } as Job<{ cursor?: number }>, {
      backgroundOperationService: operations,
      boss: { send },
      pageSize: 3,
      portfolioSnapshotService: snapshots as unknown as SnapshotService,
    });

    await expect(run).rejects.toThrow('1 of 3 portfolios');
    await expect(run).rejects.toMatchObject({ cause: broken });
    expect(snapshots.updateSnapshotForToday.mock.calls.map(([key]) => key)).toEqual([1, 2, 3]);
    expect(send).toHaveBeenCalledWith(PORTFOLIO_SNAPSHOT_AUTO_QUEUE, expect.objectContaining({ cursor: 3 }), expect.anything());
    expect(operations.heartbeatJob).toHaveBeenLastCalledWith('portfolio.snapshot.auto:job-1', 'job-1', {
      progress: { continued: true, cursor: 3, failed: 1, processed: 3 },
      stage: 'portfolio.snapshot:auto:page-complete',
    });
    expect(operations.finishJob).toHaveBeenCalledWith('portfolio.snapshot.auto:job-1', 'job-1', expect.objectContaining({ status: BackgroundOperationStatus.FAILED }));
  });

  it('ignores a malformed cursor rather than skipping the whole sweep', async () => {
    findMock.mockResolvedValue([]);
    await handlePortfolioSnapshotAutoJob({ data: { cursor: -5 }, id: 'job-1' } as unknown as Job<{ cursor?: number }>, {
      backgroundOperationService: bg(),
      portfolioSnapshotService: { backfillSnapshotsForPortfolio: vi.fn(), updateSnapshotForToday: vi.fn() } as unknown as SnapshotService,
    });

    const [, where] = findMock.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(where['portfolioKey']).toEqual({ $gt: 0 });
  });
});
