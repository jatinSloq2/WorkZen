import { describe, expect, it } from 'vitest';
import { importMappingSchema, importOptionsSchema, defaultImportOptions } from './csv-import';
import { applyImportPreset } from './csv-import-presets';
import {
  fold,
  parseEstimate,
  parseImportDate,
  parsePriority,
  splitLabels,
} from './csv-import-values';

describe('import dates', () => {
  it('reads each format', () => {
    expect(parseImportDate('2025-03-31', 'iso')).toBe('2025-03-31');
    expect(parseImportDate('2025-03-31T10:00:00Z', 'iso')).toBe('2025-03-31');
    expect(parseImportDate('31/03/2025', 'dmy')).toBe('2025-03-31');
    expect(parseImportDate('31.03.25', 'dmy')).toBe('2025-03-31');
    expect(parseImportDate('03/31/2025', 'mdy')).toBe('2025-03-31');
    expect(parseImportDate('2025/03/31', 'ymd')).toBe('2025-03-31');
    expect(parseImportDate('15/Jan/24 9:30 AM', 'dmon')).toBe('2024-01-15');
    expect(parseImportDate('5 March 2024', 'dmon')).toBe('2024-03-05');
  });

  it('refuses dates that do not exist or do not fit the format', () => {
    expect(parseImportDate('2025-02-30', 'iso')).toBeNull();
    expect(parseImportDate('31/02/2025', 'dmy')).toBeNull();
    expect(parseImportDate('13/31/2025', 'mdy')).toBeNull();
    expect(parseImportDate('31/03/2025', 'iso')).toBeNull();
    expect(parseImportDate('15/Foo/24', 'dmon')).toBeNull();
    expect(parseImportDate('x'.repeat(500), 'iso')).toBeNull();
    expect(parseImportDate('', 'iso')).toBeNull();
  });

  it('reads a two digit year with the usual pivot', () => {
    expect(parseImportDate('01/01/69', 'dmy')).toBe('2069-01-01');
    expect(parseImportDate('01/01/70', 'dmy')).toBe('1970-01-01');
  });
});

describe('import estimates', () => {
  it('converts seconds, minutes and hours to hours with two decimals', () => {
    expect(parseEstimate('28800', 'seconds')).toEqual({ ok: true, hours: 8 });
    expect(parseEstimate('90', 'minutes')).toEqual({ ok: true, hours: 1.5 });
    expect(parseEstimate('1,5', 'hours')).toEqual({ ok: true, hours: 1.5 });
    expect(parseEstimate('1000', 'seconds')).toEqual({ ok: true, hours: 0.28 });
  });

  it('refuses text, negatives and more than 1,000 hours', () => {
    expect(parseEstimate('soon', 'hours')).toEqual({ ok: false, reason: 'number' });
    expect(parseEstimate('-3', 'hours')).toEqual({ ok: false, reason: 'negative' });
    expect(parseEstimate('1001', 'hours')).toEqual({ ok: false, reason: 'range' });
    expect(parseEstimate('4000000', 'seconds')).toEqual({ ok: false, reason: 'range' });
  });
});

describe('import words', () => {
  it('maps usual priority names', () => {
    expect(parsePriority('Highest')).toBe('urgent');
    expect(parsePriority('Lowest')).toBe('low');
    expect(parsePriority('Medium')).toBe('medium');
    expect(parsePriority('whatever')).toBeNull();
    expect(parsePriority('P1', { p1: 'high' })).toBe('high');
  });

  it('splits labels and drops empty pieces and repeats', () => {
    expect(splitLabels('bug, Backend ,,BUG', 'comma')).toEqual(['bug', 'Backend']);
    expect(splitLabels('a b  c', 'space')).toEqual(['a', 'b', 'c']);
    expect(splitLabels('a|b', 'pipe')).toEqual(['a', 'b']);
  });

  it('compares names without case or accents', () => {
    expect(fold(' Café ')).toBe('cafe');
  });
});

describe('mapping and options schemas', () => {
  it('needs a title and refuses one column for two fields', () => {
    expect(importMappingSchema.safeParse({}).success).toBe(false);
    expect(importMappingSchema.safeParse({ title: 0, description: 1 }).success).toBe(true);
    const twice = importMappingSchema.safeParse({ title: 0, description: 0 });
    expect(twice.success).toBe(false);
    expect(importMappingSchema.safeParse({ title: 0, labels: [1, 1] }).success).toBe(false);
    expect(importMappingSchema.safeParse({ title: 0, nonsense: 1 }).success).toBe(false);
  });

  it('fills option defaults', () => {
    const o = defaultImportOptions();
    expect(o).toMatchObject({
      dateFormat: 'iso',
      labelSeparator: 'comma',
      estimateUnit: 'hours',
      createMissingLabels: false,
      existingParents: false,
      preset: null,
    });
    expect(importOptionsSchema.safeParse({ dateFormat: 'nope' }).success).toBe(false);
  });
});

describe('Jira preset', () => {
  const headers = [
    'Summary', 'Issue key', 'Issue id', 'Issue Type', 'Status', 'Priority', 'Assignee',
    'Reporter', 'Created', 'Due Date', 'Labels', 'Labels', 'Description', 'Original Estimate',
    'Parent id',
  ];

  it('fills the mapping from the usual Jira headers', () => {
    const r = applyImportPreset(headers, 'jira');
    expect(r.mapping).toEqual({
      title: 0, description: 12, type: 3, status: 4, priority: 5, assignee: 6, reporter: 7,
      labels: [10, 11], startDate: 8, dueDate: 9, estimate: 13, parentRowId: 14, rowId: 2,
    });
    expect(r.options).toMatchObject({ dateFormat: 'dmon', estimateUnit: 'seconds', preset: 'jira' });
    expect(importMappingSchema.safeParse(r.mapping).success).toBe(true);
    expect(r.unmatched).toEqual([]);
  });

  it('uses Issue key as the row id when the parent column holds keys', () => {
    const r = applyImportPreset(['Summary', 'Issue key', 'Issue id', 'Parent'], 'jira');
    expect(r.mapping).toMatchObject({ parentRowId: 3, rowId: 1 });
  });

  it('takes a date format chosen by the person, and says what it could not find', () => {
    const r = applyImportPreset(['Summary', 'Status'], 'jira', { dateFormat: 'dmy' });
    expect(r.options.dateFormat).toBe('dmy');
    expect(r.mapping.title).toBe(0);
    expect(r.unmatched).toContain('assignee');
    expect(applyImportPreset(['Name'], 'jira').mapping.title).toBeUndefined();
  });
});
