import type { Account } from '@entity/Account';
import type { BankProviderTransaction } from '@service/bank-providers/types';

/**
 * The date a synced transaction is stored and shown with.
 *
 * A bank row can carry three dates. In Enable Banking's terms
 * (https://enablebanking.com/docs/api/reference/#transaction): `booking_date`, "the date at which
 * the transaction has been recorded on books"; `value_date`, the date funds become, or cease to be,
 * available; and `transaction_date`, which is "for card transaction: date of the transaction", "for
 * credit transfer: acquiring date of the transaction" and "for direct debit: receiving date of the
 * transaction".
 *
 * - **Any account but a credit card:** the booking date, then the value date, then the transaction
 *   date (a pending row with neither of the others yet). Unchanged since the first bank sync.
 * - **A credit-card account:** the transaction date, the day of the purchase, which is what the
 *   card's statement lists and what decides which statement a purchase belongs to. A card's booking
 *   date is when the bank put the row on its books, which can be days later, the statement date, or,
 *   at some banks, the day the rows are read, so it moves forward on every sync. Without a
 *   transaction date the earlier of the booking and value dates stands in: nothing on a card is
 *   booked or settled before it happened.
 *
 * The date is no part of a row's identity (`buildStableId` hashes the dates the bank sent, never this
 * choice: on a card account the transaction date, elsewhere the booking and value dates), so re-dating
 * a stored row never re-keys it, and the sync rewrites a stored row's date from the bank on every
 * fetch: synced dates cannot be edited by a user (`canEditTransactionDate`), so there is no user date
 * to keep.
 */
export type SyncedDateFields = Pick<BankProviderTransaction, 'bookingDate' | 'transactionDate' | 'valueDate'>;

/** Whether an account dates its synced rows by the card operation: an account typed as a credit card. */
export function isCardAccount(account: Pick<Account, 'accountTypeKey'>): boolean {
  return (account.accountTypeKey as undefined | { description?: string })?.description === 'CREDIT_CARD';
}

/** See the module docblock. An unparseable or missing date is an invalid `Date`, which the sync refuses. */
export function syncedTransactionDate(row: SyncedDateFields, { card }: { card: boolean }): Date {
  if (!card) return new Date(row.bookingDate ?? row.valueDate ?? row.transactionDate ?? '');
  const operation = validDate(row.transactionDate);
  if (operation) return operation;
  const settled = [validDate(row.bookingDate), validDate(row.valueDate)].filter((date): date is Date => date !== undefined);
  return settled.length > 0 ? new Date(Math.min(...settled.map((date) => date.getTime()))) : new Date(Number.NaN);
}

/**
 * Every date a stored copy of `row` may carry: the current rule's, and on a card account also the
 * booking-first date the sync stored before card rows were dated by the operation. Used only to
 * recognise a stored row as the same transaction, never to choose a date.
 */
export function syncedTransactionDates(row: SyncedDateFields, { card }: { card: boolean }): Date[] {
  const dates = [syncedTransactionDate(row, { card }), ...(card ? [syncedTransactionDate(row, { card: false })] : [])].filter((date) => !Number.isNaN(date.getTime()));
  return dates.filter((date, index) => dates.findIndex((other) => other.getTime() === date.getTime()) === index);
}

function validDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
