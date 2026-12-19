import { describe, expect, it } from 'vitest';
import {
  BUILTIN_FILTER_FIELDS,
  CUSTOM_FIELD_OPERATORS,
  EMPTY_FILTER,
  FILTER_LIMITS,
  addDays,
  countFilterConditions,
  customFieldIdOf,
  customFilterField,
  dayRangeInstants,
  isEmptyFilter,
  isOverdue,
  isValidDay,
  issueFilteredListQuerySchema,
  parseFilterJson,
  serializeFilter,
  todayIn,
  validateFilterTree,
  zonedDayStart,
  type FilterCondition,
  type FilterCustomField,
  type FilterGroup,
  type FilterNode,
} from './index';

const id = '11111111-1111-4111-8111-111111111111';
const id2 = '22222222-2222-4222-8222-222222222222';
const cond = (field: string, operator: string, value?: unknown): FilterCondition => ({
  type: 'condition',
  field,
  operator,
  ...(value === undefined ? {} : { value }),
});
const group = (op: 'and' | 'or', ...children: FilterNode[]): FilterGroup => ({ type: 'group', op, children });
const problems = (tree: FilterGroup, custom?: Map<string, FilterCustomField>) => validateFilterTree(tree, custom);
const parse = (tree: unknown) => parseFilterJson(JSON.stringify(tree));

describe('the filter tree: limits', () => {
  it('accepts a group nested three levels deep and refuses a fourth', () => {
    const three = group('and', group('or', group('and', cond('priority', 'is_any_of', ['high']))));
    expect(problems(three)).toEqual([]);
    const four = group('and', group('or', group('and', group('or', cond('priority', 'is_any_of', ['high'])))));
    const found = problems(four);
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toMatch(/nested at most 3 levels/);
    expect(found[0]!.path).toBe('children.0.children.0.children.0');
  });

  it('accepts 25 conditions and refuses 26', () => {
    const make = (n: number) =>
      group('and', ...Array.from({ length: n }, () => cond('priority', 'is_any_of', ['low'])));
    expect(problems(make(FILTER_LIMITS.maxConditions))).toEqual([]);
    const found = problems(make(FILTER_LIMITS.maxConditions + 1));
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toMatch(/at most 25 conditions/);
  });

  it('counts conditions across nested groups', () => {
    const tree = group('and', cond('title', 'contains', 'a'), group('or', cond('title', 'contains', 'b'), group('and', cond('title', 'contains', 'c'))));
    expect(countFilterConditions(tree)).toBe(3);
    expect(isEmptyFilter(tree)).toBe(false);
    expect(isEmptyFilter(EMPTY_FILTER)).toBe(true);
    expect(isEmptyFilter(group('and', group('or')))).toBe(true);
  });

  it('refuses a tree with more groups and conditions than the total allows', () => {
    const many = group('and', ...Array.from({ length: FILTER_LIMITS.maxNodes }, () => group('or')));
    expect(problems(many).some((p) => /at most 60/.test(p.message))).toBe(true);
  });
});

describe('the operator whitelist', () => {
  it('gives every built-in field at least one operator, each with a known kind of value', () => {
    const kinds = new Set(['none', 'ids', 'people', 'categories', 'priorities', 'date', 'dateRange', 'days', 'text', 'numberRange', 'bool']);
    for (const [name, field] of Object.entries(BUILTIN_FILTER_FIELDS)) {
      expect(field.id).toBe(name);
      expect(Object.keys(field.operators).length).toBeGreaterThan(0);
      for (const op of Object.values(field.operators)) {
        expect(kinds.has(op.value)).toBe(true);
        expect(op.label.length).toBeGreaterThan(0);
      }
    }
  });

  it('allows the operators the plan names, and no others', () => {
    const ops = (f: string) => Object.keys(BUILTIN_FILTER_FIELDS[f]!.operators).sort();
    expect(ops('labels')).toEqual(['has_all', 'has_any', 'has_none', 'is_empty']);
    expect(ops('dueDate')).toEqual(['after', 'before', 'between', 'is_empty', 'is_not_empty', 'overdue', 'today']);
    expect(ops('startDate')).not.toContain('overdue');
    expect(ops('estimate')).toEqual(['is_empty', 'is_not_empty', 'range']);
    expect(ops('assignee')).toEqual(['is_any_of', 'is_empty', 'is_none_of', 'is_not_empty']);
    expect(ops('status')).toEqual(['is_any_of', 'is_none_of']);
  });

  it('refuses an operator a field does not have, naming the ones it does', () => {
    const [p] = problems(group('and', cond('status', 'contains', 'x')));
    expect(p!.path).toBe('children.0.operator');
    expect(p!.message).toContain('Status');
    expect(p!.message).toContain('is any of');
    expect(problems(group('and', cond('dueDate', 'is_any_of', [id])))).toHaveLength(1);
    expect(problems(group('and', cond('startDate', 'overdue')))).toHaveLength(1);
  });

  it('refuses an unknown field', () => {
    const [p] = problems(group('and', cond('password', 'contains', 'x')));
    expect(p!.path).toBe('children.0.field');
    expect(problems(group('and', cond('__proto__', 'is_any_of', [id])))).toHaveLength(1);
    expect(problems(group('and', cond('constructor', 'is_any_of', [id])))).toHaveLength(1);
  });

  it('checks the value against the operator', () => {
    const bad = (c: FilterCondition) => problems(group('and', c)).map((p) => p.path);
    expect(bad(cond('status', 'is_any_of', ['not-an-id']))).toEqual(['children.0.value']);
    expect(bad(cond('status', 'is_any_of', []))).toEqual(['children.0.value']);
    expect(bad(cond('status', 'is_any_of'))).toEqual(['children.0.value']);
    expect(bad(cond('assignee', 'is_any_of', ['me', id]))).toEqual([]);
    expect(bad(cond('status', 'is_any_of', ['me']))).toHaveLength(1);
    expect(bad(cond('assignee', 'is_empty', ['x']))).toEqual(['children.0.value']);
    expect(bad(cond('statusCategory', 'is_any_of', ['done', 'todo']))).toEqual([]);
    expect(bad(cond('statusCategory', 'is_any_of', ['finished']))).toHaveLength(1);
    expect(bad(cond('priority', 'is_any_of', ['urgent']))).toEqual([]);
    expect(bad(cond('priority', 'is_any_of', ['whenever']))).toHaveLength(1);
    expect(bad(cond('dueDate', 'before', '2026-02-30'))).toHaveLength(1);
    expect(bad(cond('dueDate', 'before', '2026-02-28'))).toEqual([]);
    expect(bad(cond('dueDate', 'between', { from: '2026-03-02', to: '2026-03-01' }))).toHaveLength(1);
    expect(bad(cond('dueDate', 'between', { from: '2026-03-01', to: '2026-03-02' }))).toEqual([]);
    expect(bad(cond('created', 'within_days', 0))).toHaveLength(1);
    expect(bad(cond('created', 'within_days', 7))).toEqual([]);
    expect(bad(cond('estimate', 'range', {}))).toHaveLength(1);
    expect(bad(cond('estimate', 'range', { min: 5, max: 1 }))).toHaveLength(1);
    expect(bad(cond('estimate', 'range', { min: 1 }))).toEqual([]);
    expect(bad(cond('title', 'contains', ''))).toHaveLength(1);
    expect(bad(cond('title', 'contains', 'x'.repeat(101)))).toHaveLength(1);
    expect(bad(cond('text', 'contains', 'login'))).toEqual([]);
    expect(bad(cond('labels', 'has_all', Array.from({ length: 51 }, () => id)))).toHaveLength(1);
  });

  it('knows the operators of every custom field type', () => {
    expect(Object.keys(CUSTOM_FIELD_OPERATORS.text).sort()).toEqual(['contains', 'is_empty', 'is_not_empty']);
    expect(Object.keys(CUSTOM_FIELD_OPERATORS.link)).toEqual(Object.keys(CUSTOM_FIELD_OPERATORS.text));
    expect(Object.keys(CUSTOM_FIELD_OPERATORS.number)).toContain('range');
    expect(Object.keys(CUSTOM_FIELD_OPERATORS.date)).toEqual(expect.arrayContaining(['before', 'after', 'between']));
    expect(Object.keys(CUSTOM_FIELD_OPERATORS.single_select)).toContain('is_any_of');
    expect(Object.keys(CUSTOM_FIELD_OPERATORS.multi_select)).toEqual(expect.arrayContaining(['has_any', 'has_all', 'has_none']));
    expect(Object.keys(CUSTOM_FIELD_OPERATORS.checkbox)).toEqual(['is']);
    expect(Object.keys(CUSTOM_FIELD_OPERATORS.person)).toContain('is_any_of');
  });

  it('checks custom conditions by the field type when the workspace fields are known', () => {
    const num: FilterCustomField = { id, name: 'Points', type: 'number' };
    const check: FilterCustomField = { id: id2, name: 'Blocked', type: 'checkbox' };
    const map = new Map([[id, num], [id2, check]]);
    const f = (field: string, operator: string, value?: unknown) => problems(group('and', cond(field, operator, value)), map);
    expect(f(customFilterField(id), 'range', { min: 1 })).toEqual([]);
    expect(f(customFilterField(id), 'contains', 'x')[0]!.message).toContain('Points');
    expect(f(customFilterField(id2), 'is', true)).toEqual([]);
    expect(f(customFilterField(id2), 'is', 'yes')).toHaveLength(1);
    expect(f(customFilterField('22222222-2222-4222-8222-999999999999'), 'is', true)[0]!.message).toMatch(/does not exist/);
    expect(f('cf:not-a-uuid', 'is', true)[0]!.path).toBe('children.0.field');
  });

  it('reads and writes custom field names', () => {
    expect(customFilterField(id)).toBe(`cf:${id}`);
    expect(customFieldIdOf(`cf:${id.toUpperCase()}`)).toBe(id);
    expect(customFieldIdOf('cf:nope')).toBeNull();
    expect(customFieldIdOf('status')).toBeNull();
  });
});

describe('reading a filter from text', () => {
  it('treats a missing or blank filter as empty', () => {
    for (const raw of [undefined, null, '']) {
      const r = parseFilterJson(raw);
      expect(r.ok && isEmptyFilter(r.tree)).toBe(true);
    }
  });

  it('refuses text that is not JSON, not a string, or too large', () => {
    expect(parseFilterJson('{nope')).toMatchObject({ ok: false });
    expect(parseFilterJson({ a: 1 })).toMatchObject({ ok: false });
    expect(parseFilterJson(['x'])).toMatchObject({ ok: false });
    const big = JSON.stringify(group('and', cond('title', 'contains', 'x'.repeat(FILTER_LIMITS.maxChars))));
    const r = parseFilterJson(big);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems[0]!.message).toMatch(/too large/);
  });

  it('refuses a shape that is not a tree', () => {
    expect(parse({ type: 'condition', field: 'title', operator: 'contains', value: 'x' }).ok).toBe(false);
    expect(parse({ type: 'group', op: 'xor', children: [] }).ok).toBe(false);
    expect(parse({ type: 'group', op: 'and' }).ok).toBe(false);
    expect(parse({ type: 'group', op: 'and', children: [{ type: 'weird' }] }).ok).toBe(false);
    expect(parse({ type: 'group', op: 'and', children: ['title'] }).ok).toBe(false);
  });

  it('passes the checks from the schema on to the caller, with paths', () => {
    const r = parse(group('and', cond('title', 'contains', 'ok'), cond('status', 'nope', [id])));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.map((p) => p.path)).toEqual(['children.1.operator']);
  });

  it('round-trips through the URL form', () => {
    const tree = group('or', cond('priority', 'is_any_of', ['high']), group('and', cond('dueDate', 'overdue')));
    const text = serializeFilter(tree);
    expect(text).not.toBe('');
    const r = parseFilterJson(text);
    expect(r.ok && r.tree).toEqual(tree);
    expect(serializeFilter(EMPTY_FILTER)).toBe('');
    expect(serializeFilter(null)).toBe('');
  });

  it('adds the filter to the issue list query without disturbing the other parameters', () => {
    const q = issueFilteredListQuerySchema.parse({ q: 'login', page: '2', filter: '{"a":1}' });
    expect(q.q).toBe('login');
    expect(q.page).toBe(2);
    expect(q.filter).toBe('{"a":1}');
    expect(issueFilteredListQuerySchema.parse({}).filter).toBeUndefined();
  });
});

describe('days and time zones', () => {
  it('knows real calendar days', () => {
    expect(isValidDay('2028-02-29')).toBe(true);
    expect(isValidDay('2026-02-29')).toBe(false);
    expect(isValidDay('2026-13-01')).toBe(false);
    expect(isValidDay('2026-1-1')).toBe(false);
    expect(isValidDay(20260101)).toBe(false);
  });

  it('adds days across months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-06-15', 0)).toBe('2026-06-15');
  });

  it('finds the instant a day starts in a time zone', () => {
    const at = (day: string, tz: string) => zonedDayStart(day, tz).toISOString();
    expect(at('2026-07-01', 'UTC')).toBe('2026-07-01T00:00:00.000Z');
    expect(at('2026-07-01', 'Asia/Kolkata')).toBe('2026-06-30T18:30:00.000Z');
    expect(at('2026-07-01', 'America/Los_Angeles')).toBe('2026-07-01T07:00:00.000Z');
    expect(at('2026-01-15', 'America/Los_Angeles')).toBe('2026-01-15T08:00:00.000Z');
    expect(at('2026-01-01', 'Pacific/Kiritimati')).toBe('2025-12-31T10:00:00.000Z');
    expect(at('2026-01-01', 'Pacific/Pago_Pago')).toBe('2026-01-01T11:00:00.000Z');
  });

  it('uses the offset in force at midnight on a daylight saving day', () => {
    // US clocks went forward at 02:00 on 2026-03-08: midnight that day is still standard time.
    expect(zonedDayStart('2026-03-08', 'America/Los_Angeles').toISOString()).toBe('2026-03-08T08:00:00.000Z');
    expect(zonedDayStart('2026-03-09', 'America/Los_Angeles').toISOString()).toBe('2026-03-09T07:00:00.000Z');
    // So that day is 23 hours long.
    const r = dayRangeInstants('2026-03-08', '2026-03-08', 'America/Los_Angeles');
    expect((r.lt.getTime() - r.gte.getTime()) / 3_600_000).toBe(23);
  });

  it('turns a range of days into a half-open range of instants', () => {
    const r = dayRangeInstants('2026-07-01', '2026-07-03', 'Asia/Kolkata');
    expect(r.gte.toISOString()).toBe('2026-06-30T18:30:00.000Z');
    expect(r.lt.toISOString()).toBe('2026-07-03T18:30:00.000Z');
  });

  it('says what "today" is in different zones at the same instant', () => {
    const now = new Date('2026-07-01T20:00:00Z');
    expect(todayIn('UTC', now)).toBe('2026-07-01');
    expect(todayIn('Asia/Kolkata', now)).toBe('2026-07-02');
    expect(todayIn('Pacific/Kiritimati', now)).toBe('2026-07-02');
    expect(todayIn('Pacific/Pago_Pago', now)).toBe('2026-07-01');
    expect(todayIn('America/Los_Angeles', now)).toBe('2026-07-01');
  });

  it('calls work overdue only when it is past due and not done, in the zone’s own today', () => {
    const now = new Date('2026-07-01T20:00:00Z');
    const dueToday = '2026-07-01';
    // For Kolkata it is already the 2nd, so work due on the 1st is overdue there but not in Los Angeles.
    expect(isOverdue(dueToday, false, todayIn('Asia/Kolkata', now))).toBe(true);
    expect(isOverdue(dueToday, false, todayIn('America/Los_Angeles', now))).toBe(false);
    expect(isOverdue(dueToday, true, todayIn('Asia/Kolkata', now))).toBe(false);
    expect(isOverdue(null, false, '2026-07-02')).toBe(false);
    expect(isOverdue('2026-07-02', false, '2026-07-02')).toBe(false);
  });
});
