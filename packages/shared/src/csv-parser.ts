/**
 * Phase 12B-2a. A strict, bounded CSV parser. It is a pure state machine over strings: no regular
 * expressions (so none can run forever), no input it cannot finish. Text goes in in chunks with
 * `write`, rows come out through `onRow` one at a time, and the three limits (rows, columns,
 * characters in a cell) stop the parse the moment they are crossed, so a hostile file never makes
 * the server hold more than one row of work in memory. Turning bytes into text (byte order mark,
 * encoding checks) is the caller's job: see `apps/api/src/lib/csv-file.ts`.
 *
 * What it understands: a comma, semicolon or tab between values; values in double quotes with
 * "" for a quote; line breaks inside quotes; LF, CRLF and a lone CR between rows; empty lines are
 * skipped. What it reports instead of guessing: a row with a different number of values than the
 * header, a quote in the middle of an unquoted value, text after a closing quote. What it refuses:
 * a quoted value that never ends, and any of the limits.
 */

export const CSV_DELIMITERS = { comma: ',', semicolon: ';', tab: '\t' } as const;
export type CsvDelimiterName = keyof typeof CSV_DELIMITERS;
export const CSV_DELIMITER_NAMES = ['comma', 'semicolon', 'tab'] as const satisfies readonly CsvDelimiterName[];

export type CsvLimits = { maxRows: number; maxColumns: number; maxCellChars: number };

/** Something wrong with one row that does not stop the parse. `row` 1 is the header. */
export type CsvProblem = {
  row: number;
  code: 'RAGGED_ROW' | 'BAD_QUOTE';
  message: string;
};

/** The file crossed a limit. The parse stops; nothing is kept. */
export class CsvLimitError extends Error {
  constructor(
    public readonly code: 'TOO_MANY_ROWS' | 'TOO_MANY_COLUMNS' | 'CELL_TOO_LONG',
    message: string,
    public readonly row: number | null = null,
  ) {
    super(message);
    this.name = 'CsvLimitError';
  }
}

/** The file is not well formed in a way that makes the rest unreadable. */
export class CsvFormatError extends Error {
  constructor(
    public readonly code: 'UNTERMINATED_QUOTE',
    message: string,
    public readonly row: number,
  ) {
    super(message);
    this.name = 'CsvFormatError';
  }
}

export type CsvParserOptions = {
  delimiter: string;
  limits: CsvLimits;
  /** Called once per row, header first (row 1). The array is the parser's own: do not keep it. */
  onRow: (cells: string[], row: number) => void;
  onProblem?: (problem: CsvProblem) => void;
};

const START = 0;
const UNQUOTED = 1;
const QUOTED = 2;
const AFTER_QUOTE = 3;

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function createCsvParser(options: CsvParserOptions) {
  const { delimiter, limits, onRow, onProblem } = options;
  if (delimiter.length !== 1) throw new Error('The delimiter must be one character');

  let state = START;
  let field = '';
  let fieldWasQuoted = false;
  let fields: string[] = [];
  let recordStarted = false;
  let sawCarriageReturn = false;
  let badQuoteReported = false;
  /** The number of the record being read. The header is 1. */
  let row = 1;
  let headerWidth = -1;
  let finished = false;

  const tooLong = () =>
    new CsvLimitError(
      'CELL_TOO_LONG',
      `Row ${row}, column ${fields.length + 1} has more than ${limits.maxCellChars.toLocaleString('en-US')} characters in one cell`,
      row,
    );

  function endField() {
    // A quoted value keeps CRLF breaks as plain line feeds, so a description reads the same everywhere.
    fields.push(fieldWasQuoted && field.includes('\r') ? field.split('\r\n').join('\n') : field);
    if (fields.length > limits.maxColumns) {
      throw new CsvLimitError(
        'TOO_MANY_COLUMNS',
        `Row ${row} has more than ${plural(limits.maxColumns, 'column', 'columns')}`,
        row,
      );
    }
    field = '';
    fieldWasQuoted = false;
  }

  function endRecord() {
    if (!recordStarted) {
      // An empty line is not a row.
      state = START;
      return;
    }
    endField();
    if (row === 1) {
      headerWidth = fields.length;
    } else {
      if (row - 1 > limits.maxRows) {
        throw new CsvLimitError(
          'TOO_MANY_ROWS',
          `The file has more than ${plural(limits.maxRows, 'row', 'rows')} of data`,
          row,
        );
      }
      if (fields.length !== headerWidth) {
        onProblem?.({
          row,
          code: 'RAGGED_ROW',
          message: `Row ${row} has ${plural(fields.length, 'value', 'values')} but the header has ${headerWidth}`,
        });
      }
    }
    const done = fields;
    fields = [];
    recordStarted = false;
    badQuoteReported = false;
    state = START;
    onRow(done, row);
    row += 1;
  }

  function badQuote(message: string) {
    if (badQuoteReported) return;
    badQuoteReported = true;
    onProblem?.({ row, code: 'BAD_QUOTE', message: `Row ${row}: ${message}` });
  }

  function write(chunk: string) {
    if (finished) throw new Error('The parser has already ended');
    for (let i = 0; i < chunk.length; i += 1) {
      const c = chunk[i]!;
      if (sawCarriageReturn) {
        sawCarriageReturn = false;
        if (c === '\n') continue; // the second half of CRLF
      }
      const isBreak = c === '\n' || c === '\r';
      switch (state) {
        case START:
          if (isBreak) {
            if (c === '\r') sawCarriageReturn = true;
            endRecord();
          } else if (c === delimiter) {
            recordStarted = true;
            endField();
          } else if (c === '"') {
            recordStarted = true;
            fieldWasQuoted = true;
            state = QUOTED;
          } else {
            recordStarted = true;
            field = c;
            state = UNQUOTED;
          }
          break;
        case UNQUOTED:
          if (isBreak) {
            if (c === '\r') sawCarriageReturn = true;
            endRecord();
          } else if (c === delimiter) {
            endField();
            state = START;
          } else {
            if (c === '"') badQuote('a quote in the middle of a value. Wrap the whole value in quotes and double the inner quotes');
            field += c;
            if (field.length > limits.maxCellChars) throw tooLong();
          }
          break;
        case QUOTED:
          if (c === '"') {
            state = AFTER_QUOTE;
          } else {
            field += c;
            if (field.length > limits.maxCellChars) throw tooLong();
          }
          break;
        case AFTER_QUOTE:
          if (c === '"') {
            field += '"';
            if (field.length > limits.maxCellChars) throw tooLong();
            state = QUOTED;
          } else if (isBreak) {
            if (c === '\r') sawCarriageReturn = true;
            endRecord();
          } else if (c === delimiter) {
            endField();
            state = START;
          } else {
            badQuote('text after the closing quote of a value');
            field += c;
            state = UNQUOTED;
          }
          break;
      }
    }
  }

  function end() {
    if (finished) return;
    finished = true;
    if (state === QUOTED) {
      throw new CsvFormatError(
        'UNTERMINATED_QUOTE',
        `Row ${row} opens a quoted value that is never closed`,
        row,
      );
    }
    if (recordStarted) endRecord();
  }

  return { write, end, get rowsRead() { return row - 1; } };
}

/**
 * Guesses the delimiter from the first lines of the file (text without a byte order mark): the
 * one that appears outside quotes in every sampled line, most often. The header line decides ties
 * in favour of the comma, then the semicolon. A file with one column has no delimiter: comma.
 */
export function detectDelimiter(sample: string): CsvDelimiterName {
  const MAX_LINES = 5;
  const lines: Record<CsvDelimiterName, number>[] = [];
  let counts: Record<CsvDelimiterName, number> = { comma: 0, semicolon: 0, tab: 0 };
  let inQuotes = false;
  let hasContent = false;
  for (let i = 0; i < sample.length && lines.length < MAX_LINES; i += 1) {
    const c = sample[i]!;
    if (c === '"') {
      inQuotes = !inQuotes;
      hasContent = true;
    } else if (!inQuotes && (c === '\n' || c === '\r')) {
      if (hasContent) lines.push(counts);
      counts = { comma: 0, semicolon: 0, tab: 0 };
      hasContent = false;
    } else if (!inQuotes && c === ',') {
      counts.comma += 1;
      hasContent = true;
    } else if (!inQuotes && c === ';') {
      counts.semicolon += 1;
      hasContent = true;
    } else if (!inQuotes && c === '\t') {
      counts.tab += 1;
      hasContent = true;
    } else {
      hasContent = true;
    }
  }
  if (hasContent && lines.length < MAX_LINES) lines.push(counts);
  const header = lines[0];
  if (!header) return 'comma';

  let best: CsvDelimiterName = 'comma';
  let bestScore = 0;
  for (const name of CSV_DELIMITER_NAMES) {
    const width = header[name];
    if (width === 0) continue;
    const consistent = lines.filter((l) => l[name] === width).length;
    const score = consistent * 100_000 + width;
    if (score > bestScore) {
      best = name;
      bestScore = score;
    }
  }
  return best;
}
