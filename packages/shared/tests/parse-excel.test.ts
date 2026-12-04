import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_SPREADSHEET_LIMITS,
  parseExcel,
  SpreadsheetLimitError,
} from '../lib/csv';

// Counts the rows sheet_to_json builds, so a refused sheet can be shown to
// have built none.
const built = vi.hoisted(() => ({ rows: 0 }));
vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return {
    ...actual,
    utils: {
      ...actual.utils,
      sheet_to_json: (
        ...args: Parameters<typeof actual.utils.sheet_to_json>
      ) => {
        const rows = actual.utils.sheet_to_json(...args);
        built.rows += rows.length;
        return rows;
      },
    },
  };
});

/*
 * The fixtures were written with SheetJS 0.18.5, which read statements before
 * 0.20, and the expected rows are what 0.18.5 returned for them (in UTC, as the
 * API runs). They pin what the bank and broker importers receive, so a SheetJS
 * upgrade can't quietly change it.
 */
const fixture = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', 'spreadsheets', name));
const parse = (name: string) =>
  parseExcel(fixture(name)) as Promise<unknown[][]>;

// Binary spreadsheets: date serials come back as local dates, and only the
// first sheet is read.
const binaryStatement = () => [
  ['Extrato de conta', null, null, null, null, null],
  [null, null, null, null, null, null],
  ['Conta', '0000000000', null, null, null, null],
  [null, null, null, null, null, null],
  ['Data mov.', 'Data valor', 'Descrição', 'Montante', 'Saldo', 'Nota'],
  [
    new Date(2026, 8, 1),
    new Date(2026, 8, 1),
    'COMPRA CAFE & CIA',
    -2.4,
    1997.6,
    null,
  ],
  [
    new Date(2026, 8, 2),
    new Date(2026, 8, 3),
    'TRF SALARIO',
    1234.5,
    3232.1,
    '1.234,50',
  ],
  [
    new Date(2026, 8, 30, 18),
    new Date(2026, 8, 30),
    'ANUIDADE CARTAO',
    -0.01,
    3232.09,
    '',
  ],
  [null, null, 'Saldo final', null, 3232.09, null],
];

describe('parseExcel', () => {
  it.each(['statement.xlsx', 'statement.xls'])(
    'reads %s: dates, formatted numbers, empty cells, first sheet only',
    async (name) => {
      await expect(parse(name)).resolves.toEqual(binaryStatement());
    },
  );

  // Text cells are typed by SheetJS's guesses, quirks included: ambiguous dates
  // are month first, and "-2,40" is read as -240.
  it('reads an HTML-table "xls" the way 0.18 did', async () => {
    await expect(parse('statement-html.xls')).resolves.toEqual([
      ['Extrato de conta', null, null, null, null],
      ['Data mov.', 'Data valor', 'Descrição', 'Montante', 'Saldo'],
      [
        new Date(2026, 0, 9),
        new Date(2026, 0, 9),
        'COMPRA CAFE & CIA',
        -240,
        1.9976,
      ],
      ['13-09-2026', '13/09/2026', 'TRF SALARIO', 1.2345, 3.2321],
      [new Date('2026-09-30'), '30.09.2026', 'ANUIDADE CARTAO', -0.01, '#N/A'],
      [null, '12:30', 'TOTAL', null, 3.23209],
    ]);
  });

  it('reads delimited text the way 0.18 did', async () => {
    await expect(parse('statement.csv')).resolves.toEqual([
      // The bytes are read as Latin-1, as before.
      ['Data mov.', 'Data valor', 'DescriÃ§Ã£o', 'Montante', 'Saldo'],
      [
        new Date(2026, 0, 9),
        new Date(2026, 0, 9),
        'COMPRA CAFE; CIA',
        -240,
        1.9976,
      ],
      ['13-09-2026', new Date('2026-09-13'), 'TRF SALARIO', 1234.5, 3232.1],
      [null, null, null, null, null],
      ['30.09.2026', '2026-09-30T10:00:00Z', 'ANUIDADE CARTAO', -1, '#N/A'],
    ]);
  });

  describe('crafted workbooks', () => {
    afterEach(() => {
      delete (Object.prototype as Record<string, unknown>)['c'];
    });

    // CVE-2023-30533: SheetJS before 0.19.3 attached a comment anchored at
    // "__proto__" to Object.prototype, giving every object a `c` property.
    it('keeps a comment anchored at __proto__ off Object.prototype', async () => {
      await expect(parse('proto-comment.xlsx')).resolves.toEqual([
        ['Data', 'Montante'],
        [new Date(2026, 8, 1), 1],
      ]);

      expect(Object.prototype).not.toHaveProperty('c');
      expect(({} as Record<string, unknown>)['c']).toBeUndefined();
    });
  });

  describe('sheet range limits', () => {
    beforeEach(() => {
      built.rows = 0;
    });

    // A one-sheet xlsx with two real rows, its sheet XML rewritten by `edit`.
    const xlsxWith = (edit: (sheetXml: string) => string = (xml) => xml) => {
      const sheet = XLSX.utils.aoa_to_sheet([
        ['Date', 'Description', 'Amount'],
        ['2026-01-02', 'Coffee', -2.4],
      ]);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Sheet1');
      const zip = XLSX.CFB.read(
        XLSX.write(book, { bookType: 'xlsx', type: 'buffer' }) as Buffer,
        { type: 'buffer' },
      );
      const index = zip.FullPaths.findIndex((path: string) =>
        path.endsWith('xl/worksheets/sheet1.xml'),
      );
      const entry = zip.FileIndex[index]!;
      entry.content = Buffer.from(
        edit(Buffer.from(entry.content as Uint8Array).toString('utf8')),
      );
      return XLSX.CFB.write(zip, { fileType: 'zip', type: 'buffer' }) as Buffer;
    };
    const declaring = (ref: string) =>
      xlsxWith((xml) =>
        xml.replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="${ref}"/>`),
      );
    const withCellAt = (address: string) =>
      xlsxWith((xml) =>
        xml
          .replace(/<dimension ref="[^"]*"\/>/, '')
          .replace(
            '</sheetData>',
            `<row r="${XLSX.utils.decode_cell(address).r + 1}"><c r="${address}" t="inlineStr"><is><t>x</t></is></c></row></sheetData>`,
          ),
      );
    const timed = async (run: () => Promise<unknown>) => {
      const start = performance.now();
      const outcome = await run().catch((error: unknown) => error);
      return { ms: performance.now() - start, outcome };
    };

    it.each([
      ['declares the whole sheet', 'A1:XFD1048576', 'rows'],
      ['declares 100,000 rows', 'A1:CV100000', 'rows'],
      [
        'declares two rows at the bottom of the sheet',
        'A1048575:A1048576',
        'rows',
      ],
      ['declares 101 columns', 'A1:CW2', 'columns'],
    ])(
      'refuses an xlsx that %s before building any rows',
      async (_, ref, limit) => {
        const file = declaring(ref);
        expect(file.length).toBeLessThan(20_000);

        const { ms, outcome } = await timed(() => parseExcel(file));

        expect(outcome).toBeInstanceOf(SpreadsheetLimitError);
        expect(outcome).toMatchObject({ limit });
        expect(built.rows).toBe(0);
        expect(ms).toBeLessThan(500);
      },
    );

    it('refuses an xlsx with one real cell past the last column', async () => {
      const { ms, outcome } = await timed(() => parseExcel(withCellAt('XFD1')));

      expect(outcome).toMatchObject({ limit: 'columns', max: 100 });
      expect(built.rows).toBe(0);
      expect(ms).toBeLessThan(500);
    });

    // SheetJS stops reading rows one past the limit, so a lone cell far below
    // is never read: the sheet is its first rows, built at their real size.
    it('never reads a lone cell far below the limit in an xlsx with no declared range', async () => {
      const { ms, outcome } = await timed(() =>
        parseExcel(withCellAt('CV100000')),
      );

      expect(outcome).toEqual([
        ['Date', 'Description', 'Amount'],
        ['2026-01-02', 'Coffee', -2.4],
      ]);
      expect(built.rows).toBe(2);
      expect(ms).toBeLessThan(500);
    });

    it('refuses real rows past the limit, and reads a sheet exactly at it', async () => {
      const { maxColumns, maxRows } = DEFAULT_SPREADSHEET_LIMITS;
      const sheetOf = (rows: unknown[][]) => {
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(
          book,
          XLSX.utils.aoa_to_sheet(rows),
          'Sheet1',
        );
        return XLSX.write(book, { bookType: 'xlsx', type: 'buffer' }) as Buffer;
      };
      const column = (count: number) =>
        Array.from({ length: count }, (_, row) => [row]);
      const row = (count: number) => [
        Array.from({ length: count }, (_, cell) => cell),
      ];

      await expect(
        parseExcel(sheetOf(column(maxRows + 1))),
      ).rejects.toMatchObject({ limit: 'rows', max: maxRows });
      await expect(
        parseExcel(sheetOf(row(maxColumns + 1))),
      ).rejects.toMatchObject({ limit: 'columns', max: maxColumns });
      expect(built.rows).toBe(0);

      await expect(parseExcel(sheetOf(column(maxRows)))).resolves.toHaveLength(
        maxRows,
      );
      await expect(parseExcel(sheetOf(row(maxColumns)))).resolves.toEqual(
        row(maxColumns),
      );
    });

    it('takes the limits it is given', async () => {
      const file = xlsxWith();

      await expect(
        parseExcel(file, { maxColumns: 3, maxRows: 1 }),
      ).rejects.toMatchObject({ limit: 'rows', max: 1 });
      await expect(
        parseExcel(file, { maxColumns: 2, maxRows: 2 }),
      ).rejects.toMatchObject({ limit: 'columns', max: 2 });
      await expect(
        parseExcel(file, { maxColumns: 3, maxRows: 2 }),
      ).resolves.toHaveLength(2);
    });

    it('refuses delimited text past the row limit', async () => {
      const text = Buffer.from(['a,b', '1,2', '3,4', '5,6'].join('\n'));

      await expect(
        parseExcel(text, { maxColumns: 2, maxRows: 3 }),
      ).rejects.toMatchObject({ limit: 'rows' });
      await expect(
        parseExcel(text, { maxColumns: 2, maxRows: 4 }),
      ).resolves.toHaveLength(4);
    });
  });
});
