import {
  IMPORT_MAX_COLUMNS,
  defaultImportOptions,
  type ImportDateFormat,
  type ImportField,
  type ImportMapping,
  type ImportOptions,
  type ImportPresetId,
} from './csv-import';
import { fold } from './csv-import-values';

/**
 * Phase 12B-2a. Presets are data: the names a tool gives its columns, and the options that suit
 * its files. Applying one only fills in a mapping and options; the person can change both before
 * the file is checked. Trello and Asana arrive later as more entries here.
 */

type Candidates = Partial<Record<ImportField, readonly string[]>>;

export type ImportPreset = {
  id: ImportPresetId;
  label: string;
  description: string;
  /** For each field, the column names (compared ignoring case and accents), best first. */
  columns: Candidates;
  /** Fields where every matching column counts (Jira repeats its Labels column). */
  allMatches: readonly ImportField[];
  options: Partial<ImportOptions>;
};

export const IMPORT_PRESETS: Record<ImportPresetId, ImportPreset> = {
  jira: {
    id: 'jira',
    label: 'Jira',
    description:
      'A CSV exported from Jira (Filters, then Export, then CSV). Summary becomes the title; the estimate is read in seconds; dates are read as 31/Mar/25.',
    columns: {
      title: ['summary'],
      description: ['description'],
      type: ['issue type', 'issuetype'],
      status: ['status'],
      priority: ['priority'],
      assignee: ['assignee'],
      reporter: ['reporter'],
      labels: ['labels'],
      // Jira has no start date of its own. Its Created column is the closest, so the preset uses it
      // when the file has no Start date column.
      startDate: ['start date', 'created'],
      dueDate: ['due date', 'duedate'],
      estimate: ['original estimate', 'original estimate (seconds)', 'time original estimate'],
      rowId: ['issue id', 'issue key'],
      parentRowId: ['parent id', 'parent'],
    },
    allMatches: ['labels'],
    options: {
      dateFormat: 'dmon',
      labelSeparator: 'space',
      estimateUnit: 'seconds',
      preset: 'jira',
      valueMaps: {
        type: {
          story: 'Feature',
          'new feature': 'Feature',
          'sub-task': 'Task',
          subtask: 'Task',
          'technical task': 'Task',
        },
        status: {
          open: 'Backlog',
          'selected for development': 'To Do',
          todo: 'To Do',
          reopened: 'To Do',
          'code review': 'In Review',
          qa: 'Testing',
          resolved: 'Done',
          closed: 'Done',
        },
        priority: {},
      },
    },
  },
};

export type PresetResult = {
  /** The mapping that could be filled in. `title` is missing when the file has no column for it. */
  mapping: Partial<ImportMapping>;
  options: ImportOptions;
  /** What was matched: the field and the header it was matched to. */
  matched: { field: ImportField; header: string }[];
  /** Fields the preset knows that this file has no column for. */
  unmatched: ImportField[];
};

/**
 * Finds the columns of a file for a preset. `parentRowId` and `rowId` go together: a Jira file's
 * Parent id points at Issue id, but a Parent column that holds issue keys points at Issue key.
 */
export function applyImportPreset(
  headers: string[],
  presetId: ImportPresetId,
  overrides: { dateFormat?: ImportDateFormat } = {},
): PresetResult {
  const preset = IMPORT_PRESETS[presetId];
  const names = headers.slice(0, IMPORT_MAX_COLUMNS).map((h) => fold(h));
  const used = new Set<number>();
  const mapping: Record<string, unknown> = {};
  const matched: PresetResult['matched'] = [];
  const unmatched: ImportField[] = [];

  const find = (field: ImportField, wanted: readonly string[]): number[] => {
    for (const w of wanted) {
      const hits = names.flatMap((n, i) => (n === w && !used.has(i) ? [i] : []));
      if (hits.length > 0) return preset.allMatches.includes(field) ? hits : [hits[0]!];
    }
    return [];
  };

  // Parent first: which parent column the file has decides which id column to use.
  let parentColumn: string | null = null;
  const order: ImportField[] = [
    'title',
    'description',
    'type',
    'status',
    'priority',
    'assignee',
    'reporter',
    'labels',
    'startDate',
    'dueDate',
    'estimate',
    'parentRowId',
    'rowId',
  ];
  for (const field of order) {
    let wanted = preset.columns[field] ?? [];
    if (field === 'rowId') {
      // "Parent id" holds ids, "Parent" holds keys in newer Jira exports.
      wanted = parentColumn === 'parent' ? ['issue key', 'issue id'] : ['issue id', 'issue key'];
    }
    const hits = find(field, wanted);
    if (hits.length === 0) {
      unmatched.push(field);
      continue;
    }
    for (const i of hits) used.add(i);
    if (field === 'parentRowId') parentColumn = names[hits[0]!] ?? null;
    mapping[field] = field === 'labels' ? hits : hits[0]!;
    for (const i of hits) matched.push({ field, header: headers[i]! });
  }

  const options = {
    ...defaultImportOptions(),
    ...preset.options,
    ...(overrides.dateFormat ? { dateFormat: overrides.dateFormat } : {}),
  } as ImportOptions;
  return { mapping: mapping as Partial<ImportMapping>, options, matched, unmatched };
}
