import type { Lang } from "@/lib/i18nLocale";
import { formatMoney } from "@/lib/numberFormat";

/**
 * How a trip's total is split, in the page's language: "2 × 36,13 € + 1 × 36,12 €", the number
 * of travellers paying each amount, largest amount first (the order `splitEvenly` returns).
 */
export function formatShares(lang: Lang, shares: readonly number[]): string {
  const counts = new Map<number, number>();
  for (const share of shares) counts.set(share, (counts.get(share) ?? 0) + 1);
  return [...counts]
    .map(([amount, count]) => `${count} × ${formatMoney(lang, amount, { decimals: 2 })}`)
    .join(" + ");
}
