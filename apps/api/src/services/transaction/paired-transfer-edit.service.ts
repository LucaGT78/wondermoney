import { type EntityManager, LockMode } from '@mikro-orm/core';

import { HIDDEN_FILTER } from '@app/database/filters/tenant-filter';
import { Account } from '@entity/Account';
import { FxStatus, Transaction } from '@entity/Transaction';
import { TransactionAuditActorType, TransactionAuditEventType } from '@entity/TransactionAuditLog';
import { type AccountActor, assertTransactionsWritable } from '@service/account/account-access';
import { convertWithStatus, rateScope } from '@service/currency/exchange-rate';
import { BadRequestError, ConflictError, NotFoundError } from '@utils/errors';
import { moneyEquals, roundMoney } from '@utils/money';

import { recalculateChainFromAccountBalance } from './balance-chain.service';
import { TransactionAuditService } from './transaction-audit.service';
import { canEditTransactionDate, editTransactionDate } from './transaction-date-edit.service';
import { isBankSyncedTransaction } from './transaction-deletion.service';
import { reconcileSplitsWithAmount } from './transaction-split.service';

interface PairedTransferEdit {
  actor: AccountActor;
  amount?: number;
  date?: Date;
  transactionKey: number;
}

/** Edit both accounts under ordered locks; a changed or inaccessible pair is never edited halfway. */
export async function editPairedTransfer(em: EntityManager, input: PairedTransferEdit): Promise<void> {
  const { actor, transactionKey } = input;
  await em.transactional(async (tx) => {
    const source = await tx.findOne(Transaction, { deletedAt: null, tenantKey: { tenantKey: actor.tenantKey }, transactionKey }, {
      filters: { [HIDDEN_FILTER]: false }, populate: ['accountKey'],
    });
    const partnerKey = source?.transferCounterpartKey?.transactionKey;
    if (!source || partnerKey == null) throw new ConflictError('Transfer changed; try again');
    const partner = await tx.findOne(Transaction, { deletedAt: null, tenantKey: { tenantKey: actor.tenantKey }, transactionKey: partnerKey }, {
      filters: { [HIDDEN_FILTER]: false }, populate: ['accountKey'],
    });
    if (!partner || partner.transferCounterpartKey?.transactionKey !== transactionKey) throw new ConflictError('Transfer counterpart is unavailable');
    await assertTransactionsWritable(tx, [source, partner], actor);
    if (!source.accountKey || !partner.accountKey || source.accountKey.accountKey === partner.accountKey.accountKey) throw new ConflictError('Transfer accounts are unavailable');

    const accountKeys = [source.accountKey.accountKey, partner.accountKey.accountKey].sort((a, b) => a - b);
    const accounts = new Map<number, Account>();
    for (const accountKey of accountKeys) {
      const account = await tx.findOne(Account, { accountKey, deletedAt: null, tenantKey: { tenantKey: actor.tenantKey } }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
      if (!account) throw new NotFoundError('Account not found');
      accounts.set(accountKey, account);
    }
    const rows = await tx.find(Transaction, { deletedAt: null, tenantKey: { tenantKey: actor.tenantKey }, transactionKey: { $in: [transactionKey, partnerKey] } }, {
      filters: { [HIDDEN_FILTER]: false }, lockMode: LockMode.PESSIMISTIC_WRITE,
      orderBy: { transactionKey: 'ASC' }, populate: ['accountKey', 'settlementCurrencyKey', 'appuserCurrencyKey', 'transactionTypeKey'], refresh: true,
    });
    const first = rows.find((row) => row.transactionKey === transactionKey);
    const second = rows.find((row) => row.transactionKey === partnerKey);
    if (!first || !second || first.transferCounterpartKey?.transactionKey !== partnerKey || second.transferCounterpartKey?.transactionKey !== transactionKey) throw new ConflictError('Transfer changed; try again');
    await assertTransactionsWritable(tx, rows, actor);
    if (rows.some(isBankSyncedTransaction)) throw new ConflictError('Bank-synced transfer rows cannot be edited together');
    if (!first.accountKey || !second.accountKey || !accounts.has(first.accountKey.accountKey) || !accounts.has(second.accountKey.accountKey)) throw new ConflictError('Transfer accounts changed; try again');
    if (!first.settlementCurrencyKey || first.settlementCurrencyKey.currencyKey !== second.settlementCurrencyKey?.currencyKey
      || first.settlementAmount == null || second.settlementAmount == null || !moneyEquals(first.settlementAmount, -second.settlementAmount)
      || first.settlementAmount === 0 || first.transactionTypeKey?.name !== (first.settlementAmount < 0 ? 'TRANSFER_OUT' : 'TRANSFER_IN')
      || second.transactionTypeKey?.name !== (second.settlementAmount < 0 ? 'TRANSFER_OUT' : 'TRANSFER_IN')) throw new ConflictError('Transfer amounts or currencies do not match');
    const roundedAmount = input.amount === undefined ? undefined : roundMoney(input.amount);
    if (roundedAmount !== undefined && (roundedAmount === 0 || Math.sign(roundedAmount) !== Math.sign(first.settlementAmount))) throw new BadRequestError('Transfer amount must keep its direction and be nonzero');
    if (input.date && rows.some((row) => !canEditTransactionDate(row))) throw new BadRequestError('Transfer dates cannot be edited');

    for (const row of [first, second]) {
      const account = row.accountKey ? accounts.get(row.accountKey.accountKey) : undefined;
      if (!account) throw new ConflictError('Transfer accounts changed; try again');
      const nextAmount = row === first ? roundedAmount : roundedAmount === undefined ? undefined : -roundedAmount;
      if (nextAmount !== undefined && !moneyEquals(nextAmount, row.settlementAmount)) {
        const previous = { appuserSettlementAmount: row.appuserSettlementAmount, settlementAmount: row.settlementAmount };
        const before = { appuserCurrencyBalance: row.appuserCurrencyBalance, balance: row.balance, editedSettlementAmount: row.editedSettlementAmount };
        if (!row.settlementCurrencyKey || !row.appuserCurrencyKey) throw new ConflictError('Transaction currencies are unavailable');
        row.uneditedSettlementAmount ??= row.settlementAmount;
        row.editedSettlementAmount = nextAmount;
        row.settlementAmount = nextAmount;
        const converted = await convertWithStatus(tx, nextAmount, row.settlementCurrencyKey, row.appuserCurrencyKey, row.transactionDate ?? new Date(), rateScope(actor.tenantKey));
        row.appuserSettlementAmount = converted.amount;
        row.appuserCurrencyExchangeRate = converted.rate ?? undefined;
        row.fxStatus = converted.fxStatus;
        const { tail } = await recalculateChainFromAccountBalance(tx, account, { previous, transactionKey: row.transactionKey });
        if (tail) {
          account.balance = tail.balance;
          account.appuserCurrencyBalance = tail.appuserCurrencyBalance;
          if (tail.appuserCurrencyBalance === null) account.fxStatus = FxStatus.MISSING;
        }
        await reconcileSplitsWithAmount(tx, row, { actorAppuserKey: actor.appuserKey, actorType: TransactionAuditActorType.USER, source: 'transaction-amount-edit' });
        await TransactionAuditService.log(tx, {
          accountKey: account.accountKey, actorAppuserKey: actor.appuserKey, actorType: TransactionAuditActorType.USER,
          appuserKey: row.appuserKey?.appuserKey ?? actor.appuserKey,
          changes: {
            appuserCurrencyBalance: { from: before.appuserCurrencyBalance, to: row.appuserCurrencyBalance },
            balance: { from: before.balance, to: row.balance },
            editedSettlementAmount: { from: before.editedSettlementAmount, to: row.editedSettlementAmount },
            settlementAmount: { from: previous.settlementAmount ?? null, to: row.settlementAmount },
          },
          eventType: TransactionAuditEventType.USER_EDIT, source: 'transaction-amount-edit', tenantKey: actor.tenantKey, transactionKey: row.transactionKey,
        }, { flush: false });
      }
      if (input.date) await editTransactionDate(tx, { account, actorKey: actor.appuserKey, date: input.date, deferTransferMatching: true, row, tenantKey: actor.tenantKey });
    }
  });
}
