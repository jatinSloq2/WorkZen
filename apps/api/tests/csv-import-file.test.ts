import { describe, expect, it } from 'vitest';
import { IMPORT_MAX_BYTES, IMPORT_MAX_CELL_CHARS, IMPORT_MAX_COLUMNS, IMPORT_MAX_ROWS } from '@work/shared';
import { inspectBytes, readCsv } from '../src/lib/csv-file';

/** Phase 12B-2a: the byte level. No database is touched. */

const read = (text: string | Buffer, delimiter?: 'comma' | 'semicolon' | 'tab') =>
  readCsv(Buffer.isBuffer(text) ? text : Buffer.from(text), { delimiter, collectRows: true });
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return (err as { code?: string }).code;
  }
  return undefined;
};

describe('reading a file', () => {
  it('reads UTF-8 with and without a byte order mark', () => {
    const plain = read('Title,Note\nCafé,ok\n');
    const bom = read(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Title,Note\nCafé,ok\n')]));
    expect(bom.headers).toEqual(['Title', 'Note']);
    expect(bom.rows).toEqual(plain.rows);
    expect(plain.rows).toEqual([['Café', 'ok']]);
  });

  it('detects comma, semicolon and tab, or takes the one asked for', () => {
    expect(read('a;b\n1;2\n').delimiter).toBe('semicolon');
    expect(read('a\tb\n1\t2\n').delimiter).toBe('tab');
    expect(read('a,b\n1,2\n').delimiter).toBe('comma');
    expect(read('a;b,c\n1;2,3\n', 'comma').headers).toEqual(['a;b', 'c']);
  });

  it('handles quotes, doubled quotes, embedded newlines and CRLF', () => {
    const r = read('Title,Description\r\n"A, B","say ""hi""\r\nsecond line"\r\n');
    expect(r.rows).toEqual([['A, B', 'say "hi"\nsecond line']]);
    expect(r.rowCount).toBe(1);
  });

  it('reports ragged rows with their number, and empty and repeated headers', () => {
    const r = read('Title,,Labels,Labels\nA,b,c,d\nB,x\n');
    const codes = r.problems.map((p) => `${p.code}:${p.row}`);
    expect(codes).toContain('RAGGED_ROW:3');
    expect(codes).toContain('EMPTY_HEADER:1');
    expect(codes).toContain('DUPLICATE_HEADER:1');
    expect(r.problems.find((p) => p.code === 'RAGGED_ROW')!.message).toBe('Row 3 has 2 values but the header has 4');
  });

  it('keeps only a short sample of rows', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `row${i},x`).join('\n');
    const r = readCsv(Buffer.from(`a,b\n${lines}\n`), { collectRows: false });
    expect(r.sampleRows).toHaveLength(5);
    expect(r.rows).toHaveLength(0);
    expect(r.rowCount).toBe(20);
  });
});

describe('refusing a bad file', () => {
  it('refuses UTF-16, with or without a mark', () => {
    const withMark = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('a,b\n1,2\n', 'utf16le')]);
    expect(code(() => read(withMark))).toBe('FILE_UTF16');
    expect(code(() => read(Buffer.from('a,b\n1,2\n', 'utf16le')))).toBe('FILE_UTF16');
    expect(code(() => read(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('ab')])))).toBe('FILE_UTF16');
  });

  it('refuses binary files by their first bytes and by their content', () => {
    expect(code(() => read(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])))).toBe('FILE_BINARY');
    expect(code(() => read(Buffer.from('%PDF-1.7 ...')))).toBe('FILE_BINARY');
    expect(code(() => read(Buffer.from([0x61, 0x2c, 0x62, 0x0a, 0x01, 0x00, 0x02, 0x03])))).toBe('FILE_BINARY');
    expect(code(() => read(Buffer.from([0x61, 0x2c, 0x62, 0x0a, 0x01, 0x01, 0x02, 0x03, 0x04])))).toBe('FILE_BINARY');
  });

  it('refuses text that is not valid UTF-8', () => {
    expect(code(() => read(Buffer.from([0x61, 0x2c, 0x62, 0x0a, 0xc3, 0x28, 0x2c, 0x31, 0x0a])))).toBe('FILE_NOT_UTF8');
  });

  it('refuses an empty file, a file with no header, and a header with no rows', () => {
    expect(code(() => inspectBytes(Buffer.alloc(0)))).toBe('EMPTY_FILE');
    expect(code(() => read('\n\n'))).toBe('FILE_EMPTY');
    expect(code(() => read('Title,Note\n'))).toBe('FILE_NO_ROWS');
  });

  it('refuses a file over the size limit before parsing it', () => {
    expect(code(() => inspectBytes(Buffer.alloc(IMPORT_MAX_BYTES + 1, 0x61)))).toBe('FILE_TOO_LARGE');
  });

  it('refuses too many rows, too many columns and an oversized cell', () => {
    const rows = `a\n${'x\n'.repeat(IMPORT_MAX_ROWS + 1)}`;
    expect(code(() => read(rows))).toBe('FILE_TOO_MANY_ROWS');
    expect(code(() => read(`a\n${'x\n'.repeat(IMPORT_MAX_ROWS)}`))).toBeUndefined();
    const wide = `${Array.from({ length: IMPORT_MAX_COLUMNS + 1 }, (_, i) => `c${i}`).join(',')}\n1\n`;
    expect(code(() => read(wide))).toBe('FILE_TOO_MANY_COLUMNS');
    expect(code(() => read(`a,b\n${'z'.repeat(IMPORT_MAX_CELL_CHARS + 1)},1\n`))).toBe('FILE_CELL_TOO_LONG');
    expect(code(() => read(`a,b\n${'z'.repeat(IMPORT_MAX_CELL_CHARS)},1\n`))).toBeUndefined();
  });

  it('refuses a quote that never closes, quickly and without holding the rest of the file', () => {
    const started = Date.now();
    const hostile = `a,b\n"${'x,\n'.repeat(3000)}`;
    expect(code(() => read(hostile))).toBe('FILE_UNTERMINATED_QUOTE');
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
