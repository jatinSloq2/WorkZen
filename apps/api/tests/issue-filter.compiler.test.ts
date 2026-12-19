import { describe, expect, it } from 'vitest';
import type { FilterCustomField, FilterGroup, FilterNode } from '@work/shared';
import { compileFilter, type CompileEnv } from '../src/modules/issue-filter/issue-filter.compiler';

/** The compiler on its own: a tree in, a Prisma where out. No database. */

const env: CompileEnv = { me: 'member-me', today: '2026-07-01', timezone: 'UTC' };
const g = (op: 'and' | 'or', ...children: FilterNode[]): FilterGroup => ({ type: 'group', op, children });
const c = (field: string, operator: string, value?: unknown): FilterNode => ({
  type: 'condition',
  field,
  operator,
  ...(value === undefined ? {} : { value }),
});
const none = new Map<string, FilterCustomField>();
const compile = (tree: FilterGroup, e = env, custom = none) => compileFilter(tree, e, custom);

describe('compiling a filter tree', () => {
  it('compiles nothing to no condition', () => {
    expect(compile(g('and'))).toBeNull();
    expect(compile(g('or', g('and'), g('or')))).toBeNull();
  });

  it('uses a single condition as it is, and joins several with AND or OR', () => {
    expect(compile(g('and', c('status', 'is_any_of', ['s1'])))).toEqual({ statusId: { in: ['s1'] } });
    expect(compile(g('and', c('status', 'is_any_of', ['s1']), c('priority', 'is_any_of', ['high'])))).toEqual({
      AND: [{ statusId: { in: ['s1'] } }, { priority: { in: ['high'] } }],
    });
    expect(compile(g('or', c('status', 'is_any_of', ['s1']), c('priority', 'is_any_of', ['high'])))).toEqual({
      OR: [{ statusId: { in: ['s1'] } }, { priority: { in: ['high'] } }],
    });
  });

  it('nests groups', () => {
    const where = compile(g('and', g('or', c('title', 'contains', 'a'), c('title', 'contains', 'b')), c('priority', 'is_any_of', ['low'])));
    expect(where).toEqual({
      AND: [{ OR: [{ title: { contains: 'a' } }, { title: { contains: 'b' } }] }, { priority: { in: ['low'] } }],
    });
  });

  it('turns "me" into the caller and keeps unassigned issues in "is none of"', () => {
    expect(compile(g('and', c('assignee', 'is_any_of', ['me', 'x'])))).toEqual({ assigneeId: { in: ['member-me', 'x'] } });
    expect(compile(g('and', c('assignee', 'is_none_of', ['me'])))).toEqual({
      OR: [{ assigneeId: null }, { assigneeId: { notIn: ['member-me'] } }],
    });
    expect(compile(g('and', c('assignee', 'is_empty')))).toEqual({ assigneeId: null });
    expect(compile(g('and', c('reviewer', 'is_not_empty')))).toEqual({ reviewerId: { not: null } });
    expect(compile(g('and', c('reporter', 'is_any_of', ['me'])))).toEqual({ reporterId: { in: ['member-me'] } });
  });

  it('writes overdue as past due and not done, from today in the workspace zone', () => {
    expect(compile(g('and', c('dueDate', 'overdue')))).toEqual({
      dueDate: { lt: new Date('2026-07-01T00:00:00.000Z') },
      status: { category: { not: 'done' } },
    });
    // The same tree with a different "today" gives a different date, never a change of status.
    expect(compile(g('and', c('dueDate', 'overdue')), { ...env, today: '2026-07-02' })).toMatchObject({
      dueDate: { lt: new Date('2026-07-02T00:00:00.000Z') },
    });
  });

  it('turns days of created and updated into instants in the workspace zone', () => {
    const kolkata = { ...env, timezone: 'Asia/Kolkata' };
    expect(compile(g('and', c('created', 'today')), kolkata)).toEqual({
      createdAt: { gte: new Date('2026-06-30T18:30:00.000Z'), lt: new Date('2026-07-01T18:30:00.000Z') },
    });
    expect(compile(g('and', c('updated', 'before', '2026-07-01')), kolkata)).toEqual({
      updatedAt: { lt: new Date('2026-06-30T18:30:00.000Z') },
    });
    expect(compile(g('and', c('created', 'after', '2026-07-01')), kolkata)).toEqual({
      createdAt: { gte: new Date('2026-07-01T18:30:00.000Z') },
    });
    expect(compile(g('and', c('created', 'within_days', 7)), kolkata)).toEqual({
      createdAt: { gte: new Date('2026-06-23T18:30:00.000Z') },
    });
  });

  it('keeps issues without a parent when asking for "under no epic"', () => {
    const where = compile(g('and', c('epic', 'is_none_of', ['e1'])));
    expect(where).toEqual({
      NOT: {
        OR: [{ AND: [{ parentId: { not: null } }, { parentId: { in: ['e1'] } }] }, { parent: { parentId: { in: ['e1'] } } }],
      },
    });
  });

  it('requires every label for "has all" and none of them for "has none"', () => {
    expect(compile(g('and', c('labels', 'has_all', ['l1', 'l2'])))).toEqual({
      AND: [{ labels: { some: { labelId: 'l1' } } }, { labels: { some: { labelId: 'l2' } } }],
    });
    expect(compile(g('and', c('labels', 'has_none', ['l1'])))).toEqual({ labels: { none: { labelId: { in: ['l1'] } } } });
    expect(compile(g('and', c('labels', 'is_empty')))).toEqual({ labels: { none: {} } });
  });

  it('compiles estimates and text', () => {
    expect(compile(g('and', c('estimate', 'range', { min: 2 })))).toEqual({ estimateHours: { gte: 2 } });
    expect(compile(g('and', c('estimate', 'range', { min: 2, max: 5 })))).toEqual({ estimateHours: { gte: 2, lte: 5 } });
    expect(compile(g('and', c('estimate', 'is_empty')))).toEqual({ estimateHours: null });
    expect(compile(g('and', c('text', 'contains', 'x')))).toEqual({
      OR: [{ title: { contains: 'x' } }, { description: { contains: 'x' } }],
    });
    expect(compile(g('and', c('title', 'not_contains', 'x')))).toEqual({ NOT: { title: { contains: 'x' } } });
  });

  it('matches nothing for a field or custom field it does not know', () => {
    expect(compile(g('and', c('nope', 'is_any_of', ['x'])))).toEqual({ id: { in: [] } });
    expect(compile(g('and', c('cf:11111111-1111-4111-8111-111111111111', 'is', true)))).toEqual({ id: { in: [] } });
  });

  it('only ever produces plain data: no SQL text from the values', () => {
    const hostile = "'; DROP TABLE issues; --";
    const where = compile(g('and', c('title', 'contains', hostile), c('text', 'contains', hostile)));
    expect(JSON.stringify(where)).toContain(hostile); // carried as a value, to be bound as a parameter
    expect(Object.keys(where as object)).toEqual(['AND']);
  });
});

describe('compiling custom fields by type', () => {
  const id = '33333333-3333-4333-8333-333333333333';
  const field = (type: FilterCustomField['type']) => new Map([[id, { id, name: 'F', type }]]);
  const cf = `cf:${id}`;
  const one = (type: FilterCustomField['type'], operator: string, value?: unknown) =>
    compile(g('and', c(cf, operator, value)), env, field(type));

  it('text, number and date', () => {
    expect(one('text', 'contains', 'x')).toEqual({ customValues: { some: { fieldId: id, textValue: { contains: 'x' } } } });
    expect(one('link', 'is_empty')).toEqual({ NOT: { customValues: { some: { fieldId: id, textValue: { not: null } } } } });
    expect(one('number', 'range', { min: 1, max: 3 })).toEqual({ customValues: { some: { fieldId: id, numberValue: { gte: 1, lte: 3 } } } });
    expect(one('date', 'between', { from: '2026-01-01', to: '2026-01-31' })).toEqual({
      customValues: { some: { fieldId: id, dateValue: { gte: new Date('2026-01-01T00:00:00.000Z'), lte: new Date('2026-01-31T00:00:00.000Z') } } },
    });
  });

  it('selects', () => {
    expect(one('single_select', 'is_any_of', ['o1'])).toEqual({
      customValues: { some: { fieldId: id, options: { some: { optionId: { in: ['o1'] } } } } },
    });
    expect(one('multi_select', 'has_all', ['o1', 'o2'])).toEqual({
      AND: [
        { customValues: { some: { fieldId: id, options: { some: { optionId: 'o1' } } } } },
        { customValues: { some: { fieldId: id, options: { some: { optionId: 'o2' } } } } },
      ],
    });
    expect(one('multi_select', 'has_none', ['o1'])).toEqual({
      NOT: { customValues: { some: { fieldId: id, options: { some: { optionId: { in: ['o1'] } } } } } },
    });
  });

  it('checkbox and person', () => {
    expect(one('checkbox', 'is', true)).toEqual({ customValues: { some: { fieldId: id, boolValue: true } } });
    expect(one('checkbox', 'is', false)).toEqual({ NOT: { customValues: { some: { fieldId: id, boolValue: true } } } });
    expect(one('person', 'is_any_of', ['me'])).toEqual({ customValues: { some: { fieldId: id, memberValueId: { in: ['member-me'] } } } });
  });

  it('matches nothing for an operator the field type does not have', () => {
    expect(one('number', 'contains', 'x')).toEqual({ id: { in: [] } });
  });
});
