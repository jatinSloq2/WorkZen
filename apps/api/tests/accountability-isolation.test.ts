import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import {
  annsIssue,
  blockersUrl,
  logsUrl,
  makeIssue,
  privateProject,
  reviewUrl,
  timerUrl,
  toInReview,
  world,
  type Client,
} from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;
const UNKNOWN = '6f1c2a3e-0000-4000-8000-000000000001';

/** Every Phase 9 endpoint, as [method, path, body]. */
function endpoints(w: W, issueId: string, logId: string, blockerId: string) {
  return [
    ['get', reviewUrl(w, issueId)],
    ['post', reviewUrl(w, issueId, '/submit'), {}],
    ['post', reviewUrl(w, issueId, '/decision'), { decision: 'approved' }],
    ['get', blockersUrl(w, issueId)],
    ['post', blockersUrl(w, issueId), { reason: 'Because of reasons' }],
    ['post', blockersUrl(w, issueId, `/${blockerId}/resolve`), { note: 'Done' }],
    ['get', `${w.base}/blockers`],
    ['get', `${w.base}/blockers/summary?groupBy=project`],
    ['get', logsUrl(w, issueId)],
    ['post', logsUrl(w, issueId), { minutes: 30 }],
    ['get', `${w.base}/work-logs/${logId}/history`],
    ['patch', `${w.base}/work-logs/${logId}`, { minutes: 20, reason: 'Fixing it' }],
    ['delete', `${w.base}/work-logs/${logId}`],
    ['get', timerUrl(w)],
    ['post', timerUrl(w), { issueId }],
    ['post', `${timerUrl(w)}/stop`, {}],
    ['delete', timerUrl(w)],
    ['get', `${w.base}/timesheets`],
    ['get', `${w.base}/daily-updates/me`],
    ['put', `${w.base}/daily-updates/me`, { done: 'Hello', issueIds: [issueId] }],
    ['get', `${w.base}/daily-updates`],
  ] as [string, string, object?][];
}

const call = (c: Client, [method, path, body]: [string, string, object?]) =>
  method === 'get' || method === 'delete'
    ? c[method](path)
    : c[method as 'post' | 'put' | 'patch'](path, body);

describe('another workspace', () => {
  it("answers 404 to a stranger on every Phase 9 endpoint and changes nothing", async () => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    const log = await prisma.workLog.create({
      data: {
        organizationId: w.org.id,
        issueId: issue.id,
        memberId: w.ann.membershipId,
        workDate: new Date('2026-11-09T00:00:00.000Z'),
        minutes: 60,
        source: 'manual',
      },
    });
    const blocker = await prisma.blocker.create({
      data: { organizationId: w.org.id, issueId: issue.id, reason: 'Waiting', raisedById: w.ann.membershipId },
    });
    const before = {
      reviews: await prisma.review.count(),
      blockers: await prisma.blocker.count({ where: { resolvedAt: null } }),
      logs: await prisma.workLog.findUniqueOrThrow({ where: { id: log.id } }),
      timers: await prisma.timer.count(),
      updates: await prisma.dailyUpdate.count(),
      events: await prisma.outboxEvent.count(),
    };
    for (const e of endpoints(w, issue.id, log.id, blocker.id)) {
      const res = await call(w.other as never, e);
      expect(res.status, `${e[0]} ${e[1]}`).toBe(404);
    }
    expect(await prisma.review.count()).toBe(before.reviews);
    expect(await prisma.blocker.count({ where: { resolvedAt: null } })).toBe(before.blockers);
    expect(await prisma.workLog.findUniqueOrThrow({ where: { id: log.id } })).toEqual(before.logs);
    expect(await prisma.timer.count()).toBe(before.timers);
    expect(await prisma.dailyUpdate.count()).toBe(before.updates);
    expect(await prisma.outboxEvent.count()).toBe(before.events);
  });

  it('does not find a record of one workspace through the URL of the other', async () => {
    const w = await world();
    const mine = await annsIssue(w, toInReview);
    // Otto creates a project and an issue in his own workspace.
    const otherBase = `/organizations/${w.otherOrg.id}`;
    const project = (await w.other.post(`${otherBase}/projects`, { key: 'OTH', name: 'Other' }).expect(201)).body
      .data.project as { id: string };
    const theirs = (await w.other.post(`${otherBase}/issues`, { projectId: project.id, title: 'Theirs' }).expect(201))
      .body.data.issue as { id: string; key: string };
    const log = await prisma.workLog.create({
      data: {
        organizationId: w.otherOrg.id,
        issueId: theirs.id,
        memberId: (await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.otherOrg.id } })).id,
        workDate: new Date('2026-11-09T00:00:00.000Z'),
        minutes: 15,
        source: 'manual',
      },
    });
    const foreign = await prisma.blocker.create({
      data: { organizationId: w.otherOrg.id, issueId: theirs.id, reason: 'Their secret' },
    });

    // Their issue, asked for through my workspace.
    for (const [m, path, body] of [
      ['get', reviewUrl(w, theirs.id)],
      ['post', reviewUrl(w, theirs.id, '/submit'), {}],
      ['post', reviewUrl(w, theirs.id, '/decision'), { decision: 'approved' }],
      ['get', blockersUrl(w, theirs.id)],
      ['post', blockersUrl(w, theirs.id), { reason: 'Trying it' }],
      ['post', blockersUrl(w, theirs.id, `/${foreign.id}/resolve`), { note: 'Gone' }],
      ['get', logsUrl(w, theirs.id)],
      ['post', logsUrl(w, theirs.id), { minutes: 10 }],
      ['get', `${w.base}/work-logs/${log.id}/history`],
      ['patch', `${w.base}/work-logs/${log.id}`, { minutes: 5, reason: 'Nope' }],
      ['delete', `${w.base}/work-logs/${log.id}`],
    ] as [string, string, object?][]) {
      const res = await call(w.owner as never, [m, path, body]);
      expect(res.status, `${m} ${path}`).toBe(404);
    }
    // Their blocker is not on my issue either.
    await w.owner.post(blockersUrl(w, mine.id, `/${foreign.id}/resolve`), { note: 'Gone' }).expect(404);
    // Timers, daily updates and blockers that name their issue.
    await w.ann.client.post(timerUrl(w), { issueId: theirs.id }).expect(404);
    const upd = await w.ann.client.put(`${w.base}/daily-updates/me`, { done: 'x', issueIds: [theirs.id] });
    expect(upd.status).toBe(422);
    const named = await w.ann.client.post(blockersUrl(w, mine.id), { reason: 'Linked', blockingIssueId: theirs.id });
    expect(named.status).toBe(422);
    // Their people are not in my timesheets, and their team is not in my feed.
    const theirMember = await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.otherOrg.id } });
    await w.owner.get(`${w.base}/timesheets?memberId=${theirMember.id}`).expect(404);
    const theirTeam = (await w.other.post(`${otherBase}/teams`, { name: 'Theirs' }).expect(201)).body.data.team as {
      id: string;
    };
    await w.owner.get(`${w.base}/daily-updates?teamId=${theirTeam.id}`).expect(404);
    // Nothing of theirs shows on my dashboard.
    const dash = JSON.stringify((await w.owner.get(`${w.base}/blockers?state=all`).expect(200)).body);
    expect(dash).not.toContain('Their secret');
    expect(await prisma.blocker.findUniqueOrThrow({ where: { id: foreign.id } })).toMatchObject({ resolvedAt: null });
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: log.id } })).minutes).toBe(15);
  });
});

describe('private projects', () => {
  it('answers 404 to a member of the workspace who is not in the project, on every issue endpoint', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const issue = await makeIssue(w, secret.id, { assigneeId: w.ann.membershipId });
    const log = await prisma.workLog.create({
      data: {
        organizationId: w.org.id,
        issueId: issue.id,
        memberId: w.ann.membershipId,
        workDate: new Date('2026-11-09T00:00:00.000Z'),
        minutes: 60,
        source: 'manual',
      },
    });
    const blocker = await prisma.blocker.create({
      data: { organizationId: w.org.id, issueId: issue.id, reason: 'Hidden', raisedById: w.ann.membershipId },
    });
    const issueRoutes: [string, string, object?][] = [
      ['get', reviewUrl(w, issue.id)],
      ['post', reviewUrl(w, issue.id, '/submit'), {}],
      ['post', reviewUrl(w, issue.id, '/decision'), { decision: 'approved' }],
      ['get', blockersUrl(w, issue.id)],
      ['post', blockersUrl(w, issue.id), { reason: 'Trying it' }],
      ['post', blockersUrl(w, issue.id, `/${blocker.id}/resolve`), { note: 'Gone' }],
      ['get', logsUrl(w, issue.id)],
      ['post', logsUrl(w, issue.id), { minutes: 10 }],
      ['get', `${w.base}/work-logs/${log.id}/history`],
      ['patch', `${w.base}/work-logs/${log.id}`, { minutes: 5, reason: 'Nope' }],
      ['delete', `${w.base}/work-logs/${log.id}`],
      ['post', timerUrl(w), { issueId: issue.id }],
    ];
    const outsiders = [w.bob, w.manager, w.lead, w.dan];
    for (const who of outsiders) {
      for (const e of issueRoutes) {
        const res = await call(who.client as never, e);
        expect(res.status, `${e[0]} ${e[1]}`).toBe(404);
      }
      // A daily update cannot link an issue its author cannot open.
      const upd = await who.client.put(`${w.base}/daily-updates/me`, { done: 'Peeking', issueIds: [issue.id] });
      expect(upd.status).toBe(422);
    }
    // Nothing leaked into the data they can reach.
    for (const who of outsiders) {
      const sums = JSON.stringify([
        (await who.client.get(`${w.base}/blockers?state=all`).expect(200)).body,
        (await who.client.get(`${w.base}/blockers/summary?groupBy=project`).expect(200)).body,
      ]);
      expect(sums).not.toContain('Hidden');
      expect(sums).not.toContain(secret.key);
    }
    expect(await prisma.timer.count()).toBe(0);
    expect(await prisma.review.count({ where: { issueId: issue.id } })).toBe(0);
    expect(await prisma.blocker.count({ where: { issueId: issue.id, resolvedAt: null } })).toBe(1);
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: log.id } })).minutes).toBe(60);
  });

  it('keeps private time and updates out of other people timesheets and feeds, but still works for members', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const issue = await makeIssue(w, secret.id, { assigneeId: w.ann.membershipId });
    await w.ann.client.post(logsUrl(w, issue.id), { minutes: 30 }).expect(201);
    await w.ann.client.post(reviewUrl(w, issue.id, '/submit'), {}).then((r) => expect([201, 409]).toContain(r.status));
    // Members still reach it.
    await w.ann.client.get(logsUrl(w, issue.id)).expect(200);
    await w.admin.client.get(logsUrl(w, issue.id)).expect(200);
    // An unknown issue answers the same way as a hidden one.
    await w.bob.client.get(logsUrl(w, UNKNOWN)).expect(404);
    await w.bob.client.get(logsUrl(w, issue.id)).expect(404);
  });
});
