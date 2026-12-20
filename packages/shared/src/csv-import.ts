import { z } from 'zod';
import { CSV_DELIMITER_NAMES, type CsvDelimiterName } from './csv-parser';
import { CUSTOM_FIELD_TYPES, type CustomFieldType } from './custom-fields';
import type { ImportRunDto } from './csv-import-run';

/**
 * Phase 12B-2a: CSV import, first half (upload, map, preview). Nothing here saves an issue.
 * The second half (confirm and run) builds on the job statuses, the saved mapping and options,
 * and the validation in `csv-import-validate.ts`. See docs/decisions.md, "Phase 12B-2a".
 */

// ---------- Limits ----------

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 5_000;
export const IMPORT_MAX_COLUMNS = 60;
export const IMPORT_MAX_CELL_CHARS = 10_000;
/** A draft that is not confirmed within this time is deleted, with its stored file. */
export const IMPORT_EXPIRY_HOURS = 24;
/** The most problem rows one response carries. */
export const IMPORT_PROBLEMS_PAGE_SIZE = 200;
/** The most problem rows kept on a job. Counts stay exact beyond it. */
export const IMPORT_MAX_STORED_PROBLEM_ROWS = 2_000;
/** The most problems kept per row. */
export const IMPORT_MAX_PROBLEMS_PER_ROW = 10;
/** The first rows kept for the mapping screen, and how much of each cell. */
export const IMPORT_SAMPLE_ROWS = 5;
export const IMPORT_SAMPLE_CELL_CHARS = 200;
/** How many problems about the file itself (ragged rows, odd quotes) are kept. */
export const IMPORT_MAX_FILE_PROBLEMS = 100;
/** Parent ids that point at issues already in the workspace: at most this many different ones. */
export const IMPORT_MAX_EXISTING_PARENTS = 1_000;

export const IMPORT_FILE_EXTENSIONS = ['csv', 'tsv', 'txt'] as const;
/** The content types an upload may declare. The bytes are checked as well; this only says "text". */
export const IMPORT_CONTENT_TYPES = [
  'text/csv',
  'text/plain',
  'text/tab-separated-values',
  'application/csv',
  'application/vnd.ms-excel',
] as const;

// ---------- Job status ----------

/**
 * The column is a plain string, not a database enum. 12B-2a used the first four; 12B-2b appended
 * the run statuses (queued, running, then one of the four ends) without a migration.
 */
export const IMPORT_STATUSES = [
  'uploaded',
  'mapped',
  'previewed',
  'expired',
  'queued',
  'running',
  'completed',
  'completed_with_errors',
  'failed',
  'canceled',
] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

// ---------- Fields ----------

export const IMPORT_FIELDS = [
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
  'rowId',
  'parentRowId',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  title: 'Title',
  description: 'Description',
  type: 'Issue type',
  status: 'Status',
  priority: 'Priority',
  assignee: 'Assignee (email)',
  reporter: 'Reporter (email)',
  labels: 'Labels',
  startDate: 'Start date',
  dueDate: 'Due date',
  estimate: 'Estimate',
  rowId: 'Row id (for parents in the file)',
  parentRowId: 'Parent row id',
};

// ---------- Mapping and options ----------

const column = z
  .number({ invalid_type_error: 'Choose a column' })
  .int('Choose a column')
  .min(0, 'Choose a column')
  .max(IMPORT_MAX_COLUMNS - 1, 'Choose a column');

export const importMappingSchema = z
  .object({
    /** Every field is a column NUMBER (0 is the first column). Only the title is required. */
    title: column,
    description: column.optional(),
    type: column.optional(),
    status: column.optional(),
    priority: column.optional(),
    assignee: column.optional(),
    reporter: column.optional(),
    /** More than one column may feed the labels (Jira repeats its Labels column). */
    labels: z.array(column).max(10, 'Use at most 10 label columns').optional(),
    startDate: column.optional(),
    dueDate: column.optional(),
    estimate: column.optional(),
    rowId: column.optional(),
    parentRowId: column.optional(),
    /** A custom field is named, not numbered, so a renamed field shows up as a problem. */
    customFields: z
      .array(
        z.object({
          name: z.string().trim().min(1, 'Enter the field name').max(60),
          column,
        }),
      )
      .max(50)
      .optional(),
  })
  .strict()
  .superRefine((m, ctx) => {
    const seen = new Map<number, string>();
    const claim = (col: number | undefined, name: string, path: (string | number)[]) => {
      if (col === undefined) return;
      const other = seen.get(col);
      if (other) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `One column cannot fill both ${other} and ${name}`,
        });
      } else seen.set(col, name);
    };
    for (const f of IMPORT_FIELDS) {
      if (f === 'labels') continue;
      claim(m[f] as number | undefined, IMPORT_FIELD_LABELS[f], [f]);
    }
    (m.labels ?? []).forEach((c, i) => claim(c, IMPORT_FIELD_LABELS.labels, ['labels', i]));
    (m.customFields ?? []).forEach((f, i) =>
      claim(f.column, `the custom field ${f.name}`, ['customFields', i, 'column']),
    );
    const names = new Set<string>();
    (m.customFields ?? []).forEach((f, i) => {
      const k = f.name.toLowerCase();
      if (names.has(k)) {
        ctx.addIssue({
          code: 'custom',
          path: ['customFields', i, 'name'],
          message: `The custom field ${f.name} is mapped twice`,
        });
      }
      names.add(k);
    });
  });
export type ImportMapping = z.infer<typeof importMappingSchema>;

export const IMPORT_DATE_FORMATS = ['iso', 'dmy', 'mdy', 'ymd', 'dmon'] as const;
export type ImportDateFormat = (typeof IMPORT_DATE_FORMATS)[number];
export const IMPORT_DATE_FORMAT_LABELS: Record<ImportDateFormat, string> = {
  iso: 'YYYY-MM-DD (2025-03-31)',
  dmy: 'DD/MM/YYYY (31/03/2025)',
  mdy: 'MM/DD/YYYY (03/31/2025)',
  ymd: 'YYYY/MM/DD (2025/03/31)',
  dmon: 'DD/Mon/YY (31/Mar/25, as Jira writes it)',
};

export const IMPORT_LABEL_SEPARATORS = ['comma', 'semicolon', 'pipe', 'space'] as const;
export type ImportLabelSeparator = (typeof IMPORT_LABEL_SEPARATORS)[number];
export const IMPORT_LABEL_SEPARATOR_CHARS: Record<ImportLabelSeparator, string> = {
  comma: ',',
  semicolon: ';',
  pipe: '|',
  space: ' ',
};
export const IMPORT_LABEL_SEPARATOR_LABELS: Record<ImportLabelSeparator, string> = {
  comma: 'Comma ( , )',
  semicolon: 'Semicolon ( ; )',
  pipe: 'Pipe ( | )',
  space: 'Space',
};

export const IMPORT_ESTIMATE_UNITS = ['hours', 'minutes', 'seconds'] as const;
export type ImportEstimateUnit = (typeof IMPORT_ESTIMATE_UNITS)[number];

export const IMPORT_PRESET_IDS = ['jira'] as const;
export type ImportPresetId = (typeof IMPORT_PRESET_IDS)[number];

const valueMap = z
  .record(z.string().trim().min(1).max(80), z.string().trim().min(1).max(80))
  .refine((m) => Object.keys(m).length <= 100, 'Use at most 100 entries');

export const importOptionsSchema = z
  .object({
    dateFormat: z.enum(IMPORT_DATE_FORMATS).default('iso'),
    labelSeparator: z.enum(IMPORT_LABEL_SEPARATORS).default('comma'),
    estimateUnit: z.enum(IMPORT_ESTIMATE_UNITS).default('hours'),
    /** Unknown labels become labels of the workspace on import. Needs permission to manage labels. */
    createMissingLabels: z.boolean().default(false),
    /**
     * Allow a parent id that is not in the file to be the key of an issue already in the
     * workspace (for example WEB-12). Off by default: a key from another tool could by chance be
     * the key of an unrelated issue here.
     */
    existingParents: z.boolean().default(false),
    /**
     * What a value in the file means here: the file's text (any case) to the name of a type,
     * status or priority of this workspace. Presets fill them in; they are applied before the
     * name is looked up.
     */
    valueMaps: z
      .object({
        type: valueMap.default({}),
        status: valueMap.default({}),
        priority: valueMap.default({}),
      })
      .default({}),
    preset: z.enum(IMPORT_PRESET_IDS).nullable().default(null),
  })
  .strict();
export type ImportOptions = z.infer<typeof importOptionsSchema>;
export const defaultImportOptions = (): ImportOptions => importOptionsSchema.parse({});

// ---------- Requests ----------

export const importUploadQuerySchema = z
  .object({
    filename: z
      .string({ required_error: 'Send the file name' })
      .trim()
      .min(1, 'Send the file name')
      .max(255, 'The file name is too long'),
    /** Leave out to detect it. */
    delimiter: z.enum(CSV_DELIMITER_NAMES).optional(),
  })
  .strict();
export type ImportUploadQuery = z.infer<typeof importUploadQuerySchema>;

export const saveImportMappingSchema = z
  .object({ mapping: importMappingSchema, options: importOptionsSchema })
  .strict();
export type SaveImportMappingInput = z.infer<typeof saveImportMappingSchema>;

export const applyImportPresetSchema = z
  .object({
    preset: z.enum(IMPORT_PRESET_IDS),
    /** Replaces the preset's own date format. */
    dateFormat: z.enum(IMPORT_DATE_FORMATS).optional(),
  })
  .strict();
export type ApplyImportPresetInput = z.infer<typeof applyImportPresetSchema>;

export const importProblemsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    severity: z.enum(['all', 'error', 'warning']).default('all'),
  })
  .strict();
export type ImportProblemsQuery = z.infer<typeof importProblemsQuerySchema>;

// ---------- Results ----------

export type ImportSeverity = 'error' | 'warning';

export type ImportProblemDto = {
  /** A stable code, such as TITLE_MISSING. */
  code: string;
  severity: ImportSeverity;
  /** The mapped field it is about, or null when it is about the row as a whole. */
  field: string | null;
  /** The header of the column it is about, when there is one. */
  column: string | null;
  message: string;
};

export type ImportRowProblemsDto = {
  /** The row's number as a spreadsheet shows it: the header is row 1, the first record row 2. */
  row: number;
  /** The row's title cell, shortened, so a row can be recognised. */
  title: string | null;
  problems: ImportProblemDto[];
};

export type ImportStatusPlanDto = {
  /** The status named in the file, as the workspace calls it. */
  status: { id: string; name: string };
  /** How many rows ask for it. */
  rows: number;
  /** Where the issue would end up: the status itself when it can be set at once. */
  landsIn: { id: string; name: string };
  /** 'direct' (a starting status), 'steps' (reached by single moves), 'approval' (stops before Done) or 'unreachable'. */
  kind: 'direct' | 'steps' | 'approval' | 'unreachable';
  /** The statuses an issue passes through after it is created, in order. */
  steps: string[];
};

export type ImportPreviewSummaryDto = {
  /** The job revision (mapping version) this check ran against. */
  revision: number;
  checkedAt: string;
  totalRows: number;
  /** Rows with no values at all, left out. */
  emptyRows: number;
  rowsWithErrors: number;
  /** Rows with warnings and no errors. */
  rowsWithWarnings: number;
  rowsClean: number;
  /** True when nothing blocks an import: no errors, no mapping problems, at least one row. */
  canImport: boolean;
  /** Problems by code (rows, not problems, for per-row codes). */
  counts: Record<string, number>;
  /** Problems with the mapping itself, not one row (an unknown custom field, no title column). */
  mappingProblems: ImportProblemDto[];
  /** Labels the import would create. Nothing is created now. */
  labelsToCreate: string[];
  statusPlans: ImportStatusPlanDto[];
  hierarchy: { rowsWithParent: number; deepest: number };
  /** True when more problem rows exist than are kept and paged. */
  problemsTruncated: boolean;
  keptProblemRows: number;
};

export type ImportCustomFieldOptionDto = {
  id: string;
  name: string;
  type: CustomFieldType;
  required: boolean;
};

export type ImportFileProblemDto = { row: number | null; code: string; message: string };

export type ImportJobDto = {
  id: string;
  projectId: string;
  status: string;
  fileName: string;
  fileSize: number;
  delimiter: CsvDelimiterName;
  rowCount: number;
  headers: string[];
  /** The first rows of the file, cells shortened. For the mapping screen. */
  sampleRows: string[][];
  fileProblems: ImportFileProblemDto[];
  mapping: ImportMapping | null;
  options: ImportOptions;
  preview: ImportPreviewSummaryDto | null;
  /** The custom fields that apply to the project, for the mapping screen. */
  customFields: ImportCustomFieldOptionDto[];
  /** Whether the person may create labels, so the screen can offer the option. */
  canCreateLabels: boolean;
  createdAt: string;
  expiresAt: string;
  /** Phase 12B-2b. Null until the import is confirmed. */
  run?: ImportRunDto | null;
};

export type ImportProblemsPageDto = {
  rows: ImportRowProblemsDto[];
  page: number;
  pageSize: number;
  /** Rows that match the severity filter and are kept. */
  total: number;
  truncated: boolean;
};

export const isCustomFieldType = (t: string): t is CustomFieldType =>
  (CUSTOM_FIELD_TYPES as readonly string[]).includes(t);
