import { Big } from 'big.js';

import { big } from '@utils/money';

/**
 * A plan's total in cents: the amount as written, rounded once to the cent, half away from zero
 * (1.005 is 101), the way the amount field rounds what a person types. Never `total * 100`, whose
 * float rounds some halves down (1.005 * 100 is 100.49999…).
 */
export function totalInCents(totalAmount: number): number {
  return Number(big(totalAmount).times(100).round(0, Big.roundHalfUp));
}

/** Whether `totalAmount` gives each of `installmentCount` installments at least one cent. */
export function canSplitInstallments(totalAmount: number, installmentCount: number): boolean {
  return totalInCents(totalAmount) >= installmentCount;
}

/**
 * Splitting a purchase into equal installments.
 *
 * The total is counted in cents. Every installment but the last is the total divided by the count,
 * rounded down to the cent; the last one takes what is left, so the installments always sum to the
 * total exactly and the rounding lands on the last one (100 in 3 is 33.33, 33.33, 33.34).
 */
export function splitInstallmentAmounts(totalAmount: number, installmentCount: number): number[] {
  if (!Number.isInteger(installmentCount) || installmentCount < 1) {
    throw new RangeError(`An installment count must be a positive integer, got ${installmentCount}`);
  }
  const totalCents = totalInCents(totalAmount);
  const baseCents = Math.floor(totalCents / installmentCount);
  if (baseCents < 1) throw new RangeError('Every installment must be at least one cent');
  const lastCents = totalCents - baseCents * (installmentCount - 1);
  return Array.from({ length: installmentCount }, (_, index) => (index === installmentCount - 1 ? lastCents : baseCents) / 100);
}
