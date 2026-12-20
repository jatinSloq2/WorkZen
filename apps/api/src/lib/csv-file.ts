import {
  CSV_DELIMITERS,
  CsvFormatError,
  CsvLimitError,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_CELL_CHARS,
  IMPORT_MAX_COLUMNS,
  IMPORT_MAX_FILE_PROBLEMS,
  IMPORT_MAX_ROWS,
  IMPORT_SAMPLE_CELL_CHARS,
  IMPORT_SAMPLE_ROWS,
  createCsvParser,
  detectDelimiter,
  type CsvDelimiterName,
  type ImportFileProblemDto,
} from '@work/shared';
import { AppError } from './errors';

/**
 * Phase 12B-2a. From the bytes of an uploaded file to rows. Judges the bytes first (size, byte
 * order mark, UTF-16, binary files, invalid UTF-8), then feeds the text to the shared parser in
 * 64 KB pieces, so the decoded text is never held twice. The parser enforces the row, column and
 * cell limits as it goes. Every refusal is an AppError with a message a person can act on.
 */

const CHUNK_BYTES = 64 * 1024;
const SAMPLE_BYTES = 64 * 1024;

const refuse = (code: string, message: string, status = 422) => new AppError(status, code, message);

const SAVE_AS_CSV = 'In your spreadsheet program choose Save As, then CSV UTF-8, and upload that file.';

const SIGNATURES: { bytes: number[]; what: string }[] = [
  { bytes: [0x50, 0x4b, 0x03, 0x04], what: 'an Excel workbook or a zip archive' },
  { bytes: [0xd0, 0xcf, 0x11, 0xe0], what: 'an old Excel workbook' },
  { bytes: [0x25, 0x50, 0x44, 0x46], what: 'a PDF' },
  { bytes: [0x1f, 0x8b], what: 'a compressed file' },
  { bytes: [0x89, 0x50, 0x4e, 0x47], what: 'an image' },
  { bytes: [0xff, 0xd8, 0xff], what: 'an image' },
  { bytes: [0x47, 0x49, 0x46, 0x38], what: 'an image' },
  { bytes: [0x4d, 0x5a], what: 'a program' },
];

const startsWith = (buf: Buffer, bytes: number[]) => bytes.every((b, i) => buf[i] === b);

/** Refuses a file that is not UTF-8 text. Returns where the text starts (after a byte order mark). */
export function inspectBytes(buf: Buffer): number {
  if (buf.length === 0) throw refuse('EMPTY_FILE', 'The file is empty');
  if (buf.length > IMPORT_MAX_BYTES) {
    throw refuse('FILE_TOO_LARGE', `Files can be up to ${IMPORT_MAX_BYTES / (1024 * 1024)} MB`, 413);
  }
  if (startsWith(buf, [0xff, 0xfe]) || startsWith(buf, [0xfe, 0xff])) {
    throw refuse('FILE_UTF16', `This file is saved as UTF-16, which cannot be read. ${SAVE_AS_CSV}`);
  }
  for (const s of SIGNATURES) {
    if (startsWith(buf, s.bytes)) {
      throw refuse('FILE_BINARY', `This looks like ${s.what}, not a CSV file. ${SAVE_AS_CSV}`);
    }
  }
  let controls = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i]!;
    if (b === 0) {
      // UTF-16 without a mark: letters with a zero byte after (or before) each one.
      const head = buf.subarray(0, 64);
      const zeros = head.filter((x) => x === 0).length;
      if (head.length >= 4 && zeros * 3 >= head.length) {
        throw refuse('FILE_UTF16', `This file is saved as UTF-16, which cannot be read. ${SAVE_AS_CSV}`);
      }
      throw refuse('FILE_BINARY', 'This is not a text file (it contains binary data)');
    }
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) controls += 1;
  }
  if (controls * 1000 > buf.length) {
    throw refuse('FILE_BINARY', 'This is not a text file (it contains binary data)');
  }
  return startsWith(buf, [0xef, 0xbb, 0xbf]) ? 3 : 0;
}

export type CsvRead = {
  delimiter: CsvDelimiterName;
  headers: string[];
  /** Data rows, when asked for. */
  rows: string[][];
  /** Data rows read (blank lines are not rows). */
  rowCount: number;
  sampleRows: string[][];
  /** Problems with the file itself, at most IMPORT_MAX_FILE_PROBLEMS. */
  problems: ImportFileProblemDto[];
};

export function readCsv(
  buf: Buffer,
  options: { delimiter?: CsvDelimiterName; collectRows: boolean },
): CsvRead {
  const start = inspectBytes(buf);
  const body = buf.subarray(start);

  const sample = new TextDecoder('utf-8').decode(body.subarray(0, SAMPLE_BYTES));
  const delimiter = options.delimiter ?? detectDelimiter(sample);

  const problems: ImportFileProblemDto[] = [];
  const rows: string[][] = [];
  const sampleRows: string[][] = [];
  let headers: string[] = [];
  let rowCount = 0;

  const parser = createCsvParser({
    delimiter: CSV_DELIMITERS[delimiter],
    limits: {
      maxRows: IMPORT_MAX_ROWS,
      maxColumns: IMPORT_MAX_COLUMNS,
      maxCellChars: IMPORT_MAX_CELL_CHARS,
    },
    onRow: (cells, row) => {
      if (row === 1) {
        headers = cells.map((c) => c.trim());
        return;
      }
      rowCount += 1;
      if (sampleRows.length < IMPORT_SAMPLE_ROWS) {
        sampleRows.push(cells.map((c) => c.slice(0, IMPORT_SAMPLE_CELL_CHARS)));
      }
      if (options.collectRows) rows.push(cells.slice());
    },
    onProblem: (p) => {
      if (problems.length < IMPORT_MAX_FILE_PROBLEMS) {
        problems.push({ row: p.row, code: p.code, message: p.message });
      }
    },
  });

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    for (let at = 0; at < body.length; at += CHUNK_BYTES) {
      parser.write(decoder.decode(body.subarray(at, at + CHUNK_BYTES), { stream: true }));
    }
    parser.write(decoder.decode());
    parser.end();
  } catch (err) {
    if (err instanceof CsvLimitError) {
      const code =
        err.code === 'TOO_MANY_ROWS'
          ? 'FILE_TOO_MANY_ROWS'
          : err.code === 'TOO_MANY_COLUMNS'
            ? 'FILE_TOO_MANY_COLUMNS'
            : 'FILE_CELL_TOO_LONG';
      throw refuse(code, `${err.message}. Split the file and import it in parts.`);
    }
    if (err instanceof CsvFormatError) {
      throw refuse('FILE_UNTERMINATED_QUOTE', `${err.message}. Check for a stray double quote.`);
    }
    if (err instanceof TypeError) {
      throw refuse('FILE_NOT_UTF8', `This file is not UTF-8 text. ${SAVE_AS_CSV}`);
    }
    throw err;
  }

  if (headers.length === 0) throw refuse('FILE_EMPTY', 'The file has no header row');
  if (rowCount === 0) throw refuse('FILE_NO_ROWS', 'The file has a header row but no rows of data');

  // Header notes. Duplicates are allowed (a column is mapped by its position), but worth saying.
  const places = new Map<string, number[]>();
  headers.forEach((h, i) => {
    if (h === '') {
      if (problems.length < IMPORT_MAX_FILE_PROBLEMS) {
        problems.push({ row: 1, code: 'EMPTY_HEADER', message: `Column ${i + 1} has no header` });
      }
      return;
    }
    const key = h.toLowerCase();
    places.set(key, [...(places.get(key) ?? []), i + 1]);
  });
  for (const [key, cols] of places) {
    if (cols.length > 1 && problems.length < IMPORT_MAX_FILE_PROBLEMS) {
      const name = headers[cols[0]! - 1] ?? key;
      problems.push({
        row: 1,
        code: 'DUPLICATE_HEADER',
        message: `The header “${name}” appears in columns ${cols.join(', ')}. Each is mapped by its position`,
      });
    }
  }
  return { delimiter, headers, rows, rowCount, sampleRows, problems };
}
