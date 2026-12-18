import { todayIn } from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { addMember, createOrg, signedInClient, type client } from './helpers';

/** The signed-in test client type (the same one `signedInClient` returns). */
export type Client = ReturnType<typeof client>;

/**
 * Shared setup for the Phase 9 tests. One workspace with every role:
 *  - Mia manages WEB, Ann and Bob are in WEB, Dan is in no project.
 *  - Lena leads team Alpha, which has Ann (not Bob, not Dan).
 *  - Another workspace ("other") belongs to somebody who is a stranger here.
 * Each test file calls `world()` once and reuses the people.
 */
export async function world() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
  const ann = await addMember(owner, org.id, 'ann@example.com', 'employee', 'Ann Employee');
  const bob = await addMember(owner, org.id, 'bob@example.com', 'employee', 'Bob Employee');
  const dan = await addMember(owner, org.id, 'dan@example.com', 'employee', 'Dan Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const base = `/organizations/${org.id}`;

  const team = (
    await owner
      .post(`${base}/teams`, { name: 'Alpha', leadMemberIds: [lead.membershipId] })
      .expect(201)
  ).body.data.team as { id: string };
  await owner.post(`${base}/teams/${team.id}/members`, { memberId: ann.membershipId }).expect(201);

  const web = (
    await owner
      .post(`${base}/projects`, { key: 'WEB', name: 'Website', managerId: manager.membershipId })
      .expect(201)
  ).body.data.project as { id: string; key: string };
  for (const who of [ann, bob]) {
    await owner.post(`${base}/projects/${web.id}/members`, { memberId: who.membershipId }).expect(201);
  }

  const other = await signedInClient('other@example.com', 'Otto Other');
  const otherOrg = await createOrg(other, 'Other Co');

  return { owner, org, admin, manager, lead, ann, bob, dan, viewer, base, team, web, other, otherOrg };
}
export type World = Awaited<ReturnType<typeof world>>;
export type Person = World['ann'];

export type Cat = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'testing' | 'done';

export const today = (w: World) => todayIn(w.org.timezone);

export async function statusIds(w: World) {
  const m = (await w.owner.get(`${w.base}/issues/meta`).expect(200)).body.data;
  return Object.fromEntries(
    m.statuses.map((x: { category: string; id: string }) => [x.category, x.id]),
  ) as Record<Cat, string>;
}

/** A new issue (starts in Backlog). */
export async function makeIssue(w: World, projectId: string, extra: object = {}) {
  const res = await w.owner
    .post(`${w.base}/issues`, { projectId, title: 'Some work', ...extra })
    .expect(201);
  return res.body.data.issue as { id: string; key: string; status: { id: string; category: string } };
}

/** Walks an issue through single valid steps, each through the real transition endpoint. */
export async function walk(w: World, issueId: string, steps: Cat[]) {
  const ids = await statusIds(w);
  for (const c of steps) {
    await w.owner
      .post(`${w.base}/issues/${issueId}/transition`, { statusId: ids[c], reason: 'Because' })
      .expect(200);
  }
}

export const toInProgress: Cat[] = ['todo', 'in_progress'];
export const toInReview: Cat[] = ['todo', 'in_progress', 'in_review'];

export async function categoryOf(issueId: string) {
  const row = await prisma.issue.findUniqueOrThrow({
    where: { id: issueId },
    include: { status: true },
  });
  return row.status.category;
}

export async function eventsOf(w: World, type: string) {
  const rows = await prisma.outboxEvent.findMany({
    where: { organizationId: w.org.id, type },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((r) => ({
    ...r,
    payload: (typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload) as Record<
      string,
      unknown
    >,
  }));
}

/** A private project that only Ann (and the owner and admins) can open. */
export async function privateProject(w: World, key = 'SEC') {
  const p = (
    await w.owner
      .post(`${w.base}/projects`, { key, name: 'Secret', visibility: 'private' })
      .expect(201)
  ).body.data.project as { id: string; key: string };
  await w.owner
    .post(`${w.base}/projects/${p.id}/members`, { memberId: w.ann.membershipId })
    .expect(201);
  return p;
}

export const reviewUrl = (w: World, issueId: string, rest = '') =>
  `${w.base}/issues/${issueId}/reviews${rest}`;
export const blockersUrl = (w: World, issueId: string, rest = '') =>
  `${w.base}/issues/${issueId}/blockers${rest}`;
export const logsUrl = (w: World, issueId: string) => `${w.base}/issues/${issueId}/work-logs`;

export const sleep = (ms = 20) => new Promise((r) => setTimeout(r, ms));

/** An issue in WEB assigned to Ann, walked through the given steps (owner moves it). */
export async function annsIssue(w: World, steps: Cat[] = [], extra: object = {}, projectId = w.web.id) {
  const issue = await makeIssue(w, projectId, { assigneeId: w.ann.membershipId, ...extra });
  await walk(w, issue.id, steps);
  return issue;
}

/** Moves an issue through the real transition endpoint and returns the response (for refusals). */
export async function transition(w: World, issueId: string, category: Cat, who = w.owner) {
  const ids = await statusIds(w);
  return who.post(`${w.base}/issues/${issueId}/transition`, {
    statusId: ids[category],
    reason: 'Because',
  });
}

/** Moves a running timer's start back in time. */
export async function backdateTimer(memberId: string, minutesAgo: number) {
  await prisma.timer.update({
    where: { memberId },
    data: { startedAt: new Date(Date.now() - minutesAgo * 60_000) },
  });
}

export const timerUrl = (w: World) => `${w.base}/timer`;
