import { inflateRawSync } from 'node:zlib';
import * as XLSX from 'xlsx';

/**
 * What a spreadsheet upload must be before SheetJS reads it. SheetJS builds every cell a file
 * holds, and repeated or compressed cells cost the file a few bytes each, so the limits are
 * checked on the file's own structure first:
 *
 * - Only three formats are read: OOXML (`.xlsx`, `.xlsm`), BIFF in an OLE container (`.xls`) and
 *   an HTML table (the `.xls` some banks write). ODS, any other zip, and every text format SheetJS
 *   would guess at (SYLK, DIF, PRN, delimited text) are refused: text goes through the CSV reader.
 * - OOXML: every zip entry is inflated here, the way SheetJS will find it, with a cap. No part may
 *   unpack to more than `MAX_BYTES_PER_CELL` bytes for each cell the limits allow plus
 *   `PART_OVERHEAD_BYTES` (33 MB at 10,000 x 100), no `.bin` part to more than
 *   `MAX_BIN_PART_BYTES`, and the whole zip to no more than twice the part allowance, in at most
 *   `MAX_ZIP_ENTRIES` entries. In every XML part no row may hold more cells than `maxColumns` or
 *   sit below `maxRows`, and the workbook may hold no more cells than one sheet at the limits.
 * - XLS: the same row, column and cell counts, read from the BIFF cell records.
 * - HTML: no table row may hold more cells than `maxColumns`, nor the tables more rows than
 *   `maxRows`.
 */

export interface SpreadsheetLimits {
  maxColumns: number;
  maxRows: number;
}

export type SpreadsheetFormat = 'html' | 'xls' | 'xlsx';

/** The unpacked bytes an OOXML part may take for each cell the limits allow. */
export const MAX_BYTES_PER_CELL = 32;
/** Added to each part's allowance, for the styles, theme and other parts every workbook carries. */
export const PART_OVERHEAD_BYTES = 1024 * 1024;
/** Entries in an OOXML zip; a statement export has a dozen or two. */
export const MAX_ZIP_ENTRIES = 1_000;

/** The first sheet is taller, wider or larger than the limits allow; nothing of it was read into rows. */
export class SpreadsheetLimitError extends Error {
  constructor(
    readonly limit: 'columns' | 'rows' | 'size',
    readonly max: number,
  ) {
    super(
      limit === 'size'
        ? `Spreadsheet unpacks past the max size of ${max} bytes`
        : `Spreadsheet exceeds max ${limit === 'rows' ? 'row' : 'column'} count of ${max}`,
    );
    this.name = 'SpreadsheetLimitError';
  }
}

/** The file is not a spreadsheet format the import reads, or not a well-formed one. */
export class UnsupportedSpreadsheetError extends Error {
  constructor(message = 'Unsupported spreadsheet format') {
    super(message);
    this.name = 'UnsupportedSpreadsheetError';
  }
}

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/**
 * The container a file's first bytes name: a zip, an OLE compound file, or an HTML table that
 * SheetJS reads as HTML. Anything else is text (or not a spreadsheet) and is never given to SheetJS.
 */
export function sniffSpreadsheet(
  bytes: Uint8Array,
): 'html' | 'ole' | 'zip' | undefined {
  if (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  )
    return 'zip';
  if (OLE_MAGIC.every((byte, index) => bytes[index] === byte)) return 'ole';
  return isHtmlTable(bytes) ? 'html' : undefined;
}

/**
 * HTML the way SheetJS tells it from SpreadsheetML: `<` first (after a UTF-8 BOM, or after spaces
 * and line breaks), no `<?xml` and an `<html` or `<table` tag in the first 1,024 characters, and a
 * table somewhere.
 */
function isHtmlTable(bytes: Uint8Array) {
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
  else
    while (
      start < bytes.length &&
      (bytes[start] === 0x20 || bytes[start] === 0x0a || bytes[start] === 0x0d)
    )
      start++;
  if (bytes[start] !== 0x3c) return false;
  const opening = latin1(bytes.subarray(start, start + 1024)).toLowerCase();
  if (opening.includes('<?xml')) return false;
  if (!opening.includes('<html') && !opening.includes('<table')) return false;
  return /<table[\s>]/i.test(latin1(bytes));
}

/**
 * The format SheetJS will read the file as, once it is known to be within the limits. Throws
 * `UnsupportedSpreadsheetError` or `SpreadsheetLimitError` otherwise.
 */
export function assertSpreadsheetWithinLimits(
  bytes: Uint8Array,
  limits: SpreadsheetLimits,
): SpreadsheetFormat {
  switch (sniffSpreadsheet(bytes)) {
    case 'zip':
      checkOoxml(bytes, limits);
      return 'xlsx';
    case 'ole':
      checkXls(bytes, limits);
      return 'xls';
    case 'html':
      checkHtml(latin1(bytes), limits);
      return 'html';
    default:
      throw new UnsupportedSpreadsheetError();
  }
}

/** Refuses a row past the limits, a row wider than them, or more cells than one full sheet. */
class CellCounter {
  private cells = 0;

  constructor(private readonly limits: SpreadsheetLimits) {}

  /** A row, counted from 1. */
  row(row: number) {
    if (row > this.limits.maxRows)
      throw new SpreadsheetLimitError('rows', this.limits.maxRows);
  }

  /** `count` more cells, which make `inRow` in their row. */
  add(inRow: number, count = 1) {
    if (inRow > this.limits.maxColumns)
      throw new SpreadsheetLimitError('columns', this.limits.maxColumns);
    this.cells += count;
    if (this.cells > this.limits.maxRows * this.limits.maxColumns)
      throw new SpreadsheetLimitError('rows', this.limits.maxRows);
  }
}

// -------------------------------------------------------------------------------------------------
// OOXML
// -------------------------------------------------------------------------------------------------

/** Zip parts that make SheetJS read the file as something other than OOXML. */
const FOREIGN_ZIP_PARTS = new Set([
  'meta-inf/manifest.xml',
  'objectdata.xml',
  'index/document.iwa',
  'index.zip',
]);
/**
 * The unpacked bytes of a `.bin` part. SheetJS reads any part named `.bin` as binary (`.xlsb`)
 * records, whose cells the XML count cannot see, so such a part may hold only a few thousand
 * cells: enough for printer settings or a small macro project, not for a sheet.
 */
export const MAX_BIN_PART_BYTES = 256 * 1024;

/**
 * Walks the zip as SheetJS's reader does: the last end-of-central-directory record, each central
 * directory entry, then the entry's local header for its name and data. Every entry is inflated
 * with a cap, so a size the zip misstates cannot slip past.
 */
function checkOoxml(bytes: Uint8Array, limits: SpreadsheetLimits) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => {
    if (at < 0 || at + 2 > bytes.length)
      throw new UnsupportedSpreadsheetError('Malformed zip');
    return view.getUint16(at, true);
  };
  const u32 = (at: number) => {
    if (at < 0 || at + 4 > bytes.length)
      throw new UnsupportedSpreadsheetError('Malformed zip');
    return view.getUint32(at, true);
  };

  let eocd = bytes.length - 4;
  while (
    eocd >= 0 &&
    (bytes[eocd] !== 0x50 ||
      bytes[eocd + 1] !== 0x4b ||
      bytes[eocd + 2] !== 0x05 ||
      bytes[eocd + 3] !== 0x06)
  )
    eocd--;
  if (eocd < 0) throw new UnsupportedSpreadsheetError('Malformed zip');
  const entryCount = u16(eocd + 8);
  if (entryCount > MAX_ZIP_ENTRIES)
    throw new UnsupportedSpreadsheetError('Too many files in the zip');

  const perEntry =
    limits.maxRows * limits.maxColumns * MAX_BYTES_PER_CELL +
    PART_OVERHEAD_BYTES;
  let budget = 2 * perEntry;
  const counter = new CellCounter(limits);
  const names = new Set<string>();

  let cursor = u32(eocd + 16);
  for (let index = 0; index < entryCount; index++) {
    const nameLength = u16(cursor + 28);
    const extraLength = u16(cursor + 30);
    const commentLength = u16(cursor + 32);
    const localHeader = u32(cursor + 42);
    if (hasZip64(bytes, cursor + 46 + nameLength, extraLength))
      throw new UnsupportedSpreadsheetError('ZIP64 is not supported');
    cursor += 46 + nameLength + extraLength + commentLength;

    if (u32(localHeader) !== 0x04034b50)
      throw new UnsupportedSpreadsheetError('Malformed zip');
    const flags = u16(localHeader + 6);
    const method = u16(localHeader + 8);
    const storedSize = u32(localHeader + 18);
    const localNameLength = u16(localHeader + 26);
    const localExtraLength = u16(localHeader + 28);
    if (flags & 0x2041) throw new UnsupportedSpreadsheetError('Encrypted zip');
    if (hasZip64(bytes, localHeader + 30 + localNameLength, localExtraLength))
      throw new UnsupportedSpreadsheetError('ZIP64 is not supported');
    const name = latin1(
      bytes.subarray(localHeader + 30, localHeader + 30 + localNameLength),
    )
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .toLowerCase();
    const dataStart = localHeader + 30 + localNameLength + localExtraLength;

    let content: Uint8Array;
    const partMax = name.endsWith('.bin') ? MAX_BIN_PART_BYTES : perEntry;
    const cap = Math.min(partMax, budget);
    if (method === 0) {
      content = bytes.subarray(dataStart, dataStart + storedSize);
      if (content.length > cap)
        throw new SpreadsheetLimitError('size', partMax);
    } else if (method === 8) {
      try {
        content = inflateRawSync(bytes.subarray(dataStart), {
          maxOutputLength: Math.max(cap, 1),
        });
      } catch (error) {
        if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE')
          throw new SpreadsheetLimitError('size', partMax);
        throw new UnsupportedSpreadsheetError('Malformed zip');
      }
    } else {
      throw new UnsupportedSpreadsheetError('Unsupported zip compression');
    }
    budget -= content.length;

    names.add(name);
    countXmlCells(latin1(content), counter);
  }

  if (
    ![...names].some((name) => FOREIGN_ZIP_PARTS.has(name)) &&
    names.has('xl/workbook.xml') &&
    names.has('[content_types].xml')
  )
    return;
  throw new UnsupportedSpreadsheetError();
}

/** Whether a zip extra field carries ZIP64 sizes (header 0x0001). */
function hasZip64(bytes: Uint8Array, start: number, length: number) {
  for (let at = start; at + 4 <= start + length && at + 4 <= bytes.length;) {
    const id = bytes[at]! | (bytes[at + 1]! << 8);
    const size = bytes[at + 2]! | (bytes[at + 3]! << 8);
    if (id === 0x0001) return true;
    at += 4 + size;
  }
  return false;
}

/**
 * Rows (`<row>`, numbered by `r` or one past the last, as SheetJS numbers them) and cells (`<c>`)
 * in a part, with or without a namespace prefix.
 */
function countXmlCells(xml: string, counter: CellCounter) {
  const tags = /<(?:[A-Za-z_][\w.-]*:)?(row|c)(?=[\s>/])([^>]*)>/g;
  let row = 0;
  let inRow = 0;
  for (let match = tags.exec(xml); match; match = tags.exec(xml)) {
    if (match[1] === 'c') {
      counter.add(++inRow);
      continue;
    }
    const number = /\sr\s*=\s*["'](\d+)["']/.exec(match[2]!);
    row = number ? Number(number[1]) : row + 1;
    inRow = 0;
    counter.row(row);
  }
}

// -------------------------------------------------------------------------------------------------
// XLS
// -------------------------------------------------------------------------------------------------

/** BIFF5/8 records that hold one cell, with its row and column first. */
const BIFF_CELL_RECORDS = new Set([
  0x0006, // FORMULA
  0x00d6, // RSTRING
  0x00fd, // LABELSST
  0x0203, // NUMBER
  0x0204, // LABEL
  0x0205, // BOOLERR
  0x027e, // RK
]);
const BIFF_MULRK = 0x00bd;
const BIFF_BOF = 0x0809;

/** The workbook stream's cell records, counted per sheet and row as SheetJS will build them. */
function checkXls(bytes: Uint8Array, limits: SpreadsheetLimits) {
  let container: ReturnType<typeof XLSX.CFB.read>;
  try {
    container = XLSX.CFB.read(bytes, { type: 'buffer' });
  } catch {
    throw new UnsupportedSpreadsheetError('Malformed xls');
  }
  if (XLSX.CFB.find(container, 'EncryptedPackage'))
    throw new UnsupportedSpreadsheetError('Encrypted workbook');
  const stream =
    XLSX.CFB.find(container, '/Workbook') ?? XLSX.CFB.find(container, '/Book');
  const content = stream?.content as Uint8Array | undefined;
  if (!content) throw new UnsupportedSpreadsheetError();

  const counter = new CellCounter(limits);
  const rows = new Map<number, number>();
  for (let at = 0; at + 4 <= content.length;) {
    const type = content[at]! | (content[at + 1]! << 8);
    const length = content[at + 2]! | (content[at + 3]! << 8);
    const data = at + 4;
    at = data + length;
    if (type === BIFF_BOF) {
      rows.clear();
      continue;
    }
    let count = 0;
    if (BIFF_CELL_RECORDS.has(type) && length >= 4) count = 1;
    else if (type === BIFF_MULRK && length >= 6) {
      const first = content[data + 2]! | (content[data + 3]! << 8);
      const last = content[at - 2]! | (content[at - 1]! << 8);
      count = Math.max(0, last - first + 1);
    }
    if (count === 0) continue;
    const row = content[data]! | (content[data + 1]! << 8);
    counter.row(row + 1);
    const inRow = (rows.get(row) ?? 0) + count;
    rows.set(row, inRow);
    counter.add(inRow, count);
  }
}

// -------------------------------------------------------------------------------------------------
// HTML
// -------------------------------------------------------------------------------------------------

function checkHtml(html: string, limits: SpreadsheetLimits) {
  const counter = new CellCounter(limits);
  const tags = /<(tr|td|th)(?=[\s>/])/gi;
  let row = 0;
  let inRow = 0;
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    if (match[1]!.toLowerCase() === 'tr') {
      counter.row(++row);
      inRow = 0;
    } else counter.add(++inRow);
  }
}

function latin1(bytes: Uint8Array) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
    'latin1',
  );
}
