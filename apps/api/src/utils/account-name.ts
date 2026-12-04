/**
 * An account's stored name, or `null` when it has none. A name that is empty or only whitespace
 * counts as missing, so the caller's fallback covers it exactly as it covers `null`.
 */
export function accountNameOrNull(name: null | string | undefined): null | string {
  return name?.trim() ? name : null;
}

/**
 * The name a bank-linked account is saved with: the first candidate that has text in it, trimmed.
 * Banks can send an empty account name; the caller lists the bank's name for the account first and
 * the institution after it. Undefined when none has any text.
 */
export function bankAccountName(...candidates: (null | string | undefined)[]): string | undefined {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

/**
 * A row picked from a transaction (lodash `pick`, which copies the nested objects it builds) with
 * its `accountKey.accountName` read through {@link accountNameOrNull}. Changes the copy in place and
 * returns it; a row without the account's name is returned as it is.
 */
export function withAccountNameOrNull<Row extends object>(row: Row): Row {
  const account = (row as { accountKey?: unknown }).accountKey;
  if (account !== null && typeof account === 'object' && 'accountName' in account) {
    const named = account as { accountName: null | string | undefined };
    named.accountName = accountNameOrNull(named.accountName);
  }
  return row;
}
