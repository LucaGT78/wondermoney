import { LockMode } from '@mikro-orm/core';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/recurring/post-transaction-ingestion-detection.service', () => ({ triggerRecurringDetectionAfterTransactionIngestion: vi.fn().mockResolvedValue(undefined) }));

import { addAccount, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { Account } from '@entity/Account';
import { Transaction } from '@entity/Transaction';
import { TransactionType } from '@entity/TransactionType';
import { createManualTransfer } from '@service/transaction/manual-transfer.service';
import { editPairedTransfer } from '@service/transaction/paired-transfer-edit.service';
import { deleteTransactions } from '@service/transaction/transaction-deletion.service';
import { ConflictError } from '@utils/errors';

describe.runIf(process.env['TEST_POSTGRES_URL'])('concurrent changes to a paired transfer', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'] });

  async function transfer() {
    const em = db.em();
    const household = await seedHousehold(em);
    const destination = await addAccount(em, household, { balance: 50 });
    for (const name of ['TRANSFER_OUT', 'TRANSFER_IN']) {
      if (!await em.findOne(TransactionType, { name })) em.create(TransactionType, { displayName: name, name }, { partial: true });
    }
    await em.flush();
    const actor = { appuserKey: household.appuser.appuserKey, tenantKey: household.tenant.tenantKey };
    await createManualTransfer(db.em(), {
      actor, destinationAccountId: destination.accountKey,
      incomingDescription: 'Incoming transfer', outgoingDescription: 'Outgoing transfer', settlementAmount: 100,
      settlementCurrencyId: household.currency.currencyKey, sourceAccountId: household.account.accountKey,
      transactionDate: new Date('2026-07-20T12:00:00Z'),
    });
    const rows = await db.em().find(Transaction, {}, { filters: false, populate: ['accountKey', 'appuserTransactionCategories.categoryKey'] });
    const outgoing = rows.find((row) => row.accountKey?.accountKey === household.account.accountKey);
    const incoming = rows.find((row) => row.accountKey?.accountKey === destination.accountKey);
    if (!outgoing || !incoming) throw new Error('Transfer movements not found');
    expect(outgoing.appuserTransactionCategories.getItems()).toHaveLength(0);
    expect(incoming.appuserTransactionCategories.getItems()).toHaveLength(0);
    return { actor, destination, household, incoming, outgoing };
  }

  async function waitForLockWaiters(count: number) {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const [row] = await db.em().getConnection().execute<{ waiting: number }[]>(
        `select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
      );
      if ((row?.waiting ?? 0) >= count) return;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${count} lock waiters`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  it('serializes simultaneous edits from opposite sides and keeps both balances consistent', async () => {
    const { actor, destination, household, incoming, outgoing } = await transfer();
    const gate = db.em();
    await gate.begin();
    let edits: Promise<unknown[]>;
    try {
      await gate.findOneOrFail(Account, { accountKey: household.account.accountKey }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      edits = Promise.all([
        editPairedTransfer(db.em(), { actor, amount: -60, transactionKey: outgoing.transactionKey }),
        editPairedTransfer(db.em(), { actor, amount: 70, transactionKey: incoming.transactionKey }),
      ]);
      await waitForLockWaiters(2);
    } finally {
      await gate.commit();
    }
    await edits;
    const em = db.em();
    const out = await em.findOneOrFail(Transaction, { transactionKey: outgoing.transactionKey });
    const into = await em.findOneOrFail(Transaction, { transactionKey: incoming.transactionKey });
    expect([60, 70]).toContain(into.settlementAmount);
    expect(out.settlementAmount).toBe(-Number(into.settlementAmount));
    expect((await em.findOneOrFail(Account, { accountKey: household.account.accountKey })).balance).toBe(1000 - Number(into.settlementAmount));
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(50 + Number(into.settlementAmount));
  });

  it('deletes both movements only once when both sides are deleted concurrently', async () => {
    const { actor, destination, household, incoming, outgoing } = await transfer();
    const first = db.em();
    const second = db.em();
    const selectedOut = await first.findOneOrFail(Transaction, { transactionKey: outgoing.transactionKey }, { populate: ['accountKey'] });
    const selectedIn = await second.findOneOrFail(Transaction, { transactionKey: incoming.transactionKey }, { populate: ['accountKey'] });
    const gate = db.em();
    await gate.begin();
    let deletions: Promise<PromiseSettledResult<unknown>[]>;
    try {
      await gate.findOneOrFail(Account, { accountKey: household.account.accountKey }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      deletions = Promise.allSettled([deleteTransactions(first, actor, [selectedOut]), deleteTransactions(second, actor, [selectedIn])]);
      await waitForLockWaiters(2);
    } finally {
      await gate.commit();
    }
    const results = await deletions;
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const em = db.em();
    const rows = await em.find(Transaction, { transactionKey: { $in: [outgoing.transactionKey, incoming.transactionKey] } }, { filters: false });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.deletedAt instanceof Date)).toBe(true);
    expect((await em.findOneOrFail(Account, { accountKey: household.account.accountKey })).balance).toBe(1000);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(50);
  });

  it('keeps both accounts consistent when an edit races with deletion', async () => {
    const { actor, destination, household, incoming, outgoing } = await transfer();
    const deleting = db.em();
    const selected = await deleting.findOneOrFail(Transaction, { transactionKey: incoming.transactionKey }, { populate: ['accountKey'] });
    const gate = db.em();
    await gate.begin();
    let changes: Promise<PromiseSettledResult<unknown>[]>;
    try {
      await gate.findOneOrFail(Account, { accountKey: household.account.accountKey }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      changes = Promise.allSettled([
        editPairedTransfer(db.em(), { actor, amount: -60, transactionKey: outgoing.transactionKey }),
        deleteTransactions(deleting, actor, [selected]),
      ]);
      await waitForLockWaiters(2);
    } finally {
      await gate.commit();
    }
    const results = await changes;
    expect(results[1]?.status).toBe('fulfilled');
    const edit = results[0];
    expect(edit?.status === 'fulfilled' || (edit?.status === 'rejected' && edit.reason instanceof ConflictError)).toBe(true);
    const em = db.em();
    const rows = await em.find(Transaction, { transactionKey: { $in: [outgoing.transactionKey, incoming.transactionKey] } }, { filters: false });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.deletedAt instanceof Date)).toBe(true);
    expect((await em.findOneOrFail(Account, { accountKey: household.account.accountKey })).balance).toBe(1000);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(50);
  });
});
