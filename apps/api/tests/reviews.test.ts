import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import {
  annsIssue,
  categoryOf,
  eventsOf,
  reviewUrl,
  sleep,
  statusIds,
  toInProgress,
  toInReview,
  transition,
  world,
} from './accountability-helpers';
import { activityActions, resetDatabase } from './helpers';

beforeEach(resetDatabase);

const decide = (w: Awaited<ReturnType<typeof world>>, who: { post: Function }, id: string, body: object) =>
  who.post(reviewUrl(w, id, '/decision'), body);

describe('submit for review', () => {
  it('moves the issue to In Review, records who asked and whom, and shows it in the history', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    const res = await w.ann.client
      .post(reviewUrl(w, issue.id, '/submit'), {
        reviewerId: w.manager.membershipId,
        comment: 'Ready for you',
      })
      .expect(201);
    const review = res.body.data.review;
    expect(review.statusCategory).toBe('in_review');
    expect(review.pending.by.name).toBe('Ann Employee');
    expect(review.pending.reviewer.name).toBe('Mia Manager');
    expect(review.pending.comment).toBe('Ready for you');
    expect(review.history).toHaveLength(1);
    expect(await categoryOf(issue.id)).toBe('in_review');
    expect(await activityActions(w.org.id)).toContain('review.requested');
  });

  it('refuses a viewer, a person who is not shown the issue, and a reviewer who cannot review', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.viewer.client.post(reviewUrl(w, issue.id, '/submit'), {}).expect(403);
    // Vera is a viewer: she cannot be asked to review.
    const bad = await w.ann.client
      .post(reviewUrl(w, issue.id, '/submit'), { reviewerId: w.viewer.membershipId })
      .expect(422);
    expect(bad.body.code).toBe('REVIEWER_INVALID');
    expect(await categoryOf(issue.id)).toBe('in_progress');
  });

  it('is refused when review is switched off for the project', async () => {
    const w = await world();
    await prisma.project.update({ where: { id: w.web.id }, data: { reviewRequired: false } });
    const issue = await annsIssue(w, toInProgress);
    const res = await w.ann.client.post(reviewUrl(w, issue.id, '/submit'), {}).expect(409);
    expect(res.body.code).toBe('REVIEW_NOT_REQUIRED');
  });

  it('writes nothing when the move itself is refused (Backlog cannot jump to In Review)', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await w.ann.client.post(reviewUrl(w, issue.id, '/submit'), {}).expect(409);
    expect(await prisma.review.count({ where: { issueId: issue.id } })).toBe(0);
    expect(await eventsOf(w, 'review.requested')).toHaveLength(0);
    expect(await categoryOf(issue.id)).toBe('backlog');
  });

  it('records only the request when the issue is already In Review', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    await w.ann.client.post(reviewUrl(w, issue.id, '/submit'), {}).expect(201);
    expect(await prisma.review.count({ where: { issueId: issue.id, decision: 'requested' } })).toBe(1);
    expect(await categoryOf(issue.id)).toBe('in_review');
  });
});

describe('who may decide', () => {
  const approvers: [string, (w: Awaited<ReturnType<typeof world>>) => { post: Function }, number][] = [
    ['owner', (w) => w.owner, 201],
    ['admin', (w) => w.admin.client, 201],
    ['manager of the project', (w) => w.manager.client, 201],
    ['team lead of the assignee', (w) => w.lead.client, 201],
    ['employee who is not named', (w) => w.bob.client, 403],
    ['viewer', (w) => w.viewer.client, 403],
  ];

  it.each(approvers)('approval by %s', async (_name, pick, status) => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    const res = await decide(w, pick(w), issue.id, { decision: 'approved', comment: 'Looks good' });
    expect(res.status).toBe(status);
    const rows = await prisma.review.count({ where: { issueId: issue.id, decision: 'approved' } });
    expect(rows).toBe(status === 201 ? 1 : 0);
  });

  it.each(approvers)('changes requested by %s', async (_name, pick, status) => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    const res = await decide(w, pick(w), issue.id, { decision: 'changes_requested', comment: 'Fix the footer' });
    expect(res.status).toBe(status);
    expect(await categoryOf(issue.id)).toBe(status === 201 ? 'in_progress' : 'in_review');
  });

  it('lets an employee decide when named as the reviewer, and not before', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    await w.bob.client.post(reviewUrl(w, issue.id, '/decision'), { decision: 'approved' }).expect(403);
    await w.owner.post(reviewUrl(w, issue.id, '/submit'), { reviewerId: w.bob.membershipId }).expect(201);
    const res = await decide(w, w.bob.client, issue.id, { decision: 'approved', comment: 'Fine' });
    expect(res.status).toBe(201);
    expect(res.body.data.review.history[0].by.name).toBe('Bob Employee');
  });

  it('refuses a manager outside the project and a team lead of another team', async () => {
    const w = await world();
    // Bob is not in Alpha, so Lena leads nobody involved here.
    const bobs = await annsIssue(w, toInReview, { assigneeId: w.bob.membershipId });
    const byLead = await decide(w, w.lead.client, bobs.id, { decision: 'approved' });
    expect(byLead.status).toBe(403);
    // A public project Mia does not belong to: she can open it but not decide in it.
    const ops = (await w.owner.post(`${w.base}/projects`, { key: 'OPS', name: 'Ops' }).expect(201)).body.data
      .project as { id: string };
    const issue = await annsIssue(w, toInReview, { assigneeId: null }, ops.id);
    const byManager = await decide(w, w.manager.client, issue.id, { decision: 'approved' });
    expect(byManager.status).toBe(403);
    expect(await categoryOf(issue.id)).toBe('in_review');
  });

  it('refuses a decision when the issue is not waiting for one', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    const res = await decide(w, w.owner, issue.id, { decision: 'approved' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOT_IN_REVIEW');
  });
});

describe('changes requested', () => {
  it('needs a reason, sends the work back to In Progress and keeps who, when and why', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    const noReason = await decide(w, w.manager.client, issue.id, { decision: 'changes_requested' });
    expect(noReason.status).toBe(422);
    expect(noReason.body.errors.comment).toBeDefined();
    expect(await categoryOf(issue.id)).toBe('in_review');

    const res = await decide(w, w.manager.client, issue.id, {
      decision: 'changes_requested',
      comment: 'The footer is broken',
    });
    expect(res.status).toBe(201);
    const entry = res.body.data.review.history[0];
    expect(entry.kind).toBe('changes_requested');
    expect(entry.by.name).toBe('Mia Manager');
    expect(entry.comment).toBe('The footer is broken');
    expect(new Date(entry.createdAt).getTime()).toBeGreaterThan(0);
    expect(await categoryOf(issue.id)).toBe('in_progress');
    // The reason of the move back is the same text.
    const hist = await prisma.issueStatusHistory.findFirstOrThrow({
      where: { issueId: issue.id, to: { category: 'in_progress' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(hist.reason).toBe('The footer is broken');
  });
});

describe('self-approval', () => {
  it('refuses approving your own work, for every role, unless the project allows it', async () => {
    const w = await world();
    // Ann does the work and is named as reviewer: she still cannot approve it herself.
    const byAnn = await annsIssue(w, toInReview);
    await w.owner.post(reviewUrl(w, byAnn.id, '/submit'), { reviewerId: w.ann.membershipId }).expect(201);
    const refused = await decide(w, w.ann.client, byAnn.id, { decision: 'approved' });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');

    // The owner asked for the review and is now deciding on it.
    const byOwner = await annsIssue(w, toInReview);
    await w.owner.post(reviewUrl(w, byOwner.id, '/submit'), {}).expect(201);
    const ownerRefused = await decide(w, w.owner, byOwner.id, { decision: 'approved' });
    expect(ownerRefused.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');

    // The panel says so too.
    const panel = (await w.ann.client.get(reviewUrl(w, byAnn.id)).expect(200)).body.data.review;
    expect(panel.access.canApprove).toBe(false);
    expect(panel.access.selfApprovalBlocked).toBe(true);
    // Asking for changes on your own work is not an approval.
    await decide(w, w.ann.client, byAnn.id, { decision: 'changes_requested', comment: 'Needs more' }).then((r) =>
      expect(r.status).toBe(201),
    );
  });

  it('can be switched on by an owner or admin only, is audited, and is marked on the approval', async () => {
    const w = await world();
    await w.manager.client
      .patch(`${w.base}/projects/${w.web.id}`, { allowSelfApproval: true })
      .expect(403);
    await w.admin.client
      .patch(`${w.base}/projects/${w.web.id}`, { allowSelfApproval: true })
      .expect(200);
    expect(await activityActions(w.org.id)).toContain('project.self_approval_changed');
    const audit = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'project.self_approval_changed' },
    });
    expect(JSON.stringify(audit.metadata)).toContain('true');

    const issue = await annsIssue(w, toInReview);
    await w.owner.post(reviewUrl(w, issue.id, '/submit'), { reviewerId: w.ann.membershipId }).expect(201);
    const res = await decide(w, w.ann.client, issue.id, { decision: 'approved' });
    expect(res.status).toBe(201);
    expect(res.body.data.review.history[0].selfApproved).toBe(true);
    expect(await prisma.review.count({ where: { issueId: issue.id, selfApproved: true } })).toBe(1);
  });

  it('is off for new projects', async () => {
    const w = await world();
    const p = await prisma.project.findUniqueOrThrow({ where: { id: w.web.id } });
    expect(p.allowSelfApproval).toBe(false);
  });
});

describe('stale approval', () => {
  it('stops counting once the work goes back to In Progress and needs a new approval for Done', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInReview);
    await decide(w, w.manager.client, issue.id, { decision: 'approved', comment: 'Good' }).then((r) =>
      expect(r.status).toBe(201),
    );
    let panel = (await w.owner.get(reviewUrl(w, issue.id)).expect(200)).body.data.review;
    expect(panel.approval).not.toBeNull();
    expect(panel.history[0].stale).toBe(false);

    await sleep(30);
    await transition(w, issue.id, 'in_progress').then((r) => expect(r.status).toBe(200));
    panel = (await w.owner.get(reviewUrl(w, issue.id)).expect(200)).body.data.review;
    expect(panel.approval).toBeNull();
    expect(panel.history.find((h: { kind: string }) => h.kind === 'approved').stale).toBe(true);

    await transition(w, issue.id, 'in_review').then((r) => expect(r.status).toBe(200));
    await transition(w, issue.id, 'testing').then((r) => expect(r.status).toBe(200));
    const refused = await transition(w, issue.id, 'done');
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('APPROVAL_REQUIRED');

    await sleep(30);
    await decide(w, w.manager.client, issue.id, { decision: 'approved' }).then((r) => expect(r.status).toBe(201));
    await transition(w, issue.id, 'done').then((r) => expect(r.status).toBe(200));
    const ids = await statusIds(w);
    expect(ids.done).toBeDefined();
  });
});

describe('review history', () => {
  it('lists every request and decision, newest first, with who and why', async () => {
    const w = await world();
    const issue = await annsIssue(w, toInProgress);
    await w.ann.client.post(reviewUrl(w, issue.id, '/submit'), { comment: 'First try' }).expect(201);
    await decide(w, w.manager.client, issue.id, { decision: 'changes_requested', comment: 'Not yet' });
    await sleep(20);
    await transition(w, issue.id, 'in_review');
    await w.ann.client.post(reviewUrl(w, issue.id, '/submit'), { comment: 'Second try' }).expect(201);
    await decide(w, w.admin.client, issue.id, { decision: 'approved', comment: 'Now fine' });
    const h = (await w.bob.client.get(reviewUrl(w, issue.id)).expect(200)).body.data.review.history;
    expect(h.map((x: { kind: string }) => x.kind)).toEqual([
      'approved',
      'requested',
      'changes_requested',
      'requested',
    ]);
    expect(h.map((x: { by: { name: string } }) => x.by.name)).toEqual([
      'Adam Admin',
      'Ann Employee',
      'Mia Manager',
      'Ann Employee',
    ]);
  });
});
