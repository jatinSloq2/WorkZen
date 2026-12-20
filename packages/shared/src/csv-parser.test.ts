import { describe, expect, it } from 'vitest';
import {
  CsvFormatError,
  CsvLimitError,
  createCsvParser,
  detectDelimiter,
  type CsvLimits,
  type CsvProblem,
} from './csv-parser';

const LIMITS: CsvLimits = { maxRows: 100, maxColumns: 20, maxCellChars: 1000 };

function parse(text: string, delimiter = ',', limits: CsvLimits = LIMITS, chunk = text.length || 1) {
  const rows: string[][] = [];
  const problems: CsvProblem[] = [];
  const parser = createCsvParser({
    delimiter,
    limits,
    onRow: (cells) => rows.push(cells.slice()),
    onProblem: (p) => problems.push(p),
  });
  for (let i = 0; i < text.length; i += chunk) parser.write(text.slice(i, i + chunk));
  parser.end();
  return { rows, problems };
}

describe('csv parser', () => {
  it('reads simple rows with LF, CRLF and a lone CR', () => {
    const expected = [['a', 'b'], ['1', '2'], ['3', '4']];
    expect(parse('a,b\n1,2\n3,4\n').rows).toEqual(expected);
    expect(parse('a,b\r\n1,2\r\n3,4\r\n').rows).toEqual(expected);
    expect(parse('a,b\r1,2\r3,4').rows).toEqual(expected);
  });

  it('reads quoted values, doubled quotes and line breaks inside quotes', () => {
    const { rows, problems } = parse('a,b\n"x, y","say ""hi"""\n"line1\nline2","l1\r\nl2"\n');
    expect(rows[1]).toEqual(['x, y', 'say "hi"']);
    expect(rows[2]).toEqual(['line1\nline2', 'l1\nl2']);
    expect(problems).toEqual([]);
  });

  it('reads semicolon and tab files', () => {
    expect(parse('a;b\n1;2', ';').rows).toEqual([['a', 'b'], ['1', '2']]);
    expect(parse('a\tb\n1\t2', '\t').rows).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('skips empty lines and keeps trailing empty values', () => {
    expect(parse('a,b,c\n\n1,,\n\n').rows).toEqual([['a', 'b', 'c'], ['1', '', '']]);
  });

  it('gives the same result when the text arrives one character at a time', () => {
    const text = 'a,b\r\n"x ""q"" y","l1\r\nl2"\r\n3,4';
    expect(parse(text, ',', LIMITS, 1).rows).toEqual(parse(text).rows);
  });

  it('reports a ragged row with its number and still returns it', () => {
    const { rows, problems } = parse('a,b,c\n1,2,3\n4,5\n6,7,8,9\n');
    expect(rows).toHaveLength(4);
    expect(problems.map((p) => [p.row, p.code])).toEqual([[3, 'RAGGED_ROW'], [4, 'RAGGED_ROW']]);
    expect(problems[0]!.message).toBe('Row 3 has 2 values but the header has 3');
  });

  it('reports a quote in the middle of a value, and text after a closing quote, once per row', () => {
    const { rows, problems } = parse('a,b\n5" pipe,"ok"x\n');
    expect(rows[1]).toEqual(['5" pipe', 'okx']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ row: 2, code: 'BAD_QUOTE' });
  });

  it('refuses a quoted value that never ends', () => {
    expect(() => parse('a,b\n1,"never closed\n3,4\n')).toThrow(CsvFormatError);
  });

  it('stops at too many rows, too many columns and an oversized cell', () => {
    const small: CsvLimits = { maxRows: 3, maxColumns: 2, maxCellChars: 5 };
    expect(() => parse('a,b\n1,2\n3,4\n5,6\n', ',', small)).not.toThrow();
    expect(() => parse('a,b\n1,2\n3,4\n5,6\n7,8\n', ',', small)).toThrowError(
      expect.objectContaining({ code: 'TOO_MANY_ROWS' }),
    );
    expect(() => parse('a,b,c\n', ',', small)).toThrowError(
      expect.objectContaining({ code: 'TOO_MANY_COLUMNS' }),
    );
    expect(() => parse('a,b\nabcdef,2\n', ',', small)).toThrowError(CsvLimitError);
    expect(() => parse('a,b\n"abcdef",2\n', ',', small)).toThrowError(
      expect.objectContaining({ code: 'CELL_TOO_LONG', row: 2 }),
    );
  });

  it('finishes quickly on hostile input without regular expressions to blow up', () => {
    const started = Date.now();
    parse(`a,b\n${'"'.repeat(900)}\n`, ',', { ...LIMITS, maxCellChars: 1000 });
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('delimiter detection', () => {
  it('picks the separator that appears in every line', () => {
    expect(detectDelimiter('a,b,c\n1,2,3\n')).toBe('comma');
    expect(detectDelimiter('a;b;c\n1;2;3\n')).toBe('semicolon');
    expect(detectDelimiter('a\tb\tc\n1\t2\t3\n')).toBe('tab');
  });

  it('ignores separators inside quotes and falls back to comma', () => {
    expect(detectDelimiter('"a,b,c";d\n"1,2,3";4\n')).toBe('semicolon');
    expect(detectDelimiter('title\nsomething\n')).toBe('comma');
  });
});
