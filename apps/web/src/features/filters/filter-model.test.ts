import { describe, expect, it } from 'vitest';
import {
  BUILTIN_FILTER_FIELDS,
  EMPTY_FILTER,
  FILTER_LIMITS,
  validateFilterTree,
  type CustomFieldDto,
  type FilterCondition,
  type FilterGroup,
} from '@work/shared';
import {
  appendTo,
  canAddCondition,
  canAddGroup,
  changeField,
  changeOperator,
  describeCondition,
  filterFields,
  filterFromParam,
  filterToParam,
  getNode,
  newCondition,
  newGroup,
  removeAt,
  updateAt,
  type DescribeLookup,
} from './filter-model';

const field = (id: string) => BUILTIN_FILTER_FIELDS[id]!;
const status = newCondition(field('status'));
const custom = (over: Partial<CustomFieldDto>): CustomFieldDto =>
  ({ id: '11111111-1111-4111-8111-111111111111', name: 'Points', type: 'number', options: [], deleted: false, ...over }) as CustomFieldDto;

describe('conditions', () => {
  it('starts a new condition on the first operator with an empty value of the right kind', () => {
    expect(newCondition(field('status'))).toEqual({ type: 'condition', field: 'status', operator: 'is_any_of', value: [] });
    expect(newCondition(field('dueDate'))).toEqual({ type: 'condition', field: 'dueDate', operator: 'before', value: '' });
    expect(newCondition(field('estimate'))).toEqual({ type: 'condition', field: 'estimate', operator: 'range', value: {} });
    expect(newCondition(field('title'))).toMatchObject({ operator: 'contains', value: '' });
  });

  it('has no value for an operator that takes none', () => {
    const c = changeOperator(newCondition(field('dueDate')), field('dueDate'), 'overdue');
    expect(c).toEqual({ type: 'condition', field: 'dueDate', operator: 'overdue' });
    expect('value' in c).toBe(false);
  });

  it('keeps the value when the operator takes the same kind, and resets it otherwise', () => {
    const picked: FilterCondition = { ...status, value: ['a', 'b'] };
    expect(changeOperator(picked, field('status'), 'is_none_of').value).toEqual(['a', 'b']);
    const date: FilterCondition = { type: 'condition', field: 'dueDate', operator: 'before', value: '2026-07-01' };
    expect(changeOperator(date, field('dueDate'), 'after').value).toBe('2026-07-01');
    expect(changeOperator(date, field('dueDate'), 'between').value).toEqual({ from: '', to: '' });
    expect(changeOperator(date, field('dueDate'), 'not_a_real_operator')).toBe(date);
  });

  it('starts over when the field changes', () => {
    expect(changeField(field('priority'))).toEqual({ type: 'condition', field: 'priority', operator: 'is_any_of', value: [] });
  });

  it('offers the built-in fields and the workspace’s custom ones, not deleted ones', () => {
    const fields = filterFields([custom({}), custom({ id: '22222222-2222-4222-8222-222222222222', name: 'Old', deleted: true })]);
    expect(fields.slice(0, Object.keys(BUILTIN_FILTER_FIELDS).length).map((f) => f.id)).toEqual(Object.keys(BUILTIN_FILTER_FIELDS));
    const extra = fields.slice(Object.keys(BUILTIN_FILTER_FIELDS).length);
    expect(extra).toHaveLength(1);
    expect(extra[0]).toMatchObject({ id: 'cf:11111111-1111-4111-8111-111111111111', label: 'Points', picker: 'number' });
    expect(Object.keys(extra[0]!.operators)).toContain('range');
  });

  it('builds conditions that pass the same validation the server uses', () => {
    for (const f of Object.values(BUILTIN_FILTER_FIELDS)) {
      const tree: FilterGroup = { ...EMPTY_FILTER, children: [newCondition(f)] };
      // A fresh condition is incomplete (no value yet) where a value is needed, but is never malformed.
      const problems = validateFilterTree(tree);
      expect(problems.every((p) => p.path.endsWith('.value'))).toBe(true);
    }
  });
});

describe('editing the tree', () => {
  const tree = (): FilterGroup => ({
    type: 'group',
    op: 'and',
    children: [status, { type: 'group', op: 'or', children: [newCondition(field('priority')), newCondition(field('title'))] }],
  });

  it('finds a node by its path', () => {
    expect(getNode(tree(), [])?.type).toBe('group');
    expect(getNode(tree(), [0])).toEqual(status);
    expect(getNode(tree(), [1, 1])).toMatchObject({ field: 'title' });
    expect(getNode(tree(), [5])).toBeUndefined();
    expect(getNode(tree(), [0, 0])).toBeUndefined();
  });

  it('changes one node without touching the original', () => {
    const t = tree();
    const next = updateAt(t, [1, 0], (n) => ({ ...(n as FilterCondition), value: ['high'] }));
    expect((getNode(next, [1, 0]) as FilterCondition).value).toEqual(['high']);
    expect((getNode(t, [1, 0]) as FilterCondition).value).toEqual([]);
  });

  it('removes a node, and removing the root does nothing', () => {
    expect(removeAt(tree(), [1, 0]).children[1]).toMatchObject({ children: [{ field: 'title' }] });
    expect(removeAt(tree(), [0]).children).toHaveLength(1);
    expect(removeAt(tree(), [])).toEqual(tree());
  });

  it('adds a condition or a group to the group at a path', () => {
    const withGroup = appendTo(tree(), [], newGroup('and'));
    expect(withGroup.children).toHaveLength(3);
    const deeper = appendTo(tree(), [1], newCondition(field('labels')));
    expect((getNode(deeper, [1]) as FilterGroup).children).toHaveLength(3);
    expect(appendTo(tree(), [0], newGroup())).toEqual(tree()); // not a group: unchanged
  });

  it('stops adding groups at the nesting limit', () => {
    expect(canAddGroup([])).toBe(true);
    expect(canAddGroup([0])).toBe(true);
    expect(canAddGroup([0, 0])).toBe(false);
    expect(FILTER_LIMITS.maxDepth).toBe(3);
  });

  it('stops adding conditions at the limit', () => {
    const full: FilterGroup = { ...EMPTY_FILTER, children: Array.from({ length: FILTER_LIMITS.maxConditions }, () => status) };
    expect(canAddCondition(full)).toBe(false);
    expect(canAddCondition({ ...full, children: full.children.slice(1) })).toBe(true);
  });
});

describe('the URL form', () => {
  it('reads and writes the filter parameter', () => {
    const t: FilterGroup = { type: 'group', op: 'and', children: [{ type: 'condition', field: 'dueDate', operator: 'overdue' }] };
    const param = filterToParam(t)!;
    expect(filterFromParam(param)).toEqual({ tree: t, broken: false });
    expect(filterToParam(EMPTY_FILTER)).toBeUndefined();
    expect(filterToParam(newGroup())).toBeUndefined();
  });

  it('treats a missing parameter as empty and a broken one as empty but marked', () => {
    expect(filterFromParam(null)).toEqual({ tree: EMPTY_FILTER, broken: false });
    expect(filterFromParam('')).toEqual({ tree: EMPTY_FILTER, broken: false });
    expect(filterFromParam('{nope')).toEqual({ tree: EMPTY_FILTER, broken: true });
    expect(filterFromParam(JSON.stringify({ type: 'group', op: 'and', children: [{ type: 'condition', field: 'x', operator: 'y' }] })).broken).toBe(true);
  });
});

describe('describing a condition', () => {
  const lookup: DescribeLookup = {
    field: (id) => (id === 'status' ? field('status') : BUILTIN_FILTER_FIELDS[id]),
    name: (_field, id) => ({ s1: 'In Progress', s2: 'Testing' })[id] ?? id,
    formatDay: (d) => `on ${d}`,
  };
  const d = (c: Partial<FilterCondition> & { field: string; operator: string }) => describeCondition({ type: 'condition', ...c }, lookup);

  it('reads as a sentence', () => {
    expect(d({ field: 'status', operator: 'is_any_of', value: ['s1', 's2'] })).toBe('Status is any of In Progress, Testing');
    expect(d({ field: 'priority', operator: 'is_any_of', value: ['high', 'urgent'] })).toBe('Priority is any of High, Urgent');
    expect(d({ field: 'assignee', operator: 'is_any_of', value: ['me'] })).toBe('Assignee is any of me');
    expect(d({ field: 'assignee', operator: 'is_empty' })).toBe('Assignee is unassigned');
    expect(d({ field: 'dueDate', operator: 'overdue' })).toBe('Due date is overdue');
    expect(d({ field: 'dueDate', operator: 'before', value: '2026-07-01' })).toBe('Due date is before on 2026-07-01');
    expect(d({ field: 'dueDate', operator: 'between', value: { from: '2026-07-01', to: '2026-07-03' } })).toBe('Due date is between on 2026-07-01 and on 2026-07-03');
    expect(d({ field: 'estimate', operator: 'range', value: { min: 2, max: 5 } })).toBe('Estimate (hours) is 2 to 5');
    expect(d({ field: 'estimate', operator: 'range', value: { min: 2 } })).toBe('Estimate (hours) is at least 2');
    expect(d({ field: 'title', operator: 'contains', value: 'login' })).toBe('Title contains “login”');
    expect(d({ field: 'created', operator: 'within_days', value: 7 })).toBe('Created is within the last (days) 7');
  });

  it('falls back to the raw names for a field or operator it does not know', () => {
    expect(d({ field: 'mystery', operator: 'is' })).toBe('mystery is');
    expect(d({ field: 'status', operator: 'weird' })).toBe('status weird');
  });
});
