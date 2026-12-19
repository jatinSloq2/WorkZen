import { beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNTABILITY_EVENT_TYPES } from '@work/shared';
import { autoStopTimers } from '../src/jobs/timers';
import { prisma } from '../src/lib/prisma';
import {
  annsIssue,
  backdateTimer,
  blockersUrl,
  eventsOf,
  reviewUrl,
  timerUrl,
  toInProgress,
  toInReview,
  world,
} from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

describe('the event contract', () => {
  it('uses exactly the agreed names', () => {
    expect([...ACCOUNTABILITY_EVENT_TYPES].sort()).toEqual(
      [
        'blocker.raised',
        'blocker.resolved',
        'review.approved',
        'review.changes_requested',
        'review.requested',
        'timer.autostopped',
      ].sort(),
    );
  });

  it('review.requested: reviewerIds holds the member asked, actorId is the requesting member', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.ann.client
      .post(reviewUrl(w, issue.id, '/submit'), { reviewerId: w.manager.membershipId })
      .expect(201);
    const [event] = await eventsOf(w, 'review.requested');
    expect(event!.payload).toEqual({
      organizationId: w.org.id,
      issueId: issue.id,
      actorId: w.ann.membershipId,
      reviewerIds: [w.manager.membershipId],
    });
    // Written together with the status change: the move is in the history.
    const moved = await prisma.issueStatusHistory.count({ where: { issueId: issue.id, to: { category: 'in_review' } } });
    expect(moved).toBe(1);
  });

  it('review.requested with nobody in particular has an empty list', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.ann.client.post(reviewUrl(w, issue.id, '/submit'), {}).expect(201);
    const [event] = await eventsOf(w, 'review.requested');
    expect(event!.payload.reviewerIds).toEqual([]);
  });

  it('review.approved and review.changes_requested carry the review id', async () => {
    const w = await world();
    const a = await annsIssue(w, toInReview);
    await w.manager.client.post(reviewUrl(w, a.id, '/decision'), { decision: 'approved' }).expect(201);
    const [approved] = await eventsOf(w, 'review.approved');
    const row = await prisma.review.findFirstOrThrow({ where: { issueId: a.id, decision: 'approved' } });
    expect(approved!.payload).toEqual({
      organizationId: w.org.id,
      issueId: a.id,
      actorId: w.manager.membershipId,
      reviewId: row.id,
    });

    const b = await annsIssue(w, toInReview);
    await w.admin.client
      .post(reviewUrl(w, b.id, '/decision'), { decision: 'changes_requested', comment: 'Please redo' })
      .expect(201);
    const [changes] = await eventsOf(w, 'review.changes_requested');
    const row2 = await prisma.review.findFirstOrThrow({ where: { issueId: b.id, decision: 'changes_requested' } });
    expect(changes!.payload).toEqual({
      organizationId: w.org.id,
      issueId: b.id,
      actorId: w.admin.membershipId,
      reviewId: row2.id,
    });
  });

  it('writes no review event when the decision is refused', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    await w.bob.client.post(reviewUrl(w, issue.id, '/decision'), { decision: 'approved' }).expect(403);
    await w.manager.client.post(reviewUrl(w, issue.id, '/decision'), { decision: 'changes_requested' }).expect(422);
    expect(await eventsOf(w, 'review.approved')).toHaveLength(0);
    expect(await eventsOf(w, 'review.changes_requested')).toHaveLength(0);
  });

  it('blocker.raised and blocker.resolved carry the blocker id', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    const raised = await w.ann.client.post(blockersUrl(w, issue.id), { reason: 'Waiting for design' }).expect(201);
    const id = raised.body.data.blocker.id as string;
    await w.manager.client.post(blockersUrl(w, issue.id, `/${id}/resolve`), { note: 'Arrived' }).expect(200);
    const [r1] = await eventsOf(w, 'blocker.raised');
    const [r2] = await eventsOf(w, 'blocker.resolved');
    expect(r1!.payload).toEqual({
      organizationId: w.org.id,
      issueId: issue.id,
      actorId: w.ann.membershipId,
      blockerId: id,
    });
    expect(r2!.payload).toEqual({
      organizationId: w.org.id,
      issueId: issue.id,
      actorId: w.manager.membershipId,
      blockerId: id,
    });
  });

  it('timer.autostopped carries memberId and workLogId', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await w.ann.client.post(timerUrl(w), { issueId: issue.id }).expect(201);
    await backdateTimer(w.ann.membershipId, 13 * 60);
    await autoStopTimers(new Date());
    const [event] = await eventsOf(w, 'timer.autostopped');
    const log = await prisma.workLog.findFirstOrThrow({ where: { memberId: w.ann.membershipId } });
    expect(event!.payload).toMatchObject({
      organizationId: w.org.id,
      issueId: issue.id,
      memberId: w.ann.membershipId,
      workLogId: log.id,
    });
  });

  it('every event is in the outbox and belongs to its own organization only', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.ann.client.post(blockersUrl(w, issue.id), { reason: 'Waiting for design' }).expect(201);
    const mine = await prisma.outboxEvent.count({ where: { organizationId: w.org.id, type: 'blocker.raised' } });
    const theirs = await prisma.outboxEvent.count({ where: { organizationId: w.otherOrg.id } });
    expect(mine).toBe(1);
    expect(theirs).toBe(0);
  });
});
