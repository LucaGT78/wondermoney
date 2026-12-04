import { describe, expect, it } from 'vitest';

import { accountNameOrNull, bankAccountName } from '@utils/account-name';

describe('accountNameOrNull', () => {
  it.each(['', '   ', '\t\n', null, undefined])('reads %j as no name', (name) => {
    expect(accountNameOrNull(name)).toBeNull();
  });

  it('keeps a name as it is stored', () => {
    expect(accountNameOrNull('  Cash  ')).toBe('  Cash  ');
  });
});

describe('bankAccountName', () => {
  it('takes the first candidate with text in it, trimmed', () => {
    expect(bankAccountName('', '  ', null, ' Example Bank ', 'bank-1')).toBe('Example Bank');
  });

  it('gives no name when no candidate has any text', () => {
    expect(bankAccountName('', ' ', null, undefined)).toBeUndefined();
  });
});
