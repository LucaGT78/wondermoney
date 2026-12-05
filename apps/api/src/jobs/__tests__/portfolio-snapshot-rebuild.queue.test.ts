import { describe, expect, it, vi } from 'vitest';

import { ensurePortfolioSnapshotRebuildQueue } from '../portfolio-snapshot.queue';

/*
 * The rebuild queue's policy decides whether a change is lost: under `stately` a portfolio has one
 * rebuild waiting and one running, so a change made while a rebuild runs queues the next one. Under
 * `exclusive` that change would queue nothing, and the running rebuild has already read its data.
 */
describe('the portfolio snapshot rebuild queue', () => {
  it('is created stately', async () => {
    const createQueue = vi.fn().mockResolvedValue(undefined);

    await ensurePortfolioSnapshotRebuildQueue({ createQueue });

    expect(createQueue).toHaveBeenCalledWith('portfolio.snapshot.rebuild', expect.objectContaining({ policy: 'stately' }));
  });
});
