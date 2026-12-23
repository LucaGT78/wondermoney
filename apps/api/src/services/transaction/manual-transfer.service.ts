import { LockMode } from '@mikro-orm/core';
import type { EntityManager } from '@mikro-orm/postgresql';

import { Account } from '@entity/Account';
import { TransactionType } from '@entity/TransactionType';
import { type AccountActor, assertAccountsWritable, loadAccountAudiences } from '@service/account/account-access';
import { BadRequestError, NotFoundError } from '@utils/errors';

import { TransactionCreationService } from './transaction-creation.service';

interface ManualTransferInput {
  actor: AccountActor;
  categoryId: number;
  destinationAccountId: number;
  incomingDescription: string;
  notes?: null | string;
  outgoingDescription: string;
  settlementAmount: number;
  settlementCurrencyId: number;
  sourceAccountId: number;
  tagIds?: number[];
  transactionDate: Date;
  transactionMerchantId?: null | number;
  transactionMerchantName?: null | string;
}

export async function createManualTransfer(em: EntityManager, input: ManualTransferInput): Promise<void> {
  const { actor, destinationAccountId, sourceAccountId } = input;
  if (sourceAccountId === destinationAccountId) throw new BadRequestError('Transfer accounts must be different');
  if (!(input.settlementAmount > 0)) throw new BadRequestError('Transfer amount must be positive');

  await em.transactional(async (tx) => {
    await assertAccountsWritable(tx, [sourceAccountId, destinationAccountId], actor);
    const accounts: Account[] = [];
    for (const accountKey of [sourceAccountId, destinationAccountId].sort((a, b) => a - b)) {
      const account = await tx.findOne(Account, {
        accountKey, deletedAt: null, tenantKey: { tenantKey: actor.tenantKey },
      }, { lockMode: LockMode.PESSIMISTIC_WRITE, populate: ['currencyKey'], refresh: true });
      if (account) accounts.push(account);
    }
    const source = accounts.find((account) => account.accountKey === sourceAccountId);
    const destination = accounts.find((account) => account.accountKey === destinationAccountId);
    if (!source || !destination) throw new NotFoundError('Account not found');
    if (source.closed || destination.closed) throw new BadRequestError('A closed account cannot be used for a transfer');
    if (source.currencyKey.currencyKey !== destination.currencyKey.currencyKey || source.currencyKey.currencyKey !== input.settlementCurrencyId) {
      throw new BadRequestError('Transfer accounts must have the same currency');
    }
    const audiences = await loadAccountAudiences(tx, [sourceAccountId, destinationAccountId]);
    if (audiences.get(sourceAccountId) !== audiences.get(destinationAccountId)) {
      throw new BadRequestError('Transfer accounts must have the same visibility');
    }
    const types = await tx.find(TransactionType, { name: { $in: ['TRANSFER_IN', 'TRANSFER_OUT'] } });
    const outgoingType = types.find((type) => type.name === 'TRANSFER_OUT');
    const incomingType = types.find((type) => type.name === 'TRANSFER_IN');
    if (!outgoingType || !incomingType) throw new Error('Transfer transaction types are unavailable');

    const creator = new TransactionCreationService(tx, actor);
    const common = {
      appuserKey: actor.appuserKey,
      categoryId: input.categoryId,
      deferRecurringDetection: true,
      deferRules: true,
      enteredByHand: true,
      notes: input.notes,
      settlementAmount: input.settlementAmount,
      settlementCurrencyId: input.settlementCurrencyId,
      tagIds: input.tagIds,
      transactionDate: input.transactionDate,
      transactionMerchantId: input.transactionMerchantId,
      transactionMerchantName: input.transactionMerchantName,
    };
    const outgoing = await creator.createTransaction({
      ...common, accountId: sourceAccountId, description: input.outgoingDescription,
      transactionTypeId: outgoingType.transactionTypeKey,
    });
    const incoming = await creator.createTransaction({
      ...common, accountId: destinationAccountId, description: input.incomingDescription,
      transactionTypeId: incomingType.transactionTypeKey,
    });
    outgoing.transferCounterpartKey = incoming;
    outgoing.transferDestinationAccountKey = destination;
    incoming.transferCounterpartKey = outgoing;
    await tx.flush();
  });
}
