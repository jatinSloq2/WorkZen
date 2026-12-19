import { beforeAll, describe, expect, it } from 'vitest';
import { SEARCH_LIMITS, type SearchResponse, type TextPart } from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { addMember, createOrg, resetDatabase, signedInClient } from './helpers';

/**
 * Global search. One workspace is built once for the whole file (making users is slow) and the
 * tests only read it. People: Olive owns the workspace, Eli is an employee and a member of the
 * private project, Otto is an employee outside it, Vera is a viewer.
 */

type Client = Awaited<ReturnType<typeof signedInClient>>;

let owner: Client;
let eli: Client;
let otto: Client;
let vera: Client;
let orgId: string;
let ids: { eli: string; otto: string; vera: string; priya: string };
const issue: Record<string, { id: string; key: string }> = {};

const base = () => `/organizations/${orgId}`;
const enc = encodeURIComponent;
const text = (parts: TextPart[] | null | undefined) => (parts ?? []).map((p) => p.text).join('');
const doc = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });

async function search(who: Client, q: string, extra = ''): Promise<SearchResponse> {
  const res = await who.get(`${base()}/search?q=${enc(q)}${extra}`).expect(200);
  return res.body.data as SearchResponse;
}
const issueKeys = (r: SearchResponse) => (r.issues?.items ?? []).map((i) => i.key);
const issueTitles = (r: SearchResponse) => (r.issues?.items ?? []).map((i) => text(i.title));

beforeAll(async () => {
  await resetDatabase();
  owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio', { timezone: 'UTC' });
  orgId = org.id;
  const e = await addMember(owner, orgId, 'eli@example.com', 'employee', 'Eli Employee');
  const o = await addMember(owner, orgId, 'otto@example.com', 'employee', 'Otto Other');
  const v = await addMember(owner, orgId, 'vera@example.com', 'viewer', 'Vera Viewer');
  const p = await addMember(owner, orgId, 'priya@example.com', 'employee', 'Priya Pillai');
  eli = e.client;
  otto = o.client;
  vera = v.client;
  ids = { eli: e.membershipId, otto: o.membershipId, vera: v.membershipId, priya: p.membershipId };

  await eli.patch(`${base()}/people/${ids.eli}`, { designation: 'Frontend engineer', skills: ['React', 'TypeScript'] }).expect(200);

  const project = async (key: string, extra: object = {}) =>
    ((await owner.post(`${base()}/projects`, { key, name: `Project ${key}`, ...extra }).expect(201)).body.data.project as { id: string }).id;
  const web = await project('WEB');
  const ops = await project('OPS');
  const sec = await project('SEC', { visibility: 'private' });
  const old = await project('OLD');
  await owner.post(`${base()}/projects/${sec}/members`, { memberId: ids.eli }).expect(201);
  await owner.post(`${base()}/projects/${sec}/members`, { memberId: ids.priya }).expect(201);

  const make = async (name: string, projectId: string, title: string, description?: string) => {
    const res = await owner.post(`${base()}/issues`, { projectId, title, ...(description ? { description } : {}) }).expect(201);
    issue[name] = { id: res.body.data.issue.id, key: res.body.data.issue.key };
  };
  await make('crash', web, 'Login page crashes on submit', 'Users report the checkout flow loops');
  await make('speed', web, 'Improve checkout speed');
  await make('billing', web, 'Billing exports', 'Mentions invoice and checkout');
  await make('exact', web, 'Login');
  await make('build', web, 'Build pipeline');
  await make('rotate', ops, 'Rotate database credentials');
  await make('secret', sec, 'Secret merger plan', 'Confidential acquisition details');
  await make('legacy', old, 'Legacy portal');
  await make('trashed', web, 'Trashed login thing');
  await make('dup', web, 'Duplicate login bug');
  await make('markup', web, 'Script <b>bold</b> <script>alert(1)</script> test');
  await make('moved', web, 'Travelling widget');
  for (let n = 1; n <= 7; n++) await make(`bulk${n}`, web, `Bulk item ${n}`);

  const comment = async (who: Client, name: string, body: string) =>
    ((await who.post(`${base()}/issues/${issue[name]!.id}/comments`, { body: doc(body) }).expect(201)).body.data.comment as { id: string }).id;
  await comment(eli, 'crash', 'The login redirect is broken');
  const deleted = await comment(eli, 'crash', 'deleted login secret');
  await eli.delete(`${base()}/issues/${issue.crash!.id}/comments/${deleted}`).expect(200);
  await comment(eli, 'secret', 'acquisition budget approved');
  await comment(owner, 'dup', 'duplicate comment text');

  await owner.delete(`${base()}/issues/${issue.trashed!.id}`).expect(200);
  await owner.post(`${base()}/issues/${issue.dup!.id}/merge`, { into: issue.crash!.key }).expect(200);
  await owner.post(`${base()}/issues/${issue.moved!.id}/move`, { projectId: ops }).expect(200);
  await owner.post(`${base()}/projects/${old}/archive`).expect(200);
}, 180_000);

describe('typing an issue key', () => {
  it('jumps to the issue, in any case', async () => {
    const r = await search(otto, issue.crash!.key);
    expect(r.jump).toMatchObject({ id: issue.crash!.id, key: issue.crash!.key, matchedKey: issue.crash!.key });
    const lower = await search(otto, issue.crash!.key.toLowerCase());
    expect(lower.jump?.id).toBe(issue.crash!.id);
    expect(issueKeys(r)[0]).toBe(issue.crash!.key);
    expect(r.issues!.items[0]!.exact).toBe('key');
  });

  it('finds an issue by the key it had before it was moved', async () => {
    const moved = await prisma.issue.findUniqueOrThrow({ where: { id: issue.moved!.id }, include: { project: true } });
    expect(moved.project.key).toBe('OPS');
    const oldKey = issue.moved!.key; // WEB-n, from before the move
    const r = await search(otto, oldKey);
    expect(r.jump).toMatchObject({ id: issue.moved!.id, key: `OPS-${moved.number}`, matchedKey: oldKey });
    expect(issueKeys(r)[0]).toBe(`OPS-${moved.number}`);
    expect(r.issues!.items[0]!.exact).toBe('key');
  });

  it('gives no hint that a hidden issue exists: the answer is that of a key nobody has', async () => {
    const hidden = await search(otto, issue.secret!.key);
    const missing = await search(otto, 'ZZZ-99');
    expect(hidden.jump).toBeNull();
    expect(missing.jump).toBeNull();
    const strip = (r: SearchResponse) => ({ ...r, query: '' });
    expect(strip(hidden)).toEqual(strip(missing));
    // A member of the private project does get there.
    expect((await search(eli, issue.secret!.key)).jump?.id).toBe(issue.secret!.id);
  });

  it('does not jump to a trashed issue, and a merged issue still opens as it does on its own page', async () => {
    expect((await search(owner, issue.trashed!.key)).jump).toBeNull();
    // A merged issue still opens (read-only, pointing at its target), as on the issue page.
    expect((await search(owner, issue.dup!.key)).jump?.id).toBe(issue.dup!.id);
  });
});

describe('issues', () => {
  it('finds words in the title and the description, titles first', async () => {
    const r = await search(otto, 'checkout');
    expect(r.issues!.total).toBe(3);
    expect(issueKeys(r)[0]).toBe(issue.speed!.key); // the word is in its title
    expect(new Set(issueKeys(r).slice(1))).toEqual(new Set([issue.crash!.key, issue.billing!.key]));
  });

  it('puts an identical title first, then titles that contain the word', async () => {
    const r = await search(otto, 'login');
    expect(issueTitles(r)[0]).toBe('Login');
    expect(r.issues!.items[0]!.exact).toBe('title');
    expect(issueTitles(r)).toContain('Login page crashes on submit');
  });

  it('matches the start of a word', async () => {
    expect(issueTitles(await search(otto, 'logi'))).toContain('Login');
    expect(issueTitles(await search(otto, 'crash'))).toContain('Login page crashes on submit');
  });

  it('needs every word to be present', async () => {
    const r = await search(otto, 'login submit');
    expect(issueTitles(r)).toEqual(['Login page crashes on submit']);
  });

  it('finds short words with a substring match', async () => {
    const r = await search(otto, 'ui');
    expect(issueTitles(r)).toContain('Build pipeline');
  });

  it('survives a query made only of common words or symbols', async () => {
    for (const q of ['the', 'how to', '*', '@@@', '+++', '"', '(', "'; DROP TABLE issues; --"]) {
      const res = await otto.get(`${base()}/search?q=${enc(q)}`);
      expect(res.status).toBe(200);
    }
    const symbols = await search(otto, '***');
    expect(symbols.issues!.total).toBe(0);
    expect(symbols.jump).toBeNull();
  });

  it('treats search operators as plain words', async () => {
    const r = await search(otto, '+login -page "crashes" (submit)*');
    expect(issueTitles(r)).toEqual(['Login page crashes on submit']);
  });

  it('leaves out trashed issues, issues merged into another, and archived projects', async () => {
    const r = await search(owner, 'login');
    expect(issueTitles(r)).not.toContain('Trashed login thing');
    expect(issueTitles(r)).not.toContain('Duplicate login bug');
    expect((await search(owner, 'legacy')).issues!.total).toBe(0);
    const withArchived = await search(owner, 'legacy', '&includeArchived=1');
    expect(withArchived.issues!.total).toBe(1);
  });

  it('shows the matching words and a snippet as plain parts', async () => {
    const r = await search(otto, 'checkout', `&kind=issues`);
    const hit = r.issues!.items.find((i) => i.key === issue.crash!.key)!;
    expect(text(hit.title)).toBe('Login page crashes on submit');
    expect(hit.snippet).not.toBeNull();
    expect(hit.snippet!.some((p) => p.match && p.text.toLowerCase() === 'checkout')).toBe(true);
    expect(hit.project.key).toBe('WEB');
    expect(hit.status.category).toBe('backlog');
  });

  it('returns markup as text, never as a page', async () => {
    const r = await search(otto, 'script', '&kind=issues');
    const hit = r.issues!.items.find((i) => i.key === issue.markup!.key)!;
    expect(text(hit.title)).toBe('Script <b>bold</b> <script>alert(1)</script> test');
    expect(hit.title.some((p) => p.match)).toBe(true);
  });

  it('keeps a hidden project’s issues out of results and totals', async () => {
    const asOtto = await search(otto, 'acquisition');
    const asVera = await search(vera, 'merger');
    const nothing = await search(otto, 'qqqqqq');
    for (const r of [asOtto, asVera]) {
      expect(r.issues).toEqual({ total: 0, items: [] });
    }
    // The same as a search that matches nothing at all.
    expect({ ...asOtto, query: '' }).toEqual({ ...nothing, query: '' });
    const asEli = await search(eli, 'acquisition');
    expect(asEli.issues!.total).toBe(1);
    expect((await search(owner, 'merger')).issues!.total).toBe(1);
  });
});

describe('comments', () => {
  it('finds comment text, with the matching words marked', async () => {
    const r = await search(otto, 'login redirect');
    expect(r.comments!.total).toBe(1);
    const hit = r.comments!.items[0]!;
    expect(hit.issue.key).toBe(issue.crash!.key);
    expect(hit.author?.name).toBe('Eli Employee');
    expect(hit.snippet.filter((p) => p.match).map((p) => p.text.toLowerCase())).toEqual(expect.arrayContaining(['login', 'redirect']));
  });

  it('never returns a deleted comment', async () => {
    const r = await search(owner, 'deleted');
    expect(r.comments!.total).toBe(0);
    expect(JSON.stringify(r)).not.toContain('deleted login secret');
  });

  it('shows a merged issue’s comment once, on the issue it was merged into', async () => {
    const r = await search(owner, 'duplicate', '&kind=comments');
    expect(r.comments!.total).toBe(1);
    expect(r.comments!.items[0]!.issue.key).toBe(issue.crash!.key);
  });

  it('hides comments of a private project, and counts none of them', async () => {
    const asOtto = await search(otto, 'budget approved');
    expect(asOtto.comments).toEqual({ total: 0, items: [] });
    expect((await search(vera, 'budget approved')).comments!.total).toBe(0);
    expect((await search(eli, 'budget approved')).comments!.total).toBe(1);
    expect((await search(owner, 'budget approved')).comments!.total).toBe(1);
  });
});

describe('projects', () => {
  it('finds a project by key or name', async () => {
    const byKey = await search(otto, 'ops', '&kind=projects');
    expect(byKey.projects!.items.map((p) => p.key)).toEqual(['OPS']);
    const byName = await search(otto, 'project', '&kind=projects');
    expect(byName.projects!.items.map((p) => p.key).sort()).toEqual(['OPS', 'WEB']);
  });

  it('puts the exact key first', async () => {
    const r = await search(owner, 'web', '&kind=projects');
    expect(r.projects!.items[0]!.key).toBe('WEB');
  });

  it('hides a private project from people outside it, and archived ones unless asked', async () => {
    expect((await search(otto, 'sec', '&kind=projects')).projects).toEqual({ total: 0, items: [] });
    expect((await search(vera, 'project', '&kind=projects')).projects!.items.map((p) => p.key)).not.toContain('SEC');
    expect((await search(eli, 'sec', '&kind=projects')).projects!.total).toBe(1);
    expect((await search(owner, 'old', '&kind=projects')).projects!.total).toBe(0);
    const archived = await search(owner, 'old', '&kind=projects&includeArchived=1');
    expect(archived.projects!.items[0]).toMatchObject({ key: 'OLD', archived: true });
  });
});

describe('people', () => {
  it('finds people by name, designation and skill', async () => {
    expect((await search(otto, 'eli', '&kind=people')).people!.items.map((p) => text(p.name))).toEqual(['Eli Employee']);
    expect((await search(otto, 'frontend', '&kind=people')).people!.items.map((p) => text(p.name))).toEqual(['Eli Employee']);
    expect((await search(otto, 'react', '&kind=people')).people!.items.map((p) => text(p.name))).toEqual(['Eli Employee']);
    const both = await search(otto, 'eli employee', '&kind=people');
    expect(both.people!.total).toBe(1);
  });

  it('puts an exact name first', async () => {
    const r = await search(owner, 'otto other', '&kind=people');
    expect(text(r.people!.items[0]!.name)).toBe('Otto Other');
  });

  it('shows and searches emails only for people who may manage members', async () => {
    const asOwner = await search(owner, 'eli@example', '&kind=people');
    expect(asOwner.people!.total).toBe(1);
    expect(asOwner.people!.items[0]!.email).toBe('eli@example.com');
    for (const who of [eli, otto, vera]) {
      const r = await search(who, 'eli@example', '&kind=people');
      expect(r.people).toEqual({ total: 0, items: [] });
      const byName = await search(who, 'eli', '&kind=people');
      expect(byName.people!.items.every((p) => p.email === null)).toBe(true);
      expect(JSON.stringify(byName)).not.toContain('eli@example.com');
    }
    // The same answer as a query that matches nobody.
    const nobody = await search(otto, 'nosuchperson@example', '&kind=people');
    expect(await search(otto, 'eli@example', '&kind=people')).toEqual({ ...nobody, query: 'eli@example' });
  });

  it('shows people as the people list does, without saying which projects they are in', async () => {
    const r = await search(otto, 'priya', '&kind=people');
    expect(r.people!.items).toHaveLength(1);
    expect(Object.keys(r.people!.items[0]!).sort()).toEqual(['designation', 'email', 'id', 'name']);
    // Nothing about the private project reaches someone outside it through people search.
    expect(JSON.stringify(r)).not.toMatch(/SEC|Secret|private/i);
  });
});

describe('results, pages and totals', () => {
  it('shows a few of every kind, with exact totals', async () => {
    const r = await search(owner, 'bulk');
    expect(r.issues!.total).toBe(7);
    expect(r.issues!.items).toHaveLength(SEARCH_LIMITS.previewSize);
    expect(r.projects).toBeDefined();
    expect(r.people).toBeDefined();
    expect(r.comments).toBeDefined();
  });

  it('pages one kind, with the same total on every page and no repeats', async () => {
    const seen: string[] = [];
    for (let page = 1; page <= 3; page++) {
      const r = await search(owner, 'bulk', `&kind=issues&pageSize=3&page=${page}`);
      expect(r.issues!.total).toBe(7);
      expect(r.page).toBe(page);
      seen.push(...issueKeys(r));
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
    const all = await search(owner, 'bulk', '&kind=issues&pageSize=50');
    expect(new Set(seen)).toEqual(new Set(issueKeys(all)));
  });

  it('pages across the ranked groups without gaps or repeats', async () => {
    const whole = await search(owner, 'login', '&kind=issues&pageSize=50');
    const pieces: string[] = [];
    for (let page = 1; page <= whole.issues!.total; page++) {
      pieces.push(...issueKeys(await search(owner, 'login', `&kind=issues&pageSize=1&page=${page}`)));
    }
    expect(pieces).toEqual(issueKeys(whole));
  });

  it('answers an empty page past the end, with the real total', async () => {
    const r = await search(owner, 'bulk', '&kind=issues&pageSize=5&page=9');
    expect(r.issues).toEqual({ total: 7, items: [] });
  });

  it('caps the page size and refuses bad input', async () => {
    expect((await owner.get(`${base()}/search?q=a&pageSize=${SEARCH_LIMITS.maxPageSize + 1}`)).status).toBe(422);
    expect((await owner.get(`${base()}/search?q=a&pageSize=0`)).status).toBe(422);
    expect((await owner.get(`${base()}/search?q=a&page=0`)).status).toBe(422);
    expect((await owner.get(`${base()}/search`)).status).toBe(422);
    expect((await owner.get(`${base()}/search?q=`)).status).toBe(422);
    expect((await owner.get(`${base()}/search?q=${'x'.repeat(101)}`)).status).toBe(422);
    expect((await owner.get(`${base()}/search?q=a&kind=users`)).status).toBe(422);
    const biggest = await search(owner, 'bulk', `&kind=issues&pageSize=${SEARCH_LIMITS.maxPageSize}`);
    expect(biggest.pageSize).toBe(SEARCH_LIMITS.maxPageSize);
  });

  it('lets a viewer search', async () => {
    expect((await search(vera, 'checkout')).issues!.total).toBe(3);
  });
});

describe('an issue filter inside search', () => {
  const tree = (...children: object[]) => JSON.stringify({ type: 'group', op: 'and', children });
  const cond = (field: string, operator: string, value?: unknown) => ({ type: 'condition', field, operator, ...(value === undefined ? {} : { value }) });

  it('narrows issues and comments to the issues that match', async () => {
    const speedOnly = tree(cond('title', 'contains', 'speed'));
    const r = await search(owner, 'checkout', `&filter=${enc(speedOnly)}`);
    expect(issueKeys(r)).toEqual([issue.speed!.key]);
    expect(r.issues!.total).toBe(1);
    const comments = await search(owner, 'login redirect', `&filter=${enc(speedOnly)}`);
    expect(comments.comments!.total).toBe(0);
    const crash = await search(owner, 'login redirect', `&filter=${enc(tree(cond('title', 'contains', 'crashes')))}`);
    expect(crash.comments!.total).toBe(1);
  });

  it('never widens what a person may see', async () => {
    const everything = tree(cond('priority', 'is_any_of', ['low', 'medium', 'high', 'urgent']));
    const r = await search(otto, 'acquisition', `&filter=${enc(everything)}`);
    expect(r.issues).toEqual({ total: 0, items: [] });
    expect(r.comments).toEqual({ total: 0, items: [] });
  });

  it('answers 400 for a bad filter, whatever kind is asked for', async () => {
    for (const kind of ['', '&kind=people', '&kind=projects']) {
      const res = await owner.get(`${base()}/search?q=login${kind}&filter=${enc('{"type":"group","op":"and","children":[{"type":"condition","field":"nope","operator":"x"}]}')}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_FILTER');
    }
    expect((await owner.get(`${base()}/search?q=login&filter=${enc('{nope')}`)).status).toBe(400);
    expect((await owner.get(`${base()}/search?q=login&filter=${enc('x'.repeat(5000))}`)).status).toBe(400);
  });
});

describe('another organization', () => {
  it('is a 404 for a stranger, and shows a member of another workspace nothing of ours', async () => {
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const theirs = await createOrg(stranger, 'Elsewhere');
    expect((await stranger.get(`${base()}/search?q=login`)).status).toBe(404);
    const own = await stranger.get(`/organizations/${theirs.id}/search?q=login`).expect(200);
    const r = own.body.data as SearchResponse;
    expect(r.issues).toEqual({ total: 0, items: [] });
    expect(r.people!.total).toBe(0);
    expect(r.comments).toEqual({ total: 0, items: [] });
    expect(r.jump).toBeNull();
    const key = await stranger.get(`/organizations/${theirs.id}/search?q=${enc(issue.crash!.key)}`).expect(200);
    expect((key.body.data as SearchResponse).jump).toBeNull();
    expect((await owner.get(`${base()}/search?q=login`)).status).toBe(200);
  });
});
