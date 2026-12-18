import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import {
  annsIssue,
  blockersUrl,
  categoryOf,
  makeIssue,
  privateProject,
  toInProgress,
  transition,
  world,
} from './accountability-helpers';
import { activityActions, resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;
const raise = (w: W, who: { post: Function }, issueId: string, reason = 'Waiting for the design') =>
  who.post(blockersUrl(w, issueId), { reason });

describe('raise and resolve', () => {
  it('raises a blocker, derives the blocked flag and shows who raised it', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    const res = await raise(w, w.ann.client, issue.id).then((r) => r);
    expect(res.status).toBe(201);
    expect(res.body.data.blocker.raisedBy.name).toBe('Ann Employee');
    const list = (await w.bob.client.get(blockersUrl(w, issue.id)).expect(200)).body.data;
    expect(list.blocked).toBe(true);
    expect(list.openCount).toBe(1);
    expect(await activityActions(w.org.id)).toContain('blocker.raised');
  });

  it('needs a reason, and a viewer cannot raise', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.ann.client.post(blockersUrl(w, issue.id), { reason: 'x' }).expect(422);
    await raise(w, w.viewer.client, issue.id).then((r) => expect(r.status).toBe(403));
    await w.viewer.client.get(blockersUrl(w, issue.id)).expect(200);
  });

  it('an issue cannot block itself, and the blocking issue must be one the person can open', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.ann.client
      .post(blockersUrl(w, issue.id), { reason: 'Self block', blockingIssueId: issue.id })
      .expect(422);
    const secret = await privateProject(w);
    const hidden = await makeIssue(w, secret.id);
    await w.bob.client
      .post(blockersUrl(w, issue.id), { reason: 'Hidden one', blockingIssueId: hidden.id })
      .expect(422);
    const open = await makeIssue(w, w.web.id);
    const ok = await w.bob.client
      .post(blockersUrl(w, issue.id), { reason: 'Other work', blockingIssueId: open.id })
      .expect(201);
    expect(ok.body.data.blocker.blockingIssue.id).toBe(open.id);
  });

  it('is resolved by the raiser, the assignee, the project manager or an admin, with a note', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    const raisedByBob = (await raise(w, w.bob.client, issue.id)).body.data.blocker.id as string;
    const url = (id: string) => blockersUrl(w, issue.id, `/${id}/resolve`);
    // A viewer never can, and the note is required.
    await w.viewer.client.post(url(raisedByBob), { note: 'Done' }).expect(403);
    await w.owner.post(url(raisedByBob), {}).expect(422);
    // A person who is neither raiser nor assignee cannot.
    await w.dan.client.post(url(raisedByBob), { note: 'Done' }).expect(403);
    await w.lead.client.post(url(raisedByBob), { note: 'Done' }).expect(403);
    // The assignee can.
    const res = await w.ann.client.post(url(raisedByBob), { note: 'Design arrived' }).expect(200);
    expect(res.body.data.blocker.resolvedBy.name).toBe('Ann Employee');
    expect(res.body.data.blocker.resolutionNote).toBe('Design arrived');
    // A second resolve is refused.
    const again = await w.ann.client.post(url(raisedByBob), { note: 'Again' });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('BLOCKER_RESOLVED');

    for (const who of [w.manager.client, w.admin.client, w.owner, w.bob.client]) {
      const id = (await raise(w, who === w.bob.client ? w.bob.client : w.ann.client, issue.id)).body.data.blocker
        .id as string;
      await who.post(url(id), { note: 'Sorted' }).expect(200);
    }
    expect(await activityActions(w.org.id)).toContain('blocker.resolved');
    expect((await w.owner.get(blockersUrl(w, issue.id)).expect(200)).body.data.blocked).toBe(false);
  });
});

describe('blocked issues and moves', () => {
  it('stops forward moves, allows backward ones, and lets go once resolved', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    const blocker = (await raise(w, w.ann.client, issue.id)).body.data.blocker.id as string;

    const forward = await transition(w, issue.id, 'in_review');
    expect(forward.status).toBe(409);
    expect(forward.body.code).toBe('ISSUE_BLOCKED');
    expect(await categoryOf(issue.id)).toBe('in_progress');

    await transition(w, issue.id, 'todo').then((r) => expect(r.status).toBe(200));
    await transition(w, issue.id, 'in_progress').then((r) => {
      // Back to In Progress is a forward move from To Do, so it is refused while blocked.
      expect(r.status).toBe(409);
    });
    await w.ann.client.post(blockersUrl(w, issue.id, `/${blocker}/resolve`), { note: 'Fixed' }).expect(200);
    await transition(w, issue.id, 'in_progress').then((r) => expect(r.status).toBe(200));
    await transition(w, issue.id, 'in_review').then((r) => expect(r.status).toBe(200));
  });

  it('also stops "submit for review"', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await raise(w, w.ann.client, issue.id);
    const res = await w.ann.client.post(`${w.base}/issues/${issue.id}/reviews/submit`, {});
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ISSUE_BLOCKED');
    expect(await prisma.review.count({ where: { issueId: issue.id } })).toBe(0);
  });
});

describe('dashboard', () => {
  async function two(w: W) {
    const zeta = (await w.owner.post(`${w.base}/projects`, { key: 'ZED', name: 'Zeta' }).expect(201)).body.data
      .project as { id: string };
    const alpha = (await w.owner.post(`${w.base}/projects`, { key: 'ALP', name: 'Alpha' }).expect(201)).body.data
      .project as { id: string };
    const a = await makeIssue(w, zeta.id, { assigneeId: null });
    const b = await makeIssue(w, alpha.id, { assigneeId: null });
    const c = await annsIssue(w, toInProgress);
    for (const i of [a, b, c]) await raise(w, w.owner, i.id).then((r) => expect(r.status).toBe(201));
    // A second blocker on the first issue, raised long ago.
    const old = (await raise(w, w.owner, a.id, 'Waiting for legal')).body.data.blocker.id as string;
    await prisma.blocker.update({
      where: { id: old },
      data: { raisedAt: new Date(Date.now() - 5 * 86_400_000) },
    });
    return { zeta, alpha, a, b, c };
  }

  it('groups by project in alphabetical order, never by count', async () => {
    const w = await world();
    await two(w);
    const res = await w.owner.get(`${w.base}/blockers/summary?groupBy=project`).expect(200);
    const labels = res.body.data.groups.map((g: { label: string }) => g.label);
    expect(labels).toEqual([...labels].sort((x, y) => x.localeCompare(y)));
    expect(res.body.data.openTotal).toBe(4);
    const zeta = res.body.data.groups.find((g: { label: string }) => g.label.startsWith('Zeta'));
    expect(zeta.openCount).toBe(2);
    expect(zeta.oldestAgeHours).toBeGreaterThanOrEqual(119);
  });

  it('groups by person (the assignee of the blocked issue) and filters by age and project', async () => {
    const w = await world();
    const { zeta } = await two(w);
    const people = (await w.owner.get(`${w.base}/blockers/summary?groupBy=person`).expect(200)).body.data;
    expect(people.groups.map((g: { label: string }) => g.label)).toEqual(['Ann Employee', 'Unassigned']);

    const old = (await w.owner.get(`${w.base}/blockers?minAgeDays=3`).expect(200)).body.data;
    expect(old.total).toBe(1);
    expect(old.items[0].reason).toBe('Waiting for legal');
    expect(old.items[0].ageHours).toBeGreaterThanOrEqual(119);

    const inZeta = (await w.owner.get(`${w.base}/blockers?projectId=${zeta.id}`).expect(200)).body.data;
    expect(inZeta.total).toBe(2);
    const byAnn = (await w.owner.get(`${w.base}/blockers?assigneeId=${w.ann.membershipId}`).expect(200)).body.data;
    expect(byAnn.total).toBe(1);
    await w.owner.get(`${w.base}/blockers?minAgeDays=abc`).expect(422);
  });

  it('shows resolved blockers on request', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    const id = (await raise(w, w.owner, issue.id)).body.data.blocker.id as string;
    await w.owner.post(blockersUrl(w, issue.id, `/${id}/resolve`), { note: 'Done' }).expect(200);
    expect((await w.owner.get(`${w.base}/blockers`).expect(200)).body.data.total).toBe(0);
    expect((await w.owner.get(`${w.base}/blockers?state=resolved`).expect(200)).body.data.total).toBe(1);
    expect((await w.owner.get(`${w.base}/blockers?state=all`).expect(200)).body.data.total).toBe(1);
  });

  it('hides blockers of private projects from people who are not in them', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const issue = await makeIssue(w, secret.id, { assigneeId: w.ann.membershipId });
    await raise(w, w.owner, issue.id, 'Secret blocker').then((r) => expect(r.status).toBe(201));
    const open = await annsIssue(w, toInProgress);
    await raise(w, w.owner, open.id, 'Open blocker');

    const totals = async (who: { get: Function }) => ({
      list: (await who.get(`${w.base}/blockers`).expect(200)).body.data.total as number,
      sum: (await who.get(`${w.base}/blockers/summary?groupBy=project`).expect(200)).body.data.openTotal as number,
    });
    expect(await totals(w.owner)).toEqual({ list: 2, sum: 2 });
    expect(await totals(w.admin.client)).toEqual({ list: 2, sum: 2 });
    expect(await totals(w.ann.client)).toEqual({ list: 2, sum: 2 });
    for (const who of [w.bob.client, w.manager.client, w.lead.client, w.dan.client, w.viewer.client]) {
      expect(await totals(who)).toEqual({ list: 1, sum: 1 });
      const body = JSON.stringify((await who.get(`${w.base}/blockers?state=all`).expect(200)).body);
      expect(body).not.toContain('Secret blocker');
    }
    // Drilling into the project by id does not open it either.
    const drill = (await w.bob.client.get(`${w.base}/blockers?projectId=${secret.id}`).expect(200)).body.data;
    expect(drill.total).toBe(0);
  });

  it('keeps archived projects out of the dashboard unless asked for by project', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await raise(w, w.owner, issue.id);
    await w.owner.post(`${w.base}/projects/${w.web.id}/archive`).expect(200);
    expect((await w.owner.get(`${w.base}/blockers`).expect(200)).body.data.total).toBe(0);
    expect((await w.owner.get(`${w.base}/blockers?projectId=${w.web.id}`).expect(200)).body.data.total).toBe(1);
  });
});
