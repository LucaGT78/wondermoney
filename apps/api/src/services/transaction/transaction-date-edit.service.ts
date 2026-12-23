import type { EntityManager } from '@mikro-orm/core';

import type { Account } from '@entity/Account';
import { LoanRepaymentLink } from '@entity/LoanRepaymentLink';
import { FxStatus, type Transaction } from '@entity/Transaction';
import { TransactionAuditActorType, TransactionAuditEventType } from '@entity/TransactionAuditLog';
import { convertWithStatus, rateScope } from '@service/currency/exchange-rate';
import { BadRequestError } from '@utils/errors';

import { accumulateChain, isBankLinkedAccount, loadChainRows, recalculateChainFromAccountBalance, wholeChainOpening } from './balance-chain.service';
import { TransactionAuditService } from './transaction-audit.service';
import { isBankSyncedTransaction } from './transaction-deletion.service';
import { reconcileTransfers } from './transfer-matching.service';

/** Manual rows and linked file-imported transfers can move; bank-synced dates cannot. */
export function canEditTransactionDate(row: Pick<Transaction, 'accountKey' | 'descriptionDirty' | 'enableBankingTransactionId' | 'externalTransactionId' | 'nordigenInternalTransactionId' | 'transactionDate' | 'transferCounterpartKey'>): boolean {
  if (row.accountKey == null || row.transactionDate == null || isBankSyncedTransaction(row)) return false;
  return row.transferCounterpartKey != null || (row.externalTransactionId == null && row.nordigenInternalTransactionId == null && row.descriptionDirty == null);
}

/** Called in the transaction that owns the account and transaction row locks. */
export async function editTransactionDate(em: EntityManager, input: { account: Account; actorKey: number; date: Date; deferTransferMatching?: boolean; row: Transaction; tenantKey: number }): Promise<void> {
  const { account, actorKey, date, row, tenantKey } = input;
  const previous = row.transactionDate;
  if (!previous || !canEditTransactionDate(row)) throw new BadRequestError('Only manual transactions can change date');
  if (previous.getTime() === date.getTime()) return;

  // Capture the opening before changing the FX amount or moving the row. The manual
  // account's tail can change in the owner's currency if the new day has a different rate.
  const bankLinked = isBankLinkedAccount(account);
  const opening = bankLinked ? null : wholeChainOpening(account, await loadChainRows(em, account, { transactionDate: { $ne: null } }));
  // Keep the original ingest fingerprint. Some older statement rows have no separate file ID.
  row.transactionDate = date;
  if (row.settlementAmount != null && row.settlementCurrencyKey && row.appuserCurrencyKey) {
    const converted = await convertWithStatus(em, row.settlementAmount, row.settlementCurrencyKey, row.appuserCurrencyKey, date, rateScope(tenantKey));
    row.appuserSettlementAmount = converted.amount;
    row.appuserCurrencyExchangeRate = converted.rate ?? undefined;
    row.fxStatus = converted.fxStatus;
  }
  const repayments = await em.find(LoanRepaymentLink, { deletedAt: null, tenantKey: { tenantKey }, transactionKey: row });
  for (const repayment of repayments) repayment.paymentDate = date;
  await em.flush();

  if (bankLinked) {
    await recalculateChainFromAccountBalance(em, account);
  } else if (opening) {
    const rows = await loadChainRows(em, account, { transactionDate: { $ne: null } });
    const tail = accumulateChain(rows, opening);
    account.balance = tail.balance;
    account.appuserCurrencyBalance = tail.appuserCurrencyBalance;
    if (tail.appuserCurrencyBalance === null) account.fxStatus = FxStatus.MISSING;
  }

  await TransactionAuditService.log(em, {
    accountKey: account.accountKey,
    actorAppuserKey: actorKey,
    actorType: TransactionAuditActorType.USER,
    appuserKey: row.appuserKey?.appuserKey ?? actorKey,
    changes: { transactionDate: { from: previous.toISOString(), to: date.toISOString() } },
    eventType: TransactionAuditEventType.USER_EDIT,
    source: 'transaction-date-edit',
    tenantKey,
    transactionKey: row.transactionKey,
  }, { flush: false });
  if (!input.deferTransferMatching) await reconcileTransfers(em, { actorType: TransactionAuditActorType.SYSTEM, apply: true, from: date < previous ? date : previous, source: 'transfer-matching', tenantKey });
}
