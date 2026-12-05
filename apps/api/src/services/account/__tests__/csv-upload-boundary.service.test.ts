import { describe, expect, it, vi } from 'vitest';

import { columnName, exportedStatementXlsx, handWrittenXlsx, STATEMENT_CELLS } from '@app/__tests__/__helpers__/xlsx-fixtures';
import {
  assertCsvTextLimits,
  buildCsvObjectKey,
  DEFAULT_CSV_UPLOAD_LIMITS,
  getLimitedCsvObjectBuffer,
  getLimitedCsvObjectText,
  parseCsvRows,
  parseSpreadsheetRows,
  SPREADSHEET_PARSE_BOUND_MESSAGE,
  SPREADSHEET_PARSE_SLOTS,
  SpreadsheetBusyError,
  validateCsvObjectKey,
} from '@service/account/csv-upload-boundary.service';

describe('csv upload boundary service', () => {
  it('builds csv object keys that pass shared validation from unsafe display names', () => {
    const accountKey = buildCsvObjectKey({ maxLength: 170, name: 'NORD LB Demo Bank', prefix: 'account-123-', uniqueId: 'upload-id' });
    const portfolioKey = buildCsvObjectKey({ maxLength: 200, name: 'Sparkasse Feldkirchen Kärnten', prefix: 'portfolio-7-', uniqueId: 'upload-id' });
    const sanitizedKey = buildCsvObjectKey({ maxLength: 200, name: 'bad:/\x01name\x1F\x7F', prefix: 'portfolio-7-', uniqueId: 'upload-id' });

    expect(accountKey).toBe('account-123-NORD LB Demo Bank-upload-id.csv');
    expect(validateCsvObjectKey({ key: accountKey, maxLength: 170, prefix: 'account-123-' })).toBe(true);
    expect(validateCsvObjectKey({ key: portfolioKey, maxLength: 200, prefix: 'portfolio-7-' })).toBe(true);
    expect(sanitizedKey).toBe('portfolio-7-bad___name__-upload-id.csv');
    expect(validateCsvObjectKey({ key: sanitizedKey, maxLength: 200, prefix: 'portfolio-7-' })).toBe(true);
  });

  it('validates csv object keys with domain prefix and safe characters', () => {
    expect(validateCsvObjectKey({ key: 'account-123-bank-name-id.csv', maxLength: 170, prefix: 'account-123-' })).toBe(true);
    expect(validateCsvObjectKey({ key: 'portfolio-7-broker_id.abc-123.csv', maxLength: 200, prefix: 'portfolio-7-' })).toBe(true);

    expect(validateCsvObjectKey({ key: 'other-123-bank-name-id.csv', maxLength: 170, prefix: 'account-123-' })).toBe(false);
    expect(validateCsvObjectKey({ key: 'account-123-bank-name-id.txt', maxLength: 170, prefix: 'account-123-' })).toBe(false);
    expect(validateCsvObjectKey({ key: `account-123-${'x'.repeat(160)}.csv`, maxLength: 170, prefix: 'account-123-' })).toBe(false);
  });

  it('rejects path separators, control characters, and colon in csv object keys', () => {
    const prefix = 'portfolio-7-';
    const invalidKeys = [
      'portfolio-7-folder/file.csv',
      'portfolio-7-folder\\file.csv',
      'portfolio-7-broker:file.csv',
      'portfolio-7-broker\0file.csv',
      'portfolio-7-broker\x01file.csv',
      'portfolio-7-broker\x1Ffile.csv',
      'portfolio-7-broker\x7Ffile.csv',
      'portfolio-7-broker\rfile.csv',
      'portfolio-7-broker\nfile.csv',
      'portfolio-7-broker\tfile.csv',
    ];

    for (const key of invalidKeys) {
      expect(validateCsvObjectKey({ key, maxLength: 200, prefix })).toBe(false);
    }
  });

  it('rejects oversized csv objects before downloading the body', async () => {
    const getObjectText = vi.fn();

    await expect(
      getLimitedCsvObjectText(
        { bucket: 'bucket', key: 'key.csv' },
        {
          getObjectSize: vi.fn().mockResolvedValue(DEFAULT_CSV_UPLOAD_LIMITS.maxBytes + 1),
          getObjectText,
        },
      ),
    ).rejects.toThrow('CSV object exceeds max size');

    expect(getObjectText).not.toHaveBeenCalled();
  });

  it('rejects csv text that exceeds byte limits after download', async () => {
    await expect(
      getLimitedCsvObjectText(
        { bucket: 'bucket', key: 'key.csv' },
        {
          getObjectSize: vi.fn().mockResolvedValue(DEFAULT_CSV_UPLOAD_LIMITS.maxBytes),
          getObjectText: vi.fn().mockResolvedValue('x'.repeat(DEFAULT_CSV_UPLOAD_LIMITS.maxBytes + 1)),
        },
      ),
    ).rejects.toThrow('CSV object exceeds max size');
  });

  it('rejects oversized csv objects before downloading the buffer', async () => {
    const getObjectBuffer = vi.fn();

    await expect(
      getLimitedCsvObjectBuffer(
        { bucket: 'bucket', key: 'key.csv' },
        {
          getObjectBuffer,
          getObjectSize: vi.fn().mockResolvedValue(DEFAULT_CSV_UPLOAD_LIMITS.maxBytes + 1),
        },
      ),
    ).rejects.toThrow('CSV object exceeds max size');

    expect(getObjectBuffer).not.toHaveBeenCalled();
  });

  it('rejects oversized csv buffers after download', async () => {
    await expect(
      getLimitedCsvObjectBuffer(
        { bucket: 'bucket', key: 'key.csv' },
        {
          getObjectBuffer: vi.fn().mockResolvedValue(Buffer.alloc(DEFAULT_CSV_UPLOAD_LIMITS.maxBytes + 1)),
          getObjectSize: vi.fn().mockResolvedValue(DEFAULT_CSV_UPLOAD_LIMITS.maxBytes),
        },
      ),
    ).rejects.toThrow('CSV object exceeds max size');
  });

  it('enforces csv text limits before parsing rows', () => {
    expect(() => { assertCsvTextLimits(''); }).not.toThrow();
    expect(() => { assertCsvTextLimits('a\nb'); }).not.toThrow();
    expect(() => { assertCsvTextLimits('a\nb\n'); }).not.toThrow();
    expect(() => { assertCsvTextLimits('a,"b\nc"\nd'); }).not.toThrow();
    expect(() => { assertCsvTextLimits(Array.from({ length: DEFAULT_CSV_UPLOAD_LIMITS.maxRows }, () => '1').join('\n') + '\n'); }).not.toThrow();
    expect(() => { assertCsvTextLimits(`a\n${Array.from({ length: DEFAULT_CSV_UPLOAD_LIMITS.maxRows }, () => '1').join('\n')}`); }).toThrow('CSV exceeds max row count');
    expect(() => { assertCsvTextLimits(Array.from({ length: DEFAULT_CSV_UPLOAD_LIMITS.maxRows + 1 }, () => '1').join('\n')); }).toThrow('CSV exceeds max row count');
    expect(() => { assertCsvTextLimits(`${Array.from({ length: DEFAULT_CSV_UPLOAD_LIMITS.maxColumns + 1 }, (_, index) => `c${index}`).join(',')}\n1`); }).toThrow('CSV exceeds max column count');
    expect(() => { assertCsvTextLimits(`a\n${'x'.repeat(DEFAULT_CSV_UPLOAD_LIMITS.maxFieldLength + 1)}`); }).toThrow('CSV field exceeds max length');
  });

  it('parses csv rows with shared parser options', () => {
    const rows = parseCsvRows<{ amount: string; description: string }>('amount,description\n10,"Shop, Inc."');

    expect(rows).toEqual([{ amount: '10', description: 'Shop, Inc.' }]);
  });

  it('parses a bank export: header row as keys, trimmed cells, quoted newlines, blank lines skipped', () => {
    const csv = 'date , amount,description\r\n2026-01-02, -12.50 ,"Coffee\nshop"\r\n\r\n2026-01-03,100,"Salary, ACME"\r\n';

    expect(parseCsvRows<Record<string, string>>(csv)).toEqual([
      { amount: '-12.50', date: '2026-01-02', description: 'Coffee\nshop' },
      { amount: '100', date: '2026-01-03', description: 'Salary, ACME' },
    ]);
  });

  it('rejects a row whose column count does not match the header', () => {
    expect(() => parseCsvRows('a,b\n1,2,3')).toThrow();
  });

  it('holds a spreadsheet to the row and column limits it is given, refusing it with the error a CSV gets', async () => {
    const upload = handWrittenXlsx({ cells: STATEMENT_CELLS });

    await expect(parseSpreadsheetRows(upload, { maxRows: 1 })).rejects.toThrow('CSV exceeds max row count of 1');
    await expect(parseSpreadsheetRows(upload, { maxColumns: 2 })).rejects.toThrow('CSV exceeds max column count of 2');
    expect(() => { assertCsvTextLimits('Date,Description,Amount\n02/01/2026,Coffee,-2.4', { maxRows: 1 }); }).toThrow('CSV exceeds max row count of 1');
    await expect(parseSpreadsheetRows(upload, { maxColumns: 3, maxRows: 2 })).resolves.toEqual([['Date', 'Description', 'Amount'], ['02/01/2026', 'Coffee', -2.4]]);
  });

  // The read runs in a worker with a deadline and a heap limit, for whatever the reader's own
  // checks let through.
  it('stops a spreadsheet read that outlasts its deadline, and refuses the file as past the limits', async () => {
    const bounds = { maxHeapMb: 1024, timeoutMs: 1_000 };
    // A million date cells: within the row and column limits, seconds to read.
    const slow = exportedStatementXlsx({ columns: 100, dates: true, rows: 9_999, textColumns: 0 });

    await expect(parseSpreadsheetRows(handWrittenXlsx({ cells: STATEMENT_CELLS }), {}, bounds)).resolves.toHaveLength(2);
    await expect(parseSpreadsheetRows(slow, {}, bounds)).rejects.toThrow(SPREADSHEET_PARSE_BOUND_MESSAGE);
  }, 60_000);

  it('stops a spreadsheet read that outgrows its heap, and refuses the file as past the limits', async () => {
    const bounds = { maxHeapMb: 32, timeoutMs: 30_000 };
    const large = handWrittenXlsx({ cells: {}, sheetData: `<row>${'<c><v>1</v></c>'.repeat(50)}</row>`.repeat(10_000) });

    await expect(parseSpreadsheetRows(large, {}, bounds)).rejects.toThrow(SPREADSHEET_PARSE_BOUND_MESSAGE);
    await expect(parseSpreadsheetRows(handWrittenXlsx({ cells: STATEMENT_CELLS }), {}, bounds)).resolves.toHaveLength(2);
  });

  // Each cell that names a shared string becomes its own copy once the rows leave the worker.
  it('refuses a shared string longer than a cell may hold, and cuts each text cell to the field length', async () => {
    const cellsNaming = (count: number) => [1, 2, 3, 4].map((row) => `<row r="${row}">${Array.from({ length: count }, (_, column) => `<c r="${columnName(column)}${row}" t="s"><v>0</v></c>`).join('')}</row>`).join('');
    const oneMegabyte = handWrittenXlsx({ cells: {}, sharedStrings: ['A'.repeat(1_000_000)], sheetData: cellsNaming(100) });
    const long = handWrittenXlsx({ cells: {}, sharedStrings: ['A'.repeat(30_000)], sheetData: cellsNaming(100) });

    await expect(parseSpreadsheetRows(oneMegabyte)).rejects.toThrow('Spreadsheet holds text past the max length of 32767 characters');
    const rows = await parseSpreadsheetRows(long);
    expect(rows.flat()).toHaveLength(400);
    expect(rows.flat().every((cell) => cell === 'A'.repeat(DEFAULT_CSV_UPLOAD_LIMITS.maxFieldLength))).toBe(true);
  });

  it.each([
    ['an all-text statement of 9,999 rows', { columns: 8, rows: 9_999, textColumns: 8 }],
    ['a 50-column export of 9,999 rows', { codeColumns: 10, columns: 50, rows: 9_999, textColumns: 10 }],
    ['an export with 64,000 cell styles', { columns: 8, rows: 9_999, styles: 64_000, textColumns: 3 }],
    ['10,000 rows of 90 numbers', { columns: 90, rows: 9_999, textColumns: 0 }],
  ])('reads %s as Excel writes it', async (_, spec) => {
    await expect(parseSpreadsheetRows(exportedStatementXlsx(spec))).resolves.toHaveLength(spec.rows + 1);
  }, 60_000);

  it('refuses a read past the waiting queue, or one that waits too long, as busy rather than unreadable', async () => {
    const file = exportedStatementXlsx({ columns: 8, rows: 2_000, textColumns: 8 });
    const { maxWaiting, running, waitMs } = SPREADSHEET_PARSE_SLOTS;

    const queued = Array.from({ length: running + maxWaiting }, () => parseSpreadsheetRows(file));
    await expect(parseSpreadsheetRows(file)).rejects.toBeInstanceOf(SpreadsheetBusyError);
    await expect(Promise.all(queued)).resolves.toHaveLength(running + maxWaiting);

    SPREADSHEET_PARSE_SLOTS.waitMs = 1;
    try {
      const reading = Array.from({ length: running }, () => parseSpreadsheetRows(file));
      await expect(parseSpreadsheetRows(file)).rejects.toMatchObject({ name: 'SpreadsheetBusyError', status: 429 });
      await Promise.all(reading);
    } finally {
      SPREADSHEET_PARSE_SLOTS.waitMs = waitMs;
    }
  }, 60_000);
});
