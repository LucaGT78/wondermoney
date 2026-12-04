import { describe, expect, it } from 'vitest';

import { accountNameOrNull, bankAccountName, withAccountNameOrNull } from '@utils/account-name';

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

describe('withAccountNameOrNull', () => {
  it('sends a picked row\'s blank account name as no name', () => {
    expect(withAccountNameOrNull({ accountKey: { accountKey: 7, accountName: '  ' }, transactionKey: 1 })).toEqual({ accountKey: { accountKey: 7, accountName: null }, transactionKey: 1 });
  });

  it('keeps a named account, and a row that carries no account name', () => {
    expect(withAccountNameOrNull({ accountKey: { accountKey: 7, accountName: 'Cash' } })).toEqual({ accountKey: { accountKey: 7, accountName: 'Cash' } });
    expect(withAccountNameOrNull({ accountKey: { accountKey: 7 } })).toEqual({ accountKey: { accountKey: 7 } });
    expect(withAccountNameOrNull({ transactionKey: 1 })).toEqual({ transactionKey: 1 });
  });
});
