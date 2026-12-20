import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  ISSUE_EXPORT_MAX_ROWS,
  addDays,
  customFilter,
  customFilterField,
  todayIn,
  type FilterNode,
} from '@work/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { exportLimits, plainConditions } from '../src/modules/issue-export/issue-export.service';
import { PASSWORD, addMember, client, createOrg, resetDatabase, signedInClient } from './helpers';

/**
 * Phase 12B-4: the issue export uses the issue list's filter code (the 11A compiler, through
 * `resolveFilter`) instead of a copy of its own. Its contract is parity: for the same filter and
 * the same person, the file holds exactly the issues the list shows. One workspace is built once
 * for the whole file and the tests only read it, so they can share it safely.
 *
 * Fixture (all "WEB" issues are public; SEC is private and only Eli, the owner and the admin
 * can open it; Otto is an employee outside SEC and Vera is a viewer):
 *   A Login crash    high   todo         Eli     due 3 days ago   bug       Customer "Globex Corp"  Area UI
 *   B Signup form    medium in_progress  Otto    due today        feature                           Area API
 *   C Billing report low    done         nobody  due 5 days ago   bug       Customer "globex retail"
 *   D Docs cleanup   urgent backlog      Eli     due in 10 days   (created 10 days ago)
 *   E Secret plan    high   todo         Eli     (SEC)            bug       Customer "Globex Inc"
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
const enc = encodeURIComponent;
const json = (tree: G) => enc(JSON.stringify(tree));

let owner: Client;
let eli: Client;
let otto: Client;
let vera: Client;
let stranger: Client;
let orgId: string;
let strangerOrgId: string;
let ids: { olive: string; eli: string; otto: string; vera: string };
let sec: string;
let web: string;
let st: Record<string, string>;
let labels: { bug: string; feature: string };
let area: { id: string; ui: string; api: string };
let customer: string;
const key: Record<string, string> = {};
const today = todayIn('UTC');

const base = () => `/organizations/${orgId}`;
const people = () => [
  ['owner', owner],
  ['eli', eli],
  ['otto', otto],
  ['vera', vera],
] as const;

/** Issue keys in the export, header and truncation notice left out. */
const keysIn = (csv: string) =>
  csv
    .split('\r\n')
    .slice(1)
    .map((line) => line.split(',')[0]!)
    .filter((k) => /^[A-Z][A-Z0-9]*-\d+$/.test(k))
    .sort();

async function listKeys(who: Client, query: string) {
  const res = await who.get(`${base()}/issues?${query}&pageSize=100`).expect(200);
  return (res.body.data.items as { key: string }[]).map((i) => i.key).sort();
}
async function exportKeys(who: Client, query: string) {
  const res = await who.get(`${base()}/exports/issues?${query}`).expect(200);
  return keysIn(res.text);
}
const keys = (...titles: string[]) => titles.map((t) => key[t]!).sort();

/** The parity check itself: the file and the list agree for this person. Returns what both hold. */
async function agree(who: Client, query: string) {
  const [shown, exported] = await Promise.all([listKeys(who, query), exportKeys(who, query)]);
  expect(exported).toEqual(shown);
  return exported;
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

  const project = async (k: string, extra: object = {}) =>
    ((await owner.post(`${base()}/projects`, { key: k, name: `Project ${k}`, ...extra }).expect(201)).body.data
      .project as { id: string }).id;
  web = await project('WEB');
  sec = await project('SEC', { visibility: 'private' });
  await owner.post(`${base()}/projects/${sec}/members`, { memberId: ids.eli }).expect(201);

  const statuses = await prisma.issueStatus.findMany({ where: { organizationId: orgId } });
  st = Object.fromEntries(statuses.map((s) => [s.category, s.id]));
  const mkLabel = async (name: string) => (await prisma.label.create({ data: { organizationId: orgId, name } })).id;
  labels = { bug: await mkLabel('bug'), feature: await mkLabel('feature') };

  const field = async (body: object) =>
    (await owner.post(`${base()}/custom-fields`, body).expect(201)).body.data.field as {
      id: string;
      options: { id: string; label: string }[];
    };
  const text = await field({ name: 'Customer', type: 'text' });
  const single = await field({ name: 'Area', type: 'single_select', options: ['UI', 'API'] });
  customer = text.id;
  area = {
    id: single.id,
    ui: single.options.find((x) => x.label === 'UI')!.id,
    api: single.options.find((x) => x.label === 'API')!.id,
  };

  const mk = async (title: string, projectId: string, customFields?: object) => {
    const res = await owner
      .post(`${base()}/issues`, { projectId, title, ...(customFields ? { customFields } : {}) })
      .expect(201);
    key[title] = res.body.data.issue.key;
    return res.body.data.issue.id as string;
  };
  const a = await mk('Login crash', web, { [customer]: 'Globex Corp', [area.id]: area.ui });
  const b = await mk('Signup form', web, { [area.id]: area.api });
  const cc = await mk('Billing report', web, { [customer]: 'globex retail' });
  const d = await mk('Docs cleanup', web);
  const sx = await mk('Secret plan', sec, { [customer]: 'Globex Inc' });

  const day = (n: number) => new Date(`${addDays(today, n)}T00:00:00Z`);
  const set = (id: string, data: Record<string, unknown>) => prisma.issue.update({ where: { id }, data });
  await set(a, { priority: 'high', statusId: st.todo, assigneeId: ids.eli, dueDate: day(-3) });
  await set(b, { priority: 'medium', statusId: st.in_progress, assigneeId: ids.otto, dueDate: day(0) });
  await set(cc, { priority: 'low', statusId: st.done, dueDate: day(-5) });
  await set(d, { priority: 'urgent', statusId: st.backlog, assigneeId: ids.eli, dueDate: day(10) });
  await set(sx, { priority: 'high', statusId: st.todo, assigneeId: ids.eli });
  const link = (issueId: string, labelId: string) =>
    prisma.issueLabel.create({ data: { organizationId: orgId, issueId, labelId } });
  await link(a, labels.bug);
  await link(b, labels.feature);
  await link(cc, labels.bug);
  await link(sx, labels.bug);
  // Time is set last, because every update moves updatedAt.
  await prisma.issue.update({ where: { id: d }, data: { createdAt: new Date(Date.now() - 10 * 86_400_000) } });

  // A second workspace with its own issue, and a stranger who owns it.
  stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
  const other = await createOrg(stranger, 'Other Co', { timezone: 'UTC' });
  strangerOrgId = other.id;
  const theirProject = (
    await stranger.post(`/organizations/${other.id}/projects`, { key: 'OTH', name: 'Theirs' }).expect(201)
  ).body.data.project as { id: string };
  const theirs = await stranger
    .post(`/organizations/${other.id}/issues`, { projectId: theirProject.id, title: 'Their secret' })
    .expect(201);
  key['Their secret'] = theirs.body.data.issue.key;
}, 180_000);

afterEach(() => {
  exportLimits.maxRows = ISSUE_EXPORT_MAX_ROWS;
  exportLimits.batchSize = 1000;
});

describe('the export holds exactly what the list shows', () => {
  it('for a status filter', async () => {
    const tree = and(c('status', 'is_any_of', [st.in_progress!]));
    for (const [, who] of people()) await agree(who, `filter=${json(tree)}`);
    expect(await exportKeys(owner, `filter=${json(tree)}`)).toEqual(keys('Signup form'));
  });

  it('for an assignee filter, and "me" means the person who exports', async () => {
    const tree = and(c('assignee', 'is_any_of', ['me']));
    for (const [, who] of people()) await agree(who, `filter=${json(tree)}`);
    // Eli is assigned three issues, one of them in the private project he belongs to.
    expect(await exportKeys(eli, `filter=${json(tree)}`)).toEqual(keys('Login crash', 'Docs cleanup', 'Secret plan'));
    expect(await exportKeys(otto, `filter=${json(tree)}`)).toEqual(keys('Signup form'));
    expect(await exportKeys(owner, `filter=${json(tree)}`)).toEqual([]);
    // "Is none of Eli" includes the issue nobody has.
    const not = and(c('assignee', 'is_none_of', [ids.eli]));
    for (const [, who] of people()) await agree(who, `filter=${json(not)}`);
    expect(await exportKeys(owner, `filter=${json(not)}`)).toEqual(keys('Signup form', 'Billing report'));
  });

  it('for a custom field filter', async () => {
    const select = and(c(customFilterField(area.id), 'is_any_of', [area.ui]));
    const word = and(c(customFilterField(customer), 'contains', 'globex'));
    for (const [, who] of people()) {
      await agree(who, `filter=${json(select)}`);
      await agree(who, `filter=${json(word)}`);
    }
    expect(await exportKeys(owner, `filter=${json(select)}`)).toEqual(keys('Login crash'));
    expect(await exportKeys(owner, `filter=${json(word)}`)).toEqual(
      keys('Login crash', 'Billing report', 'Secret plan'),
    );
    // Otto cannot open SEC, so the issue that matches only there is not in his file.
    expect(await exportKeys(otto, `filter=${json(word)}`)).toEqual(keys('Login crash', 'Billing report'));
  });

  it('for an AND/OR group', async () => {
    const tree = and(
      c('priority', 'is_any_of', ['high']),
      or(c('assignee', 'is_any_of', ['me']), c('labels', 'has_any', [labels.bug])),
    );
    for (const [, who] of people()) await agree(who, `filter=${json(tree)}`);
    expect(await exportKeys(owner, `filter=${json(tree)}`)).toEqual(keys('Login crash', 'Secret plan'));
    expect(await exportKeys(otto, `filter=${json(tree)}`)).toEqual(keys('Login crash'));
    // OR at the top level, with a nested AND.
    const either = or(c('status', 'is_any_of', [st.done!]), and(c('priority', 'is_any_of', ['urgent']), c('assignee', 'is_any_of', [ids.eli])));
    for (const [, who] of people()) await agree(who, `filter=${json(either)}`);
    expect(await exportKeys(owner, `filter=${json(either)}`)).toEqual(keys('Billing report', 'Docs cleanup'));
  });

  it('for a label filter', async () => {
    const tree = and(c('labels', 'has_any', [labels.bug]));
    for (const [, who] of people()) await agree(who, `filter=${json(tree)}`);
    expect(await exportKeys(owner, `filter=${json(tree)}`)).toEqual(keys('Login crash', 'Billing report', 'Secret plan'));
    expect(await exportKeys(vera, `filter=${json(tree)}`)).toEqual(keys('Login crash', 'Billing report'));
    const none = and(c('labels', 'is_empty'));
    for (const [, who] of people()) await agree(who, `filter=${json(none)}`);
    expect(await exportKeys(owner, `filter=${json(none)}`)).toEqual(keys('Docs cleanup'));
  });

  it('for a date range, on a due date and on the created time', async () => {
    const due = and(c('dueDate', 'between', { from: addDays(today, -6), to: addDays(today, -2) }));
    const created = and(c('created', 'within_days', 5));
    const overdue = and(c('dueDate', 'overdue'));
    for (const [, who] of people()) {
      for (const tree of [due, created, overdue]) await agree(who, `filter=${json(tree)}`);
    }
    expect(await exportKeys(owner, `filter=${json(due)}`)).toEqual(keys('Login crash', 'Billing report'));
    // Docs cleanup was created ten days ago.
    expect(await exportKeys(owner, `filter=${json(created)}`)).toEqual(
      keys('Login crash', 'Signup form', 'Billing report', 'Secret plan'),
    );
    // The finished issue is not overdue, whatever its due date.
    expect(await exportKeys(owner, `filter=${json(overdue)}`)).toEqual(keys('Login crash'));
  });

  it('for the list’s plain parameters, which the export now reads through the same compiler', async () => {
    const cases: [string, string[]][] = [
      ['priority=high', keys('Login crash', 'Secret plan')],
      ['state=open', keys('Login crash', 'Signup form', 'Docs cleanup', 'Secret plan')],
      ['state=closed', keys('Billing report')],
      ['category=in_progress', keys('Signup form')],
      ['assignee=me', []],
      ['assignee=none', keys('Billing report')],
      [`assignee=${ids.otto}`, keys('Signup form')],
      [`reporter=${ids.olive}`, keys('Login crash', 'Signup form', 'Billing report', 'Docs cleanup', 'Secret plan')],
      [`labelId=${labels.bug}`, keys('Login crash', 'Billing report', 'Secret plan')],
      [`statusId=${st.backlog}`, keys('Docs cleanup')],
      ['overdue=1', keys('Login crash')],
      ['topLevel=1', keys('Login crash', 'Signup form', 'Billing report', 'Docs cleanup', 'Secret plan')],
      ['q=Login', keys('Login crash')],
      [`q=${key['Billing report']}`, keys('Billing report')],
      [`cf=${enc(customFilter(customer, 'globex'))}`, keys('Login crash', 'Billing report', 'Secret plan')],
      [`cf=${enc(customFilter(area.id, area.api))}`, keys('Signup form')],
      ['priority=high&state=open&assignee=none', []],
      [`projectId=${web}&priority=high`, keys('Login crash')],
    ];
    for (const [query, expected] of cases) {
      expect(await exportKeys(owner, query), query).toEqual(expected);
      for (const [, who] of people()) await agree(who, query);
    }
  });

  it('for a tree together with plain parameters', async () => {
    const tree = and(c('labels', 'has_any', [labels.bug]));
    const query = `priority=high&filter=${json(tree)}`;
    for (const [, who] of people()) await agree(who, query);
    expect(await exportKeys(owner, query)).toEqual(keys('Login crash', 'Secret plan'));
    expect(await exportKeys(otto, query)).toEqual(keys('Login crash'));
    const narrower = `priority=high&state=closed&filter=${json(tree)}`;
    for (const [, who] of people()) await agree(who, narrower);
    expect(await exportKeys(owner, narrower)).toEqual([]);
  });

  it('for a tree that picks the private project, including when nobody can see it', async () => {
    const tree = and(c('project', 'is_any_of', [sec]));
    for (const [, who] of people()) await agree(who, `filter=${json(tree)}`);
    expect(await exportKeys(owner, `filter=${json(tree)}`)).toEqual(keys('Secret plan'));
    expect(await exportKeys(eli, `filter=${json(tree)}`)).toEqual(keys('Secret plan'));
    expect(await exportKeys(otto, `filter=${json(tree)}`)).toEqual([]);
    expect(await exportKeys(vera, `filter=${json(tree)}`)).toEqual([]);
  });
});

describe('no filter', () => {
  it('gives every issue the person may see, as it always did', async () => {
    const all = keys('Login crash', 'Signup form', 'Billing report', 'Docs cleanup');
    expect(await exportKeys(owner, '')).toEqual([...all, key['Secret plan']!].sort());
    expect(await exportKeys(eli, '')).toEqual([...all, key['Secret plan']!].sort());
    expect(await exportKeys(otto, '')).toEqual(all);
    expect(await exportKeys(vera, '')).toEqual(all);
    for (const [, who] of people()) await agree(who, '');
  });

  it('is the same file with an empty filter, an empty tree or an empty group', async () => {
    const plain = (await owner.get(`${base()}/exports/issues`).expect(200)).text;
    // The row order is fixed (created, id), so the files are byte for byte the same apart from the date in the name.
    for (const q of ['?filter=', `?filter=${json(and())}`, `?filter=${json(and(or()))}`]) {
      expect((await owner.get(`${base()}/exports/issues${q}`).expect(200)).text).toBe(plain);
    }
  });

  it('writes the same columns as before: custom fields last, the email column only for managers', async () => {
    const head = (who: Client) =>
      who.get(`${base()}/exports/issues?filter=${json(and(c('priority', 'is_any_of', ['high'])))}`).then((r) =>
        r.text.replace(/^\uFEFF/, '').split('\r\n')[0]!.split(','),
      );
    const owners = await head(owner);
    expect(owners.slice(0, 8)).toEqual(['Key', 'Project', 'Type', 'Title', 'Status', 'Priority', 'Assignee', 'Assignee email']);
    expect(owners.slice(-2).sort()).toEqual(['Area', 'Customer']);
    expect(await head(otto)).not.toContain('Assignee email');
  });
});

describe('bad filters', () => {
  const asExport = (who: Client, raw: string) => who.get(`${base()}/exports/issues?filter=${enc(raw)}`);
  const asList = (who: Client, raw: string) => who.get(`${base()}/issues?filter=${enc(raw)}`);

  it('answer exactly as the list does, and write nothing to the log', async () => {
    const before = await prisma.activityLog.count({ where: { organizationId: orgId, action: 'issues.exported' } });
    const bad = [
      '{nope',
      '"just a string"',
      '[]',
      JSON.stringify({ type: 'group', op: 'xor', children: [] }),
      JSON.stringify(and(c('priority', 'is_any_of', ['high']), c('status', 'contains', 'x'))),
      JSON.stringify(and(c('password', 'contains', 'x'))),
      JSON.stringify(and(c(customFilterField('00000000-0000-4000-8000-000000000000'), 'is_empty'))),
      JSON.stringify(and(c('title', 'contains', 'x'.repeat(5000)))),
    ];
    for (const raw of bad) {
      const [e, l] = await Promise.all([asExport(owner, raw), asList(owner, raw)]);
      expect(l.status).toBe(400);
      expect(e.status).toBe(l.status);
      expect(e.body.code).toBe('INVALID_FILTER');
      expect(e.body).toEqual(l.body);
    }
    const after = await prisma.activityLog.count({ where: { organizationId: orgId, action: 'issues.exported' } });
    expect(after).toBe(before);
  });

  it('also refuse a filter that is not one piece of text', async () => {
    const res = await owner.get(`${base()}/exports/issues?filter=${json(and())}&filter=${json(and())}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_FILTER');
  });

  it('keep the 422 for a query string that is itself malformed', async () => {
    await owner.get(`${base()}/exports/issues?page=2`).expect(422);
    await owner.get(`${base()}/exports/issues?sort=title`).expect(422);
    await owner.get(`${base()}/exports/issues?nonsense=1`).expect(422);
    await owner.get(`${base()}/exports/issues?priority=bogus`).expect(422);
    await owner.get(`${base()}/exports/issues?cf=not-a-field`).expect(422);
  });

  it('give the same answer whether or not the ids inside exist', async () => {
    const real = and(c('project', 'is_any_of', [sec]), c('priority', 'bogus-op'));
    const fake = and(c('project', 'is_any_of', ['00000000-0000-4000-8000-000000000000']), c('priority', 'bogus-op'));
    const a = await asExport(otto, JSON.stringify(real));
    const b = await asExport(otto, JSON.stringify(fake));
    expect(a.status).toBe(400);
    expect(a.body).toEqual(b.body);
  });
});

describe('a project the person cannot open', () => {
  it('is still 404 by id, and a filter naming it finds nothing', async () => {
    await otto.get(`${base()}/exports/issues?projectId=${sec}`).expect(404);
    await vera.get(`${base()}/exports/issues?projectId=${sec}`).expect(404);
    const res = await otto
      .get(`${base()}/exports/issues?filter=${json(and(c('title', 'contains', 'Secret')))}`)
      .expect(200);
    expect(keysIn(res.text)).toEqual([]);
    expect(res.text).not.toContain('Secret plan');
    expect(res.headers['x-export-total']).toBe('0');
    // Asking for the project that exists and the one that does not looks the same.
    await otto.get(`${base()}/exports/issues?projectId=00000000-0000-4000-8000-000000000000`).expect(404);
  });

  it('never leaks through a filter on something only the private issue has', async () => {
    const trees = [
      and(c('assignee', 'is_any_of', [ids.eli]), c('labels', 'has_any', [labels.bug]), c('priority', 'is_any_of', ['high'])),
      and(c(customFilterField(customer), 'contains', 'Inc')),
    ];
    for (const tree of trees) {
      const res = await otto.get(`${base()}/exports/issues?filter=${json(tree)}`).expect(200);
      expect(res.text).not.toContain('Secret plan');
      expect(res.text).not.toContain('Globex Inc');
    }
    expect(await exportKeys(otto, `filter=${json(trees[0]!)}`)).toEqual(keys('Login crash'));
  });
});

describe('the cap and the limit still work with a filter', () => {
  it('cuts at the cap, says so, and counts only the filtered issues', async () => {
    exportLimits.maxRows = 2;
    const tree = and(c('labels', 'has_any', [labels.bug]));
    const res = await owner.get(`${base()}/exports/issues?filter=${json(tree)}`).expect(200);
    expect(res.headers['x-export-truncated']).toBe('true');
    expect(res.headers['x-export-rows']).toBe('2');
    expect(res.headers['x-export-total']).toBe('3');
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    expect(keysIn(res.text)).toHaveLength(2);
    expect(res.text).toContain('Export truncated: only the first 2 of 3 issues are included.');
    // Within the cap there is no notice.
    exportLimits.maxRows = 3;
    const fits = await owner.get(`${base()}/exports/issues?filter=${json(tree)}`).expect(200);
    expect(fits.headers['x-export-truncated']).toBe('false');
    expect(fits.text).not.toContain('Export truncated');
  });

  it('writes every filtered row once across several batches', async () => {
    exportLimits.batchSize = 2;
    const tree = and(c('priority', 'is_any_of', ['high', 'medium', 'low', 'urgent']));
    expect(await exportKeys(owner, `filter=${json(tree)}`)).toEqual(
      keys('Login crash', 'Signup form', 'Billing report', 'Docs cleanup', 'Secret plan'),
    );
  });

  it('is limited to a few exports an hour per person, filtered or not', async () => {
    const limited = createApp({ rateLimit: { enabled: true, store: 'memory' } });
    const c1 = client(limited);
    await c1.post('/auth/login', { email: 'owner@example.com', password: PASSWORD }).expect(200);
    const url = `${base()}/exports/issues?filter=${json(and(c('priority', 'is_any_of', ['high'])))}`;
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await c1.get(url)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });
});

describe('the log', () => {
  const lastEntry = () =>
    prisma.activityLog.findFirstOrThrow({
      where: { organizationId: orgId, action: 'issues.exported' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

  it('records the filter tree and the plain parameters, with the counts, and no content', async () => {
    const tree = and(c('labels', 'has_any', [labels.bug]), c('title', 'contains', 'Billing'));
    await owner.get(`${base()}/exports/issues?priority=low&filter=${json(tree)}`).expect(200);
    const entry = await lastEntry();
    expect(entry.metadata).toMatchObject({
      rows: 1,
      total: 1,
      truncated: false,
      filters: { priority: 'low', filter: tree },
    });
    // What was looked for is there; what was found is not.
    expect(JSON.stringify(entry.metadata)).not.toContain('Billing report');
    expect(JSON.stringify(entry.metadata)).not.toContain('globex');
  });

  it('records no filter key when there is none, and not an empty tree', async () => {
    await owner.get(`${base()}/exports/issues?priority=high`).expect(200);
    expect((await lastEntry()).metadata).toMatchObject({ filters: { priority: 'high' } });
    expect(((await lastEntry()).metadata as { filters: object }).filters).not.toHaveProperty('filter');
    await owner.get(`${base()}/exports/issues?filter=${json(and())}`).expect(200);
    expect(((await lastEntry()).metadata as { filters: object }).filters).toEqual({});
  });

  it('keeps the entry small: a large tree is summarised, never stored whole', async () => {
    const big = or(...Array.from({ length: 15 }, (_, i) => c('title', 'contains', `${i}`.padEnd(95, 'x'))));
    expect(JSON.stringify(big).length).toBeGreaterThan(2_000);
    await owner.get(`${base()}/exports/issues?filter=${json(big)}`).expect(200);
    const filters = ((await lastEntry()).metadata as { filters: { filter: Record<string, unknown> } }).filters;
    expect(filters.filter).toMatchObject({ omitted: true, conditions: 15 });
    expect(filters.filter.characters).toBe(JSON.stringify(big).length);
    expect(JSON.stringify(filters)).not.toContain('xxxxxxxx');
  });
});

describe('the plain parameters as conditions', () => {
  it('turn each parameter into one condition and nothing else', () => {
    expect(plainConditions({})).toEqual([]);
    expect(plainConditions({ overdue: '0', topLevel: '0' })).toEqual([]);
    const all = plainConditions({
      statusId: 's',
      category: 'todo',
      typeId: 't',
      priority: 'high',
      assignee: 'none',
      reporter: 'me',
      labelId: 'l',
      state: 'open',
      overdue: '1',
      topLevel: '1',
      parentId: 'p',
      epicId: 'e',
    });
    expect(all).toHaveLength(12);
    expect(all.every((n) => n.type === 'condition')).toBe(true);
    expect(plainConditions({ assignee: 'none' })).toEqual([{ type: 'condition', field: 'assignee', operator: 'is_empty' }]);
    expect(plainConditions({ assignee: 'me' })).toEqual([
      { type: 'condition', field: 'assignee', operator: 'is_any_of', value: ['me'] },
    ]);
    expect(plainConditions({ state: 'closed' })).toEqual([
      { type: 'condition', field: 'statusCategory', operator: 'is_any_of', value: ['done'] },
    ]);
  });
});

describe('another organization', () => {
  it('cannot read or reach any of it, and a filter cannot reach theirs', async () => {
    // A stranger gets 404 for our workspace, filter or not, and we get 404 for theirs.
    await stranger.get(`${base()}/exports/issues`).expect(404);
    await stranger.get(`${base()}/exports/issues?filter=${json(and())}`).expect(404);
    await owner.get(`/organizations/${strangerOrgId}/exports/issues`).expect(404);
    await owner.get(`/organizations/${strangerOrgId}/exports/issues?filter=${json(and())}`).expect(404);

    // Their filter can name our ids and finds nothing; ours can name theirs and finds nothing.
    const ours = and(c('project', 'is_any_of', [web, sec]));
    const mine = await stranger
      .get(`/organizations/${strangerOrgId}/exports/issues?filter=${json(ours)}`)
      .expect(200);
    expect(keysIn(mine.text)).toEqual([]);
    const theirs = await stranger.get(`/organizations/${strangerOrgId}/exports/issues`).expect(200);
    expect(keysIn(theirs.text)).toEqual([key['Their secret']!]);
    expect(theirs.text).not.toContain('Login crash');

    const them = await owner.get(`${base()}/exports/issues`).expect(200);
    expect(them.text).not.toContain('Their secret');
    const wide = await owner
      .get(`${base()}/exports/issues?filter=${json(and(c('title', 'contains', 'secret')))}`)
      .expect(200);
    expect(wide.text).not.toContain('Their secret');

    // Each audit entry lands in its own workspace.
    const ours2 = await prisma.activityLog.count({ where: { organizationId: orgId, action: 'issues.exported' } });
    const theirs2 = await prisma.activityLog.count({ where: { organizationId: strangerOrgId, action: 'issues.exported' } });
    expect(ours2).toBeGreaterThan(0);
    expect(theirs2).toBe(2);
  });
});
