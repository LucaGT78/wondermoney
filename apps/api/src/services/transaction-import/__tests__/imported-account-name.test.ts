import { describe, expect, it } from 'vitest';

import { SupportedLanguages } from '@entity/Appuser';

import { importedAccountName } from '../imported-account-name';

/*
 * A file can name one of its accounts with nothing but spaces. The account an import creates for it
 * still gets a name the person can tell apart: the file's, else "Imported account" in their language.
 */
describe('the name of an account an import creates', () => {
  it('is the file\'s account label, trimmed', () => {
    expect(importedAccountName('  Savings  ', { fileName: 'budget.csv', language: SupportedLanguages.EN })).toBe('Savings');
  });

  it.each(['', '   ', '\t\n'])('is the file\'s name without its extension when the label %j has no text', (label) => {
    expect(importedAccountName(label, { fileName: 'Joint budget.csv', language: SupportedLanguages.EN })).toBe('Joint budget');
  });

  it('keeps a file name that is only an extension, or has none, whole', () => {
    expect(importedAccountName(' ', { fileName: '.qif', language: SupportedLanguages.EN })).toBe('.qif');
    expect(importedAccountName(' ', { fileName: 'statement', language: SupportedLanguages.EN })).toBe('statement');
  });

  it('is "Imported account" in the person\'s language when the file has no name either', () => {
    const english = importedAccountName(' ', { fileName: undefined, language: SupportedLanguages.EN });
    const portuguese = importedAccountName(' ', { fileName: undefined, language: SupportedLanguages.PT });

    expect(english.trim()).not.toBe('');
    expect(portuguese.trim()).not.toBe('');
    expect(portuguese).not.toBe(english);
  });

  it('fits the account name column', () => {
    expect(importedAccountName('x'.repeat(300), { fileName: undefined, language: SupportedLanguages.EN })).toHaveLength(255);
    expect(importedAccountName(' ', { fileName: `${'y'.repeat(300)}.csv`, language: SupportedLanguages.EN })).toHaveLength(255);
  });
});
