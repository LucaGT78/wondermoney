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
