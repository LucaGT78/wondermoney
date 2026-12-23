import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/auth/better-auth', async () => (await import('@app/__tests__/__helpers__/auth-session-double')).mockAuthSession());
vi.mock('@service/recurring/post-transaction-ingestion-detection.service', () => ({ triggerRecurringDetectionAfterTransactionIngestion: vi.fn().mockResolvedValue(undefined) }));

import { addAccount, addCategory, addPartner, addTransaction, currencyFor, type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { tenantHttp, useRequestContextEm } from '@app/__tests__/__helpers__/tenant-http';
import { Account } from '@entity/Account';
import type { Appuser } from '@entity/Appuser';
import { AppuserTransactionCategory, Source } from '@entity/AppuserTransactionCategory';
import { Rule, RuleMatchMode } from '@entity/Rule';
import { Transaction } from '@entity/Transaction';
import { TransactionType } from '@entity/TransactionType';
import accountRoutes from '@route/account';
import type { RuleAction } from '@service/rules/rule-schema';
import { TransactionAuditService } from '@service/transaction/transaction-audit.service';
import { TransactionCreationService } from '@service/transaction/transaction-creation.service';

/*
 * A transaction typed by hand (or confirmed from a receipt) goes through the household's rules as
 * soon as it is created, after the person's own choices: a category they picked stays, and so do
 * the description and merchant they typed. Its activity history names the rule that changed it.
 */
describe('rules on a transaction entered by hand', () => {
  const db = useTestDatabase();
  useRequestContextEm(db);
  const accounts = tenantHttp('/v1/account', accountRoutes);
  let position = 0;

  interface HistoryEntry { actorType: string; eventType: string; rules?: { name: string; ruleKey: number }[]; source: null | string }

  async function addRule(household: Household, owner: Appuser, name: string, actions: RuleAction[]): Promise<Rule> {
    const em = db.em();
    const rule = em.create(Rule, { actions, active: true, conditions: [{ field: 'merchant', operator: 'contains', value: 'netflix' }], match: RuleMatchMode.ALL, name, ownerAppuserKey: owner, position: position++, stopProcessing: false, tenantKey: household.tenant, version: 1 }, { partial: true });
    await em.flush();
    return rule;
  }

  async function enter(household: Household, input: { account?: Account; categoryId?: number; description?: string } = {}): Promise<Transaction> {
    const response = await accounts.as(household.appuser).post(`/v1/account/${(input.account ?? household.account).accountKey}/transaction`).send({
      categoryId: input.categoryId ? String(input.categoryId) : undefined,
      description: input.description,
      settlementAmount: 12.99,
      settlementCurrencyId: household.currency.currencyKey,
      transactionDate: '2026-07-20T12:00:00Z',
      transactionMerchantName: 'Netflix',
      transactionTypeId: household.types.cardPayment.transactionTypeKey,
    });
    expect(response.status).toBe(201);
    return db.em().findOneOrFail(Transaction, { accountKey: input.account ?? household.account }, { filters: false, orderBy: { transactionKey: 'DESC' } });
  }

  const categoryOf = (transaction: Transaction) => db.em().find(AppuserTransactionCategory, { transactionKey: transaction }, { filters: false, populate: ['categoryKey'] });

  async function manualTransfer() {
    const owner = await seedHousehold(db.em());
    const destination = await addAccount(db.em(), owner, { balance: 50, name: 'Savings' });
    const category = await addCategory(db.em(), owner, 'Transfer');
    const em = db.em();
    for (const name of ['TRANSFER_OUT', 'TRANSFER_IN']) {
      if (!await em.findOne(TransactionType, { name })) em.create(TransactionType, { displayName: name, name }, { partial: true });
    }
    await em.flush();
    const type = await em.findOneOrFail(TransactionType, { name: 'TRANSFER_OUT' });
    const response = await accounts.as(owner.appuser).post(`/v1/account/${owner.account.accountKey}/transaction`).send({
      categoryId: String(category.categoryKey),
      destinationAccountId: destination.accountKey,
      incomingDescription: 'Transferred from source',
      outgoingDescription: 'Transferred to destination',
      settlementAmount: '100',
      settlementCurrencyId: owner.currency.currencyKey,
      transactionDate: '2026-07-20T12:00:00Z',
      transactionTypeId: type.transactionTypeKey,
    });
    expect(response.status).toBe(201);
    const rows = await db.em().find(Transaction, {}, { filters: false, populate: ['accountKey'] });
    const outgoing = rows.find((row) => row.accountKey?.accountKey === owner.account.accountKey);
    const incoming = rows.find((row) => row.accountKey?.accountKey === destination.accountKey);
    if (!outgoing || !incoming) throw new Error('Transfer movements not found');
    return { destination, incoming, outgoing, owner };
  }

  it('updates the amount and date on both sides of a transfer and their account balances', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();

    const response = await accounts.as(owner.appuser).patch(`/v1/account/transaction/${outgoing.transactionKey}`).send({ transactionDate: '2026-08-03', updatedAmount: -60 });

    expect(response.status).toBe(200);
    const em = db.em();
    const rows = await em.find(Transaction, { transactionKey: { $in: [outgoing.transactionKey, incoming.transactionKey] } }, { filters: false });
    expect(rows.find((row) => row.transactionKey === outgoing.transactionKey)?.settlementAmount).toBe(-60);
    expect(rows.find((row) => row.transactionKey === incoming.transactionKey)?.settlementAmount).toBe(60);
    expect(rows.map((row) => row.transactionDate?.toISOString().slice(0, 10))).toEqual(['2026-08-03', '2026-08-03']);
    expect((await em.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(940);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(110);
  });

  it('deletes both sides of a transfer and restores both account balances', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();

    const response = await accounts.as(owner.appuser).delete(`/v1/account/transaction/${outgoing.transactionKey}`);

    expect(response.status).toBe(204);
    const em = db.em();
    const rows = await em.find(Transaction, { transactionKey: { $in: [outgoing.transactionKey, incoming.transactionKey] } }, { filters: false });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.deletedAt instanceof Date)).toBe(true);
    expect((await em.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(1000);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(50);
  });

  it('updates both sides when editing the incoming side to a larger amount', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();

    const response = await accounts.as(owner.appuser).patch(`/v1/account/transaction/${incoming.transactionKey}`).send({ updatedAmount: 125 });

    expect(response.status).toBe(200);
    const em = db.em();
    expect((await em.findOneOrFail(Transaction, { transactionKey: outgoing.transactionKey })).settlementAmount).toBe(-125);
    expect((await em.findOneOrFail(Transaction, { transactionKey: incoming.transactionKey })).settlementAmount).toBe(125);
    expect((await em.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(875);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(175);
  });

  it('rebuilds balances of other movements after editing and deleting a transfer', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();
    const sourcePayment = await enter(owner);
    const destinationPayment = await enter(owner, { account: destination });

    const edit = await accounts.as(owner.appuser).patch(`/v1/account/transaction/${outgoing.transactionKey}`).send({ transactionDate: '2026-08-03', updatedAmount: -60 });
    expect(edit.status).toBe(200);
    let em = db.em();
    expect((await em.findOneOrFail(Transaction, { transactionKey: sourcePayment.transactionKey })).balance).toBe(987.01);
    expect((await em.findOneOrFail(Transaction, { transactionKey: destinationPayment.transactionKey })).balance).toBe(37.01);
    expect((await em.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(927.01);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(97.01);

    const remove = await accounts.as(owner.appuser).delete(`/v1/account/transaction/${incoming.transactionKey}`);
    expect(remove.status).toBe(204);
    em = db.em();
    expect((await em.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(987.01);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(37.01);
  });

  it('refuses to edit or delete either side when the other account is inaccessible', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();
    const em = db.em();
    const partner = await addPartner(em, owner);
    const account = await em.findOneOrFail(Account, { accountKey: destination.accountKey });
    account.isPrivate = true;
    account.accountOwnerAppuserKey = partner;
    await em.flush();

    const edit = await accounts.as(owner.appuser).patch(`/v1/account/transaction/${outgoing.transactionKey}`).send({ updatedAmount: -50 });
    const remove = await accounts.as(owner.appuser).delete(`/v1/account/transaction/${outgoing.transactionKey}`);

    expect([403, 404, 409]).toContain(edit.status);
    expect([403, 404, 409]).toContain(remove.status);
    const read = db.em();
    const rows = await read.find(Transaction, { transactionKey: { $in: [outgoing.transactionKey, incoming.transactionKey] } }, { filters: false });
    expect(rows.map((row) => row.settlementAmount).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([-100, 100]);
    expect(rows.every((row) => row.deletedAt == null)).toBe(true);
    expect((await read.findOneOrFail(Account, { accountKey: owner.account.accountKey }, { filters: false })).balance).toBe(900);
    expect((await read.findOneOrFail(Account, { accountKey: destination.accountKey }, { filters: false })).balance).toBe(150);
  });

  it('refuses invalid transfer amounts without changing either account', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();
    for (const updatedAmount of [0, 10, -0.00001]) {
      const response = await accounts.as(owner.appuser).patch(`/v1/account/transaction/${outgoing.transactionKey}`).send({ updatedAmount });
      expect(response.status).toBe(400);
    }
    const em = db.em();
    expect((await em.findOneOrFail(Transaction, { transactionKey: outgoing.transactionKey })).settlementAmount).toBe(-100);
    expect((await em.findOneOrFail(Transaction, { transactionKey: incoming.transactionKey })).settlementAmount).toBe(100);
    expect((await em.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(900);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(150);
  });

  it('rolls back both movements when updating the second movement fails', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();
    const original = TransactionAuditService.log.bind(TransactionAuditService);
    let edits = 0;
    const spy = vi.spyOn(TransactionAuditService, 'log').mockImplementation((...args) => {
      if (args[1].source === 'transaction-amount-edit' && ++edits === 2) throw new Error('Second edit failed');
      return original(...args);
    });
    try {
      const response = await accounts.as(owner.appuser).patch(`/v1/account/transaction/${outgoing.transactionKey}`).send({ updatedAmount: -50 });
      expect(response.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    const em = db.em();
    expect((await em.findOneOrFail(Transaction, { transactionKey: outgoing.transactionKey })).settlementAmount).toBe(-100);
    expect((await em.findOneOrFail(Transaction, { transactionKey: incoming.transactionKey })).settlementAmount).toBe(100);
    expect((await em.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(900);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(150);
  });

  it('rolls back both movements when deleting the second movement fails', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();
    const original = TransactionAuditService.log.bind(TransactionAuditService);
    let deletions = 0;
    const spy = vi.spyOn(TransactionAuditService, 'log').mockImplementation((...args) => {
      if (args[1].source === 'transaction-delete' && ++deletions === 2) throw new Error('Second deletion failed');
      return original(...args);
    });
    try {
      const response = await accounts.as(owner.appuser).delete(`/v1/account/transaction/${incoming.transactionKey}`);
      expect(response.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    const em = db.em();
    const rows = await em.find(Transaction, { transactionKey: { $in: [outgoing.transactionKey, incoming.transactionKey] } }, { filters: false });
    expect(rows.every((row) => row.deletedAt == null)).toBe(true);
    expect((await em.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(900);
    expect((await em.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(150);
  });

  it('leaves both movements unchanged when one came from a bank', async () => {
    const { destination, incoming, outgoing, owner } = await manualTransfer();
    const em = db.em();
    await em.nativeUpdate(Transaction, { transactionKey: incoming.transactionKey }, { enableBankingTransactionId: 'test-bank-transfer' });

    const edit = await accounts.as(owner.appuser).patch(`/v1/account/transaction/${outgoing.transactionKey}`).send({ updatedAmount: -50 });
    const remove = await accounts.as(owner.appuser).delete(`/v1/account/transaction/${outgoing.transactionKey}`);

    expect(edit.status).toBe(409);
    expect(remove.status).toBe(400);
    const read = db.em();
    const rows = await read.find(Transaction, { transactionKey: { $in: [outgoing.transactionKey, incoming.transactionKey] } }, { filters: false });
    expect(rows.map((row) => row.settlementAmount).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([-100, 100]);
    expect(rows.every((row) => row.deletedAt == null)).toBe(true);
    expect((await read.findOneOrFail(Account, { accountKey: owner.account.accountKey })).balance).toBe(900);
    expect((await read.findOneOrFail(Account, { accountKey: destination.accountKey })).balance).toBe(150);
  });

  it('creates both sides of a transfer as one linked operation', async () => {
    const owner = await seedHousehold(db.em());
    const destination = await addAccount(db.em(), owner, { balance: 50, name: 'Savings' });
    const category = await addCategory(db.em(), owner, 'Transfer');
    const em = db.em();
    for (const name of ['TRANSFER_OUT', 'TRANSFER_IN']) {
      if (!await em.findOne(TransactionType, { name })) em.create(TransactionType, { displayName: name, name }, { partial: true });
    }
    await em.flush();
    const response = await accounts.as(owner.appuser).post(`/v1/account/${owner.account.accountKey}/transaction`).send({
      categoryId: String(category.categoryKey),
      destinationAccountId: destination.accountKey,
      incomingDescription: `Trasferito da ${owner.account.accountName}`,
      outgoingDescription: 'Trasferito a Savings',
      settlementAmount: '12.99',
      settlementCurrencyId: owner.currency.currencyKey,
      transactionDate: '2026-07-20T12:00:00Z',
      transactionTypeId: (await db.em().findOneOrFail(TransactionType, { name: 'TRANSFER_OUT' })).transactionTypeKey,
    });

    expect(response.status).toBe(201);
    const rows = await db.em().find(Transaction, { accountKey: { accountKey: { $in: [owner.account.accountKey, destination.accountKey] } } }, { filters: false, populate: ['transactionTypeKey', 'transferCounterpartKey'] });
    expect(rows).toHaveLength(2);
    const outgoing = rows.find((row) => row.accountKey?.accountKey === owner.account.accountKey);
    const incoming = rows.find((row) => row.accountKey?.accountKey === destination.accountKey);
    if (!outgoing || !incoming) throw new Error('Transfer movements not found');
    expect(outgoing).toMatchObject({ description: 'Trasferito a Savings', settlementAmount: -12.99, transactionTypeKey: { name: 'TRANSFER_OUT' } });
    expect(incoming).toMatchObject({ settlementAmount: 12.99, transactionTypeKey: { name: 'TRANSFER_IN' } });
    expect(outgoing.transferCounterpartKey?.transactionKey).toBe(incoming.transactionKey);
    expect(incoming.transferCounterpartKey?.transactionKey).toBe(outgoing.transactionKey);
    expect(await categoryOf(outgoing)).toHaveLength(1);
    expect(await categoryOf(incoming)).toHaveLength(1);
    const read = db.em();
    expect((await read.findOneOrFail(Account, { accountKey: owner.account.accountKey }, { filters: false })).balance).toBe(987.01);
    expect((await read.findOneOrFail(Account, { accountKey: destination.accountKey }, { filters: false })).balance).toBe(62.99);
    const ledger = await accounts.as(owner.appuser).get('/v1/account/transaction');
    expect(ledger.status).toBe(200);
    expect(ledger.body.transactions).toHaveLength(2);
    const summary = await accounts.as(owner.appuser).get('/v1/account/transaction?excludeTransfers=true');
    expect(summary.status).toBe(200);
    expect(summary.body).toMatchObject({ moneyIn: 0, moneyOut: 0 });
    const date = new Date('2026-07-20T12:00:00Z');
    await addTransaction(db.em(), owner, { amount: 25, date, status: 'BOOKED' });
    await addTransaction(db.em(), owner, { amount: -10, date, status: 'BOOKED' });
    const mixed = await accounts.as(owner.appuser).get('/v1/account/transaction?excludeTransfers=true');
    expect(mixed.status).toBe(200);
    expect(mixed.body).toMatchObject({ moneyIn: 25, moneyOut: 10 });
  });

  it('rolls back the first movement and both balances if the second movement fails', async () => {
      const owner = await seedHousehold(db.em());
      const destination = await addAccount(db.em(), owner, { balance: 50, name: 'Savings' });
      const category = await addCategory(db.em(), owner, 'Transfer');
      const em = db.em();
      for (const name of ['TRANSFER_OUT', 'TRANSFER_IN']) {
        if (!await em.findOne(TransactionType, { name })) em.create(TransactionType, { displayName: name, name }, { partial: true });
      }
      await em.flush();
      const type = await em.findOneOrFail(TransactionType, { name: 'TRANSFER_OUT' });
      // Preserve the original method for the first invocation while failing the second.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const original = TransactionCreationService.prototype.createTransaction;
      let calls = 0;
      const spy = vi.spyOn(TransactionCreationService.prototype, 'createTransaction').mockImplementation(function (this: TransactionCreationService, data) {
        calls += 1;
        if (calls === 2) throw new Error('Second movement failed');
        return original.call(this, data);
      });

      try {
        const response = await accounts.as(owner.appuser).post(`/v1/account/${owner.account.accountKey}/transaction`).send({
          categoryId: String(category.categoryKey),
          destinationAccountId: destination.accountKey,
          incomingDescription: 'Transferred from Everyday',
          outgoingDescription: 'Transferred to Savings',
          settlementAmount: '12.99',
          settlementCurrencyId: owner.currency.currencyKey,
          transactionDate: '2026-07-20T12:00:00Z',
          transactionTypeId: type.transactionTypeKey,
        });
        expect(response.status).toBe(500);
      } finally {
        spy.mockRestore();
      }
      const read = db.em();
      expect(await read.count(Transaction, {}, { filters: false })).toBe(0);
      expect((await read.findOneOrFail(Account, { accountKey: owner.account.accountKey }, { filters: false })).balance).toBe(owner.account.balance);
      expect((await read.findOneOrFail(Account, { accountKey: destination.accountKey }, { filters: false })).balance).toBe(50);
  });

  it('rejects invalid transfer destinations without creating a movement', async () => {
    const owner = await seedHousehold(db.em());
    const foreign = await seedHousehold(db.em());
    const dollars = await currencyFor(db.em(), 'USD');
    const differentCurrency = await addAccount(db.em(), owner, { currency: dollars });
    const privateAccount = await addAccount(db.em(), owner, { isPrivate: true });
    const closedEm = db.em();
    const closedAccount = await addAccount(closedEm, owner);
    closedAccount.closed = true;
    await closedEm.flush();
    const category = await addCategory(db.em(), owner, 'Transfer');
    const em = db.em();
    const type = (await em.findOne(TransactionType, { name: 'TRANSFER_OUT' })) ?? em.create(TransactionType, { displayName: 'Transfer out', name: 'TRANSFER_OUT' }, { partial: true });
    await em.flush();
    for (const [destinationAccountId, status] of [
      [owner.account.accountKey, 400],
      [foreign.account.accountKey, 404],
      [differentCurrency.accountKey, 400],
      [privateAccount.accountKey, 400],
      [closedAccount.accountKey, 400],
    ]) {
      const response = await accounts.as(owner.appuser).post(`/v1/account/${owner.account.accountKey}/transaction`).send({
        categoryId: String(category.categoryKey), destinationAccountId,
        incomingDescription: 'Transferred from source', outgoingDescription: 'Transferred to destination',
        settlementAmount: '12.99', settlementCurrencyId: owner.currency.currencyKey,
        transactionDate: '2026-07-20T12:00:00Z', transactionTypeId: type.transactionTypeKey,
      });
      expect(response.status).toBe(status);
    }
    expect(await db.em().count(Transaction, {}, { filters: false })).toBe(0);
  });

  it('creates and categorizes a manual transaction without inventing a merchant', async () => {
    const owner = await seedHousehold(db.em());
    const category = await addCategory(db.em(), owner, 'Fuel');
    const response = await accounts.as(owner.appuser).post(`/v1/account/${owner.account.accountKey}/transaction`).send({
      categoryId: String(category.categoryKey),
      description: 'Fuel purchase',
      settlementAmount: 12.99,
      settlementCurrencyId: owner.currency.currencyKey,
      transactionDate: '2026-07-20T12:00:00Z',
      transactionTypeId: owner.types.cardPayment.transactionTypeKey,
    });
    expect(response.status).toBe(201);
    const created = await db.em().findOneOrFail(Transaction, { accountKey: owner.account }, { filters: false, orderBy: { transactionKey: 'DESC' } });
    expect(created.transactionMerchantKey).toBeNull();
    expect(created.merchantEditedByUser).toBe(false);
    expect(await categoryOf(created)).toEqual([expect.objectContaining({ categoryKey: expect.objectContaining({ categoryKey: category.categoryKey }) })]);
  });

  async function history(household: Household, transaction: Transaction): Promise<HistoryEntry[]> {
    const response = await accounts.as(household.appuser).get(`/v1/account/transaction/${transaction.transactionKey}/history`);
    expect(response.status).toBe(200);
    return response.body.history as HistoryEntry[];
  }

  it('categorizes an uncategorized entry by the rule, and its history names the rule', async () => {
    const owner = await seedHousehold(db.em());
    const streaming = await addCategory(db.em(), owner, 'Streaming');
    const rule = await addRule(owner, owner.appuser, 'Streaming services', [{ categoryId: streaming.categoryKey, type: 'set_category' }]);

    const created = await enter(owner);

    expect(await categoryOf(created)).toEqual([expect.objectContaining({ categoryKey: expect.objectContaining({ categoryKey: streaming.categoryKey }), source: Source.RULE })]);
    const entries = await history(owner, created);
    expect(entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ actorType: 'user', eventType: 'created' }),
      expect.objectContaining({ actorType: 'system', eventType: 'categorized', rules: [{ name: 'Streaming services', ruleKey: rule.ruleKey }], source: 'rule' }),
    ]));
  });

  it('keeps the category, description and merchant the person chose, and applies the rest of the rule', async () => {
    const owner = await seedHousehold(db.em());
    const chosen = await addCategory(db.em(), owner, 'Chosen');
    const streaming = await addCategory(db.em(), owner, 'Streaming');
    await addRule(owner, owner.appuser, 'Rename', [{ categoryId: streaming.categoryKey, type: 'set_category' }, { type: 'set_description', value: 'Renamed' }, { merchantName: 'Renamed', type: 'set_merchant' }, { type: 'set_notes', value: 'from a rule' }]);

    const created = await enter(owner, { categoryId: chosen.categoryKey, description: 'My Netflix' });

    expect(await categoryOf(created)).toEqual([expect.objectContaining({ categoryKey: expect.objectContaining({ categoryKey: chosen.categoryKey }) })]);
    const stored = await db.em().findOneOrFail(Transaction, { transactionKey: created.transactionKey }, { filters: false, populate: ['transactionMerchantKey'] });
    expect(stored).toMatchObject({ categorizationReason: 'user_edit', description: 'My Netflix', notes: 'from a rule' });
    expect(stored.transactionMerchantKey?.name).toBe('Netflix');
  });

  it('never applies the partner\'s rule to an entry on the owner\'s private account, nor another household\'s rule', async () => {
    const owner = await seedHousehold(db.em());
    const partner = await addPartner(db.em(), owner);
    const privateAccount = await addAccount(db.em(), owner, { isPrivate: true });
    const neighbour = await seedHousehold(db.em());
    await addRule(owner, partner, 'Partner', [{ type: 'set_notes', value: 'partner rule' }]);
    await addRule(neighbour, neighbour.appuser, 'Neighbour', [{ type: 'hide' }]);

    const shared = await enter(owner);
    const secret = await enter(owner, { account: privateAccount });

    expect(await db.em().findOneOrFail(Transaction, { transactionKey: shared.transactionKey }, { filters: false })).toMatchObject({ hidden: false, notes: 'partner rule' });
    expect(await db.em().findOneOrFail(Transaction, { transactionKey: secret.transactionKey }, { filters: false })).toMatchObject({ hidden: false, notes: null });
    expect((await history(owner, secret)).filter((entry) => entry.source === 'rule')).toEqual([]);
  });

  it('still names a rule deleted since in the history', async () => {
    const owner = await seedHousehold(db.em());
    const rule = await addRule(owner, owner.appuser, 'Old rule', [{ type: 'set_notes', value: 'from a rule' }]);
    const created = await enter(owner);
    await db.em().nativeUpdate(Rule, { ruleKey: rule.ruleKey }, { deletedAt: new Date() });

    const entries = await history(owner, created);

    expect(entries.find((entry) => entry.source === 'rule')).toMatchObject({ rules: [{ name: 'Old rule', ruleKey: rule.ruleKey }] });
  });
});
