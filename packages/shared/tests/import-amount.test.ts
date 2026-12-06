import { describe, expect, it } from 'vitest';

import { fileDecimalSeparator, parseImportAmount } from '../lib/import/amount';

/*
 * Some exporters pad an amount: zeros before its first digit, or a decimal separator with no
 * decimals after it. Padding never changes the amount; an amount only a separator could settle
 * is still refused.
 */
describe('reading a padded amount', () => {
  it('reads zeros before the first digit and a trailing separator as the amount they pad', () => {
    expect(parseImportAmount('100.', '.')).toBe(100);
    expect(parseImportAmount('12,', ',')).toBe(12);
    expect(parseImportAmount('00001,234.56', '.')).toBe(1234.56);
    expect(parseImportAmount('-0001,234.56', '.')).toBe(-1234.56);
    expect(parseImportAmount('-0,50', ',')).toBe(-0.5);
    expect(parseImportAmount('000', '.')).toBe(0);
  });

  it('still refuses an amount only a separator could settle', () => {
    expect(parseImportAmount('0001.234', undefined)).toBeUndefined();
  });

  it('decides the file\'s separator from padded amounts too', () => {
    expect(fileDecimalSeparator(['00001,234.56'], undefined)).toBe('.');
  });
});
