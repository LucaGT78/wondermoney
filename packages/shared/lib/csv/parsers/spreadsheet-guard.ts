import { inflateRawSync } from 'node:zlib';
import * as XLSX from 'xlsx';

/**
 * What a spreadsheet upload must be before SheetJS reads it. SheetJS builds every cell, string and
 * style a file holds, and repeated or compressed content costs the file a few bytes each, so the
 * file's own structure is checked first. The checks are cheap and conservative; the API also runs
 * the parse in a worker with a heap and time limit, for whatever slips past them.
 *
 * - Formats: only OOXML (`.xlsx`, `.xlsm`), BIFF in an OLE container (`.xls`) and an HTML table
 *   (the `.xls` some banks write). Binary workbooks (`.xlsb`), ODS, any other zip, and every text
 *   format SheetJS would guess at (SYLK, DIF, PRN, delimited text, SpreadsheetML) are refused with
 *   `UnsupportedSpreadsheetError`: text goes through the CSV reader. HTML is told apart exactly as
 *   SheetJS tells it.
 * - OOXML: the zip is walked as SheetJS walks it and every part is inflated here with a cap; a size
 *   the zip declares must not pass the cap and must match what the part inflates to. A worksheet
 *   may unpack to `MAX_BYTES_PER_CELL` bytes for each cell the limits allow plus
 *   `PART_OVERHEAD_BYTES` (33 MB at 10,000 x 100), any other part (styles, theme, shared strings,
 *   comments, rels) to `MAX_OTHER_PART_BYTES`, a `.bin` part to `MAX_BIN_PART_BYTES`, and the zip
 *   to `MAX_ZIP_ENTRIES` entries and twice the worksheet allowance in all. XML parts must be UTF-8
 *   (no UTF-16 byte-order mark, no NUL byte), and every part SheetJS parses as XML must be named
 *   `.xml`. In the XML, no row may sit below `maxRows` or hold more than `maxColumns` cells, the
 *   cells may number no more than one sheet at the limits, nor the shared strings and comments.
 * - XLS: the same counts, from the BIFF2-8 cell records and the shared string table.
 * - HTML: the same counts over table rows and cells, and at most `MAX_HTML_MERGES` merged cells.
 */

export interface SpreadsheetLimits {
  maxColumns: number;
  /** Characters kept of each text cell; the rest is cut before the rows leave `parseExcel`. */
  maxFieldLength?: number;
  maxRows: number;
}

export type SpreadsheetFormat = 'html' | 'xls' | 'xlsx';

/** The unpacked bytes a worksheet may take for each cell the limits allow. */
export const MAX_BYTES_PER_CELL = 48;
/** Added to a worksheet's allowance. */
export const PART_OVERHEAD_BYTES = 1024 * 1024;
/**
 * The unpacked bytes of the styles part. Generators that write one style per cell reach Excel's
 * 64,000 styles, about 20 MB.
 */
export const MAX_STYLES_PART_BYTES = 24 * 1024 * 1024;
/**
 * The unpacked bytes of any other part (theme, comments, rels, properties). Shared strings get a
 * worksheet's allowance: an all-text statement's unique strings run to several MB.
 */
export const MAX_OTHER_PART_BYTES = 2 * 1024 * 1024;
/** Characters in one shared or inline string: Excel's own cell limit. */
export const MAX_STRING_LENGTH = 32_767;
/** A `.bin` part (printer settings, a macro project); a sheet or workbook as `.bin` is refused. */
export const MAX_BIN_PART_BYTES = 256 * 1024;
/** Entries in an OOXML zip; a statement export has a dozen or two. */
export const MAX_ZIP_ENTRIES = 1_000;
/** Merged cells (`rowspan`, `colspan`) in an HTML table: SheetJS checks every cell against each. */
export const MAX_HTML_MERGES = 200;

/** The first sheet is taller, wider or larger than the limits allow; nothing of it was read into rows. */
export class SpreadsheetLimitError extends Error {
  constructor(
    readonly limit: 'columns' | 'rows' | 'size' | 'text',
    readonly max: number,
  ) {
    super(
      limit === 'size'
        ? `Spreadsheet unpacks past the max size of ${max} bytes`
        : limit === 'text'
          ? `Spreadsheet holds text past the max length of ${max} characters`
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
 * The format SheetJS would read a file as, among those the import reads: a zip, an OLE compound
 * file, or HTML. Anything else is text (or not a spreadsheet) and is never given to SheetJS.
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
  return htmlText(bytes) === undefined ? undefined : 'html';
}

const HTML_TAGS = ['html', 'table', 'head', 'meta', 'script', 'style', 'div'];

/**
 * The text of a file SheetJS 0.20.3 reads as HTML, else undefined. As `readSync` and
 * `parse_xlml_xml` decide: `<` first, after a UTF-8 BOM or after spaces and line breaks; the text
 * decoded as UTF-8 without its BOM; then in its first 1,024 characters, lower-cased and with
 * quoted runs removed, no `,` or `;` before the first `>` (else it is delimited text), no `<?xml`
 * (else SpreadsheetML), and one of the HTML tags.
 */
function htmlText(bytes: Uint8Array): string | undefined {
  let start = 0;
  if (
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf &&
    bytes[3] === 0x3c
  )
    start = 0;
  else if (bytes[0] === 0x0a || bytes[0] === 0x0d || bytes[0] === 0x20) {
    while (
      start < bytes.length &&
      (bytes[start] === 0x0a || bytes[start] === 0x0d || bytes[start] === 0x20)
    )
      start++;
    if (bytes[start] !== 0x3c) return undefined;
  } else if (bytes[0] !== 0x3c) return undefined;

  const text = utf8(bytes.subarray(start)).replace(/^\uFEFF/, '');
  const opening = text.slice(0, 1024).toLowerCase().replace(/".*?"/g, '');
  const at = (mark: string) => opening.indexOf(mark) & 1023;
  if (at('>') > Math.min(at(','), at(';'))) return undefined;
  if (opening.includes('<?xml')) return undefined;
  if (!HTML_TAGS.some((tag) => opening.includes(`<${tag}`))) return undefined;
  return text;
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
      checkHtml(htmlText(bytes)!, limits);
      return 'html';
    default:
      throw new UnsupportedSpreadsheetError();
  }
}

/**
 * Refuses a row past the limits, a row wider than them, more cells than one full sheet, or more
 * shared strings and comments than that again.
 */
class CellCounter {
  private cellCount = 0;
  private otherCount = 0;

  constructor(private readonly limits: SpreadsheetLimits) {}

  /** A row, counted from 1. */
  row(row: number) {
    if (row > this.limits.maxRows)
      throw new SpreadsheetLimitError('rows', this.limits.maxRows);
  }

  /** `count` more cells, which make `inRow` in their row. */
  cells(inRow: number, count = 1) {
    if (inRow > this.limits.maxColumns)
      throw new SpreadsheetLimitError('columns', this.limits.maxColumns);
    this.cellCount += count;
    if (this.cellCount > this.limits.maxRows * this.limits.maxColumns)
      throw new SpreadsheetLimitError('rows', this.limits.maxRows);
  }

  /** `count` more shared strings or comments. */
  add(count = 1) {
    this.otherCount += count;
    if (this.otherCount > this.limits.maxRows * this.limits.maxColumns)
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
/** Relationships whose target is not parsed as XML, so it may be named anything. */
const OPAQUE_RELATIONSHIPS = new Set([
  'activexcontrolbinary',
  'audio',
  'hyperlink',
  'image',
  'media',
  'oleobject',
  'package',
  'printersettings',
  'video',
  'vbaproject',
]);
const WORKSHEET_RELATIONSHIPS = new Set([
  'chartsheet',
  'dialogsheet',
  'macrosheet',
  'worksheet',
  'xlintlmacrosheet',
  'xlmacrosheet',
]);
const XML_PART = /\.(?:xml|rels|vml)$/;

interface ZipEntry {
  centralSize: number;
  dataStart: number;
  dataDescriptor: boolean;
  localSize: number;
  method: number;
  name: string;
  storedSize: number;
}

/**
 * Walks the zip as SheetJS's reader does (the last end-of-central-directory record, each central
 * directory entry, then the entry's local header for its name and data) and inflates every part
 * with a cap. The rels and content types go first, to tell the worksheets, which get the larger
 * cap, from the other parts.
 */
function checkOoxml(bytes: Uint8Array, limits: SpreadsheetLimits) {
  const entries = readZipEntries(bytes);
  const names = new Set(entries.map((entry) => entry.name));
  if (
    !names.has('xl/workbook.xml') ||
    !names.has('[content_types].xml') ||
    [...names].some((name) => FOREIGN_ZIP_PARTS.has(name))
  )
    throw new UnsupportedSpreadsheetError();

  const sheetMax =
    limits.maxRows * limits.maxColumns * MAX_BYTES_PER_CELL +
    PART_OVERHEAD_BYTES;
  // A worksheet and the shared strings at their allowance, the styles at theirs.
  const budget = { left: 2 * sheetMax + MAX_STYLES_PART_BYTES };
  const counter = new CellCounter(limits);
  const caps = new Map<string, number>();

  const isIndex = (entry: ZipEntry) =>
    entry.name === '[content_types].xml' || entry.name.endsWith('.rels');
  for (const entry of entries.filter(isIndex)) {
    const xml = inflatePart(bytes, entry, MAX_OTHER_PART_BYTES, budget);
    if (entry.name === '[content_types].xml') checkContentTypes(xml);
    else readRelationships(entry.name, xml, caps, sheetMax);
  }
  for (const entry of entries.filter((entry) => !isIndex(entry))) {
    const max =
      caps.get(entry.name) ??
      (entry.name.endsWith('.bin') ? MAX_BIN_PART_BYTES : MAX_OTHER_PART_BYTES);
    const content = inflatePart(bytes, entry, max, budget);
    if (XML_PART.test(entry.name)) countXmlCells(content, counter);
  }
}

function readZipEntries(bytes: Uint8Array): ZipEntry[] {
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

  const entries: ZipEntry[] = [];
  let cursor = u32(eocd + 16);
  for (let index = 0; index < entryCount; index++) {
    const centralSize = u32(cursor + 24);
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
    const localNameLength = u16(localHeader + 26);
    const localExtraLength = u16(localHeader + 28);
    if (flags & 0x2041) throw new UnsupportedSpreadsheetError('Encrypted zip');
    if (hasZip64(bytes, localHeader + 30 + localNameLength, localExtraLength))
      throw new UnsupportedSpreadsheetError('ZIP64 is not supported');
    entries.push({
      centralSize,
      dataDescriptor: (flags & 0x0008) !== 0,
      dataStart: localHeader + 30 + localNameLength + localExtraLength,
      localSize: u32(localHeader + 22),
      method: u16(localHeader + 8),
      name: latin1(
        bytes.subarray(localHeader + 30, localHeader + 30 + localNameLength),
      )
        .replace(/\\/g, '/')
        .replace(/^\/+/, '')
        .toLowerCase(),
      storedSize: u32(localHeader + 18),
    });
  }
  return entries;
}

/**
 * A part's bytes, refused when the zip declares more than `max` for it, when it inflates past
 * `max` or past what is left of the zip's budget, or when it inflates to another size than the
 * zip declares (SheetJS sizes its buffers by the local header). An XML part must be UTF-8.
 */
function inflatePart(
  bytes: Uint8Array,
  entry: ZipEntry,
  max: number,
  budget: { left: number },
): Uint8Array {
  if (entry.localSize > max || entry.centralSize > max)
    throw new SpreadsheetLimitError('size', max);
  const cap = Math.min(max, budget.left);
  let content: Uint8Array;
  if (entry.method === 0) {
    content = bytes.subarray(
      entry.dataStart,
      entry.dataStart + entry.storedSize,
    );
    if (content.length > cap) throw new SpreadsheetLimitError('size', max);
  } else if (entry.method === 8) {
    try {
      content = inflateRawSync(bytes.subarray(entry.dataStart), {
        maxOutputLength: Math.max(cap, 1),
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE')
        throw new SpreadsheetLimitError('size', max);
      throw new UnsupportedSpreadsheetError('Malformed zip');
    }
  } else {
    throw new UnsupportedSpreadsheetError('Unsupported zip compression');
  }
  const localDeclared = entry.localSize !== 0 || !entry.dataDescriptor;
  if (
    (localDeclared && entry.localSize !== content.length) ||
    entry.centralSize !== content.length
  )
    throw new UnsupportedSpreadsheetError('Malformed zip');
  budget.left -= content.length;

  if (XML_PART.test(entry.name)) {
    const utf16 =
      (content[0] === 0xff && content[1] === 0xfe) ||
      (content[0] === 0xfe && content[1] === 0xff);
    if (utf16 || content.includes(0))
      throw new UnsupportedSpreadsheetError('Spreadsheet part is not UTF-8');
  }
  return content;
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

/** An XML tag's attribute, unescaped no further than SheetJS needs here. */
function attribute(tag: string, name: string) {
  return new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')
    .exec(tag)
    ?.slice(1)
    .find((value) => value !== undefined);
}

/**
 * Refuses binary workbook parts (`.xlsb`, whose content types are `application/vnd.ms-excel.*`
 * without `+xml`) and XML parts not named `.xml`, which SheetJS would parse whatever their name.
 */
function checkContentTypes(content: Uint8Array) {
  for (const [tag] of latin1(content).matchAll(
    /<(?:[\w.-]+:)?Override\b[^<>]*>/gi,
  )) {
    const type = (attribute(tag, 'ContentType') ?? '').toLowerCase();
    const part = (attribute(tag, 'PartName') ?? '').toLowerCase();
    if (type.startsWith('application/vnd.ms-excel.') && !type.endsWith('+xml'))
      throw new UnsupportedSpreadsheetError(
        'Binary workbooks are not supported',
      );
    if (type.endsWith('+xml') && !XML_PART.test(part))
      throw new UnsupportedSpreadsheetError();
  }
}

/**
 * The allowance of each part a rels part names (a worksheet's for worksheets and shared strings,
 * `MAX_STYLES_PART_BYTES` for styles), and refuses a parsed part (a sheet, the workbook, styles,
 * strings, comments) whose name is not `.xml`: SheetJS reads a `.bin` one as binary records and
 * any other as XML.
 */
function readRelationships(
  relsName: string,
  content: Uint8Array,
  caps: Map<string, number>,
  sheetMax: number,
) {
  const base = relsName.replace(/(?:^|\/)_rels\/[^/]*$/, '');
  for (const [tag] of latin1(content).matchAll(
    /<(?:[\w.-]+:)?Relationship\b[^<>]*>/gi,
  )) {
    if ((attribute(tag, 'TargetMode') ?? '').toLowerCase() === 'external')
      continue;
    const type = (attribute(tag, 'Type') ?? '').split('/').pop()!.toLowerCase();
    const target = resolvePartName(base, attribute(tag, 'Target') ?? '');
    if (OPAQUE_RELATIONSHIPS.has(type)) continue;
    if (!XML_PART.test(target)) throw new UnsupportedSpreadsheetError();
    if (WORKSHEET_RELATIONSHIPS.has(type) || type === 'sharedstrings')
      caps.set(target, sheetMax);
    else if (type === 'styles') caps.set(target, MAX_STYLES_PART_BYTES);
  }
}

function resolvePartName(base: string, target: string) {
  const parts = target.startsWith('/') ? [] : base.split('/').filter(Boolean);
  for (const segment of target.replace(/\\/g, '/').split('/')) {
    if (segment === '..') parts.pop();
    else if (segment && segment !== '.') parts.push(segment);
  }
  return parts.join('/').toLowerCase();
}

/**
 * Rows (`<row>`, numbered by `r` or one past the last, as SheetJS numbers them), cells (`<c>`),
 * shared strings (`<si>`) and comments (`<comment>`) in a part, with any namespace prefix, and the
 * length of each string: the text runs (`<t>`) of one shared string, inline string or comment may
 * not pass `MAX_STRING_LENGTH` characters. A tag need not be closed to count, so a scan never
 * looks past the next `<`.
 */
function countXmlCells(content: Uint8Array, counter: CellCounter) {
  const xml = latin1(content);
  const tags = /<(?:[\w.-]+:)?(row|c|si|is|comment|t)(?=[\s>/])([^<>]*)/g;
  let row = 0;
  let inRow = 0;
  let stringLength = 0;
  for (let match = tags.exec(xml); match; match = tags.exec(xml)) {
    const end = tags.lastIndex;
    switch (match[1]) {
      case 't': {
        if (xml[end] !== '>' || match[2]!.endsWith('/')) break;
        const [length, next] = textRun(xml, end + 1);
        stringLength += length;
        // Resume after the text, so no tag-like text inside a CDATA section is read twice.
        tags.lastIndex = next;
        if (stringLength > MAX_STRING_LENGTH)
          throw new SpreadsheetLimitError('text', MAX_STRING_LENGTH);
        break;
      }
      case 'c':
        stringLength = 0;
        counter.cells(++inRow);
        break;
      case 'row': {
        const number = /\sr\s*=\s*["'](\d+)["']/.exec(match[2]!);
        row = number ? Number(number[1]) : row + 1;
        inRow = 0;
        stringLength = 0;
        counter.row(row);
        break;
      }
      case 'is':
        stringLength = 0;
        break;
      default:
        stringLength = 0;
        counter.add();
    }
  }
}

/**
 * The characters of a `<t>` element's text from `start` (plain text up to the next tag, and the
 * contents of any `<![CDATA[ ]]>` sections, which may hold `<`), and where the text ends.
 */
function textRun(xml: string, start: number): [number, number] {
  let length = 0;
  let at = start;
  while (at < xml.length) {
    if (xml.startsWith('<![CDATA[', at)) {
      const close = xml.indexOf(']]>', at + 9);
      const end = close < 0 ? xml.length : close;
      length += utf8Length(xml, at + 9, end);
      at = close < 0 ? xml.length : close + 3;
      continue;
    }
    const tag = xml.indexOf('<', at);
    const end = tag < 0 ? xml.length : tag;
    length += utf8Length(xml, at, end);
    at = end;
    if (!xml.startsWith('<![CDATA[', at)) break;
  }
  return [length, at];
}

/** Characters in a run of UTF-8 bytes read as Latin-1: every byte that does not continue one. */
function utf8Length(text: string, start: number, end: number) {
  let length = 0;
  for (let at = start; at < end; at++)
    if ((text.charCodeAt(at) & 0xc0) !== 0x80) length++;
  return length;
}

// -------------------------------------------------------------------------------------------------
// XLS
// -------------------------------------------------------------------------------------------------

/** BIFF2-8 records that hold one cell, with its row and column first. */
const BIFF_CELL_RECORDS = new Set([
  0x0002, // INTEGER (BIFF2)
  0x0003, // NUMBER (BIFF2)
  0x0004, // LABEL (BIFF2)
  0x0005, // BOOLERR (BIFF2)
  0x0006, // FORMULA
  0x00d6, // RSTRING
  0x00fd, // LABELSST
  0x0203, // NUMBER
  0x0204, // LABEL
  0x0205, // BOOLERR
  0x0206, // FORMULA (BIFF3)
  0x027e, // RK
  0x0406, // FORMULA (BIFF4)
]);
const BIFF_MULRK = 0x00bd;
const BIFF_CONTINUE = 0x003c;
const BIFF_SST = 0x00fc;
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

  const u16 = (at: number) => content[at]! | (content[at + 1]! << 8);
  const counter = new CellCounter(limits);
  const rows = new Map<number, number>();
  for (let at = 0; at + 4 <= content.length;) {
    const type = u16(at);
    const data = at + 4;
    at = data + u16(at + 2);
    if (type === BIFF_BOF) {
      rows.clear();
      continue;
    }
    if (type === BIFF_SST && at - data >= 8) {
      const unique = u32(content, data + 4);
      counter.add(unique);
      checkSstStrings(content, data + 8, at, unique);
      continue;
    }
    let count = 0;
    if (BIFF_CELL_RECORDS.has(type) && at - data >= 4) count = 1;
    else if (type === BIFF_MULRK && at - data >= 6) {
      // SheetJS joins the CONTINUE records that follow before reading the last column.
      let end = at;
      while (end + 4 <= content.length && u16(end) === BIFF_CONTINUE)
        end += 4 + u16(end + 2);
      count = Math.max(0, u16(end - 2) - u16(data + 2) + 1);
    }
    if (count === 0) continue;
    const row = u16(data);
    counter.row(row + 1);
    const inRow = (rows.get(row) ?? 0) + count;
    rows.set(row, inRow);
    counter.cells(inRow, count);
  }
}

const u32 = (content: Uint8Array, at: number) =>
  (content[at]! | (content[at + 1]! << 8) | (content[at + 2]! << 16)) +
  content[at + 3]! * 2 ** 24;

/**
 * The shared string table's `unique` strings, read on through the CONTINUE records that hold the
 * rest of the table: none may pass `MAX_STRING_LENGTH` characters. A string's characters may break
 * across records, each continuation starting with its own one-byte width flag.
 */
function checkSstStrings(
  content: Uint8Array,
  start: number,
  end: number,
  unique: number,
) {
  const u16 = (at: number) => content[at]! | (content[at + 1]! << 8);
  const segments: [number, number][] = [[start, end]];
  for (
    let next = end;
    next + 4 <= content.length && u16(next) === BIFF_CONTINUE;
  ) {
    const from = next + 4;
    next = from + u16(next + 2);
    segments.push([from, Math.min(next, content.length)]);
  }
  let segment = 0;
  let at = start;
  const nextSegment = () => {
    segment++;
    if (segment >= segments.length) return false;
    at = segments[segment]![0];
    return true;
  };
  for (let index = 0; index < unique; index++) {
    if (at >= segments[segment]![1] && !nextSegment()) return;
    if (at + 3 > segments[segment]![1]) return;
    const characters = u16(at);
    const flags = content[at + 2]!;
    at += 3;
    if (characters > MAX_STRING_LENGTH)
      throw new SpreadsheetLimitError('text', MAX_STRING_LENGTH);
    let extra = 0;
    if (flags & 0x08) {
      extra += 4 * u16(at);
      at += 2;
    }
    if (flags & 0x04) {
      extra += u32(content, at);
      at += 4;
    }
    let left = characters;
    let width = flags & 0x01 ? 2 : 1;
    while (left > 0) {
      const fit = Math.min(
        left,
        Math.floor((segments[segment]![1] - at) / width),
      );
      at += fit * width;
      left -= fit;
      if (left === 0) break;
      if (!nextSegment()) return;
      width = content[at]! & 0x01 ? 2 : 1;
      at++;
    }
    while (extra > 0) {
      const room = segments[segment]![1] - at;
      if (extra <= room) {
        at += extra;
        break;
      }
      extra -= room;
      if (!nextSegment()) return;
    }
  }
}

// -------------------------------------------------------------------------------------------------
// HTML
// -------------------------------------------------------------------------------------------------

/**
 * Rows and cells as SheetJS's `html_to_sheet` finds them, counted generously: a row at every
 * `<tr…>` and a cell at every `<td` or `<th`, comments left out. A `rowspan` or `colspan` above 1
 * is a merge, and SheetJS checks every cell against every merge.
 */
function checkHtml(html: string, limits: SpreadsheetLimits) {
  const text = withoutComments(html);
  const counter = new CellCounter(limits);
  const tags = /<(?:(tr)[^<>]*>|t[dh])/gi;
  let row = 0;
  let inRow = 0;
  for (let match = tags.exec(text); match; match = tags.exec(text)) {
    if (match[1]) {
      counter.row(++row);
      inRow = 0;
    } else counter.cells(++inRow);
  }

  let merges = 0;
  for (const [, name, value] of text.matchAll(
    /\s(rowspan|colspan)\s*=\s*["']?\s*([^"'\s>]*)/gi,
  )) {
    const span = Number(value);
    if (!(span > 1)) continue;
    if (name!.toLowerCase() === 'colspan' && span > limits.maxColumns)
      throw new SpreadsheetLimitError('columns', limits.maxColumns);
    if (name!.toLowerCase() === 'rowspan' && span > limits.maxRows)
      throw new SpreadsheetLimitError('rows', limits.maxRows);
    if (++merges > MAX_HTML_MERGES)
      throw new UnsupportedSpreadsheetError('Too many merged cells');
  }
}

/** The text without its `<!-- -->` comments, as SheetJS drops them, in one pass. */
function withoutComments(html: string) {
  const kept: string[] = [];
  let from = 0;
  for (
    let open = html.indexOf('<!--');
    open >= 0;
    open = html.indexOf('<!--', from)
  ) {
    kept.push(html.slice(from, open));
    const close = html.indexOf('-->', open + 4);
    if (close < 0) return kept.join('');
    from = close + 3;
  }
  kept.push(html.slice(from));
  return kept.join('');
}

function latin1(bytes: Uint8Array) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
    'latin1',
  );
}

function utf8(bytes: Uint8Array) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
    'utf8',
  );
}
