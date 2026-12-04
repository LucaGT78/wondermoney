import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_SPREADSHEET_LIMITS,
  parseExcel,
  SpreadsheetLimitError,
  UnsupportedSpreadsheetError,
} from '../lib/csv';

// Counts the workbooks SheetJS reads and the rows sheet_to_json builds, so a
// refused file can be shown to have built nothing.
const built = vi.hoisted(() => ({ reads: 0, rows: 0 }));
vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return {
    ...actual,
    read: (...args: Parameters<typeof actual.read>) => {
      built.reads++;
      return actual.read(...args);
    },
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

  describe('limits', () => {
    beforeEach(() => {
      built.reads = 0;
      built.rows = 0;
    });

    const small = { maxColumns: 10, maxRows: 10 };
    const statementRows = [
      ['Date', 'Description', 'Amount'],
      ['2026-01-02', 'Coffee', -2.4],
    ];
    const zip = (parts: Record<string, string | Uint8Array>) => {
      const container = XLSX.CFB.utils.cfb_new();
      for (const [path, content] of Object.entries(parts))
        XLSX.CFB.utils.cfb_add(
          container,
          path,
          typeof content === 'string' ? Buffer.from(content) : content,
        );
      return XLSX.CFB.write(container, {
        compression: true,
        fileType: 'zip',
        type: 'buffer',
      }) as Buffer;
    };
    const workbook = (
      rows: unknown[][],
      bookType: XLSX.BookType = 'xlsx',
    ): Buffer => {
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        book,
        XLSX.utils.aoa_to_sheet(rows),
        'Sheet1',
      );
      return XLSX.write(book, { bookType, type: 'buffer' }) as Buffer;
    };
    // The statement as an xlsx, its sheet XML rewritten by `edit` and `extra`
    // parts added.
    const xlsxWith = (
      edit: (sheetXml: string) => string = (xml) => xml,
      extra: Record<string, string | Uint8Array> = {},
    ) => {
      const container = XLSX.CFB.read(workbook(statementRows), {
        type: 'buffer',
      });
      const parts: Record<string, string | Uint8Array> = {};
      container.FullPaths.forEach((path: string, index: number) => {
        const entry = container.FileIndex[index];
        if (entry.type !== 2 || path.includes('Sh33tJ5')) return;
        const name = path.replace(/^Root Entry\//, '');
        const content = Buffer.from(entry.content as Uint8Array);
        parts[name] = name.endsWith('sheet1.xml')
          ? edit(content.toString('utf8'))
          : content;
      });
      return zip({ ...parts, ...extra });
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
    const refusal = (file: Uint8Array, limits = DEFAULT_SPREADSHEET_LIMITS) =>
      parseExcel(file, limits).then(
        () => undefined,
        (error: unknown) => error,
      );

    it('reads a small xlsx it builds for these tests', async () => {
      await expect(parseExcel(xlsxWith())).resolves.toEqual(statementRows);
    });

    // A declared range costs SheetJS nothing to read, so it is checked on the
    // sheet SheetJS read, before any row is built.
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
        const outcome = await refusal(declaring(ref));

        expect(outcome).toBeInstanceOf(SpreadsheetLimitError);
        expect(outcome).toMatchObject({ limit });
        expect(built.rows).toBe(0);
      },
    );

    it('refuses an xlsx with one real cell past the last column', async () => {
      expect(await refusal(withCellAt('XFD1'))).toMatchObject({
        limit: 'columns',
        max: 100,
      });
      expect(built.rows).toBe(0);
    });

    it('refuses an xlsx with one real cell far below the limit, though it declares no range, before SheetJS reads it', async () => {
      expect(await refusal(withCellAt('CV100000'))).toMatchObject({
        limit: 'rows',
      });
      expect(built.reads).toBe(0);
    });

    it('refuses an xlsx whose rows hold more cells than the column limit, whatever range it declares, before SheetJS reads it', async () => {
      const wide = xlsxWith((xml) =>
        xml
          .replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1:A1"/>')
          .replace(
            /<sheetData>.*<\/sheetData>/,
            `<sheetData>${`<row>${'<c><v>1</v></c>'.repeat(16_384)}</row>`.repeat(3)}</sheetData>`,
          ),
      );

      expect(await refusal(wide)).toMatchObject({ limit: 'columns' });
      expect(built.reads).toBe(0);
    });

    it('refuses an xlsx whose sheet unpacks past its allowance, before SheetJS reads it', async () => {
      const padded = xlsxWith((xml) =>
        xml.replace('</worksheet>', `${' '.repeat(1_200_000)}</worksheet>`),
      );

      expect(await refusal(padded, small)).toMatchObject({ limit: 'size' });
      expect(built.reads).toBe(0);
    });

    it('refuses an xlsx whose parts together unpack past twice the allowance', async () => {
      const pad = ' '.repeat(800_000);
      const padded = xlsxWith(undefined, {
        'docProps/a.xml': pad,
        'docProps/b.xml': pad,
        'docProps/c.xml': pad,
      });

      expect(await refusal(padded, small)).toMatchObject({ limit: 'size' });
      expect(built.reads).toBe(0);
    });

    it('refuses an xlsx with a large .bin part, which SheetJS would read as binary cells', async () => {
      const file = xlsxWith(undefined, {
        'xl/printerSettings/printerSettings1.bin': new Uint8Array(300_000),
      });

      expect(await refusal(file)).toMatchObject({ limit: 'size' });
      expect(built.reads).toBe(0);
    });

    it('refuses ODS and any zip SheetJS would read as something other than xlsx', async () => {
      const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:spreadsheet><table:table table:name="S"><table:table-row table:number-rows-repeated="20000"><table:table-cell office:value-type="string" table:number-columns-repeated="100"><text:p>x</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`;
      const ods = zip({
        mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
        'content.xml': content,
        'META-INF/manifest.xml': '<manifest:manifest/>',
      });
      const both = xlsxWith(undefined, { 'META-INF/manifest.xml': '<m/>' });
      const notAWorkbook = zip({ 'readme.txt': 'hello' });

      for (const file of [ods, both, notAWorkbook])
        expect(await refusal(file)).toBeInstanceOf(UnsupportedSpreadsheetError);
      expect(built.reads).toBe(0);
    });

    it('never gives text to SheetJS, whatever format it would guess', async () => {
      const texts = [
        fixture('statement.csv'),
        Buffer.from('ID;PWXL\nC;Y1;X1;K"Date"\nC;Y2;X1000000000;K"x"\nE\n'), // SYLK
        Buffer.from('TABLE\n0,1\n""\nVECTORS\n0,1\n""\nEOD\n'), // DIF
        Buffer.from('Date      Amount\n2026-01-02  -2.40\n'),
        Buffer.from(
          '<?xml version="1.0"?><html><table><tr><td>x</td></tr></table></html>',
        ),
      ];

      for (const file of texts)
        expect(await refusal(file)).toBeInstanceOf(UnsupportedSpreadsheetError);
      expect(built.reads).toBe(0);
    });

    it('refuses an xls with a row wider than the limit, or rows past it, before SheetJS reads it', async () => {
      const wide = workbook(
        [Array.from({ length: 150 }, (_, cell) => cell)],
        'xls',
      );
      const tall = workbook(
        Array.from({ length: 12 }, (_, row) => [row]),
        'xls',
      );

      expect(await refusal(wide)).toMatchObject({ limit: 'columns' });
      expect(await refusal(tall, small)).toMatchObject({ limit: 'rows' });
      expect(built.reads).toBe(0);
      await expect(parseExcel(workbook(statementRows, 'xls'))).resolves.toEqual(
        statementRows,
      );
    });

    it('refuses an HTML table with a row wider than the limit before SheetJS reads it', async () => {
      const html = Buffer.from(
        `<html><table><tr>${'<td>1</td>'.repeat(101)}</tr></table></html>`,
      );

      expect(await refusal(html)).toMatchObject({ limit: 'columns' });
      expect(built.reads).toBe(0);
    });

    it('refuses real rows past the limit, and reads a sheet exactly at it', async () => {
      const { maxColumns, maxRows } = DEFAULT_SPREADSHEET_LIMITS;
      const column = (count: number) =>
        Array.from({ length: count }, (_, row) => [row]);
      const row = (count: number) => [
        Array.from({ length: count }, (_, cell) => cell),
      ];

      expect(await refusal(workbook(column(maxRows + 1)))).toMatchObject({
        limit: 'rows',
        max: maxRows,
      });
      expect(await refusal(workbook(row(maxColumns + 1)))).toMatchObject({
        limit: 'columns',
        max: maxColumns,
      });
      expect(built.rows).toBe(0);

      await expect(parseExcel(workbook(column(maxRows)))).resolves.toHaveLength(
        maxRows,
      );
      await expect(parseExcel(workbook(row(maxColumns)))).resolves.toEqual(
        row(maxColumns),
      );
    });

    it('takes the limits it is given', async () => {
      const file = xlsxWith();

      expect(await refusal(file, { maxColumns: 3, maxRows: 1 })).toMatchObject({
        limit: 'rows',
        max: 1,
      });
      expect(await refusal(file, { maxColumns: 2, maxRows: 2 })).toMatchObject({
        limit: 'columns',
        max: 2,
      });
      await expect(
        parseExcel(file, { maxColumns: 3, maxRows: 2 }),
      ).resolves.toHaveLength(2);
    });
  });
});
