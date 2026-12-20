import { describe, expect, it } from 'vitest';
import { defaultImportOptions, type ImportMapping, type ImportOptions } from './csv-import';
import {
  planStatus,
  validateImport,
  type ImportRefs,
  type RefStatus,
} from './csv-import-validate';
import { DEFAULT_TRANSITIONS } from './workflow';

const statuses: RefStatus[] = [
  { id: 's-backlog', name: 'Backlog', category: 'backlog', position: 0 },
  { id: 's-todo', name: 'To Do', category: 'todo', position: 1 },
  { id: 's-prog', name: 'In Progress', category: 'in_progress', position: 2 },
  { id: 's-review', name: 'In Review', category: 'in_review', position: 3 },
  { id: 's-test', name: 'Testing', category: 'testing', position: 4 },
  { id: 's-done', name: 'Done', category: 'done', position: 5 },
];
const idOf = (c: string) => statuses.find((s) => s.category === c)!.id;

function makeRefs(over: Partial<ImportRefs> = {}): ImportRefs {
  return {
    project: { id: 'p1', reviewRequired: true, testingRequired: true, allowDoneWithOpenChildren: false },
    types: [
      { id: 't-task', name: 'Task', isEpic: false },
      { id: 't-bug', name: 'Bug', isEpic: false },
      { id: 't-epic', name: 'Epic', isEpic: true },
    ],
    statuses,
    transitions: DEFAULT_TRANSITIONS.map((t) => ({
      fromStatusId: idOf(t.from),
      toStatusId: idOf(t.to),
      requiresReason: t.requiresReason,
    })),
    members: new Map([
      ['ann@example.com', { id: 'm-ann', name: 'Ann', canWork: true, canSeeProject: true }],
      ['view@example.com', { id: 'm-view', name: 'Vic', canWork: false, canSeeProject: true }],
      ['away@example.com', { id: 'm-away', name: 'Ava', canWork: true, canSeeProject: false }],
    ]),
    labels: new Map([['bug', { id: 'l-bug', name: 'bug' }]]),
    labelCount: 3,
    customFields: [],
    existingParents: new Map(),
    caller: { canCreateLabels: true, seesPeople: true },
    ...over,
  };
}

const HEADERS = ['Title', 'Description', 'Type', 'Status', 'Priority', 'Assignee', 'Start', 'Due', 'Estimate', 'Labels', 'Id', 'Parent', 'Reporter', 'Region'];
const MAPPING: ImportMapping = {
  title: 0, description: 1, type: 2, status: 3, priority: 4, assignee: 5, startDate: 6, dueDate: 7,
  estimate: 8, labels: [9], rowId: 10, parentRowId: 11, reporter: 12,
};

/** A row with the given values by header name; everything else empty. */
const row = (v: Record<string, string>) => HEADERS.map((h) => v[h] ?? '');

function run(
  rows: string[][],
  opts: { mapping?: Partial<ImportMapping>; options?: Partial<ImportOptions>; refs?: Partial<ImportRefs> } = {},
) {
  return validateImport({
    headers: HEADERS,
    rows,
    mapping: { ...MAPPING, ...opts.mapping },
    options: { ...defaultImportOptions(), ...opts.options },
    refs: makeRefs(opts.refs),
  });
}
const messages = (r: ReturnType<typeof run>, rowNo: number) =>
  r.problemRows.find((p) => p.row === rowNo)?.problems.map((p) => p.message) ?? [];
const codes = (r: ReturnType<typeof run>, rowNo: number) =>
  r.problemRows.find((p) => p.row === rowNo)?.problems.map((p) => p.code) ?? [];

describe('a clean row', () => {
  it('resolves every field and reports nothing', () => {
    const r = run([
      row({ Title: 'Fix login', Description: 'Details', Type: 'Bug', Status: 'To Do', Priority: 'Highest', Assignee: 'Ann@Example.com', Start: '2025-01-02', Due: '2025-01-09', Estimate: '1.5', Labels: 'bug' }),
    ]);
    expect(r.problemRows).toEqual([]);
    expect(r.summary).toMatchObject({ totalRows: 1, rowsClean: 1, rowsWithErrors: 0, canImport: true });
    expect(r.resolved[0]).toMatchObject({
      row: 2, title: 'Fix login', typeId: 't-bug', priority: 'urgent', assigneeId: 'm-ann',
      startDate: '2025-01-02', dueDate: '2025-01-09', estimateHours: 1.5, labelIds: ['l-bug'], statusId: 's-todo',
    });
  });

  it('defaults type, priority and status, and skips empty rows', () => {
    const r = run([row({ Title: 'Plain' }), HEADERS.map(() => '')]);
    expect(r.resolved).toHaveLength(1);
    expect(r.summary.emptyRows).toBe(1);
    expect(r.resolved[0]).toMatchObject({ typeId: 't-task', priority: 'medium', statusId: 's-backlog' });
  });
});

describe('row problems, with their exact messages', () => {
  it('title', () => {
    const r = run([row({}), row({ Title: 'x' }), row({ Title: 'y'.repeat(201) })].map((x, i) => (i === 0 ? row({ Description: 'only' }) : x)));
    expect(messages(r, 2)).toEqual(['The title is empty']);
    expect(messages(r, 3)).toEqual(['The title needs at least 2 characters']);
    expect(messages(r, 4)).toEqual(['The title has 201 characters; the most allowed is 200']);
    expect(r.summary.canImport).toBe(false);
    expect(r.summary.rowsWithErrors).toBe(3);
  });

  it('unknown type, priority and status', () => {
    const r = run([row({ Title: 'Aa', Type: 'Story', Priority: 'Soonish', Status: 'Limbo' })]);
    expect(messages(r, 2)).toEqual([
      'Issue type “Story” does not exist. Use one of: Task, Bug, Epic',
      'Priority “Soonish” is not one of Low, Medium, High, Urgent',
      'Status “Limbo” does not exist in this workflow. Use one of: Backlog, To Do, In Progress, In Review, Testing, Done',
    ]);
  });

  it('applies value maps before looking a name up', () => {
    const r = run([row({ Title: 'Aa', Type: 'Story', Status: 'Open' })], {
      options: { valueMaps: { type: { story: 'Task' }, status: { open: 'Backlog' }, priority: {} } },
    });
    expect(r.problemRows).toEqual([]);
  });

  it('people: unknown, read only, cannot see the project, not an email', () => {
    const r = run([
      row({ Title: 'Aa', Assignee: 'nobody@example.com' }),
      row({ Title: 'Bb', Assignee: 'view@example.com' }),
      row({ Title: 'Cc', Assignee: 'away@example.com' }),
      row({ Title: 'Dd', Assignee: 'Ann Smith' }),
      row({ Title: 'Ee', Reporter: 'nobody@example.com' }),
    ]);
    expect(messages(r, 2)).toEqual(['Assignee “nobody@example.com” is not a member of this workspace']);
    expect(messages(r, 3)).toEqual(['Vic has read-only access and cannot be assigned work']);
    expect(messages(r, 4)).toEqual(['Ava cannot see this private project. Add them to it first']);
    expect(messages(r, 5)).toEqual(['Assignee “Ann Smith” is not an email address. Use the person’s work email']);
    expect(codes(r, 6)).toEqual(['REPORTER_UNKNOWN']);
  });

  it('gives a caller who may not see people one general message', () => {
    const r = run(
      [row({ Title: 'Aa', Assignee: 'nobody@example.com' }), row({ Title: 'Bb', Assignee: 'view@example.com' })],
      { refs: { caller: { canCreateLabels: true, seesPeople: false } } },
    );
    const general = 'cannot be matched to a person who can work on this project';
    expect(messages(r, 2)[0]).toContain(general);
    expect(messages(r, 3)[0]).toContain(general);
    expect(messages(r, 3)[0]).not.toContain('Vic');
  });

  it('dates and estimate', () => {
    const r = run([
      row({ Title: 'Aa', Start: '31/02/2025', Due: 'later' }),
      row({ Title: 'Bb', Start: '2025-03-10', Due: '2025-03-01' }),
      row({ Title: 'Cc', Estimate: 'abc' }),
      row({ Title: 'Dd', Estimate: '-2' }),
      row({ Title: 'Ee', Estimate: '5000' }),
    ]);
    expect(messages(r, 2)).toEqual([
      'Start date “31/02/2025” is not a date in the format YYYY-MM-DD',
      'Due date “later” is not a date in the format YYYY-MM-DD',
    ]);
    expect(messages(r, 3)).toEqual(['The due date (2025-03-01) is before the start date (2025-03-10)']);
    expect(messages(r, 4)).toEqual(['The estimate “abc” is not a number of hours']);
    expect(messages(r, 5)).toEqual(['The estimate cannot be negative']);
    expect(messages(r, 6)).toEqual(['The estimate “5000” is more than the 1,000 hours an issue can have']);
  });

  it('reads Jira seconds and dates', () => {
    const r = run([row({ Title: 'Aa', Start: '15/Jan/24 9:30 AM', Estimate: '28800' })], {
      options: { dateFormat: 'dmon', estimateUnit: 'seconds' },
    });
    expect(r.problemRows).toEqual([]);
    expect(r.resolved[0]).toMatchObject({ startDate: '2024-01-15', estimateHours: 8 });
  });

  it('description: too long and bad characters', () => {
    const r = run([row({ Title: 'Aa', Description: 'd'.repeat(10_001) }), row({ Title: 'Bb', Description: 'a\u0000b' })]);
    expect(codes(r, 2)).toEqual(['DESCRIPTION_TOO_LONG']);
    expect(codes(r, 3)).toEqual(['DESCRIPTION_INVALID']);
  });

  it('ragged rows are errors and nothing else is checked on them', () => {
    const r = run([['only', 'two']]);
    expect(messages(r, 2)[0]).toContain('Row 2 has 2 values but the header has 14');
    expect(r.summary.rowsWithErrors).toBe(1);
  });

  it('labels: unknown is a warning, creating them is not a problem', () => {
    const a = run([row({ Title: 'Aa', Labels: 'bug,newone' })]);
    expect(messages(a, 2)).toEqual(['The label “newone” does not exist and would be skipped']);
    expect(a.summary).toMatchObject({ rowsWithWarnings: 1, rowsWithErrors: 0, canImport: true });

    const b = run([row({ Title: 'Aa', Labels: 'bug,NewOne' }), row({ Title: 'Bb', Labels: 'newone' })], {
      options: { createMissingLabels: true },
    });
    expect(b.problemRows).toEqual([]);
    expect(b.summary.labelsToCreate).toEqual(['NewOne']);

    const c = run([row({ Title: 'Aa', Labels: 'newone' })], {
      options: { createMissingLabels: true },
      refs: { caller: { canCreateLabels: false, seesPeople: true } },
    });
    expect(codes(c, 2)).toEqual(['LABEL_UNKNOWN']);
    expect(c.summary.mappingProblems.map((p) => p.code)).toContain('LABEL_CREATE_NOT_ALLOWED');
  });

  it('labels: at most 10 per issue and 40 characters each', () => {
    const many = Array.from({ length: 11 }, (_, i) => `l${i}`).join(',');
    const r = run([row({ Title: 'Aa', Labels: many }), row({ Title: 'Bb', Labels: 'z'.repeat(41) })], {
      options: { createMissingLabels: true },
    });
    expect(codes(r, 2)).toContain('LABELS_TOO_MANY');
    expect(codes(r, 3)).toEqual(['LABEL_TOO_LONG']);
  });
});

describe('custom fields', () => {
  const fields: ImportRefs['customFields'] = [
    { id: 'f-n', name: 'Points', type: 'number', required: false, options: [] },
    { id: 'f-s', name: 'Region', type: 'single_select', required: true, options: [{ id: 'o-eu', label: 'EU' }, { id: 'o-us', label: 'US' }] },
    { id: 'f-c', name: 'Billable', type: 'checkbox', required: false, options: [] },
  ];

  it('checks type, option and required values by field name', () => {
    const r = run(
      [
        row({ Title: 'Aa', Region: 'EU', Estimate: '3' }),
        row({ Title: 'Bb', Region: 'Asia', Estimate: 'lots' }),
        row({ Title: 'Cc', Region: '' }),
      ],
      {
        mapping: { customFields: [{ name: 'region', column: 13 }, { name: 'Points', column: 8 }], estimate: undefined },
        refs: { customFields: fields.slice(0, 2) },
      },
    );
    expect(r.resolved[0]!.customFields).toEqual([
      { fieldId: 'f-s', value: 'o-eu' },
      { fieldId: 'f-n', value: 3 },
    ]);
    expect(messages(r, 3)).toEqual([
      'Region: “Asia” is not one of the options (EU, US)',
      'Points: “lots” is not a number',
    ]);
    expect(messages(r, 4)).toEqual(['Region is required but this row has no value']);
  });

  it('reports a field that does not exist, or a required field with no column, once', () => {
    const r = run([row({ Title: 'Aa' }), row({ Title: 'Bb' })], {
      mapping: { customFields: [{ name: 'Nope', column: 13 }] },
      refs: { customFields: fields.slice(1, 2) },
    });
    expect(r.summary.mappingProblems.map((p) => p.message)).toEqual([
      'No custom field named “Nope” applies to this project',
      'Region is required for issues in this project. Map a column to it',
    ]);
    expect(r.summary.canImport).toBe(false);
    expect(r.problemRows).toEqual([]);
  });

  it('yes/no for a checkbox', () => {
    const r = run([row({ Title: 'Aa', Region: 'yes' }), row({ Title: 'Bb', Region: 'maybe' })], {
      mapping: { customFields: [{ name: 'Billable', column: 13 }] },
      refs: { customFields: [fields[2]!] },
    });
    expect(r.resolved[0]!.customFields).toEqual([{ fieldId: 'f-c', value: true }]);
    expect(messages(r, 3)).toEqual(['Billable: “maybe” is not yes or no']);
  });
});

describe('hierarchy', () => {
  it('links children to parents by id', () => {
    const r = run([
      row({ Title: 'Epic one', Type: 'Epic', Id: '1' }),
      row({ Title: 'Child', Id: '2', Parent: '1' }),
      row({ Title: 'Grandchild', Id: '3', Parent: '2' }),
    ]);
    expect(r.problemRows).toEqual([]);
    expect(r.resolved[2]!.parent).toEqual({ kind: 'row', row: 3 });
    expect(r.summary.hierarchy).toEqual({ rowsWithParent: 2, deepest: 3 });
  });

  it('refuses a parent that is not in the file', () => {
    const r = run([row({ Title: 'Aa', Id: '1', Parent: '99' })]);
    expect(messages(r, 2)).toEqual(['Parent id “99” does not exist in the file']);
  });

  it('finds loops, including a row that is its own parent', () => {
    const r = run([
      row({ Title: 'Aa', Id: '1', Parent: '2' }),
      row({ Title: 'Bb', Id: '2', Parent: '1' }),
      row({ Title: 'Cc', Id: '3', Parent: '3' }),
      row({ Title: 'Dd', Id: '4', Parent: '1' }),
    ]);
    expect(messages(r, 2)).toEqual(['Rows 2, 3 are each other’s parents. A parent cannot sit under its own child']);
    expect(messages(r, 4)).toEqual(['Row 4 is its own parent']);
    expect(messages(r, 5)).toEqual(['This row sits under a parent that is part of a loop']);
  });

  it('refuses more than three levels', () => {
    const r = run([
      row({ Title: 'L1', Id: '1' }),
      row({ Title: 'L2', Id: '2', Parent: '1' }),
      row({ Title: 'L3', Id: '3', Parent: '2' }),
      row({ Title: 'L4', Id: '4', Parent: '3' }),
    ]);
    expect(codes(r, 5)).toEqual(['HIERARCHY_TOO_DEEP']);
    expect(messages(r, 5)[0]).toContain('nested 4 levels deep');
    expect(r.problemRows).toHaveLength(1);
  });

  it('refuses an epic under a parent and repeated row ids', () => {
    const r = run([
      row({ Title: 'Aa', Id: '1' }),
      row({ Title: 'Bb', Type: 'Epic', Id: '2', Parent: '1' }),
      row({ Title: 'Cc', Id: '1' }),
    ]);
    expect(codes(r, 3)).toEqual(['EPIC_HAS_PARENT']);
    expect(messages(r, 4)).toEqual(['Row id “1” is already used by row 2']);
  });

  it('allows at most 50 children under one parent', () => {
    const rows = [row({ Title: 'Parent', Id: 'p' })];
    for (let i = 0; i < 51; i += 1) rows.push(row({ Title: `Child ${i}`, Id: `c${i}`, Parent: 'p' }));
    const r = run(rows);
    expect(r.problemRows.map((p) => p.row)).toEqual([53]);
    expect(codes(r, 53)).toEqual(['SUBTASK_LIMIT']);
  });

  it('only looks at existing issues when asked, and refuses another project', () => {
    const existing = new Map([
      ['WEB-1', { id: 'i1', key: 'WEB-1', projectId: 'p1', isEpic: true, depth: 1, children: 0 }],
      ['API-2', { id: 'i2', key: 'API-2', projectId: 'other', isEpic: false, depth: 1, children: 0 }],
      ['WEB-3', { id: 'i3', key: 'WEB-3', projectId: 'p1', isEpic: false, depth: 3, children: 0 }],
    ]);
    const rows = [
      row({ Title: 'Aa', Parent: 'WEB-1' }),
      row({ Title: 'Bb', Parent: 'API-2' }),
      row({ Title: 'Cc', Parent: 'WEB-9' }),
      row({ Title: 'Dd', Parent: 'WEB-3' }),
    ];
    const off = run(rows, { refs: { existingParents: existing } });
    expect(codes(off, 2)).toEqual(['PARENT_NOT_FOUND']);

    const on = run(rows, { options: { existingParents: true }, refs: { existingParents: existing } });
    expect(on.resolved[0]!.parent).toEqual({ kind: 'issue', issueId: 'i1', key: 'WEB-1' });
    expect(messages(on, 3)).toEqual(['Parent “API-2” is in another project. A child issue belongs to its parent’s project']);
    expect(codes(on, 4)).toEqual(['PARENT_NOT_FOUND']);
    expect(codes(on, 5)).toEqual(['HIERARCHY_TOO_DEEP']);
  });
});

describe('statuses that cannot be set directly', () => {
  it('starting statuses are direct', () => {
    expect(planStatus(statuses[0]!, makeRefs()).kind).toBe('direct');
    expect(planStatus(statuses[1]!, makeRefs()).kind).toBe('direct');
  });

  it('In Progress is reached by one move from To Do', () => {
    const plan = planStatus(statuses[2]!, makeRefs());
    expect(plan.kind).toBe('steps');
    expect(plan.steps.map((s) => s.name)).toEqual(['In Progress']);
    expect(plan.landsIn.name).toBe('In Progress');
  });

  it('Done needs an approval when the project requires review', () => {
    const r = run([row({ Title: 'Aa', Status: 'Done' })]);
    expect(r.problemRows[0]!.problems[0]).toMatchObject({ code: 'STATUS_NEEDS_APPROVAL', severity: 'warning' });
    expect(messages(r, 2)[0]).toBe(
      '“Done” needs an approval, because this project requires review. The issue would start in To Do, move step by step (In Progress → In Review → Testing) and end in Testing until someone approves it',
    );
    expect(r.resolved[0]).toMatchObject({ statusId: 's-done', landsInStatusId: 's-test' });
    expect(r.summary.statusPlans).toEqual([
      { status: { id: 's-done', name: 'Done' }, rows: 1, landsIn: { id: 's-test', name: 'Testing' }, kind: 'approval', steps: ['In Progress', 'In Review', 'Testing'] },
    ]);
    expect(r.summary).toMatchObject({ rowsWithWarnings: 1, canImport: true });
  });

  it('Done is reached in steps when review and testing are off', () => {
    const refs = makeRefs({ project: { id: 'p1', reviewRequired: false, testingRequired: false, allowDoneWithOpenChildren: false } });
    const plan = planStatus(statuses[5]!, refs);
    expect(plan.kind).toBe('steps');
    expect(plan.steps.map((s) => s.name)).toEqual(['In Progress', 'Done']);
  });

  it('warns when a status cannot be reached at all', () => {
    const r = run([row({ Title: 'Aa', Status: 'Testing' })], { refs: { transitions: [] } });
    expect(codes(r, 2)).toEqual(['STATUS_UNREACHABLE']);
    expect(r.resolved[0]!.landsInStatusId).toBe('s-todo');
  });

  it('warns about a parent that would be Done while its children are not', () => {
    const refs = { project: { id: 'p1', reviewRequired: false, testingRequired: false, allowDoneWithOpenChildren: false } };
    const r = run(
      [row({ Title: 'Parent', Id: '1', Status: 'Done' }), row({ Title: 'Child', Id: '2', Parent: '1', Status: 'To Do' })],
      { refs },
    );
    expect(codes(r, 2)).toContain('STATUS_OPEN_CHILDREN');
  });
});
