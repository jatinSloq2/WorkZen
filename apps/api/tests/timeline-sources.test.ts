import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import {
  annsIssue,
  blockersUrl,
  makeIssue,
  privateProject,
  reviewUrl,
  toInProgress,
  world,
} from './accountability-helpers';
import { activityActions, resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;
type Entry = {
  id: string;
  kind: string;
  at: string;
  actor: { name: string } | null;
  summary: string | null;
  decision?: string;
  note?: string | null;
  blockedBy?: { key: string } | null;
};
type Page = { items: Entry[]; total: number };

const timeline = async (w: W, who: W['ann']['client'], issueId: string, query = '') =>
  (await who.get(`${w.base}/issues/${issueId}/timeline${query}`).expect(200)).body.data as Page;

/** Ann's issue: a blocker raised and resolved, a review asked for and approved. */
async function story(w: W) {
  const issue = await annsIssue(w, toInProgress);
  const other = await makeIssue(w, w.web.id);
  const blocker = (
    await w.bob.client
      .post(blockersUrl(w, issue.id), { reason: 'Waiting for the design', blockingIssueId: other.id })
      .expect(201)
  ).body.data.blocker as { id: string };
  await w.ann.client
    .post(blockersUrl(w, issue.id, `/${blocker.id}/resolve`), { note: 'Design arrived' })
    .expect(200);
  await w.ann.client.post(reviewUrl(w, issue.id, '/submit'), { reviewerId: w.manager.membershipId }).expect(201);
  await w.manager.client
    .post(reviewUrl(w, issue.id, '/decision'), { decision: 'approved', comment: 'Looks good' })
    .expect(201);
  return { issue, other };
}

describe('review decisions and blockers on the timeline', () => {
  it('shows each blocker as raised and resolved, with who, when and the text', async () => {
    const w = await world();
    const { issue, other } = await story(w);
    const page = await timeline(w, w.owner, issue.id, '?kinds=blocker&order=asc');
    expect(page.total).toBe(2);
    const [raised, resolved] = page.items;
    expect(raised).toMatchObject({
      kind: 'blocker',
      decision: 'raised',
      note: 'Waiting for the design',
      actor: { name: 'Bob Employee' },
    });
    expect(raised!.blockedBy?.key).toBe(other.key);
    expect(resolved).toMatchObject({
      kind: 'blocker',
      decision: 'resolved',
      note: 'Design arrived',
      actor: { name: 'Ann Employee' },
    });
    expect(Date.parse(resolved!.at)).toBeGreaterThanOrEqual(Date.parse(raised!.at));
  });

  it('shows review requests and decisions with who, the decision and the comment', async () => {
    const w = await world();
    const { issue } = await story(w);
    const page = await timeline(w, w.owner, issue.id, '?kinds=review&order=asc');
    expect(page.items.map((e) => [e.decision, e.actor?.name, e.note ?? null])).toEqual([
      ['requested', 'Ann Employee', null],
      ['approved', 'Mia Manager', 'Looks good'],
    ]);
    expect(page.items[0]!.summary).toContain('Mia Manager');
  });

  it('lists every fact once: no blocker or review entry also comes from the activity log', async () => {
    const w = await world();
    const { issue } = await story(w);
    // The audit log does hold these actions...
    const actions = await activityActions(w.org.id);
    for (const a of ['blocker.raised', 'blocker.resolved', 'review.requested', 'review.approved']) {
      expect(actions).toContain(a);
    }
    // ...and the activity and field kinds never show them.
    const activity = await timeline(w, w.owner, issue.id, '?kinds=activity,field');
    expect(activity.items.filter((e) => /blocker|review/i.test(e.summary ?? ''))).toEqual([]);

    const all = await timeline(w, w.owner, issue.id, '?pageSize=50');
    const ids = all.items.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(all.items.filter((e) => e.kind === 'blocker')).toHaveLength(2);
    expect(all.items.filter((e) => e.kind === 'review')).toHaveLength(2);
    expect(all.total).toBe(all.items.length);
  });

  it('pages exactly across all sources, in both directions, with no gap and no repeat', async () => {
    const w = await world();
    const { issue } = await story(w);
    for (const order of ['asc', 'desc'] as const) {
      const full = await timeline(w, w.owner, issue.id, `?order=${order}&pageSize=50`);
      const seen: string[] = [];
      for (let page = 1; page <= Math.ceil(full.total / 2); page += 1) {
        const p = await timeline(w, w.owner, issue.id, `?order=${order}&pageSize=2&page=${page}`);
        expect(p.total).toBe(full.total);
        seen.push(...p.items.map((e) => e.id));
      }
      expect(seen).toEqual(full.items.map((e) => e.id));
      expect(new Set(seen).size).toBe(seen.length);
    }
  });

  it('can be filtered by the two new kinds and by none', async () => {
    const w = await world();
    const { issue } = await story(w);
    const only = await timeline(w, w.owner, issue.id, '?kinds=review,blocker&pageSize=50');
    expect(new Set(only.items.map((e) => e.kind))).toEqual(new Set(['review', 'blocker']));
    expect(only.total).toBe(4);
    // An unknown kind is refused, as before.
    await w.owner.get(`${w.base}/issues/${issue.id}/timeline?kinds=nonsense`).expect(422);
  });
});

describe('visibility', () => {
  it('names the blocking issue only to people who may open it', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const hidden = await makeIssue(w, secret.id);
    const issue = await annsIssue(w, toInProgress);
    // Ann is a member of the private project, so she may name its issue as the blocker.
    await w.ann.client
      .post(blockersUrl(w, issue.id), { reason: 'Needs the secret work', blockingIssueId: hidden.id })
      .expect(201);
    const seenByAnn = await timeline(w, w.ann.client, issue.id, '?kinds=blocker');
    expect(seenByAnn.items[0]!.blockedBy?.key).toBe(hidden.key);
    // Bob can read the issue but not the private one: no key, no title, nothing to guess from.
    const seenByBob = await timeline(w, w.bob.client, issue.id, '?kinds=blocker');
    expect(seenByBob.items[0]!.blockedBy).toBeNull();
    expect(JSON.stringify(seenByBob)).not.toContain(hidden.key);
    expect(JSON.stringify(seenByBob)).not.toContain(secret.key);
  });

  it('answers 404 for the timeline of an issue the person cannot open', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const hidden = await makeIssue(w, secret.id, { assigneeId: w.ann.membershipId });
    await w.ann.client.post(blockersUrl(w, hidden.id), { reason: 'Stuck here' }).expect(201);
    expect((await w.bob.client.get(`${w.base}/issues/${hidden.id}/timeline`)).status).toBe(404);
    expect((await w.dan.client.get(`${w.base}/issues/${hidden.id}/timeline?kinds=blocker`)).status).toBe(404);
    expect(await prisma.blocker.count({ where: { issueId: hidden.id } })).toBe(1);
  });
});
