import { strToU8, zipSync } from 'fflate';

import { parseSpreadsheetRows, SPREADSHEET_PARSE_SLOTS } from '@service/account/csv-upload-boundary.service';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/**
 * A one-sheet xlsx written part by part: `cells` by address (text as inline strings, numbers as
 * values) or the `<sheetData>` XML itself (`t="s"` cells index `sharedStrings`), and the
 * `<dimension>` the sheet declares, if any. It is a few hundred bytes whatever
 * range it names, as a crafted upload would be.
 */
export function handWrittenXlsx({ cells, dimension, sharedStrings, sheetData: rawSheetData }: { cells: Record<string, number | string>; dimension?: string; sharedStrings?: string[]; sheetData?: string }): Buffer {
  const rows = new Map<number, string[]>();
  for (const [address, value] of Object.entries(cells)) {
    const row = Number(/\d+$/.exec(address)?.[0]);
    const cell = typeof value === 'number' ? `<c r="${address}"><v>${value}</v></c>` : `<c r="${address}" t="inlineStr"><is><t>${value}</t></is></c>`;
    rows.set(row, [...(rows.get(row) ?? []), cell]);
  }
  const sheetData = rawSheetData ?? [...rows.entries()].sort(([a], [b]) => a - b).map(([row, cellsXml]) => `<row r="${row}">${cellsXml.join('')}</row>`).join('');
  const parts: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELATIONSHIPS}"><Relationship Id="rId1" Type="${OFFICE_RELATIONSHIPS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELATIONSHIPS}"><Relationship Id="rId1" Type="${OFFICE_RELATIONSHIPS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${OFFICE_RELATIONSHIPS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}">${dimension ? `<dimension ref="${dimension}"/>` : ''}<sheetData>${sheetData}</sheetData></worksheet>`,
  };
  if (sharedStrings) {
    parts['xl/sharedStrings.xml'] = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${MAIN}">${sharedStrings.map((text) => `<si><t>${text}</t></si>`).join('')}</sst>`;
    parts['[Content_Types].xml'] = parts['[Content_Types].xml']!.replace('</Types>', '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
    parts['xl/_rels/workbook.xml.rels'] = parts['xl/_rels/workbook.xml.rels']!.replace('</Relationships>', `<Relationship Id="rId2" Type="${OFFICE_RELATIONSHIPS}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`);
  }
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([path, xml]) => [path, strToU8(xml)]))));
}

/** A column's letters, `A` for 0. */
export function columnName(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : columnName(Math.floor(index / 26) - 1) + String.fromCharCode(65 + (index % 26));
}

/** A statement's header and one transaction, as a bank's spreadsheet export lays them out. */
export const STATEMENT_CELLS = { A1: 'Date', A2: '02/01/2026', B1: 'Description', B2: 'Coffee', C1: 'Amount', C2: -2.4 };

/**
 * A statement export at the size a bank writes one, part by part as Excel does: a header row, then
 * `rows` rows of `textColumns` unique shared strings, `codeColumns` repeated short codes and the
 * rest numbers (or date serials), with `styles` cell styles in the styles part.
 */
export function exportedStatementXlsx({ codeColumns = 0, columns, dates = false, rows, styles = 5, textColumns }: { codeColumns?: number; columns: number; dates?: boolean; rows: number; styles?: number; textColumns: number }): Buffer {
  const strings: string[] = [];
  const shared = (text: string) => strings.push(text) - 1;
  const codes = ['EUR', 'USD', 'GBP', 'BUY', 'SELL'].map(shared);
  let style = 0;
  const nextStyle = () => (styles > 5 ? 5 + (style++ % (styles - 5)) : 3);
  const sheetRows: string[] = [`<row r="1" spans="1:${columns}">${Array.from({ length: columns }, (_, column) => `<c r="${columnName(column)}1" s="1" t="s"><v>${shared(`Column ${column + 1}`)}</v></c>`).join('')}</row>`];
  for (let row = 2; row <= rows + 1; row++) {
    let cells = '';
    for (let column = 0; column < columns; column++) {
      const address = `${columnName(column)}${row}`;
      if (column < textColumns) cells += `<c r="${address}" s="${nextStyle()}" t="s"><v>${shared(`COMPRA ${row}-${column} PINGO DOCE LISBOA PT CARTAO ****${1000 + (row % 9000)}`)}</v></c>`;
      else if (column < textColumns + codeColumns) cells += `<c r="${address}" s="${nextStyle()}" t="s"><v>${codes[(row + column) % codes.length]}</v></c>`;
      else cells += `<c r="${address}" s="${nextStyle()}"><v>${dates ? 46000 + (row % 900) : ((row * 31 + column * 7) % 100_000) / 100}</v></c>`;
    }
    sheetRows.push(`<row r="${row}" spans="1:${columns}" x14ac:dyDescent="0.25">${cells}</row>`);
  }
  const xfs = Array.from({ length: styles }, (_, index) => `<xf numFmtId="${[0, 0, 14, 4, 49][index % 5]}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1" applyProtection="1"><alignment horizontal="general" vertical="bottom" wrapText="0"/><protection locked="1" hidden="0"/></xf>`);
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const parts: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELATIONSHIPS}"><Relationship Id="rId1" Type="${OFFICE_RELATIONSHIPS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELATIONSHIPS}"><Relationship Id="rId1" Type="${OFFICE_RELATIONSHIPS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${OFFICE_RELATIONSHIPS}/styles" Target="styles.xml"/><Relationship Id="rId3" Type="${OFFICE_RELATIONSHIPS}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${MAIN}" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((text) => `<si><t>${escape(text)}</t></si>`).join('')}</sst>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${MAIN}"><numFmts count="0"/><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${styles}">${xfs.join('')}</cellXfs></styleSheet>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${OFFICE_RELATIONSHIPS}"><sheets><sheet name="Movimentos" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}" xmlns:x14ac="http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac"><dimension ref="A1:${columnName(columns - 1)}${rows + 1}"/><sheetData>${sheetRows.join('')}</sheetData></worksheet>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([path, xml]) => [path, strToU8(xml)]))));
}

/**
 * Takes every spreadsheet reader and waiting place with reads of a statement export, so the next
 * read finds the queue full. Await the result before the test ends.
 */
export function fillSpreadsheetQueue(): Promise<unknown[][][]> {
  const file = exportedStatementXlsx({ columns: 8, rows: 2_000, textColumns: 8 });
  const { maxWaiting, running } = SPREADSHEET_PARSE_SLOTS;
  return Promise.all(Array.from({ length: running + maxWaiting }, () => parseSpreadsheetRows(file)));
}
