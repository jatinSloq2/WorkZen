import { z } from 'zod';
import { CUSTOM_FIELD_TYPES, type CustomFieldType } from './custom-fields';
import { ISSUE_PRIORITIES, STATUS_CATEGORIES, issueListQuerySchema } from './issues';

/**
 * The issue filter builder (Phase 11A): one nested filter tree that works the same on the issue
 * list and in search. This file is pure: the tree format, the operator whitelist for every field,
 * value checks and the date helpers. The API compiles a valid tree to Prisma where clauses
 * (apps/api/src/modules/issue-filter); nothing here touches a database.
 *
 * Tree format (JSON, the root is always a group):
 *
 *   { "type": "group", "op": "and" | "or", "children": [ group | condition, ... ] }
 *   { "type": "condition", "field": "status", "operator": "is_any_of", "value": ["<id>"] }
 *
 * Custom fields are "cf:<fieldId>". Ids that do not exist simply match nothing, so a filter can
 * never be used to find out whether something hidden exists.
 */

export const FILTER_LIMITS = {
  /** Groups nested inside each other, the root counted. */
  maxDepth: 3,
  maxConditions: 25,
  /** Groups and conditions together. */
  maxNodes: 60,
  /** Size of the JSON in a URL or query parameter. */
  maxChars: 4_000,
  maxValues: 50,
  maxText: 100,
} as const;

// ---------- Vocabulary ----------

export const FILTER_GROUP_OPS = ['and', 'or'] as const;
export type FilterGroupOp = (typeof FILTER_GROUP_OPS)[number];

export type FilterCondition = {
  type: 'condition';
  field: string;
  operator: string;
  value?: unknown;
};
export type FilterGroup = {
  type: 'group';
  op: FilterGroupOp;
  children: FilterNode[];
};
export type FilterNode = FilterGroup | FilterCondition;

export const EMPTY_FILTER: FilterGroup = { type: 'group', op: 'and', children: [] };

/** What a condition's value looks like. */
export type FilterValueKind =
  | 'none'
  | 'ids'
  | 'people'
  | 'categories'
  | 'priorities'
  | 'date'
  | 'dateRange'
  | 'days'
  | 'text'
  | 'numberRange'
  | 'bool';

export type FilterOperatorSpec = { label: string; value: FilterValueKind };
export type FilterFieldSpec = {
  id: string;
  label: string;
  /** What the value picker offers. The builder uses it to choose the input. */
  picker:
    | 'status'
    | 'category'
    | 'priority'
    | 'type'
    | 'project'
    | 'person'
    | 'label'
    | 'issue'
    | 'date'
    | 'datetime'
    | 'number'
    | 'text'
    | 'options'
    | 'checkbox';
  operators: Record<string, FilterOperatorSpec>;
};

const op = (label: string, value: FilterValueKind = 'none'): FilterOperatorSpec => ({ label, value });

const IS_ANY = { is_any_of: op('is any of', 'ids'), is_none_of: op('is none of', 'ids') };
const PEOPLE = {
  is_any_of: op('is any of', 'people'),
  is_none_of: op('is none of', 'people'),
  is_empty: op('is unassigned'),
  is_not_empty: op('is set'),
};
const DAYS = {
  before: op('is before', 'date'),
  after: op('is after', 'date'),
  between: op('is between', 'dateRange'),
  today: op('is today'),
};

/** Built-in fields of an issue and the operators each one accepts. Nothing else is accepted. */
export const BUILTIN_FILTER_FIELDS: Record<string, FilterFieldSpec> = {
  status: { id: 'status', label: 'Status', picker: 'status', operators: IS_ANY },
  statusCategory: {
    id: 'statusCategory',
    label: 'Status category',
    picker: 'category',
    operators: {
      is_any_of: op('is any of', 'categories'),
      is_none_of: op('is none of', 'categories'),
    },
  },
  priority: {
    id: 'priority',
    label: 'Priority',
    picker: 'priority',
    operators: {
      is_any_of: op('is any of', 'priorities'),
      is_none_of: op('is none of', 'priorities'),
    },
  },
  type: { id: 'type', label: 'Issue type', picker: 'type', operators: IS_ANY },
  project: { id: 'project', label: 'Project', picker: 'project', operators: IS_ANY },
  assignee: { id: 'assignee', label: 'Assignee', picker: 'person', operators: PEOPLE },
  reporter: {
    id: 'reporter',
    label: 'Reporter',
    picker: 'person',
    operators: { is_any_of: PEOPLE.is_any_of, is_none_of: PEOPLE.is_none_of },
  },
  reviewer: {
    id: 'reviewer',
    label: 'Reviewer',
    picker: 'person',
    operators: { ...PEOPLE, is_empty: op('has no reviewer') },
  },
  labels: {
    id: 'labels',
    label: 'Labels',
    picker: 'label',
    operators: {
      has_any: op('has any of', 'ids'),
      has_all: op('has all of', 'ids'),
      has_none: op('has none of', 'ids'),
      is_empty: op('has no labels'),
    },
  },
  parent: {
    id: 'parent',
    label: 'Parent',
    picker: 'issue',
    operators: {
      is_any_of: op('is any of', 'ids'),
      is_empty: op('has no parent'),
      is_not_empty: op('has a parent'),
    },
  },
  epic: {
    id: 'epic',
    label: 'Epic (any depth)',
    picker: 'issue',
    operators: { is_any_of: op('is under any of', 'ids'), is_none_of: op('is under none of', 'ids') },
  },
  dueDate: {
    id: 'dueDate',
    label: 'Due date',
    picker: 'date',
    operators: {
      ...DAYS,
      overdue: op('is overdue'),
      is_empty: op('has no due date'),
      is_not_empty: op('has a due date'),
    },
  },
  startDate: {
    id: 'startDate',
    label: 'Start date',
    picker: 'date',
    operators: { ...DAYS, is_empty: op('has no start date'), is_not_empty: op('has a start date') },
  },
  created: {
    id: 'created',
    label: 'Created',
    picker: 'datetime',
    operators: { ...DAYS, within_days: op('is within the last (days)', 'days') },
  },
  updated: {
    id: 'updated',
    label: 'Updated',
    picker: 'datetime',
    operators: { ...DAYS, within_days: op('is within the last (days)', 'days') },
  },
  estimate: {
    id: 'estimate',
    label: 'Estimate (hours)',
    picker: 'number',
    operators: {
      range: op('is', 'numberRange'),
      is_empty: op('has no estimate'),
      is_not_empty: op('has an estimate'),
    },
  },
  title: {
    id: 'title',
    label: 'Title',
    picker: 'text',
    operators: { contains: op('contains', 'text'), not_contains: op('does not contain', 'text') },
  },
  text: {
    id: 'text',
    label: 'Title or description',
    picker: 'text',
    operators: { contains: op('contains', 'text') },
  },
};

const SELECT_OPS = {
  is_any_of: op('is any of', 'ids'),
  is_none_of: op('is none of', 'ids'),
  is_empty: op('is empty'),
  is_not_empty: op('is set'),
};
const EMPTY_OPS = { is_empty: op('is empty'), is_not_empty: op('is set') };

/** Operators for every custom field type. */
export const CUSTOM_FIELD_OPERATORS: Record<CustomFieldType, Record<string, FilterOperatorSpec>> = {
  text: { contains: op('contains', 'text'), ...EMPTY_OPS },
  link: { contains: op('contains', 'text'), ...EMPTY_OPS },
  number: { range: op('is', 'numberRange'), ...EMPTY_OPS },
  date: {
    before: op('is before', 'date'),
    after: op('is after', 'date'),
    between: op('is between', 'dateRange'),
    ...EMPTY_OPS,
  },
  single_select: SELECT_OPS,
  multi_select: {
    has_any: op('has any of', 'ids'),
    has_all: op('has all of', 'ids'),
    has_none: op('has none of', 'ids'),
    ...EMPTY_OPS,
  },
  checkbox: { is: op('is', 'bool') },
  person: {
    is_any_of: op('is any of', 'people'),
    ...EMPTY_OPS,
  },
};

/** A custom field as the filter needs to know it. */
export type FilterCustomField = { id: string; name: string; type: CustomFieldType };

export const CUSTOM_FIELD_PREFIX = 'cf:';
export const customFilterField = (fieldId: string) => `${CUSTOM_FIELD_PREFIX}${fieldId}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const customFieldIdOf = (field: string): string | null =>
  field.startsWith(CUSTOM_FIELD_PREFIX) && UUID.test(field.slice(CUSTOM_FIELD_PREFIX.length))
    ? field.slice(CUSTOM_FIELD_PREFIX.length).toLowerCase()
    : null;

// ---------- Dates (pure, timezone aware) ----------

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `day` is a real calendar day written YYYY-MM-DD. */
export function isValidDay(day: unknown): day is string {
  if (typeof day !== 'string') return false;
  const m = DAY.exec(day);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** The day `n` days after `day` (negative for before). Calendar arithmetic, so no timezone is involved. */
export function addDays(day: string, n: number): string {
  const m = DAY.exec(day)!;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return date.toISOString().slice(0, 10);
}

/** Minutes that `timezone` is ahead of UTC at the instant `ms`. */
function offsetMinutes(ms: number, timezone: string): number {
  const whole = Math.floor(ms / 1000) * 1000;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(whole));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - whole) / 60_000);
}

/**
 * The instant a calendar day starts in `timezone`: midnight there, as a UTC Date. Created and
 * updated times are stored in UTC, so "created today" means "from this instant to the next day's".
 */
export function zonedDayStart(day: string, timezone: string): Date {
  const m = DAY.exec(day)!;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Two passes, so the offset is the one in force at midnight even across a daylight saving change.
  const first = guess - offsetMinutes(guess, timezone) * 60_000;
  return new Date(guess - offsetMinutes(first, timezone) * 60_000);
}

/** The half-open UTC range [gte, lt) covering the days `from` to `to` inclusive, in `timezone`. */
export function dayRangeInstants(from: string, to: string, timezone: string) {
  return { gte: zonedDayStart(from, timezone), lt: zonedDayStart(addDays(to, 1), timezone) };
}

/**
 * Overdue: the due date is before today (in the organization's timezone) and the work is not
 * done. It is calculated every time and never changes the status.
 */
export const isOverdue = (due: string | null, isDone: boolean, today: string) =>
  due !== null && !isDone && due < today;

// ---------- Value checks ----------

const valueIssue = (message: string) => ({ ok: false as const, message });
const fine = { ok: true as const };
type Check = typeof fine | ReturnType<typeof valueIssue>;

const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function list(v: unknown, each: (x: unknown) => boolean, what: string): Check {
  if (!Array.isArray(v) || v.length === 0) return valueIssue(`Choose at least one ${what}`);
  if (v.length > FILTER_LIMITS.maxValues) return valueIssue(`Choose at most ${FILTER_LIMITS.maxValues} values`);
  return v.every(each) ? fine : valueIssue(`One of the chosen ${what} values is not valid`);
}

function checkValue(kind: FilterValueKind, v: unknown): Check {
  switch (kind) {
    case 'none':
      return v === undefined || v === null ? fine : valueIssue('This operator takes no value');
    case 'ids':
      return list(v, isId, 'option');
    case 'people':
      return list(v, (x) => x === 'me' || isId(x), 'person');
    case 'categories':
      return list(v, (x) => (STATUS_CATEGORIES as readonly unknown[]).includes(x), 'category');
    case 'priorities':
      return list(v, (x) => (ISSUE_PRIORITIES as readonly unknown[]).includes(x), 'priority');
    case 'date':
      return isValidDay(v) ? fine : valueIssue('Choose a date (YYYY-MM-DD)');
    case 'dateRange': {
      if (!isPlainObject(v) || !isValidDay(v.from) || !isValidDay(v.to)) {
        return valueIssue('Choose a start and an end date (YYYY-MM-DD)');
      }
      return v.from <= v.to ? fine : valueIssue('The start date is after the end date');
    }
    case 'days':
      return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 3650
        ? fine
        : valueIssue('Enter a whole number of days from 1 to 3650');
    case 'text':
      return typeof v === 'string' && v.trim().length >= 1 && v.length <= FILTER_LIMITS.maxText
        ? fine
        : valueIssue(`Enter 1 to ${FILTER_LIMITS.maxText} characters`);
    case 'numberRange': {
      if (!isPlainObject(v)) return valueIssue('Enter a minimum, a maximum, or both');
      const { min, max } = v;
      const ok = (x: unknown) => x === undefined || x === null || (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e12);
      if (!ok(min) || !ok(max)) return valueIssue('Enter numbers');
      if ((min ?? null) === null && (max ?? null) === null) return valueIssue('Enter a minimum, a maximum, or both');
      if (typeof min === 'number' && typeof max === 'number' && min > max) {
        return valueIssue('The minimum is above the maximum');
      }
      return fine;
    }
    case 'bool':
      return typeof v === 'boolean' ? fine : valueIssue('Choose yes or no');
  }
}

// ---------- Validation of a whole tree ----------

/** One problem, with the path of the node it is about, e.g. "children.1.operator". */
export type FilterProblem = { path: string; message: string };

const operatorList = (ops: Record<string, FilterOperatorSpec>) =>
  Object.values(ops)
    .map((o) => o.label)
    .join(', ');

/** Every custom operator name, for the structural check made before the field's type is known. */
const ALL_CUSTOM_OPERATORS = new Set(
  CUSTOM_FIELD_TYPES.flatMap((t) => Object.keys(CUSTOM_FIELD_OPERATORS[t])),
);

/** The spec for one condition's field, or a problem. Custom fields need `custom` to be resolved. */
export function specFor(
  field: string,
  custom: ReadonlyMap<string, FilterCustomField> | undefined,
): { spec: FilterFieldSpec; label: string } | { problem: string } {
  const builtin = Object.prototype.hasOwnProperty.call(BUILTIN_FILTER_FIELDS, field)
    ? BUILTIN_FILTER_FIELDS[field]
    : undefined;
  if (builtin) return { spec: builtin, label: builtin.label };
  const id = customFieldIdOf(field);
  if (!id) return { problem: 'Choose one of the available fields' };
  if (!custom) {
    // Structure only: the field's type is not known here, so the operator is checked loosely.
    return { problem: '' };
  }
  const def = custom.get(id);
  if (!def) return { problem: 'This custom field does not exist' };
  return {
    label: def.name,
    spec: { id: field, label: def.name, picker: 'text', operators: CUSTOM_FIELD_OPERATORS[def.type] },
  };
}

/**
 * Checks a tree against the limits and the operator whitelist. With `custom` (the workspace's
 * custom fields) it also checks custom conditions by type; without it, custom conditions are
 * checked for shape only, which is all the Zod schema can know.
 */
export function validateFilterTree(
  tree: FilterGroup,
  custom?: ReadonlyMap<string, FilterCustomField>,
): FilterProblem[] {
  const problems: FilterProblem[] = [];
  let nodes = 0;
  let conditions = 0;

  const visit = (node: FilterNode, path: string, depth: number) => {
    if (++nodes > FILTER_LIMITS.maxNodes) {
      if (nodes === FILTER_LIMITS.maxNodes + 1) {
        problems.push({ path, message: `A filter can have at most ${FILTER_LIMITS.maxNodes} groups and conditions` });
      }
      return;
    }
    if (node.type === 'group') {
      if (depth > FILTER_LIMITS.maxDepth) {
        problems.push({ path, message: `Groups can be nested at most ${FILTER_LIMITS.maxDepth} levels deep` });
        return;
      }
      node.children.forEach((child, i) => visit(child, path ? `${path}.children.${i}` : `children.${i}`, depth + 1));
      return;
    }
    if (++conditions > FILTER_LIMITS.maxConditions) {
      if (conditions === FILTER_LIMITS.maxConditions + 1) {
        problems.push({ path, message: `A filter can have at most ${FILTER_LIMITS.maxConditions} conditions` });
      }
      return;
    }
    const found = specFor(node.field, custom);
    if ('problem' in found) {
      if (found.problem === '') {
        if (!ALL_CUSTOM_OPERATORS.has(node.operator)) {
          problems.push({ path: `${path}.operator`, message: 'This operator is not available for any custom field' });
        }
        return;
      }
      problems.push({ path: `${path}.field`, message: found.problem });
      return;
    }
    const operator = Object.prototype.hasOwnProperty.call(found.spec.operators, node.operator)
      ? found.spec.operators[node.operator]
      : undefined;
    if (!operator) {
      problems.push({
        path: `${path}.operator`,
        message: `${found.label}: "${node.operator}" is not available. Use: ${operatorList(found.spec.operators)}`,
      });
      return;
    }
    const checked = checkValue(operator.value, node.value);
    if (!checked.ok) problems.push({ path: `${path}.value`, message: `${found.label} ${operator.label}: ${checked.message}` });
  };

  visit(tree, '', 1);
  return problems;
}

const conditionSchema: z.ZodType<FilterCondition> = z.object({
  type: z.literal('condition'),
  field: z.string().min(1).max(60),
  operator: z.string().min(1).max(30),
  value: z.unknown().optional(),
});

const groupSchema: z.ZodType<FilterGroup> = z.lazy(() =>
  z.object({
    type: z.literal('group'),
    op: z.enum(FILTER_GROUP_OPS),
    // Capped here as well, so a huge array is refused before it is walked.
    children: z.array(z.union([groupSchema, conditionSchema])).max(FILTER_LIMITS.maxNodes),
  }),
);

/** The filter tree. Validates shape, limits and the built-in operator whitelist. */
export const filterTreeSchema = groupSchema.superRefine((tree, ctx) => {
  for (const p of validateFilterTree(tree)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: p.message, path: p.path === '' ? [] : p.path.split('.') });
  }
});

export const countFilterConditions = (node: FilterNode): number =>
  node.type === 'condition' ? 1 : node.children.reduce((n, c) => n + countFilterConditions(c), 0);

export const isEmptyFilter = (tree: FilterGroup | null | undefined) =>
  !tree || countFilterConditions(tree) === 0;

export type ParsedFilter =
  | { ok: true; tree: FilterGroup }
  | { ok: false; problems: FilterProblem[] };

/**
 * Reads a filter from its JSON text (a query parameter or a URL). Never throws. A missing or blank
 * value is the empty filter.
 */
export function parseFilterJson(raw: unknown): ParsedFilter {
  if (raw === undefined || raw === null || raw === '') return { ok: true, tree: EMPTY_FILTER };
  if (typeof raw !== 'string') return { ok: false, problems: [{ path: '', message: 'The filter must be JSON text' }] };
  if (raw.length > FILTER_LIMITS.maxChars) {
    return { ok: false, problems: [{ path: '', message: `The filter is too large (at most ${FILTER_LIMITS.maxChars} characters)` }] };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, problems: [{ path: '', message: 'The filter is not valid JSON' }] };
  }
  const parsed = filterTreeSchema.safeParse(json);
  if (parsed.success) return { ok: true, tree: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  };
}

/** The compact JSON that goes in a URL. An empty filter is "" so the parameter can be left out. */
export const serializeFilter = (tree: FilterGroup | null | undefined): string =>
  isEmptyFilter(tree) ? '' : JSON.stringify(tree);

/** The issue list query with the optional `filter` parameter (JSON, size limited, checked by the API). */
export const issueFilteredListQuerySchema = issueListQuerySchema.extend({
  filter: z.unknown().optional(),
});
export type IssueFilteredListQuery = z.output<typeof issueFilteredListQuerySchema>;
