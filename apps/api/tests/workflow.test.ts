import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TRANSITIONS } from '@work/shared';
import { handleOutboxEvent, sweepOutbox } from '../src/jobs/outbox';
import { prisma } from '../src/lib/prisma';
import * as issuesRepo from '../src/modules/issues/issues.repository';
import { outboxJobs } from './fake-queues';
import { activityActions, addMember, createOrg, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  return { owner, org, admin, manager, employee, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (orgId: string) => `/organizations/${orgId}`;
const issuesUrl = (s: S, rest = '') => `${base(s.org.id)}/issues${rest}`;
const tick = () => new Promise((r) => setTimeout(r, 15));

type Issue = { id: string; key: string; status: { id: string; category: string } };
type Cat = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'testing' | 'done';

/**
 * Review and testing default to ON for new projects (Phase 9). The helper still sets them
 * explicitly so rule tests do not depend on the default. The default itself is tested in "new
 * projects" below; pass `stages = false` to keep what the API created.
 */
async function project(s: S, key = 'WEB', extra: object = {}, stages = true) {
  const res = await s.owner
    .post(`${base(s.org.id)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  const created = res.body.data.project as { id: string; key: string };
  if (stages) {
    await prisma.project.update({
      where: { id: created.id },
      data: { reviewRequired: true, testingRequired: true },
    });
  }
  return created;
}
async function issue(s: S, projectId: string, extra: object = {}) {
  const res = await s.owner
    .post(issuesUrl(s), { projectId, title: 'An issue', ...extra })
    .expect(201);
  return res.body.data.issue as Issue;
}
async function statusIds(s: S) {
  const m = (await s.owner.get(issuesUrl(s, '/meta')).expect(200)).body.data;
  return Object.fromEntries(
    m.statuses.map((x: { category: string; id: string }) => [x.category, x.id]),
  ) as Record<Cat, string>;
}
const move = (s: S, id: string, statusId: string, reason?: string, who = s.owner) =>
  who.post(issuesUrl(s, `/${id}/transition`), { statusId, ...(reason ? { reason } : {}) });

/** Walks an issue through the given categories, each step through the real endpoint. */
async function walk(s: S, id: string, steps: Cat[]) {
  const ids = await statusIds(s);
  for (const c of steps) await move(s, id, ids[c], 'Because').expect(200);
}
const toTesting: Cat[] = ['todo', 'in_progress', 'in_review', 'testing'];

const historyOf = (issueId: string) =>
  prisma.issueStatusHistory.findMany({
    where: { issueId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { from: true, to: true },
  });

describe('new projects', () => {
  it('start with review and testing on (Phase 9 default)', async () => {
    const s = await setup();
    const p = await project(s, 'ONN', {}, false);
    const row = await prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(row).toMatchObject({ reviewRequired: true, testingRequired: true });
    // So In Progress goes to In Review, not straight to Done.
    const i = await issue(s, p.id);
    await walk(s, i.id, ['todo', 'in_progress']);
    const ids = await statusIds(s);
    const res = await move(s, i.id, ids.done);
    expect(res.status).toBe(409);
    await move(s, i.id, ids.in_review).expect(200);
  });
});

describe('seeded workflow', () => {
  it('gives a new workspace the default transitions as data', async () => {
    const s = await setup();
    const n = await prisma.workflowTransition.count({ where: { organizationId: s.org.id } });
    expect(n).toBe(DEFAULT_TRANSITIONS.length);
    const back = await prisma.workflowTransition.findMany({
      where: { organizationId: s.org.id, requiresReason: true },
      include: { from: true, to: true },
    });
    expect(back.map((t) => `${t.from.category}>${t.to.category}`).sort()).toEqual([
      'done>in_progress',
      'in_review>in_progress',
      'testing>in_progress',
    ]);
  });

  it('writes the starting history row when an issue is created', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    const rows = await historyOf(i.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fromStatusId: null, reason: null });
    expect(rows[0]!.to.category).toBe('backlog');
    expect(rows[0]!.actorId).not.toBeNull();
  });
});

describe('transition rules', () => {
  it('refuses an invalid move: nothing changes, no history, no notification', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    const ids = await statusIds(s);
    const res = await move(s, i.id, ids.done);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TRANSITION_NOT_ALLOWED');
    expect(res.body.errors.statusId).toBeDefined();
    const fresh = await prisma.issue.findUniqueOrThrow({ where: { id: i.id } });
    expect(fresh.statusId).toBe(i.status.id);
    expect(await historyOf(i.id)).toHaveLength(1);
    expect(await prisma.outboxEvent.count()).toBe(0);
    expect(outboxJobs).toHaveLength(0);
  });

  it('saves a valid move with history (who, when, why), an activity entry and a notification job', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    const ids = await statusIds(s);
    const res = await move(s, i.id, ids.todo, 'Ready to plan').expect(200);
    expect(res.body.data.issue.status.category).toBe('todo');

    const rows = await historyOf(i.id);
    expect(rows).toHaveLength(2);
    const last = rows[1]!;
    expect(last.from?.category).toBe('backlog');
    expect(last.to.category).toBe('todo');
    expect(last.reason).toBe('Ready to plan');
    expect(last.actorId).not.toBeNull();
    expect(last.createdAt).toBeInstanceOf(Date);

    expect(await activityActions(s.org.id)).toContain('issue.transitioned');
    const events = await prisma.outboxEvent.findMany({ where: { organizationId: s.org.id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'issue.status_changed', processedAt: null });
    // Some MariaDB setups hand JSON back as text.
    const raw = events[0]!.payload;
    const payload = typeof raw === 'string' ? JSON.parse(raw) : raw;
    expect(payload).toMatchObject({
      issueId: i.id,
      key: i.key,
      from: { name: 'Backlog' },
      to: { name: 'To Do' },
      reason: 'Ready to plan',
    });
    expect(outboxJobs).toEqual([events[0]!.id]);
  });

  it('exposes the history newest first, with the actor and the reason', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    await walk(s, i.id, ['todo', 'in_progress']);
    const res = await s.owner.get(issuesUrl(s, `/${i.key}/history`)).expect(200);
    const h = res.body.data.history as {
      from: { name: string } | null;
      to: { name: string };
      actor: { name: string } | null;
    }[];
    expect(h.map((r) => r.to.name)).toEqual(['In Progress', 'To Do', 'Backlog']);
    expect(h[0]!.actor?.name).toBe('Olive Owner');
    expect(h[2]!.from).toBeNull();
  });

  it('requires a reason when work goes back, and stores it', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    await walk(s, i.id, ['todo', 'in_progress', 'in_review']);
    const ids = await statusIds(s);

    const noReason = await move(s, i.id, ids.in_progress);
    expect(noReason.status).toBe(422);
    expect(noReason.body.code).toBe('REASON_REQUIRED');
    expect(noReason.body.errors.reason).toBeDefined();
    const blank = await move(s, i.id, ids.in_progress, '   ');
    expect(blank.status).toBe(422);

    await move(s, i.id, ids.in_progress, 'Missing unit tests').expect(200);
    const last = (await historyOf(i.id)).at(-1)!;
    expect(last).toMatchObject({ reason: 'Missing unit tests' });
    expect(last.from?.category).toBe('in_review');
  });

  it('lets Testing fail back to In Progress, also with a reason', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    await walk(s, i.id, toTesting);
    const ids = await statusIds(s);
    expect((await move(s, i.id, ids.in_progress)).status).toBe(422);
    await move(s, i.id, ids.in_progress, 'Fails on Safari').expect(200);
  });

  it('answers the same status with 200 and writes nothing', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    await move(s, i.id, i.status.id).expect(200);
    expect(await historyOf(i.id)).toHaveLength(1);
    expect(await prisma.outboxEvent.count()).toBe(0);
  });

  it('keeps the Phase 6 rules: an open child still stops the parent reaching Done', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    await prisma.project.update({
      where: { id: p.id },
      data: { reviewRequired: false, testingRequired: false },
    });
    const parent = await issue(s, p.id);
    await issue(s, p.id, { parentId: parent.id });
    await walk(s, parent.id, ['todo', 'in_progress']);
    const ids = await statusIds(s);
    const res = await move(s, parent.id, ids.done);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OPEN_CHILDREN');
    expect(await historyOf(parent.id)).toHaveLength(3);
  });
});

describe('review-required Done', () => {
  it('refuses Done without an approval record', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    await walk(s, i.id, toTesting);
    const ids = await statusIds(s);
    const res = await move(s, i.id, ids.done);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('APPROVAL_REQUIRED');
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: i.id } })).statusId).toBe(
      ids.testing,
    );
  });

  it('allows Done once an approval exists', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    await walk(s, i.id, toTesting);
    await tick();
    await prisma.review.create({
      data: { organizationId: s.org.id, issueId: i.id, decision: 'approved' },
    });
    const ids = await statusIds(s);
    const res = await move(s, i.id, ids.done).expect(200);
    expect(res.body.data.issue.status.category).toBe('done');
  });

  it('does not count "changes requested" as an approval', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    await walk(s, i.id, toTesting);
    await tick();
    await prisma.review.create({
      data: { organizationId: s.org.id, issueId: i.id, decision: 'changes_requested' },
    });
    const ids = await statusIds(s);
    expect((await move(s, i.id, ids.done)).body.code).toBe('APPROVAL_REQUIRED');
  });

  it('makes an approval stale when the work goes back to In Progress', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    await walk(s, i.id, toTesting);
    await tick();
    await prisma.review.create({
      data: { organizationId: s.org.id, issueId: i.id, decision: 'approved' },
    });
    await tick();
    const ids = await statusIds(s);
    await move(s, i.id, ids.in_progress, 'Regression found').expect(200);
    await walk(s, i.id, ['in_review', 'testing']);
    const res = await move(s, i.id, ids.done);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('APPROVAL_REQUIRED');
  });

  it('skips the approval check when the project turns review off', async () => {
    const s = await setup();
    const p = await project(s);
    await s.admin.client
      .patch(`${base(s.org.id)}/projects/${p.id}`, { reviewRequired: false })
      .expect(200);
    const i = await issue(s, p.id);
    await walk(s, i.id, ['todo', 'in_progress', 'testing']);
    const ids = await statusIds(s);
    await move(s, i.id, ids.done).expect(200);
  });
});

describe('projects that turn stages off', () => {
  it('only owners and admins may change the switches', async () => {
    const s = await setup();
    // The manager runs this project, so they may edit it; the stage switches are still not theirs.
    const p = await project(s, 'WEB', { managerId: s.manager.membershipId });
    const url = `${base(s.org.id)}/projects/${p.id}`;
    await s.manager.client.patch(url, { name: 'Renamed by the manager' }).expect(200);
    const refused = await s.manager.client.patch(url, { reviewRequired: false });
    expect(refused.status).toBe(403);
    expect(refused.body.message).toMatch(/review or testing/);
    const refusedTesting = await s.manager.client.patch(url, { testingRequired: false });
    expect(refusedTesting.status).toBe(403);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({
      reviewRequired: true,
      testingRequired: true,
    });

    const ok = await s.admin.client.patch(url, { testingRequired: false }).expect(200);
    expect(ok.body.data.project).toMatchObject({ reviewRequired: true, testingRequired: false });
  });

  it('refuses a move into a skipped stage and bridges over it', async () => {
    const s = await setup();
    const p = await project(s);
    await s.owner
      .patch(`${base(s.org.id)}/projects/${p.id}`, { reviewRequired: false })
      .expect(200);
    const i = await issue(s, p.id);
    await walk(s, i.id, ['todo', 'in_progress']);
    const ids = await statusIds(s);
    const res = await move(s, i.id, ids.in_review);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('STAGE_SKIPPED');
    await move(s, i.id, ids.testing).expect(200);
  });

  it('lets work reach Done straight from In Progress when both stages are off', async () => {
    const s = await setup();
    const p = await project(s);
    await s.owner
      .patch(`${base(s.org.id)}/projects/${p.id}`, { reviewRequired: false, testingRequired: false })
      .expect(200);
    const i = await issue(s, p.id);
    await walk(s, i.id, ['todo', 'in_progress', 'done']);
  });

  it('describes the allowed moves of a project for the board', async () => {
    const s = await setup();
    const p = await project(s);
    const ids = await statusIds(s);
    const full = (await s.owner.get(`${base(s.org.id)}/projects/${p.id}/workflow`).expect(200)).body
      .data.workflow;
    expect(full.statuses.map((x: { category: string }) => x.category)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'in_review',
      'testing',
      'done',
    ]);
    expect(full.moves).toContainEqual({
      fromStatusId: ids.in_review,
      toStatusId: ids.in_progress,
      requiresReason: true,
    });
    expect(full.moves).not.toContainEqual(
      expect.objectContaining({ fromStatusId: ids.in_progress, toStatusId: ids.done }),
    );

    await s.owner
      .patch(`${base(s.org.id)}/projects/${p.id}`, { reviewRequired: false, testingRequired: false })
      .expect(200);
    const slim = (await s.owner.get(`${base(s.org.id)}/projects/${p.id}/workflow`).expect(200)).body
      .data.workflow;
    expect(slim).toMatchObject({ reviewRequired: false, testingRequired: false });
    expect(slim.moves).toContainEqual({
      fromStatusId: ids.in_progress,
      toStatusId: ids.done,
      requiresReason: false,
    });
    expect(slim.moves).not.toContainEqual(expect.objectContaining({ toStatusId: ids.in_review }));
  });
});

describe('bulk status change', () => {
  it('reports each issue on its own: done, or refused with the rule that said no', async () => {
    const s = await setup();
    const p = await project(s);
    const ids = await statusIds(s);
    const ok = await issue(s, p.id, { title: 'Fine' });
    const alsoFine = await issue(s, p.id, { title: 'Also fine' });
    const back = await issue(s, p.id, { title: 'Needs reason' });
    await walk(s, ok.id, ['todo']);
    await walk(s, alsoFine.id, ['todo']);
    await walk(s, back.id, ['todo', 'in_progress', 'in_review']);

    // Batch one: To Do > In Progress works for two issues; the last one is In Review, and moving
    // it back needs a reason. Batch two: nobody can jump straight to Done. Batch three: the same
    // move as batch one for the last issue, now with a reason.
    const toInProgress = await s.owner
      .post(issuesUrl(s, '/bulk'), {
        action: 'status',
        issueIds: [ok.id, alsoFine.id, back.id],
        statusId: ids.in_progress,
      })
      .expect(200);
    const firstResults = toInProgress.body.data.results as { issueId: string; outcome: string; code?: string }[];
    expect(firstResults.find((r) => r.issueId === ok.id)?.outcome).toBe('done');
    expect(firstResults.find((r) => r.issueId === alsoFine.id)?.outcome).toBe('done');
    expect(firstResults.find((r) => r.issueId === back.id)).toMatchObject({
      outcome: 'refused',
      code: 'REASON_REQUIRED',
    });

    const toDone = await s.owner
      .post(issuesUrl(s, '/bulk'), {
        action: 'status',
        issueIds: [ok.id, alsoFine.id, back.id],
        statusId: ids.done,
      })
      .expect(200);
    const doneResults = toDone.body.data.results as { issueId: string; outcome: string; code?: string }[];
    expect(doneResults.every((r) => r.outcome === 'refused')).toBe(true);
    expect(doneResults.map((r) => r.code).sort()).toEqual([
      'TRANSITION_NOT_ALLOWED',
      'TRANSITION_NOT_ALLOWED',
      'TRANSITION_NOT_ALLOWED',
    ]);
    expect(toDone.body.data.summary).toEqual({ done: 0, refused: 3, failed: 0 });

    // One shared reason covers every issue whose move needs one.
    const withReason = await s.owner
      .post(issuesUrl(s, '/bulk'), {
        action: 'status',
        issueIds: [back.id],
        statusId: ids.in_progress,
        reason: 'Review found gaps',
      })
      .expect(200);
    expect(withReason.body.data.summary).toEqual({ done: 1, refused: 0, failed: 0 });
    expect((await historyOf(ok.id)).at(-1)!.to.category).toBe('in_progress');
  });

  it('writes one history row and one notification event per changed issue', async () => {
    const s = await setup();
    const p = await project(s);
    const ids = await statusIds(s);
    const a = await issue(s, p.id);
    const b = await issue(s, p.id);
    await s.owner
      .post(issuesUrl(s, '/bulk'), { action: 'status', issueIds: [a.id, b.id], statusId: ids.todo })
      .expect(200);
    expect(await historyOf(a.id)).toHaveLength(2);
    expect(await historyOf(b.id)).toHaveLength(2);
    expect(await prisma.outboxEvent.count({ where: { organizationId: s.org.id } })).toBe(2);
    expect(outboxJobs).toHaveLength(2);
  });
});

describe('who may see and change what', () => {
  it('hides another workspace: its issues, history and statuses', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Beta Co');
    const otherStatuses = (
      await other.get(`${base(otherOrg.id)}/issues/meta`).expect(200)
    ).body.data.statuses as { id: string; category: string }[];
    const foreign = otherStatuses.find((x) => x.category === 'todo')!.id;

    // Their org cannot reach our issue, by id or by key.
    for (const ref of [i.id, i.key]) {
      expect(
        (
          await other.post(`${base(otherOrg.id)}/issues/${ref}/transition`, {
            statusId: foreign,
          })
        ).status,
      ).toBe(404);
      expect((await other.get(`${base(otherOrg.id)}/issues/${ref}/history`)).status).toBe(404);
    }
    // Our owner cannot use their organization's status id.
    const res = await move(s, i.id, foreign);
    expect(res.status).toBe(422);
    // And cannot read another workspace's project workflow through our own path.
    const wf = await s.owner.get(`${base(s.org.id)}/projects/${p.id}/workflow`).expect(200);
    expect(wf.body.data.workflow.statuses.map((x: { id: string }) => x.id)).not.toContain(foreign);
    // Nothing changed.
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: i.id } })).statusId).toBe(
      i.status.id,
    );
  });

  it('keeps private projects hidden: transition, history, workflow and bulk', async () => {
    const s = await setup();
    const p = await project(s, 'SEC', { visibility: 'private' });
    const i = await issue(s, p.id);
    const ids = await statusIds(s);

    const t = await move(s, i.id, ids.todo, undefined, s.employee.client);
    expect(t.status).toBe(404);
    expect((await s.employee.client.get(issuesUrl(s, `/${i.id}/history`))).status).toBe(404);
    expect(
      (await s.employee.client.get(`${base(s.org.id)}/projects/${p.id}/workflow`)).status,
    ).toBe(404);

    const bulk = await s.employee.client
      .post(issuesUrl(s, '/bulk'), { action: 'status', issueIds: [i.id], statusId: ids.todo })
      .expect(200);
    expect(bulk.body.data.results[0]).toMatchObject({ outcome: 'refused', key: null });
    expect((await historyOf(i.id)).length).toBe(1);

    // Once added to the project the employee sees it and may move it.
    await s.owner
      .post(`${base(s.org.id)}/projects/${p.id}/members`, { memberId: s.employee.membershipId })
      .expect(201);
    await move(s, i.id, ids.todo, undefined, s.employee.client).expect(200);
  });

  it('refuses a viewer', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    const ids = await statusIds(s);
    expect((await move(s, i.id, ids.todo, undefined, s.viewer.client)).status).toBe(403);
    expect(await historyOf(i.id)).toHaveLength(1);
  });
});

describe('outbox', () => {
  it('re-queues events that were never relayed, and marks them processed once handled', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    const ids = await statusIds(s);
    await move(s, i.id, ids.todo).expect(200);
    outboxJobs.length = 0; // pretend the queue was down after the commit

    const { queued } = await sweepOutbox(0, new Date(Date.now() + 1000));
    expect(queued).toBe(1);
    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { organizationId: s.org.id } });
    expect(outboxJobs).toEqual([event.id]);

    await handleOutboxEvent(event.id);
    const done = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(done.processedAt).not.toBeNull();
    expect((await sweepOutbox(0, new Date(Date.now() + 1000))).queued).toBe(0);
    await handleOutboxEvent(event.id); // a retry is harmless
  });
});

describe('two people moving the same card', () => {
  it('lets only the first move win, so history never records a move that did not start there', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    const ids = await statusIds(s);
    // Both writes start together from Backlog. The update only applies while the card is still
    // where the caller saw it, so the database lets exactly one of them through, whatever the order.
    const results = await Promise.all([
      issuesRepo.moveStatus(s.org.id, i.id, ids.backlog, ids.todo, prisma),
      issuesRepo.moveStatus(s.org.id, i.id, ids.backlog, ids.todo, prisma),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const row = await prisma.issue.findUniqueOrThrow({ where: { id: i.id } });
    expect(row.statusId).toBe(ids.todo);
  });

  it('records one move when two people send the same move at the same moment', async () => {
    const s = await setup();
    const p = await project(s);
    const i = await issue(s, p.id);
    const ids = await statusIds(s);
    const before = (await historyOf(i.id)).length;

    const [a, b] = await Promise.all([
      move(s, i.id, ids.todo, undefined, s.owner),
      move(s, i.id, ids.todo, undefined, s.admin.client),
    ]);
    const answers = [a, b];
    // Which request reaches the database first is not ours to choose, so the test fixes only what
    // must hold in every order: someone succeeds, anyone else is told the card changed or finds it
    // already there (a 200 that changed nothing), and exactly one move is on record.
    expect(answers.map((r) => r.status).filter((code) => code === 200).length).toBeGreaterThan(0);
    for (const r of answers) {
      expect([200, 409]).toContain(r.status);
      if (r.status === 409) expect(r.body.code).toBe('ISSUE_CHANGED');
    }

    const history = await historyOf(i.id);
    expect(history).toHaveLength(before + 1);
    expect(history[history.length - 1]).toMatchObject({
      from: { category: 'backlog' },
      to: { category: 'todo' },
    });
    expect(
      await prisma.activityLog.count({ where: { resourceId: i.id, action: 'issue.transitioned' } }),
    ).toBe(1);
    const row = await prisma.issue.findUniqueOrThrow({ where: { id: i.id } });
    expect(row.statusId).toBe(ids.todo);
  });
});

describe('epic on each card', () => {
  it('names the epic of a story and of its subtask, and filters by epic at any depth', async () => {
    const s = await setup();
    const p = await project(s);
    const meta = (await s.owner.get(issuesUrl(s, '/meta')).expect(200)).body.data;
    const epicType = meta.types.find((t: { icon: string }) => t.icon === 'epic');
    const epic = await issue(s, p.id, { title: 'Launch', typeId: epicType.id });
    const story = await issue(s, p.id, { title: 'Story', parentId: epic.id });
    const sub = await issue(s, p.id, { title: 'Subtask', parentId: story.id });
    const loose = await issue(s, p.id, { title: 'Loose' });

    const all = (await s.owner.get(issuesUrl(s, `?projectId=${p.id}&pageSize=50`)).expect(200)).body
      .data.items as { id: string; epic: { id: string; key: string; title: string } | null }[];
    const byId = Object.fromEntries(all.map((i) => [i.id, i.epic]));
    expect(byId[story.id]).toEqual({ id: epic.id, key: epic.key, title: 'Launch' });
    expect(byId[sub.id]).toEqual({ id: epic.id, key: epic.key, title: 'Launch' });
    expect(byId[loose.id]).toBeNull();
    expect(byId[epic.id]).toBeNull();

    const under = (
      await s.owner
        .get(issuesUrl(s, `?projectId=${p.id}&epicId=${epic.id}&pageSize=50`))
        .expect(200)
    ).body.data.items as { id: string }[];
    expect(under.map((i) => i.id).sort()).toEqual([story.id, sub.id].sort());
  });

  it('does not filter by an epic of another workspace', async () => {
    const s = await setup();
    const p = await project(s);
    await issue(s, p.id);
    const other = await signedInClient('other2@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Beta Co');
    const foreignEpic = '00000000-0000-4000-8000-000000000001';
    const res = await other
      .get(`${base(otherOrg.id)}/issues?epicId=${foreignEpic}`)
      .expect(200);
    expect(res.body.data.items).toEqual([]);
  });
});