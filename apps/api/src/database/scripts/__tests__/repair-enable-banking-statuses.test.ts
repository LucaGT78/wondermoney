import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));

import { addTransaction, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { runStatusRepair } from '@app/database/scripts/repair-enable-banking-statuses';
import { AccountType } from '@entity/AccountType';
import { EnableBankingConnection, EnableBankingConnectionStatus } from '@entity/EnableBankingConnection';
import { EnableBankingCredential } from '@entity/EnableBankingCredential';
import { Transaction } from '@entity/Transaction';
import { buildStableId } from '@service/account/account-initial-sync-transaction.service';
import type { AdaptedTransaction } from '@service/enable-banking/enable-banking-sync-adapter';

/*
 * The status repair re-fetches an account and moves a stored row to the status the bank reports for
 * its id. On a card account an id-less pending row and its booked version share one id, so the repair
 * must read the fetch as the sync does: the booked row stands.
 */

const ACCOUNT_ID = 'acc-card';
const NOW = new Date('2026-12-01T12:00:00Z');
/** One card purchase without bank ids, as the bank lists it booked (`BOOK`) or held (`PDNG`). */
const purchase = (overrides: Partial<AdaptedTransaction> = {}): AdaptedTransaction => ({ bookingDate: '2026-11-28', creditDebitIndicator: 'debit', creditorName: 'Example Grocer', providerStatus: 'BOOK', remittanceInformationUnstructured: 'COMPRA EXAMPLE GROCER', transactionAmount: { amount: '-42.10', currency: 'EUR' }, transactionDate: '2026-11-25', ...overrides });

describe('the Enable Banking status repair on a card account', () => {
  const db = useTestDatabase({ schema: 'migrations' });

  async function linkedCard() {
    const em = db.em();
    const household = await seedHousehold(em);
    const credential = em.create(EnableBankingCredential, { applicationId: `app-${household.appuser.appuserKey}`, appuserKey: household.appuser, encryptionKeyVersion: 1, privateKeyAuthTag: 'tag', privateKeyCiphertext: 'cipher', privateKeyIv: 'iv', tenantKey: household.tenant }, { partial: true });
    const connection = em.create(EnableBankingConnection, { accessValidUntil: new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000), appuserKey: household.appuser, aspspCountry: 'PT', aspspName: 'Bank', enableBankingCredentialKey: credential, sessionId: 'session-1', state: 'state-1', status: EnableBankingConnectionStatus.LINKED, tenantKey: household.tenant }, { partial: true });
    const creditCard = (await em.findOne(AccountType, { description: 'CREDIT_CARD' })) ?? em.create(AccountType, { description: 'CREDIT_CARD' }, { partial: true });
    await em.flush();
    household.account.accountId = ACCOUNT_ID;
    household.account.enableBankingConnectionKey = connection;
    household.account.accountTypeKey = creditCard;
    await em.persist(household.account).flush();
    return { em, household };
  }

  it('leaves a booked card row booked when the bank lists a pending copy beside it', async () => {
    const { em, household } = await linkedCard();
    const stored = await addTransaction(em, household, { amount: -42.1, date: new Date('2026-11-25T00:00:00Z'), enableBankingTransactionId: buildStableId(ACCOUNT_ID, purchase(), 'enable_banking', { card: true }), status: 'BOOKED' });

    const reports = await runStatusRepair(db.orm, { apply: true, days: 90, fetchTransactions: () => Promise.resolve({ transactions: { booked: [purchase()], pending: [purchase({ bookingDate: undefined, providerStatus: 'PDNG' })] } }), now: NOW });

    expect(reports.map((report) => report.changed)).toEqual([0]);
    const row = await db.em().findOneOrFail(Transaction, { transactionKey: stored.transactionKey }, { filters: false, populate: ['transactionStatusKey'] });
    expect(row.transactionStatusKey?.name).toBe('BOOKED');
  });
});
