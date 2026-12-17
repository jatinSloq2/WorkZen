import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REACTION_EMOJIS } from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { addMember, createOrg, openRules, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Ada Admin');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const other = await addMember(owner, org.id, 'other@example.com', 'employee', 'Otto Other');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  return { owner, org, admin, employee, other, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (s: S) => `/organizations/${s.org.id}`;
const say = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
async function project(s: S, key = 'WEB', extra: object = {}) {
  const res = await s.owner.post(`${base(s)}/projects`, { key, name: `Project ${key}`, ...extra }).expect(201);
  return res.body.data.project as { id: string };
}
async function issue(s: S, projectId: string, title = 'An issue') {
  const res = await s.owner.post(`${base(s)}/issues`, { projectId, title }).expect(201);
  return res.body.data.issue as { id: string; key: string };
}
async function withIssue() {
  const s = await setup();
  const p = await project(s);
  const i = await issue(s, p.id);
  return { s, p, i };
}
async function privateIssue(s: S) {
  const secret = await project(s, 'SEC', { visibility: 'private' });
  await s.owner.post(`${base(s)}/projects/${secret.id}/members`, { memberId: s.employee.membershipId }).expect(201);
  return { secret, i: await issue(s, secret.id) };
}
const enc = encodeURIComponent;
const issueUrl = (s: S, id: string, rest = '') => `${base(s)}/issues/${id}${rest}`;
const commentOn = async (s: S, id: string, who: S['owner'], text = 'Hello') =>
  (await who.post(issueUrl(s, id, '/comments'), { body: say(text) }).expect(201)).body.data.comment as {
    id: string;
  };

type Summary = { emoji: string; count: number; mine: boolean; people: string[] };

describe('reactions', () => {
  it('lets a person react to an issue and to a comment, once per emoji', async () => {
    const { s, i } = await withIssue();
    const c = await commentOn(s, i.id, s.owner);

    const first = await s.employee.client.put(issueUrl(s, i.id, `/comments/${c.id}/reactions/${enc('👍')}`));
    expect(first.status).toBe(200);
    // Again: no second reaction.
    const again = await s.employee.client.put(issueUrl(s, i.id, `/comments/${c.id}/reactions/${enc('👍')}`));
    expect((again.body.data.reactions as Summary[])[0]).toMatchObject({ emoji: '👍', count: 1, mine: true });
    await s.other.client.put(issueUrl(s, i.id, `/comments/${c.id}/reactions/${enc('👍')}`)).expect(200);
    await s.other.client.put(issueUrl(s, i.id, `/comments/${c.id}/reactions/${enc('🎉')}`)).expect(200);

    const listed = await s.employee.client.get(issueUrl(s, i.id, '/comments')).expect(200);
    const reactions = listed.body.data.items[0].reactions as Summary[];
    expect(reactions.map((r) => [r.emoji, r.count, r.mine])).toEqual([
      ['👍', 2, true],
      ['🎉', 1, false],
    ]);
    expect(reactions[0]!.people.sort()).toEqual(['Eli Employee', 'Otto Other']);

    await s.employee.client.put(issueUrl(s, i.id, `/reactions/${enc('❤️')}`)).expect(200);
    await s.employee.client.put(issueUrl(s, i.id, `/reactions/${enc('❤️')}`)).expect(200);
    expect(await prisma.reaction.count({ where: { targetId: i.id } })).toBe(1);
    const onIssue = await s.viewer.client.get(issueUrl(s, i.id, '/reactions')).expect(200);
    expect(onIssue.body.data.reactions).toEqual([{ emoji: '❤️', count: 1, mine: false, people: ['Eli Employee'] }]);
  });

  it('removes a reaction, and only the caller’s own', async () => {
    const { s, i } = await withIssue();
    const c = await commentOn(s, i.id, s.owner);
    const url = issueUrl(s, i.id, `/comments/${c.id}/reactions/${enc('🚀')}`);
    await s.employee.client.put(url).expect(200);
    await s.other.client.put(url).expect(200);
    const res = await s.employee.client.delete(url).expect(200);
    expect(res.body.data.reactions).toEqual([{ emoji: '🚀', count: 1, mine: false, people: ['Otto Other'] }]);
    // Removing again is harmless.
    await s.employee.client.delete(url).expect(200);
  });

  it('accepts only the fixed set of emoji', async () => {
    const { s, i } = await withIssue();
    expect(REACTION_EMOJIS).toHaveLength(8);
    for (const bad of ['🦄', 'x', '<script>', '👍👍']) {
      const res = await s.employee.client.put(issueUrl(s, i.id, `/reactions/${enc(bad)}`));
      expect(res.status).toBe(422);
    }
    expect(await prisma.reaction.count()).toBe(0);
  });

  it('refuses viewers, deleted comments and read-only issues', async () => {
    const { s, p, i } = await withIssue();
    const c = await commentOn(s, i.id, s.owner);
    expect((await s.viewer.client.put(issueUrl(s, i.id, `/reactions/${enc('👍')}`))).status).toBe(403);
    expect((await s.viewer.client.get(issueUrl(s, i.id, '/reactions'))).status).toBe(200);

    await s.owner.delete(issueUrl(s, i.id, `/comments/${c.id}`)).expect(200);
    expect((await s.employee.client.put(issueUrl(s, i.id, `/comments/${c.id}/reactions/${enc('👍')}`))).status).toBe(404);

    const target = await issue(s, p.id, 'Target');
    await s.owner.post(issueUrl(s, i.id, '/merge'), { into: target.key }).expect(200);
    expect((await s.employee.client.put(issueUrl(s, i.id, `/reactions/${enc('👍')}`))).status).toBe(409);
  });

  it('refuses a comment of another issue', async () => {
    const { s, p, i } = await withIssue();
    const j = await issue(s, p.id, 'Second');
    const onJ = await commentOn(s, j.id, s.owner);
    const res = await s.employee.client.put(issueUrl(s, i.id, `/comments/${onJ.id}/reactions/${enc('👍')}`));
    expect(res.status).toBe(404);
  });

  it('answers 404 across organizations and for a private project the caller cannot see', async () => {
    const s = await setup();
    const { i } = await privateIssue(s);
    const c = await commentOn(s, i.id, s.owner);
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const theirs = await createOrg(stranger, 'Elsewhere');
    const paths = [
      ['get', '/reactions'],
      ['put', `/reactions/${enc('👍')}`],
      ['delete', `/reactions/${enc('👍')}`],
      ['put', `/comments/${c.id}/reactions/${enc('👍')}`],
      ['delete', `/comments/${c.id}/reactions/${enc('👍')}`],
    ] as const;
    for (const [method, rest] of paths) {
      for (const who of [s.other.client, s.viewer.client]) {
        // A viewer may not react anywhere: refused by role (403), the same for any issue id.
        const status = who === s.viewer.client && method !== 'get' ? 403 : 404;
        expect((await who[method](issueUrl(s, i.id, rest))).status).toBe(status);
      }
      expect((await stranger[method](issueUrl(s, i.id, rest))).status).toBe(404);
      expect((await stranger[method](`/organizations/${theirs.id}/issues/${i.id}${rest}`)).status).toBe(404);
    }
    expect(await prisma.reaction.count()).toBe(0);
  });
});

describe('mentionable people', () => {
  it('lists people who can see the project, matching the name', async () => {
    const { s, i } = await withIssue();
    const res = await s.employee.client.get(issueUrl(s, i.id, '/comments/mentionable?q=ot')).expect(200);
    expect(res.body.data.people).toEqual([{ memberId: s.other.membershipId, name: 'Otto Other' }]);
    const all = await s.employee.client.get(issueUrl(s, i.id, '/comments/mentionable')).expect(200);
    expect((all.body.data.people as { name: string }[]).map((p) => p.name)).toContain('Vera Viewer');
  });

  it('offers nobody who cannot see a private project', async () => {
    const s = await setup();
    const { i } = await privateIssue(s);
    const res = await s.employee.client.get(issueUrl(s, i.id, '/comments/mentionable')).expect(200);
    const names = (res.body.data.people as { name: string }[]).map((p) => p.name);
    expect(names).toContain('Eli Employee');
    expect(names).toContain('Ada Admin'); // admins see every project
    expect(names).not.toContain('Otto Other');
    expect(names).not.toContain('Vera Viewer');
  });

  it('is for people who can comment, and hidden across organizations', async () => {
    const { s, i } = await withIssue();
    expect((await s.viewer.client.get(issueUrl(s, i.id, '/comments/mentionable'))).status).toBe(403);
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    expect((await stranger.get(issueUrl(s, i.id, '/comments/mentionable'))).status).toBe(404);
  });
});

describe('following an issue', () => {
  const sub = (s: S, id: string) => issueUrl(s, id, '/subscription');

  it('follows and unfollows, and a viewer may follow what they read', async () => {
    const { s, i } = await withIssue();
    expect((await s.viewer.client.get(sub(s, i.id))).body.data.subscription).toEqual({
      subscribed: false,
      implicit: false,
      count: 0,
    });
    const on = await s.viewer.client.put(sub(s, i.id)).expect(200);
    expect(on.body.data.subscription).toMatchObject({ subscribed: true, count: 1 });
    await s.viewer.client.put(sub(s, i.id)).expect(200); // twice is fine
    expect(await prisma.issueSubscription.count({ where: { issueId: i.id } })).toBe(1);
    const off = await s.viewer.client.delete(sub(s, i.id)).expect(200);
    expect(off.body.data.subscription).toMatchObject({ subscribed: false, count: 0 });
  });

  it('shows the assignee as following without a row', async () => {
    const { s, i } = await withIssue();
    await s.owner.post(issueUrl(s, i.id, '/assign'), { assigneeId: s.employee.membershipId }).expect(200);
    const res = await s.employee.client.get(sub(s, i.id)).expect(200);
    expect(res.body.data.subscription).toMatchObject({ subscribed: false, implicit: true });
  });

  it('is hidden for private projects and other organizations', async () => {
    const s = await setup();
    const { i } = await privateIssue(s);
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    for (const who of [s.other.client, stranger]) {
      expect((await who.get(sub(s, i.id))).status).toBe(404);
      expect((await who.put(sub(s, i.id))).status).toBe(404);
      expect((await who.delete(sub(s, i.id))).status).toBe(404);
    }
    expect(await prisma.issueSubscription.count()).toBe(0);
  });
});

describe('timeline', () => {
  type Entry = {
    id: string;
    kind: string;
    at: string;
    summary: string | null;
    actor: { name: string } | null;
    comment: { id: string; deleted: boolean } | null;
    reason: string | null;
    changes: { field: string; from: string | null; to: string | null }[];
  };
  const timeline = async (s: S, id: string, query = '', who: S['owner'] = s.owner) =>
    (await who.get(issueUrl(s, id, `/timeline${query}`)).expect(200)).body.data as {
      items: Entry[];
      total: number;
    };

  /** A fixed moment, so the order of entries never depends on how fast the requests ran. */
  const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n));
  const stampLog = async (issueId: string, action: string, n: number) => {
    const log = await prisma.activityLog.findFirstOrThrow({
      where: { resourceId: issueId, action },
      orderBy: { createdAt: 'desc' },
    });
    await prisma.activityLog.update({ where: { id: log.id }, data: { createdAt: at(n) } });
  };
  /** Status changes live in issue_status_history. The row without a "from" is where the issue began. */
  const stampStatus = async (issueId: string, n: number) => {
    const row = await prisma.issueStatusHistory.findFirstOrThrow({
      where: { issueId, fromStatusId: { not: null } },
      orderBy: { createdAt: 'desc' },
    });
    await prisma.issueStatusHistory.update({ where: { id: row.id }, data: { createdAt: at(n) } });
  };
  const stampComment = (id: string, n: number) =>
    prisma.comment.update({ where: { id }, data: { createdAt: at(n) } });

  it('merges comments, status changes, field changes and other activity in time order', async () => {
    const { s, i } = await withIssue();
    // Backlog to In Progress in one move breaks a Phase 7 rule, so open the rules first.
    await openRules(s.org.id);
    const meta = (await s.owner.get(`${base(s)}/issues/meta`).expect(200)).body.data;
    const inProgress = meta.statuses.find((x: { category: string }) => x.category === 'in_progress') as { id: string };

    // Each entry gets its own fixed time, whatever order the clock put them in.
    await stampLog(i.id, 'issue.created', 1);
    await s.owner.patch(issueUrl(s, i.id), { title: 'Renamed issue' }).expect(200);
    await stampLog(i.id, 'issue.updated', 2);
    const first = await commentOn(s, i.id, s.employee.client, 'First thoughts');
    await stampComment(first.id, 3);
    await s.owner.post(issueUrl(s, i.id, '/transition'), { statusId: inProgress.id }).expect(200);
    await stampStatus(i.id, 4);
    await s.owner.post(issueUrl(s, i.id, '/assign'), { assigneeId: s.employee.membershipId }).expect(200);
    await stampLog(i.id, 'issue.assigned', 5);
    const second = await commentOn(s, i.id, s.other.client, 'Second thoughts');
    await stampComment(second.id, 6);

    const asc = await timeline(s, i.id, '?order=asc');
    expect(asc.items.map((e) => e.kind)).toEqual(['activity', 'field', 'comment', 'status', 'field', 'comment']);
    expect(asc.items.map((e) => e.at)).toEqual([1, 2, 3, 4, 5, 6].map((n) => at(n).toISOString()));
    expect(asc.total).toBe(6);
    const status = asc.items.find((e) => e.kind === 'status')!;
    expect(status.changes).toEqual([
      { field: 'Status', from: expect.any(String), to: expect.any(String) },
    ]);
    expect(status.summary).toContain('moved this from');
    expect(status.actor?.name).toBe('Olive Owner');
    expect(status.id.startsWith('status:')).toBe(true);
    expect(status.reason).toBeNull();
    expect(asc.items.find((e) => e.summary?.startsWith('assigned this to Eli'))).toBeDefined();
    expect(asc.items.find((e) => e.kind === 'comment')!.actor?.name).toBe('Eli Employee');
    expect(asc.items.filter((e) => e.comment).map((e) => e.comment!.id)).toEqual([first.id, second.id]);

    const desc = await timeline(s, i.id);
    expect(desc.items.map((e) => e.id)).toEqual(asc.items.map((e) => e.id).reverse());
  });

  it('shows a status change once, with who, when and the reason, read from the history', async () => {
    const { s, i } = await withIssue();
    await openRules(s.org.id);
    const meta = (await s.owner.get(`${base(s)}/issues/meta`).expect(200)).body.data;
    const byCategory = (c: string) =>
      (meta.statuses.find((x: { category: string }) => x.category === c) as { id: string }).id;
    await s.owner
      .post(issueUrl(s, i.id, '/transition'), { statusId: byCategory('todo') })
      .expect(200);
    await s.owner
      .post(issueUrl(s, i.id, '/transition'), {
        statusId: byCategory('in_progress'),
        reason: 'Picked up after planning',
      })
      .expect(200);

    const res = await timeline(s, i.id, '?order=asc');
    const statuses = res.items.filter((e) => e.kind === 'status');
    // Two moves, two entries: none is doubled by the audit row, and the starting row is not a move.
    expect(statuses).toHaveLength(2);
    expect(statuses.every((e) => e.id.startsWith('status:'))).toBe(true);
    expect(res.items.some((e) => e.id.startsWith('activity:') && e.kind === 'status')).toBe(false);
    expect(statuses[0]).toMatchObject({ reason: null, actor: { name: 'Olive Owner' } });
    expect(statuses[1]).toMatchObject({
      reason: 'Picked up after planning',
      actor: { name: 'Olive Owner' },
    });
    expect(statuses[1]!.changes).toEqual([
      { field: 'Status', from: statuses[0]!.changes[0]!.to, to: expect.any(String) },
    ]);
    // The same two moves through the kind filter, counted exactly.
    const only = await timeline(s, i.id, '?kinds=status');
    expect(only.total).toBe(2);
    expect(only.items.map((e) => e.kind)).toEqual(['status', 'status']);
    // The audit rows are still written, they are just not read by the timeline.
    expect(await prisma.activityLog.count({ where: { resourceId: i.id, action: 'issue.transitioned' } })).toBe(2);
  });

  it('filters by kind and paginates exactly across sources', async () => {
    const { s, i } = await withIssue();
    for (let n = 1; n <= 3; n++) await commentOn(s, i.id, s.employee.client, `Comment ${n}`);
    await s.owner.post(issueUrl(s, i.id, '/assign'), { assigneeId: s.employee.membershipId }).expect(200);

    const onlyComments = await timeline(s, i.id, '?kinds=comment');
    expect(onlyComments.items.every((e) => e.kind === 'comment')).toBe(true);
    expect(onlyComments.total).toBe(3);

    const all = await timeline(s, i.id, '?order=asc&pageSize=50');
    const pages: string[] = [];
    for (let page = 1; page <= 3; page++) {
      pages.push(...(await timeline(s, i.id, `?order=asc&pageSize=2&page=${page}`)).items.map((e) => e.id));
    }
    expect(pages).toEqual(all.items.map((e) => e.id));
  });

  it('leaves deleted comments out and never shows comment audit rows twice', async () => {
    const { s, i } = await withIssue();
    const keep = await commentOn(s, i.id, s.employee.client, 'Keep');
    const gone = await commentOn(s, i.id, s.employee.client, 'Gone');
    await s.employee.client.delete(issueUrl(s, i.id, `/comments/${gone.id}`)).expect(200);
    const res = await timeline(s, i.id);
    const comments = res.items.filter((e) => e.kind === 'comment');
    expect(comments.map((e) => e.comment!.id)).toEqual([keep.id]);
    expect(JSON.stringify(res)).not.toContain('Gone');
    expect(res.items.some((e) => e.id.startsWith('activity:') && /comment/i.test(e.summary ?? ''))).toBe(false);
  });

  it('shows a merge on the surviving issue, and merged comments with their origin', async () => {
    const { s, p, i } = await withIssue();
    const target = await issue(s, p.id, 'Target');
    await commentOn(s, i.id, s.employee.client, 'From the duplicate');
    await s.owner.post(issueUrl(s, i.id, '/merge'), { into: target.key }).expect(200);
    const res = await timeline(s, target.id);
    expect(res.items.some((e) => e.summary === `merged ${i.key} into this issue`)).toBe(true);
    expect(res.items.some((e) => e.kind === 'comment')).toBe(true);
  });

  it('is hidden from people who cannot see the issue', async () => {
    const s = await setup();
    const { i } = await privateIssue(s);
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const theirs = await createOrg(stranger, 'Elsewhere');
    for (const who of [s.other.client, s.viewer.client, stranger]) {
      expect((await who.get(issueUrl(s, i.id, '/timeline'))).status).toBe(404);
    }
    expect((await stranger.get(`/organizations/${theirs.id}/issues/${i.id}/timeline`)).status).toBe(404);
    expect((await s.employee.client.get(issueUrl(s, i.id, '/timeline'))).status).toBe(200);
  });

  it('refuses a bad query', async () => {
    const { s, i } = await withIssue();
    expect((await s.owner.get(issueUrl(s, i.id, '/timeline?order=sideways'))).status).toBe(422);
    expect((await s.owner.get(issueUrl(s, i.id, '/timeline?kinds=nonsense'))).status).toBe(422);
    expect((await s.owner.get(issueUrl(s, i.id, '/timeline?pageSize=500'))).status).toBe(422);
  });
});