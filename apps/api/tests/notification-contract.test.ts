import { beforeEach, describe, expect, it } from 'vitest';
import { handleOutboxEvent } from '../src/jobs/outbox';
import { autoStopTimers } from '../src/jobs/timers';
import { prisma } from '../src/lib/prisma';
import {
  annsIssue,
  backdateTimer,
  blockersUrl,
  privateProject,
  reviewUrl,
  timerUrl,
  toInProgress,
  toInReview,
  world,
  type Client,
  type World,
} from './accountability-helpers';
import { resetDatabase } from './helpers';
import { outboxJobs } from './fake-queues';

/**
 * Phase 13B, job 1. The Phase 8B tests wrote the Phase 9 outbox rows by hand. These use the REAL
 * Phase 9 endpoints and the real auto-stop job, then run the worker side over the outbox rows
 * they produced and look at what each person's inbox holds.
 *
 * Who is who (see `world`): Ann is the assignee, the owner is the reporter (the owner creates
 * the issues), Mia manages the project, Dan is in no project.
 */

beforeEach(resetDatabase);

/** Runs the worker side for every event the API handed to the queue. */
async function drain() {
  const ids = outboxJobs.splice(0);
  for (const id of ids) await handleOutboxEvent(id);
}

type Item = { kind: string; summary: string; actor: { name: string } | null; issue: { key: string } | null };
const inboxOf = async (w: World, who: Client) =>
  (await who.get(`${w.base}/notifications?pageSize=50`).expect(200)).body.data.items as Item[];
/** Only the kinds Phase 9 events create, so the status change the same action causes is left out. */
const ofKind = (items: Item[], kind: string) => items.filter((i) => i.kind === kind);

const submit = (w: World, who: Client, issueId: string, body: object = {}) =>
  who.post(reviewUrl(w, issueId, '/submit'), body);
const decide = (w: World, who: Client, issueId: string, body: object) =>
  who.post(reviewUrl(w, issueId, '/decision'), body);

describe('review.requested through the real submit endpoint', () => {
  it('tells the named reviewer, and nobody else and never the person who asked', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await submit(w, w.ann.client, issue.id, { reviewerId: w.manager.membershipId }).then((r) =>
      expect(r.status).toBe(201),
    );
    await drain();

    const mia = ofKind(await inboxOf(w, w.manager.client), 'review');
    expect(mia).toHaveLength(1);
    expect(mia[0]!.summary).toBe('Ann Employee asked you to review this');
    expect(mia[0]!.issue!.key).toBe(issue.key);
    // The actor (Ann) and the reporter (the owner) get no review request: only the reviewer does.
    for (const who of [w.ann.client, w.owner, w.bob.client, w.dan.client, w.lead.client]) {
      expect(ofKind(await inboxOf(w, who), 'review')).toHaveLength(0);
    }
  });

  it('tells nobody when nobody in particular was asked', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await submit(w, w.ann.client, issue.id).then((r) => expect(r.status).toBe(201));
    await drain();
    expect(await prisma.notification.count({ where: { kind: 'review' } })).toBe(0);
  });
});

describe('review.approved and review.changes_requested through the real decision endpoint', () => {
  it('tells the assignee and the reporter about an approval, never the approver', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    await decide(w, w.manager.client, issue.id, { decision: 'approved', comment: 'Looks good' }).then((r) =>
      expect(r.status).toBe(201),
    );
    await drain();

    for (const who of [w.ann.client, w.owner]) {
      const got = ofKind(await inboxOf(w, who), 'review');
      expect(got).toHaveLength(1);
      expect(got[0]!.summary).toBe('Mia Manager approved this');
    }
    expect(ofKind(await inboxOf(w, w.manager.client), 'review')).toHaveLength(0);
    expect(ofKind(await inboxOf(w, w.dan.client), 'review')).toHaveLength(0);
    expect(ofKind(await inboxOf(w, w.bob.client), 'review')).toHaveLength(0);
  });

  it('tells the assignee and the reporter that changes were requested, never the reviewer', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    await decide(w, w.manager.client, issue.id, {
      decision: 'changes_requested',
      comment: 'Fix the footer',
    }).then((r) => expect(r.status).toBe(201));
    await drain();

    for (const who of [w.ann.client, w.owner]) {
      const got = ofKind(await inboxOf(w, who), 'review');
      expect(got).toHaveLength(1);
      expect(got[0]!.summary).toBe('Mia Manager asked for changes');
    }
    expect(ofKind(await inboxOf(w, w.manager.client), 'review')).toHaveLength(0);
  });
});

describe('blocker.raised and blocker.resolved through the real endpoints', () => {
  it('tells the issue people when a blocker is raised, never the person who raised it', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.ann.client.post(blockersUrl(w, issue.id), { reason: 'Waiting for the design' }).expect(201);
    await drain();

    const owner = ofKind(await inboxOf(w, w.owner), 'blocker');
    expect(owner).toHaveLength(1);
    expect(owner[0]!.summary).toBe('Ann Employee raised a blocker');
    expect(ofKind(await inboxOf(w, w.ann.client), 'blocker')).toHaveLength(0);
    expect(ofKind(await inboxOf(w, w.dan.client), 'blocker')).toHaveLength(0);
  });

  it('tells the issue people when it is resolved, never the person who resolved it', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    const raised = await w.ann.client
      .post(blockersUrl(w, issue.id), { reason: 'Waiting for the design' })
      .expect(201);
    await drain();
    await w.manager.client
      .post(blockersUrl(w, issue.id, `/${raised.body.data.blocker.id}/resolve`), { note: 'Design arrived' })
      .expect(200);
    await drain();

    // Ann is the assignee and did not resolve it, so she hears; the manager who resolved it does not.
    const ann = ofKind(await inboxOf(w, w.ann.client), 'blocker');
    expect(ann.map((i) => i.summary)).toEqual(['Mia Manager resolved a blocker']);
    const owner = ofKind(await inboxOf(w, w.owner), 'blocker').map((i) => i.summary).sort();
    expect(owner).toEqual(['Ann Employee raised a blocker', 'Mia Manager resolved a blocker']);
    expect(ofKind(await inboxOf(w, w.manager.client), 'blocker')).toHaveLength(0);
  });
});

describe('timer.autostopped through the real auto-stop job', () => {
  it("tells the timer's owner, and only the owner", async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.ann.client.post(timerUrl(w), { issueId: issue.id }).expect(201);
    await backdateTimer(w.ann.membershipId, 60 * 13);
    const { stopped } = await autoStopTimers();
    expect(stopped).toBe(1);
    await drain();

    const ann = ofKind(await inboxOf(w, w.ann.client), 'timer_autostopped');
    expect(ann).toHaveLength(1);
    expect(ann[0]!.summary).toBe('Your timer was stopped automatically');
    expect(ann[0]!.actor).toBeNull();
    for (const who of [w.owner, w.manager.client, w.bob.client, w.dan.client]) {
      expect(ofKind(await inboxOf(w, who), 'timer_autostopped')).toHaveLength(0);
    }
  });

  it('tells nobody a timer was stopped when the owner can no longer open the project', async () => {
    const w = await world();
    const p = await privateProject(w);
    const issue = await annsIssue(w, toInProgress, {}, p.id);
    await w.ann.client.post(timerUrl(w), { issueId: issue.id }).expect(201);
    await backdateTimer(w.ann.membershipId, 60 * 13);
    await w.owner.delete(`${w.base}/projects/${p.id}/members/${w.ann.membershipId}`).expect(200);
    await autoStopTimers();
    await drain();
    expect(await prisma.notification.count({ where: { memberId: w.ann.membershipId } })).toBe(0);
  });
});

describe('private projects', () => {
  it('gives nothing to a follower who cannot open the project, and still tells those who can', async () => {
    const w = await world();
    const p = await privateProject(w);
    const issue = await annsIssue(w, toInProgress, {}, p.id);
    // Dan is in no project. A stale follow row must not turn into a notification.
    await prisma.issueSubscription.create({
      data: { organizationId: w.org.id, issueId: issue.id, memberId: w.dan.membershipId, reason: 'manual' },
    });
    // The admin can open every project, so the admin can be asked to review.
    await submit(w, w.ann.client, issue.id, { reviewerId: w.admin.membershipId }).then((r) =>
      expect(r.status).toBe(201),
    );
    await w.ann.client.post(blockersUrl(w, issue.id), { reason: 'Stuck' }).expect(201);
    await drain();

    expect(ofKind(await inboxOf(w, w.admin.client), 'review')).toHaveLength(1);
    expect(ofKind(await inboxOf(w, w.owner), 'blocker')).toHaveLength(1);
    expect(await prisma.notification.count({ where: { memberId: w.dan.membershipId } })).toBe(0);
    // Nobody got a notification for someone else's project through a channel either.
    expect(await prisma.notificationDelivery.count({ where: { notification: { memberId: w.dan.membershipId } } })).toBe(0);
  });
});
