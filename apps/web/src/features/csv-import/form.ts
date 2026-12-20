import {
  IMPORT_FIELDS,
  defaultImportOptions,
  type ImportField,
  type ImportJobDto,
  type ImportMapping,
  type ImportOptions,
} from '@work/shared';

/** The mapping screen's state: columns as text so a select can hold "not mapped" (""). */
export type SingleField = Exclude<ImportField, 'labels'>;
export const SINGLE_FIELDS = IMPORT_FIELDS.filter((f): f is SingleField => f !== 'labels');

export type FormState = {
  columns: Partial<Record<SingleField, string>>;
  labels: string[];
  custom: { name: string; column: string }[];
  options: ImportOptions;
};

export function fromJob(job: ImportJobDto): FormState {
  const columns: FormState['columns'] = {};
  for (const f of SINGLE_FIELDS) {
    const v = job.mapping?.[f];
    columns[f] = typeof v === 'number' ? String(v) : '';
  }
  return {
    columns,
    labels: (job.mapping?.labels ?? []).map(String),
    custom: (job.mapping?.customFields ?? []).map((c) => ({ name: c.name, column: String(c.column) })),
    options: job.options ?? defaultImportOptions(),
  };
}

/** The mapping to save, or null while the title column is not chosen. */
export function toMapping(form: FormState): ImportMapping | null {
  if (!form.columns.title) return null;
  const mapping: Record<string, unknown> = { title: Number(form.columns.title) };
  for (const f of SINGLE_FIELDS) {
    const v = form.columns[f];
    if (f !== 'title' && v) mapping[f] = Number(v);
  }
  const labels = form.labels.filter((v) => v !== '').map(Number);
  if (labels.length > 0) mapping.labels = labels;
  const custom = form.custom
    .filter((c) => c.name !== '' && c.column !== '')
    .map((c) => ({ name: c.name, column: Number(c.column) }));
  if (custom.length > 0) mapping.customFields = custom;
  return mapping as ImportMapping;
}
