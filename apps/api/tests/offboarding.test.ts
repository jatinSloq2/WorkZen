import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleOutboxEvent } from '../src/jobs/outbox';
import { prisma } from '../src/lib/prisma';
import { hooks } from '../src/modules/offboarding/offboarding.service';
import { deliverPush } from '../src/modules/notifications/notifications.realtime';
import {
  annsIssue,
  blockersUrl,
  categoryOf,
  eventsOf,
  logsUrl,
  makeIssue,
  privateProject,
  reviewUrl,
  timerUrl,
  toInProgress,
  walk,
  world,
  type Client,
  type World,
} from './accountability-helpers';
import { activityActions, addMember, resetDatabase, signedInClient } from './helpers';
import { outboxJobs } from './fake-queues';

/**
 * Phase 13B: offboarding. Ann is the person who leaves in most tests. She holds two open issues in
 * WEB and one in the private project SEC, owes a review, has raised a blocker, runs a timer, has
 * asked for time off and is on team Alpha.
 */

beforeEach(resetDatabase);

const preview = (w: World, who: Client, memberId: string) =>
  who.get(`${w.base}/members/${memberId}/offboarding`);
const offboard = (w: World, who: Client, memberId: string, body: object = {}) =>
  who.post(`${w.base}/members/${memberId}/offboard`, body);

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

async function drain() {
  for (const id of outboxJobs.splice(0)) await handleOutboxEvent(id);
}

/** Everything Ann holds, built through the real endpoints. */
async function holdings(w: World) {
  const sec = await privateProject(w);
  const a1 = await annsIssue(w, ['todo']);
  const a2 = await annsIssue(w, toInProgress);
  const s1 = await annsIssue(w, [], {}, sec.id);
  // Bob asks Ann for a review.
  const r1 = await makeIssue(w, w.web.id, { assigneeId: w.bob.membershipId });
  await walk(w, r1.id, toInProgress);
  await w.bob.client
    .post(reviewUrl(w, r1.id, '/submit'), { reviewerId: w.ann.membershipId })
    .expect(201);
  await w.ann.client.post(blockersUrl(w, a2.id), { reason: 'Waiting for design' }).expect(201);
  await w.ann.client.post(timerUrl(w), { issueId: a2.id }).expect(201);
  await w.ann.client.post(`${w.base}/time-off`, { startDate: '2027-03-01', endDate: '2027-03-05' }).expect(201);
  await w.ann.client.post(`${w.base}/issues/${a1.id}/comments`, { body: doc('My note') }).expect(201);
  outboxJobs.length = 0;
  return { sec, a1, a2, s1, r1 };
}

const fullChoices = (w: World, sec: { id: string }) => ({
  issues: {
    default: w.bob.membershipId,
    perProject: [{ projectId: sec.id, assigneeId: w.admin.membershipId }],
  },
  reviews: { to: w.manager.membershipId },
});

describe('the preview', () => {
  it('shows what the person holds, grouped and counted', async () => {
    const w = await world();
    const h = await holdings(w);
    const p = (await preview(w, w.owner, w.ann.membershipId).expect(200)).body.data.preview;

    expect(p.member).toMatchObject({ id: w.ann.membershipId, name: 'Ann Employee', role: 'employee' });
    expect(p.issues.total).toBe(3);
    expect(p.issues.projects.map((x: { project: { key: string }; count: number }) => [x.project.key, x.count])).toEqual([
      ['SEC', 1],
      ['WEB', 2],
    ]);
    expect(p.issues.hidden).toBe(0);
    expect(p.reviews).toMatchObject({ total: 1, hidden: 0 });
    expect(p.reviews.items[0]).toMatchObject({ issueId: h.r1.id });
    expect(p.blockers.total).toBe(1);
    expect(p.timer).toMatchObject({ title: 'Some work' });
    expect(p.timeOff).toEqual({ requested: 1, toDecide: 0 });
    expect(p.teams).toEqual([{ id: w.team.id, name: 'Alpha', lead: false }]);
    expect(p.projects).toEqual([]);
    expect(p.sessions).toMatchObject({ otherWorkspaces: 0 });
    expect(p.blockedBy).toEqual([]);
  });

  it('lists the projects a person runs and says they block removal', async () => {
    const w = await world();
    const p = (await preview(w, w.owner, w.manager.membershipId).expect(200)).body.data.preview;
    expect(p.projects).toEqual([{ id: w.web.id, key: 'WEB', name: 'Website', roles: ['manager'] }]);
    expect(p.blockedBy[0]).toContain('owns or manages');
  });

  it('counts what a team lead and an admin would decide', async () => {
    const w = await world();
    await w.ann.client.post(`${w.base}/time-off`, { startDate: '2027-03-01', endDate: '2027-03-05' }).expect(201);
    const lead = (await preview(w, w.owner, w.lead.membershipId).expect(200)).body.data.preview;
    expect(lead.timeOff.toDecide).toBe(1); // Lena leads Alpha, where Ann is
    const manager = (await preview(w, w.owner, w.manager.membershipId).expect(200)).body.data.preview;
    expect(manager.timeOff.toDecide).toBe(0);
  });

  it('is for owners and admins, and never for the wrong target', async () => {
    const w = await world();
    for (const who of [w.manager, w.lead, w.ann, w.viewer]) {
      await preview(w, who.client, w.bob.membershipId).expect(403);
    }
    await preview(w, w.admin.client, w.bob.membershipId).expect(200);
    await preview(w, w.admin.client, w.admin.membershipId).expect(403); // yourself
    await preview(w, w.admin.client, (await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.org.id, role: 'owner' } })).id).expect(403);
  });
});

describe('offboarding', () => {
  it('hands everything over, removes the person and writes it all down', async () => {
    const w = await world();
    const h = await holdings(w);
    const before = await categoryOf(h.a2.id);
    const res = await offboard(w, w.owner, w.ann.membershipId, fullChoices(w, h.sec)).expect(200);
    expect(res.body.data.result).toMatchObject({
      memberId: w.ann.membershipId,
      counts: {
        issuesReassigned: 3,
        issuesUnassigned: 0,
        reviewsReassigned: 1,
        projectsHandedOver: 0,
        timerStopped: true,
        timeOffCancelled: 1,
        teamsLeft: 1,
      },
    });
    expect(res.body.data.result.counts.sessionsRevoked).toBeGreaterThanOrEqual(1);

    // The work moved, and no status changed.
    const owners = await prisma.issue.findMany({
      where: { id: { in: [h.a1.id, h.a2.id, h.s1.id] } },
      select: { id: true, assigneeId: true },
    });
    const by = Object.fromEntries(owners.map((o) => [o.id, o.assigneeId]));
    expect(by).toEqual({
      [h.a1.id]: w.bob.membershipId,
      [h.a2.id]: w.bob.membershipId,
      [h.s1.id]: w.admin.membershipId,
    });
    expect(await categoryOf(h.a2.id)).toBe(before);

    // The review request was passed on, naming who asked.
    const asked = await prisma.review.findFirstOrThrow({
      where: { issueId: h.r1.id, reviewerId: w.manager.membershipId },
    });
    expect(asked).toMatchObject({ decision: 'requested' });
    expect((await eventsOf(w, 'review.requested')).at(-1)!.payload.reviewerIds).toEqual([w.manager.membershipId]);

    // Their timer became a log that needs a look; the blocker and the comment stay.
    expect(await prisma.timer.count({ where: { organizationId: w.org.id } })).toBe(0);
    const log = await prisma.workLog.findFirstOrThrow({ where: { issueId: h.a2.id } });
    expect(log).toMatchObject({ needsReview: true, source: 'timer' });
    expect(await prisma.blocker.count({ where: { issueId: h.a2.id, resolvedAt: null } })).toBe(1);
    expect(await prisma.comment.count({ where: { issueId: h.a1.id } })).toBe(1);
    expect(await prisma.timeOffEntry.count({ where: { organizationId: w.org.id } })).toBe(0);
    expect(await prisma.teamMember.count({ where: { teamId: w.team.id, memberId: w.ann.membershipId } })).toBe(0);

    // One summary entry, plus what the reused code writes.
    const actions = await activityActions(w.org.id);
    expect(actions.filter((a) => a === 'issue.assigned').length).toBeGreaterThanOrEqual(3);
    for (const a of [
      'member.offboarded',
      'member.removed',
      'review.requested',
      'timer.autostopped',
      'time_off.cancelled',
      'team.member_removed',
    ]) {
      expect(actions).toContain(a);
    }
    expect(actions.filter((a) => a === 'member.offboarded')).toHaveLength(1);
    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'member.offboarded' },
    });
    expect(entry.actorId).toBeTruthy();
    expect(JSON.stringify(entry.metadata)).not.toMatch(/token|secret|hash/i);
  });

  it('tells the new people, never the person who did it', async () => {
    const w = await world();
    const h = await holdings(w);
    await offboard(w, w.owner, w.ann.membershipId, fullChoices(w, h.sec)).expect(200);
    await drain();
    const kinds = async (memberId: string) =>
      (await prisma.notification.findMany({ where: { memberId } })).map((n) => n.kind).sort();
    expect(await kinds(w.bob.membershipId)).toContain('assignment');
    expect((await kinds(w.bob.membershipId)).filter((k) => k === 'assignment')).toHaveLength(2);
    expect(await kinds(w.admin.membershipId)).toContain('assignment');
    expect(await kinds(w.manager.membershipId)).toContain('review');
    const owner = await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.org.id, role: 'owner' } });
    expect((await kinds(owner.id)).filter((k) => k === 'assignment' || k === 'review')).toEqual([]);
  });

  it('can leave issues unassigned, per project or for all', async () => {
    const w = await world();
    const h = await holdings(w);
    await offboard(w, w.owner, w.ann.membershipId, {
      issues: { default: null, perProject: [{ projectId: h.sec.id, assigneeId: w.admin.membershipId }] },
      reviews: { to: 'project_manager' },
    }).expect(200);
    const rows = await prisma.issue.findMany({ where: { id: { in: [h.a1.id, h.a2.id, h.s1.id] } } });
    expect(Object.fromEntries(rows.map((r) => [r.id, r.assigneeId]))).toEqual({
      [h.a1.id]: null,
      [h.a2.id]: null,
      [h.s1.id]: w.admin.membershipId,
    });
    // 'project_manager' is Mia, who manages WEB.
    expect(await prisma.review.count({ where: { issueId: h.r1.id, reviewerId: w.manager.membershipId } })).toBe(1);
  });

  it('asks for a choice, and checks it, before it changes anything', async () => {
    const w = await world();
    const h = await holdings(w);
    const ann = w.ann.membershipId;

    const none = await offboard(w, w.owner, ann, { reviews: { to: w.manager.membershipId } });
    expect(none.status).toBe(422);
    expect(none.body.code).toBe('CHOICE_REQUIRED');
    const noReview = await offboard(w, w.owner, ann, { issues: { default: null, perProject: [] } });
    expect(noReview.status).toBe(422);
    // Bob cannot open the private project, so he cannot take its issue.
    const hidden = await offboard(w, w.owner, ann, {
      issues: { default: w.bob.membershipId, perProject: [] },
      reviews: { to: w.manager.membershipId },
    });
    expect(hidden.status).toBeGreaterThanOrEqual(400);
    // Ann cannot be handed her own work.
    const self = await offboard(w, w.owner, ann, {
      issues: { default: ann, perProject: [] },
      reviews: { to: w.manager.membershipId },
    });
    expect(self.status).toBeGreaterThanOrEqual(400);

    expect(await prisma.organizationMember.count({ where: { id: ann } })).toBe(1);
    expect(await prisma.issue.count({ where: { assigneeId: ann } })).toBe(3);
    expect(await activityActions(w.org.id)).not.toContain('member.offboarded');
    expect(h.sec.id).toBeTruthy();
  });

  it('refuses while the person owns or manages a project, until each has a new runner', async () => {
    const w = await world();
    const refused = await offboard(w, w.owner, w.manager.membershipId);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('MEMBER_RUNS_PROJECTS');
    expect(refused.body.message).toContain('WEB');

    // A runner must be someone who can run projects.
    await offboard(w, w.owner, w.manager.membershipId, {
      projects: [{ projectId: w.web.id, newRunnerId: w.bob.membershipId }],
    }).expect(422);

    const ok = await offboard(w, w.owner, w.manager.membershipId, {
      projects: [{ projectId: w.web.id, newRunnerId: w.admin.membershipId }],
    }).expect(200);
    expect(ok.body.data.result.counts.projectsHandedOver).toBe(1);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: w.web.id } })).managerId).toBe(w.admin.membershipId);
    expect(await prisma.project.count({ where: { organizationId: w.org.id, OR: [{ ownerId: w.manager.membershipId }, { managerId: w.manager.membershipId }] } })).toBe(0);
    expect(await activityActions(w.org.id)).toContain('project.updated');
  });

  it('ends a team lead role', async () => {
    const w = await world();
    await offboard(w, w.owner, w.lead.membershipId).expect(200);
    expect(await prisma.teamMember.count({ where: { teamId: w.team.id, role: 'lead' } })).toBe(0);
    expect(await prisma.teamMember.count({ where: { teamId: w.team.id, memberId: w.ann.membershipId } })).toBe(1);
  });

  it('leaves time off the person would decide to whoever decides it at that moment', async () => {
    const w = await world();
    const entry = (await w.ann.client.post(`${w.base}/time-off`, { startDate: '2027-03-01', endDate: '2027-03-05' }).expect(201)).body.data.entry;
    // Lena leads Alpha and would decide Ann's request. After she leaves the admin still can.
    await offboard(w, w.owner, w.lead.membershipId).expect(200);
    await w.lead.client.post(`${w.base}/time-off/${entry.id}/decision`, { decision: 'approved' }).expect(401); // their only workspace, so the sign-in is gone too
    await w.admin.client.post(`${w.base}/time-off/${entry.id}/decision`, { decision: 'approved' }).expect(200);
  });
});

describe('after offboarding', () => {
  it('shuts the person out and sends them nothing, but keeps what they wrote', async () => {
    const w = await world();
    const h = await holdings(w);
    // Something was already on its way to Ann.
    await w.owner.post(`${w.base}/issues/${h.a1.id}/comments`, { body: doc('Ann, look') }).expect(201);
    await drain();
    const note = await prisma.notification.findFirstOrThrow({ where: { memberId: w.ann.membershipId } });
    await offboard(w, w.owner, w.ann.membershipId, fullChoices(w, h.sec)).expect(200);

    // No way back into this workspace; the session is gone because it was their only workspace.
    await w.ann.client.get(`${w.base}/projects`).expect(401);
    await w.ann.client.get(`/organizations/${w.org.id}/notifications`).expect(401);
    expect(await prisma.session.count({ where: { user: { email: 'ann@example.com' }, revokedAt: null } })).toBe(0);
    expect(await prisma.user.count({ where: { email: 'ann@example.com' } })).toBe(1); // the account stays

    // Nothing left to send: rows, queued emails and pushes all go with the membership.
    expect(await prisma.notification.count({ where: { memberId: w.ann.membershipId } })).toBe(0);
    expect(await prisma.notificationDelivery.count({ where: { notificationId: note.id } })).toBe(0);
    const emitted: unknown[] = [];
    const io = { to: () => ({ emit: (...args: unknown[]) => void emitted.push(args) }) };
    await deliverPush(io, {
      organizationId: w.org.id,
      memberId: w.ann.membershipId,
      userId: w.ann.userId,
      notificationId: note.id,
    });
    expect(emitted).toEqual([]);

    // Their words and their time stay (as "former member", like any removed person).
    expect(await prisma.comment.count({ where: { issueId: h.a1.id } })).toBe(2);
    expect(await prisma.workLog.count({ where: { issueId: h.a2.id } })).toBe(1);
  });

  it('keeps the sessions of someone who still belongs to another workspace', async () => {
    const w = await world();
    const eve = await signedInClient('eve@example.com', 'Eve Elsewhere');
    await addMember(w.owner, w.org.id, 'eve@example.com', 'employee', 'Eve Elsewhere', eve);
    const eveMember = await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.org.id, user: { email: 'eve@example.com' } } });
    // Eve also belongs to Other Co.
    await addMember(w.other, w.otherOrg.id, 'eve@example.com', 'employee', 'Eve Elsewhere', eve);

    const p = (await preview(w, w.owner, eveMember.id).expect(200)).body.data.preview;
    expect(p.sessions.otherWorkspaces).toBe(1);
    const res = await offboard(w, w.owner, eveMember.id).expect(200);
    expect(res.body.data.result.counts.sessionsRevoked).toBe(0);
    await eve.get(`${w.base}/projects`).expect(404);
    await eve.get(`/organizations/${w.otherOrg.id}`).expect(200);
  });

  it('is safe to run twice: the second time is a plain 404 and nothing is done again', async () => {
    const w = await world();
    const h = await holdings(w);
    await offboard(w, w.owner, w.ann.membershipId, fullChoices(w, h.sec)).expect(200);
    const events = (await eventsOf(w, 'issue.assigned')).length;
    const again = await offboard(w, w.owner, w.ann.membershipId, fullChoices(w, h.sec));
    expect(again.status).toBe(404);
    expect(again.body.code).toBe('MEMBER_NOT_FOUND');
    await preview(w, w.owner, w.ann.membershipId).expect(404);
    expect((await eventsOf(w, 'issue.assigned')).length).toBe(events);
    expect((await activityActions(w.org.id)).filter((a) => a === 'member.offboarded')).toHaveLength(1);
  });
});

describe('who may offboard whom', () => {
  it('lets only the owner offboard an admin, and nobody the owner or themselves', async () => {
    const w = await world();
    const admin2 = await addMember(w.owner, w.org.id, 'admin2@example.com', 'admin', 'Ada Admin');
    const ownerMember = await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.org.id, role: 'owner' } });

    expect((await offboard(w, w.admin.client, admin2.membershipId)).status).toBe(403);
    expect((await offboard(w, w.admin.client, ownerMember.id)).status).toBe(403);
    const self = await offboard(w, w.owner, ownerMember.id);
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('OFFBOARD_SELF');
    expect((await offboard(w, w.admin.client, w.admin.membershipId)).body.code).toBe('OFFBOARD_SELF');
    for (const who of [w.manager, w.lead, w.ann, w.viewer]) {
      await offboard(w, who.client, w.bob.membershipId).expect(403);
    }
    expect(await prisma.organizationMember.count({ where: { organizationId: w.org.id } })).toBe(9);

    await offboard(w, w.owner, admin2.membershipId).expect(200);
    expect(await prisma.organizationMember.count({ where: { organizationId: w.org.id, role: 'owner' } })).toBe(1);
  });
});

describe('one transaction', () => {
  it('undoes everything when it fails after the hand-over', async () => {
    const w = await world();
    const h = await holdings(w);
    const assignedBefore = (await eventsOf(w, 'issue.assigned')).length;
    const spy = vi.spyOn(hooks, 'beforeRemoval').mockRejectedValueOnce(new Error('boom'));
    const res = await offboard(w, w.owner, w.ann.membershipId, fullChoices(w, h.sec));
    expect(res.status).toBe(500);
    spy.mockRestore();

    expect(await prisma.organizationMember.count({ where: { id: w.ann.membershipId } })).toBe(1);
    expect(await prisma.issue.count({ where: { assigneeId: w.ann.membershipId } })).toBe(3);
    expect(await prisma.timer.count({ where: { memberId: w.ann.membershipId } })).toBe(1);
    expect(await prisma.workLog.count({ where: { issueId: h.a2.id } })).toBe(0);
    expect(await prisma.timeOffEntry.count({ where: { memberId: w.ann.membershipId } })).toBe(1);
    expect(await prisma.review.count({ where: { issueId: h.r1.id, reviewerId: w.manager.membershipId } })).toBe(0);
    expect(await prisma.session.count({ where: { user: { email: 'ann@example.com' }, revokedAt: null } })).toBe(1);
    const actions = await activityActions(w.org.id);
    expect(actions).not.toContain('member.offboarded');
    expect(actions).not.toContain('member.removed');
    expect(await eventsOf(w, 'issue.assigned')).toHaveLength(assignedBefore); // nothing new was recorded
    expect(logsUrl(w, h.a2.id)).toBeTruthy();
  });
});

describe('another organization', () => {
  it('can neither see nor change any of it', async () => {
    const w = await world();
    for (const path of [
      `/organizations/${w.org.id}/members/${w.ann.membershipId}/offboarding`,
      `/organizations/${w.otherOrg.id}/members/${w.ann.membershipId}/offboarding`,
    ]) {
      expect((await w.other.get(path)).status).toBe(404);
    }
    for (const path of [
      `/organizations/${w.org.id}/members/${w.ann.membershipId}/offboard`,
      `/organizations/${w.otherOrg.id}/members/${w.ann.membershipId}/offboard`,
    ]) {
      expect((await w.other.post(path, {})).status).toBe(404);
    }
    // And our owner cannot reach into theirs.
    const theirs = await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.otherOrg.id, role: 'owner' } });
    expect((await preview(w, w.owner, theirs.id)).status).toBe(404);
    expect(await prisma.organizationMember.count({ where: { id: w.ann.membershipId } })).toBe(1);
  });
});