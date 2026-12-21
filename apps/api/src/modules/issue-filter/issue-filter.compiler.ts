import type { Prisma } from '@prisma/client';
import {
  addDays,
  customFieldIdOf,
  dayRangeInstants,
  zonedDayStart,
  type FilterCondition,
  type FilterCustomField,
  type FilterGroup,
  type FilterNode,
} from '@work/shared';

/**
 * Turns a validated filter tree into one Prisma where clause. Nothing here builds SQL: every
 * value goes through Prisma's own parameters, and every field and operator was checked against
 * the whitelist in packages/shared before this runs. Unknown ids match nothing, so a filter can
 * never tell a hidden item from a missing one. Visibility is NOT applied here: the caller always
 * adds it (issue-filter.service), so no filter can widen what a person may see.
 */
export type CompileEnv = {
  /** The caller's member id, for "me". */
  me: string;
  /** Today in the organization's timezone, YYYY-MM-DD. */
  today: string;
  timezone: string;
};

type Where = Prisma.IssueWhereInput;

/** `contains` becomes LIKE, where % and _ are wildcards: escape them so the text is matched as typed. */
const literal = (text: string) => text.replace(/[\\%_]/g, '\\$&');

/** Matches no row. Used only if a condition somehow slipped past validation. */
const NOTHING: Where = { id: { in: [] } };

const strings = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);
const people = (v: unknown, env: CompileEnv) => strings(v).map((x) => (x === 'me' ? env.me : x));
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const range = (v: unknown) => v as { from: string; to: string };
const numRange = (v: unknown) => {
  const r = v as { min?: number | null; max?: number | null };
  return {
    ...(typeof r.min === 'number' ? { gte: r.min } : {}),
    ...(typeof r.max === 'number' ? { lte: r.max } : {}),
  };
};

type MemberColumn = 'assigneeId' | 'reporterId' | 'reviewerId';
function byMember(column: MemberColumn, value: string | null | Prisma.StringNullableFilter): Where {
  if (column === 'assigneeId') return { assigneeId: value };
  if (column === 'reporterId') return { reporterId: value };
  return { reviewerId: value };
}

function memberCondition(column: MemberColumn, c: FilterCondition, env: CompileEnv): Where {
  const ids = people(c.value, env);
  switch (c.operator) {
    case 'is_any_of':
      return byMember(column, { in: ids });
    case 'is_none_of':
      // NOT IN skips empty rows, so "is not Bob" has to include the unassigned ones explicitly.
      return { OR: [byMember(column, null), byMember(column, { notIn: ids })] };
    case 'is_empty':
      return byMember(column, null);
    case 'is_not_empty':
      return byMember(column, { not: null });
    default:
      return NOTHING;
  }
}

/** Everything under an epic at any depth: its stories and their subtasks. Null-safe for NOT. */
const underEpic = (ids: string[]): Where => ({
  OR: [{ AND: [{ parentId: { not: null } }, { parentId: { in: ids } }] }, { parent: { parentId: { in: ids } } }],
});

type DayColumn = 'dueDate' | 'startDate';
function byDay(column: DayColumn, value: Date | null | Prisma.DateTimeNullableFilter): Where {
  return column === 'dueDate' ? { dueDate: value } : { startDate: value };
}

function dayCondition(column: DayColumn, c: FilterCondition, env: CompileEnv): Where {
  const v = c.value;
  switch (c.operator) {
    case 'before':
      return byDay(column, { lt: day(v as string) });
    case 'after':
      return byDay(column, { gt: day(v as string) });
    case 'between':
      return byDay(column, { gte: day(range(v).from), lte: day(range(v).to) });
    case 'today':
      return byDay(column, day(env.today));
    case 'is_empty':
      return byDay(column, null);
    case 'is_not_empty':
      return byDay(column, { not: null });
    case 'overdue':
      // Past due and not finished. Calculated against today in the organization's timezone.
      return { dueDate: { lt: day(env.today) }, status: { category: { not: 'done' } } };
    default:
      return NOTHING;
  }
}

/** Created and updated are UTC instants, so a day means "from midnight in the workspace's timezone". */
function instantFilter(c: FilterCondition, env: CompileEnv): Prisma.DateTimeFilter | null {
  const v = c.value;
  switch (c.operator) {
    case 'before':
      return { lt: zonedDayStart(v as string, env.timezone) };
    case 'after':
      return { gte: zonedDayStart(addDays(v as string, 1), env.timezone) };
    case 'between':
      return dayRangeInstants(range(v).from, range(v).to, env.timezone);
    case 'today':
      return dayRangeInstants(env.today, env.today, env.timezone);
    case 'within_days':
      return { gte: zonedDayStart(addDays(env.today, -(v as number)), env.timezone) };
    default:
      return null;
  }
}

function customCondition(
  fieldId: string,
  def: FilterCustomField,
  c: FilterCondition,
  env: CompileEnv,
): Where {
  const has = (value: Prisma.CustomFieldValueWhereInput): Where => ({
    customValues: { some: { fieldId, ...value } },
  });
  const not = (w: Where): Where => ({ NOT: w });
  const ids = strings(c.value);
  const op = c.operator;

  switch (def.type) {
    case 'text':
    case 'link':
      if (op === 'contains') return has({ textValue: { contains: literal(c.value as string) } });
      if (op === 'is_empty') return not(has({ textValue: { not: null } }));
      if (op === 'is_not_empty') return has({ textValue: { not: null } });
      return NOTHING;
    case 'number':
      if (op === 'range') return has({ numberValue: numRange(c.value) });
      if (op === 'is_empty') return not(has({ numberValue: { not: null } }));
      if (op === 'is_not_empty') return has({ numberValue: { not: null } });
      return NOTHING;
    case 'date':
      if (op === 'before') return has({ dateValue: { lt: day(c.value as string) } });
      if (op === 'after') return has({ dateValue: { gt: day(c.value as string) } });
      if (op === 'between') return has({ dateValue: { gte: day(range(c.value).from), lte: day(range(c.value).to) } });
      if (op === 'is_empty') return not(has({ dateValue: { not: null } }));
      if (op === 'is_not_empty') return has({ dateValue: { not: null } });
      return NOTHING;
    case 'single_select':
    case 'multi_select': {
      const anyOf = has({ options: { some: { optionId: { in: ids } } } });
      if (op === 'is_any_of' || op === 'has_any') return anyOf;
      if (op === 'is_none_of' || op === 'has_none') return not(anyOf);
      if (op === 'has_all') {
        return { AND: ids.map((optionId) => has({ options: { some: { optionId } } })) };
      }
      if (op === 'is_empty') return not(has({ options: { some: {} } }));
      if (op === 'is_not_empty') return has({ options: { some: {} } });
      return NOTHING;
    }
    case 'checkbox':
      // Unchecked and never set both count as "no", as in the issue list's own custom filters.
      if (op === 'is') return c.value === true ? has({ boolValue: true }) : not(has({ boolValue: true }));
      return NOTHING;
    case 'person':
      if (op === 'is_any_of') return has({ memberValueId: { in: people(c.value, env) } });
      if (op === 'is_empty') return not(has({ memberValueId: { not: null } }));
      if (op === 'is_not_empty') return has({ memberValueId: { not: null } });
      return NOTHING;
    default:
      return NOTHING;
  }
}

function compileCondition(
  c: FilterCondition,
  env: CompileEnv,
  custom: ReadonlyMap<string, FilterCustomField>,
): Where {
  const op = c.operator;
  const ids = strings(c.value);

  const customId = customFieldIdOf(c.field);
  if (customId) {
    const def = custom.get(customId);
    return def ? customCondition(customId, def, c, env) : NOTHING;
  }

  switch (c.field) {
    case 'status':
      return op === 'is_any_of' ? { statusId: { in: ids } } : { statusId: { notIn: ids } };
    case 'statusCategory': {
      const cats = ids as ('backlog' | 'todo' | 'in_progress' | 'in_review' | 'testing' | 'done')[];
      return op === 'is_any_of'
        ? { status: { category: { in: cats } } }
        : { status: { category: { notIn: cats } } };
    }
    case 'priority': {
      const levels = ids as ('low' | 'medium' | 'high' | 'urgent')[];
      return op === 'is_any_of' ? { priority: { in: levels } } : { priority: { notIn: levels } };
    }
    case 'type':
      return op === 'is_any_of' ? { typeId: { in: ids } } : { typeId: { notIn: ids } };
    case 'project':
      return op === 'is_any_of' ? { projectId: { in: ids } } : { projectId: { notIn: ids } };
    case 'assignee':
      return memberCondition('assigneeId', c, env);
    case 'reporter':
      return memberCondition('reporterId', c, env);
    case 'reviewer':
      return memberCondition('reviewerId', c, env);
    case 'labels':
      if (op === 'has_any') return { labels: { some: { labelId: { in: ids } } } };
      if (op === 'has_all') return { AND: ids.map((labelId) => ({ labels: { some: { labelId } } })) };
      if (op === 'has_none') return { labels: { none: { labelId: { in: ids } } } };
      if (op === 'is_empty') return { labels: { none: {} } };
      return NOTHING;
    case 'parent':
      if (op === 'is_any_of') return { parentId: { in: ids } };
      if (op === 'is_empty') return { parentId: null };
      if (op === 'is_not_empty') return { parentId: { not: null } };
      return NOTHING;
    case 'epic':
      return op === 'is_any_of' ? underEpic(ids) : { NOT: underEpic(ids) };
    case 'dueDate':
      return dayCondition('dueDate', c, env);
    case 'startDate':
      return dayCondition('startDate', c, env);
    case 'created':
    case 'updated': {
      const f = instantFilter(c, env);
      if (!f) return NOTHING;
      return c.field === 'created' ? { createdAt: f } : { updatedAt: f };
    }
    case 'estimate':
      if (op === 'range') return { estimateHours: numRange(c.value) };
      if (op === 'is_empty') return { estimateHours: null };
      if (op === 'is_not_empty') return { estimateHours: { not: null } };
      return NOTHING;
    case 'title':
      return op === 'contains'
        ? { title: { contains: literal(c.value as string) } }
        : { NOT: { title: { contains: literal(c.value as string) } } };
    case 'text':
      return {
        OR: [{ title: { contains: literal(c.value as string) } }, { description: { contains: literal(c.value as string) } }],
      };
    default:
      return NOTHING;
  }
}

function compileNode(
  node: FilterNode,
  env: CompileEnv,
  custom: ReadonlyMap<string, FilterCustomField>,
): Where | null {
  if (node.type === 'condition') return compileCondition(node, env, custom);
  const parts = node.children
    .map((child) => compileNode(child, env, custom))
    .filter((w): w is Where => w !== null);
  // A group with nothing in it asks for nothing, whether it is AND or OR.
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0]!;
  return node.op === 'and' ? { AND: parts } : { OR: parts };
}

/** The where clause for a tree, or null when the tree has no conditions. */
export function compileFilter(
  tree: FilterGroup,
  env: CompileEnv,
  custom: ReadonlyMap<string, FilterCustomField>,
): Where | null {
  return compileNode(tree, env, custom);
}
