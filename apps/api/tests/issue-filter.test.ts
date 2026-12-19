import { beforeAll, describe, expect, it } from 'vitest';
import {
  FILTER_LIMITS,
  addDays,
  customFilterField,
  todayIn,
  type FilterNode,
} from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { addMember, createOrg, resetDatabase, signedInClient } from './helpers';

/**
 * The issue list with a `filter` parameter. One workspace is built once for the whole file (making
 * users is slow) and every test only reads it, so the tests can share it safely. Tests that change
 * data make their own organization.
 */

type Client = Awaited<ReturnType<typeof signedInClient>>;
type G = Extract<FilterNode, { type: 'group' }>;

const and = (...children: FilterNode[]): G => ({ type: 'group', op: 'and', children });
const or = (...children: FilterNode[]): G => ({ type: 'group', op: 'or', children });
const c = (field: string, operator: string, value?: unknown): FilterNode => ({
  type: 'condition',
  field,
  operator,
  ...(value === undefined ? {} : { value }),
});

let owner: Client;
let eli: Client;
let otto: Client;
let vera: Client;
let orgId: string;
let ids: { olive: string; eli: string; otto: string; vera: string };
let projects: { web: string; ops: string };
let st: Record<string, string>;
let types: { a: string; b: string };
let labels: { bug: string; feature: string; docs: string };
let cf: Record<string, { id: string; options: Record<string, string> }>;
const issueId: Record<string, string> = {};
const today = todayIn('UTC');

const base = () => `/organizations/${orgId}`;
const enc = encodeURIComponent;

async function titles(who: Client, tree: G | string, extra = '') {
  const filter = typeof tree === 'string' ? tree : JSON.stringify(tree);
  const res = await who.get(`${base()}/issues?filter=${enc(filter)}&pageSize=100${extra}`).expect(200);
  return {
    titles: (res.body.data.items as { title: string }[]).map((i) => i.title).sort(),
    total: res.body.data.total as number,
  };
}
const expectTitles = async (tree: G, expected: string[], who: Client = owner) => {
  const got = await titles(who, tree);
  expect(got.titles).toEqual([...expected].sort());
  expect(got.total).toBe(expected.length);
};

async function field(body: object) {
  const res = await owner.post(`${base()}/custom-fields`, body).expect(201);
  return res.body.data.field as { id: string; options: { id: string; label: string }[] };
}

beforeAll(async () => {
  await resetDatabase();
  owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio', { timezone: 'UTC' });
  orgId = org.id;
  const e = await addMember(owner, orgId, 'eli@example.com', 'employee', 'Eli Employee');
  const o = await addMember(owner, orgId, 'otto@example.com', 'employee', 'Otto Other');
  const v = await addMember(owner, orgId, 'vera@example.com', 'viewer', 'Vera Viewer');
  eli = e.client;
  otto = o.client;
  vera = v.client;
  const olive = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: orgId, user: { email: 'owner@example.com' } },
  });
  ids = { olive: olive.id, eli: e.membershipId, otto: o.membershipId, vera: v.membershipId };

  const mkProject = async (key: string, extra: object = {}) =>
    ((await owner.post(`${base()}/projects`, { key, name: `Project ${key}`, ...extra }).expect(201)).body.data
      .project as { id: string }).id;
  projects = { web: await mkProject('WEB'), ops: await mkProject('OPS') };

  const statuses = await prisma.issueStatus.findMany({ where: { organizationId: orgId } });
  st = Object.fromEntries(statuses.map((s) => [s.category, s.id]));
  const issueTypes = await prisma.issueType.findMany({ where: { organizationId: orgId }, orderBy: { name: 'asc' } });
  types = { a: issueTypes[0]!.id, b: issueTypes[1]!.id };
  const mkLabel = async (name: string) => (await prisma.label.create({ data: { organizationId: orgId, name } })).id;
  labels = { bug: await mkLabel('bug'), feature: await mkLabel('feature'), docs: await mkLabel('docs') };

  const text = await field({ name: 'Customer', type: 'text' });
  const num = await field({ name: 'Points', type: 'number' });
  const date = await field({ name: 'Release', type: 'date' });
  const single = await field({ name: 'Area', type: 'single_select', options: ['UI', 'API'] });
  const multi = await field({ name: 'Tags', type: 'multi_select', options: ['a', 'b', 'c'] });
  const check = await field({ name: 'Blocked', type: 'checkbox' });
  const person = await field({ name: 'Owner', type: 'person' });
  const link = await field({ name: 'Spec', type: 'link' });
  const opts = (f: { options: { id: string; label: string }[] }) => Object.fromEntries(f.options.map((x) => [x.label, x.id]));
  cf = {
    text: { id: text.id, options: {} },
    num: { id: num.id, options: {} },
    date: { id: date.id, options: {} },
    single: { id: single.id, options: opts(single) },
    multi: { id: multi.id, options: opts(multi) },
    check: { id: check.id, options: {} },
    person: { id: person.id, options: {} },
    link: { id: link.id, options: {} },
  };

  const mk = async (title: string, projectId: string, customFields?: object) => {
    const res = await owner.post(`${base()}/issues`, { projectId, title, ...(customFields ? { customFields } : {}) }).expect(201);
    issueId[title] = res.body.data.issue.id;
  };
  await mk('Login crash', projects.web, {
    [text.id]: 'Globex Corp',
    [num.id]: 5,
    [date.id]: '2026-12-31',
    [single.id]: opts(single).UI,
    [multi.id]: [opts(multi).a, opts(multi).b],
    [check.id]: true,
    [person.id]: ids.eli,
    [link.id]: 'https://example.com/login',
  });
  await mk('Signup form', projects.web, {
    [text.id]: 'Initech',
    [num.id]: 13,
    [date.id]: '2027-03-01',
    [single.id]: opts(single).API,
    [multi.id]: [opts(multi).b, opts(multi).c],
    [check.id]: false,
    [person.id]: ids.otto,
    [link.id]: 'https://docs.example.org/signup',
  });
  await mk('Billing report', projects.web, { [text.id]: 'globex retail', [num.id]: 2, [multi.id]: [opts(multi).c] });
  await mk('Docs cleanup', projects.web);
  await mk('Search index', projects.ops);
  await mk('Platform epic', projects.web);
  await mk('Sub task', projects.web);

  const set = (title: string, data: Record<string, unknown>) =>
    prisma.issue.update({ where: { id: issueId[title]! }, data });
  await set('Login crash', { priority: 'high', statusId: st.todo, assigneeId: ids.eli, reporterId: ids.olive, reviewerId: ids.otto, dueDate: new Date(`${addDays(today, -3)}T00:00:00Z`), startDate: new Date(`${addDays(today, -10)}T00:00:00Z`), estimateHours: 3, typeId: types.a });
  await set('Signup form', { priority: 'medium', statusId: st.in_progress, assigneeId: ids.otto, reporterId: ids.eli, dueDate: new Date(`${today}T00:00:00Z`), estimateHours: 8, typeId: types.b, parentId: issueId['Platform epic'] });
  await set('Billing report', { priority: 'low', statusId: st.done, reporterId: ids.olive, dueDate: new Date(`${addDays(today, -5)}T00:00:00Z`), typeId: types.a, description: 'Invoice for Globex' });
  await set('Docs cleanup', { priority: 'urgent', statusId: st.backlog, assigneeId: ids.eli, dueDate: new Date(`${addDays(today, 10)}T00:00:00Z`), startDate: new Date(`${addDays(today, 1)}T00:00:00Z`), estimateHours: 2, typeId: types.b });
  await set('Search index', { priority: 'high', statusId: st.todo, estimateHours: 1, typeId: types.a });
  await set('Platform epic', { priority: 'low', statusId: st.backlog, typeId: types.b });
  await set('Sub task', { priority: 'medium', statusId: st.backlog, dueDate: new Date(`${addDays(today, 1)}T00:00:00Z`), typeId: types.b, parentId: issueId['Signup form'] });
  const link2 = (title: string, label: string) =>
    prisma.issueLabel.create({ data: { organizationId: orgId, issueId: issueId[title]!, labelId: label } });
  await link2('Login crash', labels.bug);
  await link2('Signup form', labels.feature);
  await link2('Billing report', labels.bug);
  await link2('Billing report', labels.docs);
  await link2('Docs cleanup', labels.docs);
  // Time is set last, because every update moves updatedAt.
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
  await prisma.issue.update({ where: { id: issueId['Docs cleanup']! }, data: { createdAt: daysAgo(10) } });
  await prisma.issue.update({ where: { id: issueId['Search index']! }, data: { updatedAt: daysAgo(20) } });
}, 120_000);

const visible = ['Login crash', 'Signup form', 'Billing report', 'Docs cleanup', 'Search index', 'Platform epic', 'Sub task'];
const without = (...titlesOut: string[]) => visible.filter((t) => !titlesOut.includes(t));

describe('status, priority, type and project', () => {
  it('filters by status and by status category', async () => {
    await expectTitles(and(c('status', 'is_any_of', [st.todo!])), ['Login crash', 'Search index']);
    await expectTitles(and(c('status', 'is_none_of', [st.backlog!])), ['Login crash', 'Signup form', 'Billing report', 'Search index']);
    await expectTitles(and(c('statusCategory', 'is_any_of', ['done'])), ['Billing report']);
    await expectTitles(and(c('statusCategory', 'is_none_of', ['backlog', 'todo'])), ['Signup form', 'Billing report']);
  });

  it('filters by priority and issue type', async () => {
    await expectTitles(and(c('priority', 'is_any_of', ['high', 'urgent'])), ['Login crash', 'Search index', 'Docs cleanup']);
    await expectTitles(and(c('priority', 'is_none_of', ['medium'])), without('Signup form', 'Sub task'));
    await expectTitles(and(c('type', 'is_any_of', [types.a])), ['Login crash', 'Billing report', 'Search index']);
    await expectTitles(and(c('type', 'is_none_of', [types.a])), ['Signup form', 'Docs cleanup', 'Platform epic', 'Sub task']);
  });

  it('filters by project', async () => {
    await expectTitles(and(c('project', 'is_any_of', [projects.ops])), ['Search index']);
    await expectTitles(and(c('project', 'is_none_of', [projects.ops])), without('Search index'));
  });
});

describe('people', () => {
  it('filters by assignee, including me and unassigned', async () => {
    await expectTitles(and(c('assignee', 'is_any_of', [ids.eli])), ['Login crash', 'Docs cleanup']);
    await expectTitles(and(c('assignee', 'is_any_of', ['me'])), ['Login crash', 'Docs cleanup'], eli);
    await expectTitles(and(c('assignee', 'is_any_of', ['me'])), ['Signup form'], otto);
    await expectTitles(and(c('assignee', 'is_empty')), ['Billing report', 'Search index', 'Platform epic', 'Sub task']);
    await expectTitles(and(c('assignee', 'is_not_empty')), ['Login crash', 'Signup form', 'Docs cleanup']);
    // "Is not Eli" includes the unassigned.
    await expectTitles(and(c('assignee', 'is_none_of', [ids.eli])), without('Login crash', 'Docs cleanup'));
    await expectTitles(and(c('assignee', 'is_none_of', ['me'])), without('Signup form'), otto);
  });

  it('filters by reporter and reviewer', async () => {
    await expectTitles(and(c('reporter', 'is_any_of', [ids.eli])), ['Signup form']);
    await expectTitles(and(c('reporter', 'is_any_of', ['me'])), ['Signup form'], eli);
    await expectTitles(and(c('reviewer', 'is_any_of', [ids.otto])), ['Login crash']);
    await expectTitles(and(c('reviewer', 'is_empty')), without('Login crash'));
  });
});

describe('labels, parent and epic', () => {
  it('filters by labels: any, all, none, and no labels', async () => {
    await expectTitles(and(c('labels', 'has_any', [labels.bug, labels.feature])), ['Login crash', 'Signup form', 'Billing report']);
    await expectTitles(and(c('labels', 'has_all', [labels.bug, labels.docs])), ['Billing report']);
    await expectTitles(and(c('labels', 'has_none', [labels.bug])), without('Login crash', 'Billing report'));
    await expectTitles(and(c('labels', 'is_empty')), ['Search index', 'Platform epic', 'Sub task']);
  });

  it('filters by parent and by epic at any depth', async () => {
    await expectTitles(and(c('parent', 'is_any_of', [issueId['Signup form']!])), ['Sub task']);
    await expectTitles(and(c('parent', 'is_empty')), ['Login crash', 'Billing report', 'Docs cleanup', 'Search index', 'Platform epic']);
    await expectTitles(and(c('parent', 'is_not_empty')), ['Signup form', 'Sub task']);
    await expectTitles(and(c('epic', 'is_any_of', [issueId['Platform epic']!])), ['Signup form', 'Sub task']);
    // NOT must keep the issues that have no parent at all.
    await expectTitles(and(c('epic', 'is_none_of', [issueId['Platform epic']!])), ['Login crash', 'Billing report', 'Docs cleanup', 'Search index', 'Platform epic']);
  });
});

describe('dates and estimates', () => {
  it('filters by due date: before, after, between, today, overdue, none', async () => {
    await expectTitles(and(c('dueDate', 'before', today)), ['Login crash', 'Billing report']);
    await expectTitles(and(c('dueDate', 'after', today)), ['Docs cleanup', 'Sub task']);
    await expectTitles(and(c('dueDate', 'between', { from: addDays(today, -5), to: addDays(today, -3) })), ['Login crash', 'Billing report']);
    await expectTitles(and(c('dueDate', 'today')), ['Signup form']);
    await expectTitles(and(c('dueDate', 'is_empty')), ['Search index', 'Platform epic']);
    await expectTitles(and(c('dueDate', 'is_not_empty')), ['Login crash', 'Signup form', 'Billing report', 'Docs cleanup', 'Sub task']);
  });

  it('calls only unfinished work overdue', async () => {
    // Billing report is past due but done, so it is not overdue.
    await expectTitles(and(c('dueDate', 'overdue')), ['Login crash']);
  });

  it('filters by start date', async () => {
    await expectTitles(and(c('startDate', 'before', today)), ['Login crash']);
    await expectTitles(and(c('startDate', 'after', today)), ['Docs cleanup']);
    await expectTitles(and(c('startDate', 'is_empty')), without('Login crash', 'Docs cleanup'));
    await expectTitles(and(c('startDate', 'is_not_empty')), ['Login crash', 'Docs cleanup']);
  });

  it('filters by created and updated time', async () => {
    await expectTitles(and(c('created', 'today')), without('Docs cleanup'));
    await expectTitles(and(c('created', 'within_days', 3)), without('Docs cleanup'));
    await expectTitles(and(c('created', 'before', addDays(today, -5))), ['Docs cleanup']);
    await expectTitles(and(c('created', 'after', addDays(today, -5))), without('Docs cleanup'));
    await expectTitles(and(c('created', 'between', { from: addDays(today, -12), to: addDays(today, -8) })), ['Docs cleanup']);
    await expectTitles(and(c('updated', 'before', addDays(today, -10))), ['Search index']);
    await expectTitles(and(c('updated', 'within_days', 5)), without('Search index'));
  });

  it('filters by estimate: range, has, none', async () => {
    await expectTitles(and(c('estimate', 'range', { min: 3, max: 8 })), ['Login crash', 'Signup form']);
    await expectTitles(and(c('estimate', 'range', { max: 2 })), ['Docs cleanup', 'Search index']);
    await expectTitles(and(c('estimate', 'range', { min: 9 })), []);
    await expectTitles(and(c('estimate', 'is_empty')), ['Billing report', 'Platform epic', 'Sub task']);
    await expectTitles(and(c('estimate', 'is_not_empty')), ['Login crash', 'Signup form', 'Docs cleanup', 'Search index']);
  });
});

describe('text', () => {
  it('filters by title or description containing words', async () => {
    await expectTitles(and(c('title', 'contains', 'LOG')), ['Login crash']);
    // Only these two titles have no letter "o".
    await expectTitles(and(c('title', 'not_contains', 'o')), ['Search index', 'Sub task']);
    await expectTitles(and(c('text', 'contains', 'globex')), ['Billing report']);
    await expectTitles(and(c('text', 'contains', 'cleanup')), ['Docs cleanup']);
  });

  it('treats % and _ in the text as ordinary characters', async () => {
    await expectTitles(and(c('title', 'contains', '%')), []);
    await expectTitles(and(c('text', 'contains', '_')), []);
  });
});

describe('custom fields, every type', () => {
  const f = (name: keyof typeof cf) => customFilterField(cf[name]!.id);

  it('text and link', async () => {
    await expectTitles(and(c(f('text'), 'contains', 'globex')), ['Login crash', 'Billing report']);
    await expectTitles(and(c(f('text'), 'is_not_empty')), ['Login crash', 'Signup form', 'Billing report']);
    await expectTitles(and(c(f('text'), 'is_empty')), ['Docs cleanup', 'Search index', 'Platform epic', 'Sub task']);
    await expectTitles(and(c(f('link'), 'contains', 'docs.example')), ['Signup form']);
    await expectTitles(and(c(f('link'), 'is_empty')), without('Login crash', 'Signup form'));
  });

  it('number', async () => {
    await expectTitles(and(c(f('num'), 'range', { min: 5 })), ['Login crash', 'Signup form']);
    await expectTitles(and(c(f('num'), 'range', { max: 5 })), ['Login crash', 'Billing report']);
    await expectTitles(and(c(f('num'), 'range', { min: 2, max: 5 })), ['Login crash', 'Billing report']);
    await expectTitles(and(c(f('num'), 'is_empty')), without('Login crash', 'Signup form', 'Billing report'));
  });

  it('date', async () => {
    await expectTitles(and(c(f('date'), 'before', '2027-01-01')), ['Login crash']);
    await expectTitles(and(c(f('date'), 'after', '2027-01-01')), ['Signup form']);
    await expectTitles(and(c(f('date'), 'between', { from: '2026-12-01', to: '2026-12-31' })), ['Login crash']);
    await expectTitles(and(c(f('date'), 'is_not_empty')), ['Login crash', 'Signup form']);
  });

  it('single select', async () => {
    await expectTitles(and(c(f('single'), 'is_any_of', [cf.single!.options.API!])), ['Signup form']);
    await expectTitles(and(c(f('single'), 'is_none_of', [cf.single!.options.UI!])), without('Login crash'));
    await expectTitles(and(c(f('single'), 'is_empty')), without('Login crash', 'Signup form'));
    await expectTitles(and(c(f('single'), 'is_not_empty')), ['Login crash', 'Signup form']);
  });

  it('multi select: any, all, none', async () => {
    const o = cf.multi!.options;
    await expectTitles(and(c(f('multi'), 'has_any', [o.a!])), ['Login crash']);
    await expectTitles(and(c(f('multi'), 'has_any', [o.b!, o.c!])), ['Login crash', 'Signup form', 'Billing report']);
    await expectTitles(and(c(f('multi'), 'has_all', [o.b!, o.c!])), ['Signup form']);
    await expectTitles(and(c(f('multi'), 'has_none', [o.c!])), without('Signup form', 'Billing report'));
    await expectTitles(and(c(f('multi'), 'is_empty')), without('Login crash', 'Signup form', 'Billing report'));
  });

  it('checkbox: unchecked and never set both count as no', async () => {
    await expectTitles(and(c(f('check'), 'is', true)), ['Login crash']);
    await expectTitles(and(c(f('check'), 'is', false)), without('Login crash'));
  });

  it('person, including me', async () => {
    await expectTitles(and(c(f('person'), 'is_any_of', [ids.eli])), ['Login crash']);
    await expectTitles(and(c(f('person'), 'is_any_of', ['me'])), ['Signup form'], otto);
    await expectTitles(and(c(f('person'), 'is_empty')), without('Login crash', 'Signup form'));
    await expectTitles(and(c(f('person'), 'is_not_empty')), ['Login crash', 'Signup form']);
  });
});

describe('nesting and combining', () => {
  it('combines conditions with AND and OR', async () => {
    await expectTitles(and(c('priority', 'is_any_of', ['high']), c('status', 'is_any_of', [st.todo!])), ['Login crash', 'Search index']);
    await expectTitles(or(c('priority', 'is_any_of', ['urgent']), c('assignee', 'is_any_of', [ids.otto])), ['Docs cleanup', 'Signup form']);
  });

  it('nests groups', async () => {
    await expectTitles(
      and(or(c('priority', 'is_any_of', ['high']), c('priority', 'is_any_of', ['urgent'])), c('assignee', 'is_any_of', [ids.eli])),
      ['Login crash', 'Docs cleanup'],
    );
    // Three levels: ((todo AND high) OR docs) AND not OPS.
    await expectTitles(
      and(
        or(and(c('status', 'is_any_of', [st.todo!]), c('priority', 'is_any_of', ['high'])), c('labels', 'has_any', [labels.docs])),
        c('project', 'is_none_of', [projects.ops]),
      ),
      ['Login crash', 'Billing report', 'Docs cleanup'],
    );
  });

  it('mixes built-in and custom fields in one tree', async () => {
    await expectTitles(
      or(and(c('priority', 'is_any_of', ['high']), c(customFilterField(cf.check!.id), 'is', true)), c(customFilterField(cf.num!.id), 'range', { min: 13 })),
      ['Login crash', 'Signup form'],
    );
  });

  it('treats an empty tree and empty groups as no filter', async () => {
    await expectTitles(and(), visible);
    await expectTitles(and(or(), and()), visible);
    await expectTitles(or(c('priority', 'is_any_of', ['urgent']), and()), ['Docs cleanup']);
  });

  it('keeps the list’s own parameters working alongside the filter', async () => {
    const got = await titles(owner, and(c('assignee', 'is_any_of', [ids.eli])), '&priority=high');
    expect(got.titles).toEqual(['Login crash']);
    const q = await titles(owner, and(c('priority', 'is_any_of', ['high', 'urgent'])), '&q=search');
    expect(q.titles).toEqual(['Search index']);
    const sorted = await owner
      .get(`${base()}/issues?filter=${enc(JSON.stringify(and(c('priority', 'is_any_of', ['high', 'urgent']))))}&sort=title&order=asc`)
      .expect(200);
    expect((sorted.body.data.items as { title: string }[]).map((i) => i.title)).toEqual(['Docs cleanup', 'Login crash', 'Search index']);
  });

  it('pages with an exact total', async () => {
    const tree = enc(JSON.stringify(and(c('priority', 'is_none_of', ['urgent']))));
    const p1 = await owner.get(`${base()}/issues?filter=${tree}&pageSize=2&page=1&sort=title&order=asc`).expect(200);
    const p2 = await owner.get(`${base()}/issues?filter=${tree}&pageSize=2&page=2&sort=title&order=asc`).expect(200);
    expect(p1.body.data.total).toBe(6);
    expect(p1.body.data.items).toHaveLength(2);
    expect(p2.body.data.items).toHaveLength(2);
    const all = [...p1.body.data.items, ...p2.body.data.items].map((i: { id: string }) => i.id);
    expect(new Set(all).size).toBe(4);
  });
});

describe('the list stays the same without a filter', () => {
  const sameAs = async (query: string) => {
    const plain = await owner.get(`${base()}/issues?${query}`).expect(200);
    const empty = await owner
      .get(`${base()}/issues?${query}&filter=${enc(JSON.stringify(and()))}`)
      .expect(200);
    const ids = (r: typeof plain) => (r.body.data.items as { id: string }[]).map((i) => i.id);
    expect(ids(empty)).toEqual(ids(plain));
    expect(empty.body.data.total).toBe(plain.body.data.total);
    expect(empty.body.data.page).toBe(plain.body.data.page);
  };

  it('returns the same issues, order and total as the existing list for the same parameters', async () => {
    await sameAs('pageSize=100');
    await sameAs('priority=high&sort=title&order=asc');
    await sameAs('assignee=me&sort=created&order=desc');
    await sameAs('assignee=none&state=open&sort=due');
    await sameAs('q=login');
    await sameAs('q=WEB-1');
    await sameAs('overdue=1');
    await sameAs('topLevel=1&sort=key');
    await sameAs(`labelId=${labels.bug}`);
    await sameAs(`category=done`);
    await sameAs(`projectId=${projects.ops}`);
    await sameAs(`cf=${enc(`${cf.num!.id}:5`)}`);
  });
});

describe('a filter never shows more than the caller may see', () => {
  it('hides private-project issues from people outside the project, whatever the filter', async () => {
    // Its own workspace, so the shared one stays free of private projects. The same people join it.
    const org = await createOrg(owner, 'Privacy');
    const url = `/organizations/${org.id}`;
    const eli2 = await addMember(owner, org.id, 'eli@example.com', 'employee', 'Eli Employee', eli);
    await addMember(owner, org.id, 'otto@example.com', 'employee', 'Otto Other', otto);
    await addMember(owner, org.id, 'vera@example.com', 'viewer', 'Vera Viewer', vera);
    const project = async (key: string, extra: object = {}) =>
      ((await owner.post(`${url}/projects`, { key, name: key, ...extra }).expect(201)).body.data.project as { id: string }).id;
    const pub = await project('PUB');
    const sec = await project('SEC', { visibility: 'private' });
    await owner.post(`${url}/projects/${sec}/members`, { memberId: eli2.membershipId }).expect(201);
    const make = async (title: string, projectId: string) =>
      ((await owner.post(`${url}/issues`, { projectId, title }).expect(201)).body.data.issue as { id: string }).id;
    const publicIssue = await make('Public high', pub);
    const secretIssue = await make('Secret high', sec);
    for (const id of [publicIssue, secretIssue]) {
      await prisma.issue.update({ where: { id }, data: { priority: 'high', assigneeId: eli2.membershipId } });
    }
    const list = async (who: Client, tree: G, extra = '') => {
      const res = await who.get(`${url}/issues?filter=${enc(JSON.stringify(tree))}&pageSize=100${extra}`).expect(200);
      return { titles: (res.body.data.items as { title: string }[]).map((i) => i.title).sort(), total: res.body.data.total as number };
    };

    const tree = and(c('priority', 'is_any_of', ['high']));
    expect((await list(eli, tree)).titles).toEqual(['Public high', 'Secret high']);
    expect((await list(owner, tree)).titles).toEqual(['Public high', 'Secret high']);
    for (const who of [otto, vera]) {
      const theirs = await list(who, tree);
      expect(theirs.titles).toEqual(['Public high']);
      // The total counts only what they can see.
      expect(theirs.total).toBe(1);
    }
    // Asking for the private project, or for something only its issue has, reveals nothing.
    expect((await list(otto, and(c('project', 'is_any_of', [sec])))).total).toBe(0);
    expect((await list(otto, and(c('assignee', 'is_any_of', [eli2.membershipId])))).titles).toEqual(['Public high']);
    expect((await list(otto, and(c('title', 'contains', 'Secret')))).total).toBe(0);
    expect((await list(otto, and(), `&projectId=${sec}`)).total).toBe(0);
    // A filter that matches everything counts exactly what the plain list counts.
    const plain = await otto.get(`${url}/issues?pageSize=100`).expect(200);
    expect((await list(otto, and())).total).toBe(plain.body.data.total);
  });

  it('does not list trashed, merged-away or archived-project issues', async () => {
    const make = async (title: string, project: string) =>
      ((await owner.post(`${base()}/issues`, { projectId: project, title }).expect(201)).body.data.issue as { id: string; key: string });
    const gone = await make('Zzz trashed', projects.web);
    const source = await make('Zzz merged source', projects.web);
    const target = await make('Zzz merge target', projects.web);
    await owner.delete(`${base()}/issues/${gone.id}`).expect(200);
    await owner.post(`${base()}/issues/${source.id}/merge`, { into: target.key }).expect(200);
    const found = (await titles(owner, and(c('title', 'contains', 'Zzz')))).titles;
    expect(found).toEqual(['Zzz merge target']);

    const archivedProject = ((await owner.post(`${base()}/projects`, { key: 'OLD', name: 'Old' }).expect(201)).body.data.project as { id: string }).id;
    await make('Zzz in old project', archivedProject);
    await owner.post(`${base()}/projects/${archivedProject}/archive`).expect(200);
    expect((await titles(owner, and(c('title', 'contains', 'in old project')))).titles).toEqual([]);
    // Choosing the project brings it back, as in the plain list.
    const chosen = await titles(owner, and(c('title', 'contains', 'in old project')), `&projectId=${archivedProject}`);
    expect(chosen.titles).toEqual(['Zzz in old project']);
  });
});

describe('overdue follows the workspace’s time zone', () => {
  it('uses today in the organization’s own zone, never changing the status', async () => {
    // Pago Pago is 25 hours behind Kiritimati, so their calendar dates always differ.
    const dueDay = todayIn('Pacific/Pago_Pago');
    const run = async (timezone: string) => {
      const org = await createOrg(owner, `Zone ${timezone}`, { timezone });
      const p = ((await owner.post(`/organizations/${org.id}/projects`, { key: 'TZ', name: 'Zone' }).expect(201)).body.data.project as { id: string }).id;
      const issue = ((await owner.post(`/organizations/${org.id}/issues`, { projectId: p, title: 'Due', dueDate: dueDay }).expect(201)).body.data.issue as { id: string });
      const res = await owner
        .get(`/organizations/${org.id}/issues?filter=${enc(JSON.stringify(and(c('dueDate', 'overdue'))))}`)
        .expect(200);
      const after = await prisma.issue.findUniqueOrThrow({ where: { id: issue.id }, include: { status: true } });
      return { overdue: (res.body.data.items as unknown[]).length, category: after.status.category };
    };
    const ahead = await run('Pacific/Kiritimati');
    const behind = await run('Pacific/Pago_Pago');
    expect(ahead.overdue).toBe(1);
    expect(behind.overdue).toBe(0);
    expect(ahead.category).toBe('backlog');
  });
});

describe('bad filters', () => {
  const bad = async (filter: string) => {
    const res = await owner.get(`${base()}/issues?filter=${enc(filter)}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_FILTER');
    return res.body as { message: string; errors: Record<string, string[]> };
  };

  it('answers 400 for text that is not JSON, and for a tree that is not a tree', async () => {
    await bad('{nope');
    await bad('"just a string"');
    await bad('[]');
    await bad(JSON.stringify({ type: 'group', op: 'xor', children: [] }));
    await bad(JSON.stringify({ type: 'group', op: 'and', children: [{ type: 'nonsense' }] }));
  });

  it('answers 400 with a message for the condition at fault', async () => {
    const body = await bad(JSON.stringify(and(c('priority', 'is_any_of', ['high']), c('status', 'contains', 'x'))));
    expect(Object.keys(body.errors)).toContain('filter.children.1.operator');
    expect(body.errors['filter.children.1.operator']![0]).toContain('Status');
    const field = await bad(JSON.stringify(and(c('password', 'contains', 'x'))));
    expect(Object.keys(field.errors)).toContain('filter.children.0.field');
    const value = await bad(JSON.stringify(and(c('dueDate', 'before', 'tomorrow'))));
    expect(Object.keys(value.errors)).toContain('filter.children.0.value');
  });

  it('answers 400 for custom fields that do not exist or are used the wrong way', async () => {
    await bad(JSON.stringify(and(c('cf:99999999-9999-4999-8999-999999999999', 'is', true))));
    await bad(JSON.stringify(and(c(customFilterField(cf.num!.id), 'contains', 'x'))));
    await bad(JSON.stringify(and(c(customFilterField(cf.check!.id), 'is', 'yes'))));
  });

  it('refuses a filter that is too deep, has too many conditions, or is too large', async () => {
    const deep = and(or(and(or(c('priority', 'is_any_of', ['high'])))));
    expect((await bad(JSON.stringify(deep))).message).toMatch(/nested at most 3 levels/);
    const many = and(...Array.from({ length: FILTER_LIMITS.maxConditions + 1 }, () => c('priority', 'is_any_of', ['low'])));
    expect((await bad(JSON.stringify(many))).message).toMatch(/at most 25 conditions/);
    const huge = and(c('title', 'contains', 'x'.repeat(FILTER_LIMITS.maxChars)));
    expect((await bad(JSON.stringify(huge))).message).toMatch(/too large/);
  });

  it('answers 400 for a filter that is not a single value', async () => {
    // A repeated parameter arrives as a list, not a string.
    const res = await owner.get(`${base()}/issues?filter=a&filter=b`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_FILTER');
  });

  it('gives the same answer whether or not the ids in a bad filter exist', async () => {
    const a = await bad(JSON.stringify(and(c('status', 'contains', [st.todo!]))));
    const b = await bad(JSON.stringify(and(c('status', 'contains', ['11111111-1111-4111-8111-111111111111']))));
    expect(a.message).toBe(b.message);
  });

  it('caps the page size like the plain list', async () => {
    const res = await owner.get(`${base()}/issues?filter=${enc(JSON.stringify(and()))}&pageSize=5000`);
    expect(res.status).toBe(422);
  });
});

describe('another organization', () => {
  it('gets 404 from a stranger and finds nothing with borrowed ids', async () => {
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const theirs = await createOrg(stranger, 'Elsewhere');
    const tree = enc(JSON.stringify(and(c('status', 'is_any_of', [st.todo!]), c('project', 'is_any_of', [projects.web]))));
    // Our workspace through the stranger's account: not a member, so it does not exist.
    expect((await stranger.get(`${base()}/issues?filter=${tree}`)).status).toBe(404);
    // Their own workspace with our ids in the filter: valid, and matches nothing.
    const own = await stranger.get(`/organizations/${theirs.id}/issues?filter=${tree}`).expect(200);
    expect(own.body.data.items).toEqual([]);
    expect(own.body.data.total).toBe(0);
  });
});
