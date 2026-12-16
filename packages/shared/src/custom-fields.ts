import { z } from 'zod';
import { nullableText } from './people';

// ---------- Vocabulary ----------

export const CUSTOM_FIELD_TYPES = [
  'text',
  'number',
  'date',
  'single_select',
  'multi_select',
  'checkbox',
  'person',
  'link',
] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Text',
  number: 'Number',
  date: 'Date',
  single_select: 'Single select',
  multi_select: 'Multi select',
  checkbox: 'Checkbox',
  person: 'Person',
  link: 'Link',
};

export const CUSTOM_FIELD_SCOPES = ['organization', 'projects'] as const;
export type CustomFieldScope = (typeof CUSTOM_FIELD_SCOPES)[number];

export const MAX_CUSTOM_FIELDS = 50;
export const MAX_FIELD_OPTIONS = 50;
/** Custom-field filters on one issue list. */
export const MAX_CUSTOM_FILTERS = 5;
export const MAX_TEXT_FIELD_LENGTH = 2000;

export const isSelectType = (type: CustomFieldType) =>
  type === 'single_select' || type === 'multi_select';

/**
 * What a field holds for one issue. Text and link are a string, number a number, date
 * "YYYY-MM-DD", checkbox a boolean, person a member id, single select an option id, multi select
 * a list of option ids. An empty field has no value at all (null).
 */
export type CustomFieldValue = string | number | boolean | string[];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

export type ParsedFieldValue =
  { ok: true; value: CustomFieldValue | null } | { ok: false; message: string };

/**
 * Checks one value against a field's type and cleans it: text is trimmed, an empty string, an
 * empty list or null all mean "no value". The server uses this for every write, and the web app
 * can use it to check a form before sending. `optionIds` are the field's own options; a person
 * is only checked for shape here, the server checks they belong to the workspace.
 */
export function parseCustomFieldValue(
  type: CustomFieldType,
  raw: unknown,
  optionIds: ReadonlySet<string> = new Set(),
): ParsedFieldValue {
  const ok = (value: CustomFieldValue | null): ParsedFieldValue => ({ ok: true, value });
  const bad = (message: string): ParsedFieldValue => ({ ok: false, message });
  if (raw === null || raw === undefined) return ok(null);

  switch (type) {
    case 'text': {
      if (typeof raw !== 'string') return bad('Enter text');
      const text = raw.trim();
      if (text.length > MAX_TEXT_FIELD_LENGTH) {
        return bad(`Use ${MAX_TEXT_FIELD_LENGTH} characters or fewer`);
      }
      return ok(text === '' ? null : text);
    }
    case 'link': {
      if (typeof raw !== 'string') return bad('Enter a web address');
      const text = raw.trim();
      if (text === '') return ok(null);
      if (text.length > MAX_TEXT_FIELD_LENGTH) {
        return bad(`Use ${MAX_TEXT_FIELD_LENGTH} characters or fewer`);
      }
      let url: URL;
      try {
        url = new URL(text);
      } catch {
        return bad('Enter a full web address, such as https://example.com');
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return bad('Only http and https addresses are allowed');
      }
      return ok(text);
    }
    case 'number': {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return bad('Enter a number');
      if (Math.abs(raw) >= 1e12) return bad('That number is too large');
      if (Math.round(raw * 10_000) / 10_000 !== raw) return bad('Use at most four decimals');
      return ok(raw);
    }
    case 'date': {
      if (typeof raw !== 'string' || !validDate(raw)) return bad('Enter a date as YYYY-MM-DD');
      return ok(raw);
    }
    case 'checkbox': {
      if (typeof raw !== 'boolean') return bad('Choose yes or no');
      return ok(raw);
    }
    case 'person': {
      if (typeof raw !== 'string' || !UUID.test(raw)) return bad('Choose a person');
      return ok(raw);
    }
    case 'single_select': {
      if (typeof raw !== 'string' || !optionIds.has(raw)) return bad('Choose one of the options');
      return ok(raw);
    }
    case 'multi_select': {
      if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string')) {
        return bad('Choose from the options');
      }
      const ids = [...new Set(raw as string[])];
      if (ids.some((id) => !optionIds.has(id))) return bad('Choose from the options');
      return ok(ids.length === 0 ? null : ids);
    }
  }
}

// ---------- Fields ----------

const uuid = (message = 'Choose an option') => z.string({ required_error: message }).uuid(message);

export const customFieldNameSchema = z
  .string({ required_error: 'Enter a name' })
  .trim()
  .min(1, 'Enter a name')
  .max(60, 'Use 60 characters or fewer');

const optionLabelSchema = z
  .string({ required_error: 'Enter a label' })
  .trim()
  .min(1, 'Enter a label')
  .max(60, 'Use 60 characters or fewer');

const projectIdsSchema = z
  .array(uuid(), { invalid_type_error: 'Send the projects as a list' })
  .max(200, 'Choose 200 projects or fewer')
  .transform((ids) => [...new Set(ids)]);

const hasDuplicates = (labels: string[]) =>
  new Set(labels.map((l) => l.toLowerCase())).size !== labels.length;

/** What an issue create or update may carry: a value (or null to clear) for any field id. */
export const customFieldValuesInputSchema = z
  .record(z.string().uuid('Unknown field'), z.unknown())
  .refine((v) => Object.keys(v).length <= MAX_CUSTOM_FIELDS * 2, 'Too many fields')
  .optional();
export type CustomFieldValuesInput = z.infer<typeof customFieldValuesInputSchema>;

// ---------- Requests ----------

export const createCustomFieldSchema = z
  .object({
    name: customFieldNameSchema,
    description: nullableText(200),
    type: z.enum(CUSTOM_FIELD_TYPES, { required_error: 'Choose a type' }),
    required: z.boolean().default(false),
    scope: z.enum(CUSTOM_FIELD_SCOPES).default('organization'),
    projectIds: projectIdsSchema.default([]),
    /** Labels of a select field. The server gives them ids. */
    options: z
      .array(optionLabelSchema)
      .max(MAX_FIELD_OPTIONS, `Use ${MAX_FIELD_OPTIONS} options or fewer`)
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (v.scope === 'projects' && v.projectIds.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['projectIds'],
        message: 'Choose at least one project',
      });
    }
    if (isSelectType(v.type) && v.options.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Add at least one option' });
    }
    if (!isSelectType(v.type) && v.options.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Only select fields have options',
      });
    }
    if (hasDuplicates(v.options)) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Each option needs a different label',
      });
    }
    if (v.type === 'checkbox' && v.required) {
      ctx.addIssue({
        code: 'custom',
        path: ['required'],
        message: 'A checkbox is always filled in, so it cannot be required',
      });
    }
  });

export const updateCustomFieldSchema = z
  .object({
    name: customFieldNameSchema.optional(),
    description: nullableText(200),
    required: z.boolean().optional(),
    scope: z.enum(CUSTOM_FIELD_SCOPES).optional(),
    projectIds: projectIdsSchema.optional(),
    /**
     * Replaces the options of a select field. An entry with an id keeps (and renames) that option;
     * an entry without one is new; an option left out is removed along with the values that chose it.
     */
    options: z
      .array(z.object({ id: uuid().optional(), label: optionLabelSchema }))
      .max(MAX_FIELD_OPTIONS, `Use ${MAX_FIELD_OPTIONS} options or fewer`)
      .optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Change at least one field',
  })
  .refine((v) => !v.options || !hasDuplicates(v.options.map((o) => o.label)), {
    message: 'Each option needs a different label',
    path: ['options'],
  });

export const customFieldListQuerySchema = z.object({
  /** Only the fields that apply to this project. */
  projectId: z.string().uuid().optional(),
  /** "deleted" lists hidden fields, for admins who may purge them. */
  state: z.enum(['active', 'deleted']).default('active'),
});

export type CreateCustomFieldInput = z.infer<typeof createCustomFieldSchema>;
export type CreateCustomFieldForm = z.input<typeof createCustomFieldSchema>;
export type UpdateCustomFieldInput = z.infer<typeof updateCustomFieldSchema>;
export type CustomFieldListQuery = z.infer<typeof customFieldListQuerySchema>;

// ---------- Filters ----------

/**
 * One issue-list filter as the `cf` query parameter: "<fieldId>:<value>". Text and link match a
 * part of the text; number and date match exactly, or "gte:5" / "lte:5"; a checkbox is "true" or
 * "false"; a person is a member id or "none"; selects are one option id or several joined by
 * commas (any of them).
 */
export const customFilter = (fieldId: string, value: string) => `${fieldId}:${value}`;

// ---------- Responses ----------

export type CustomFieldOptionDto = { id: string; label: string };

export type CustomFieldDto = {
  id: string;
  name: string;
  description: string | null;
  type: CustomFieldType;
  scope: CustomFieldScope;
  required: boolean;
  position: number;
  options: CustomFieldOptionDto[];
  /** For a "projects" field, the projects it belongs to that the viewer can see. */
  projectIds: string[];
  deleted: boolean;
  /** Issues that still hold a value. Only reported to admins. */
  valueCount: number | null;
};

/** A stored value and the text to show for it (an option's label, a person's name, "Yes"). */
export type IssueCustomValueDto = { value: CustomFieldValue; label: string };
