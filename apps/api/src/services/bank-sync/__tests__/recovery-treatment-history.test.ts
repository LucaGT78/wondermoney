import { describe, expect, it } from 'vitest';

import { BankSyncResult } from '@entity/BankSyncIncident';
import { hasRecoveryTreatmentHistory } from '@service/bank-sync/bank-sync-incident.service';

/*
 * Whether an incident's recovery treatment snapshot is stamped `OFF` (no recovery email) because
 * it already has a history, the one rule every path that decides the snapshot shares.
 */
describe('a bank sync incident\'s history before its recovery treatment', () => {
  const open = { completedAt: undefined };
  const completed = { completedAt: new Date('2026-12-01T10:00:00Z') };
  const pending = (attempts: number) => ({ attempts, result: BankSyncResult.PENDING });

  it('has none when nothing has run yet', () => {
    expect(hasRecoveryTreatmentHistory(pending(0), [])).toBe(false);
  });

  it('counts an attempt counter with no attempt rows behind it, as a legacy incident has', () => {
    expect(hasRecoveryTreatmentHistory(pending(2), [])).toBe(true);
  });

  it('counts an attempt counter ahead of its rows, even when the rows it has are open', () => {
    expect(hasRecoveryTreatmentHistory(pending(2), [open])).toBe(true);
  });

  it('does not count an attempt still open, as one that outlived its job expiry is', () => {
    expect(hasRecoveryTreatmentHistory(pending(1), [open])).toBe(false);
  });

  it('counts a completed attempt, even beside an open one', () => {
    expect(hasRecoveryTreatmentHistory(pending(1), [completed])).toBe(true);
    expect(hasRecoveryTreatmentHistory(pending(2), [completed, open])).toBe(true);
  });

  it('counts an outcome already recorded on the incident', () => {
    expect(hasRecoveryTreatmentHistory({ attempts: 1, result: BankSyncResult.FAILURE }, [open])).toBe(true);
  });
});
