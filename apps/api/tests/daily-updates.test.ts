import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { annsIssue, makeIssue, privateProject, today, world, type Client } from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;
const me = (w: W, rest = '') => `${w.base}/daily-updates/me${rest}`;
const feed = (w: W, rest = '') => `${w.base}/daily-updates${rest}`;
const save = (w: W, who: Client, body: object) => who.put(me(w), body);
const yesterday = (w: W) => {
  const d = new Date(`${today(w)}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

describe('writing my update', () => {
  it('saves one update per person per day and edits it the same day', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    const first = await save(w, w.ann.client, { done: 'Built the header', issueIds: [issue.id] });
    expect(first.status).toBe(200);
    expect(first.body.data.update.done).toBe('Built the header');
    expect(first.body.data.update.issues[0].id).toBe(issue.id);
    expect(first.body.data.canWrite).toBe(true);

    const second = await save(w, w.ann.client, { done: 'Built the header and footer', next: 'Tests' });
    expect(second.status).toBe(200);
    expect(second.body.data.update.next).toBe('Tests');
    expect(second.body.data.update.issues).toHaveLength(0);
    expect(await prisma.dailyUpdate.count({ where: { memberId: w.ann.membershipId } })).toBe(1);

    const got = (await w.ann.client.get(me(w)).expect(200)).body.data;
    expect(got.update.done).toBe('Built the header and footer');
  });

  it('two saves at the same moment still leave one row', async () => {
    const w = await world();
    const res = await Promise.all([
      save(w, w.ann.client, { done: 'One' }),
      save(w, w.ann.client, { done: 'Two' }),
    ]);
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    expect(await prisma.dailyUpdate.count({ where: { memberId: w.ann.membershipId } })).toBe(1);
  });

  it('refuses an empty update, a viewer, and issues the author cannot open', async () => {
    const w = await world();
    const bad = await save(w, w.ann.client, { done: '   ' });
    expect(bad.status).toBe(422);
    await save(w, w.viewer.client, { done: 'Hello' }).then((r) => expect(r.status).toBe(403));
    const secret = await privateProject(w);
    const hidden = await makeIssue(w, secret.id);
    const res = await save(w, w.bob.client, { done: 'Peeking', issueIds: [hidden.id] });
    expect(res.status).toBe(422);
    expect(res.body.errors.issueIds).toBeDefined();
    expect(await prisma.dailyUpdate.count()).toBe(0);
  });

  it('can read an earlier day of your own but cannot write it', async () => {
    const w = await world();
    await prisma.dailyUpdate.create({
      data: {
        organizationId: w.org.id,
        memberId: w.ann.membershipId,
        updateDate: new Date(`${yesterday(w)}T00:00:00.000Z`),
        done: 'Old news',
      },
    });
    const got = (await w.ann.client.get(me(w, `?date=${yesterday(w)}`)).expect(200)).body.data;
    expect(got.update.done).toBe('Old news');
    expect(got.canWrite).toBe(false);
    // Somebody else's earlier day is not shown through this route.
    const other = (await w.bob.client.get(me(w, `?date=${yesterday(w)}`)).expect(200)).body.data;
    expect(other.update).toBeNull();
  });
});

describe('the team feed', () => {
  it('shows a team its members updates, alphabetical, with no counts or missing lists', async () => {
    const w = await world();
    await save(w, w.ann.client, { done: 'Ann did things' });
    await save(w, w.lead.client, { done: 'Lena did things' });
    await save(w, w.bob.client, { done: 'Bob did things' });
    const res = (await w.lead.client.get(feed(w)).expect(200)).body.data;
    expect(res.team.name).toBe('Alpha');
    expect(res.updates.map((u: { member: { name: string } }) => u.member.name)).toEqual([
      'Ann Employee',
      'Lena Lead',
    ]);
    const text = JSON.stringify(res).toLowerCase();
    for (const word of ['missing', 'streak', 'rank', 'count']) expect(text).not.toContain(word);
    // Ann is in Alpha, so she reads her teammates' updates too.
    const asAnn = (await w.ann.client.get(feed(w)).expect(200)).body.data;
    expect(asAnn.updates).toHaveLength(2);
  });

  it('lets owners and admins open any team and refuses everybody else another team', async () => {
    const w = await world();
    await save(w, w.ann.client, { done: 'Ann did things' });
    await w.admin.client.get(feed(w, `?teamId=${w.team.id}`)).expect(200).then((r) =>
      expect(r.body.data.updates).toHaveLength(1),
    );
    await w.owner.get(feed(w, `?teamId=${w.team.id}`)).expect(200);
    // Bob is in no team: nothing to show, and the team of somebody else is "not there".
    const bob = (await w.bob.client.get(feed(w)).expect(200)).body.data;
    expect(bob.teams).toEqual([]);
    expect(bob.updates).toEqual([]);
    await w.bob.client.get(feed(w, `?teamId=${w.team.id}`)).expect(404);
    await w.manager.client.get(feed(w, `?teamId=${w.team.id}`)).expect(404);
    await w.viewer.client.get(feed(w)).expect(403);
  });

  it('shows another day on request, and today by default', async () => {
    const w = await world();
    await save(w, w.ann.client, { done: 'Today' });
    const r = (await w.lead.client.get(feed(w, `?date=${yesterday(w)}`)).expect(200)).body.data;
    expect(r.updates).toEqual([]);
    expect((await w.lead.client.get(feed(w)).expect(200)).body.data.date).toBe(today(w));
  });

  it('shows an update only to readers who can open every issue it links', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const hidden = await makeIssue(w, secret.id, { assigneeId: w.ann.membershipId });
    const open = await annsIssue(w);
    await save(w, w.ann.client, { done: 'Secret and open work', issueIds: [hidden.id, open.id] });

    // The author sees it, with both issues. An admin sees it too.
    const own = (await w.ann.client.get(feed(w)).expect(200)).body.data;
    expect(own.updates[0].issues).toHaveLength(2);
    const admin = (await w.admin.client.get(feed(w, `?teamId=${w.team.id}`)).expect(200)).body.data;
    expect(admin.updates).toHaveLength(1);
    // Lena leads the team but is not in the private project: no part of the update reaches her.
    const lead = (await w.lead.client.get(feed(w)).expect(200)).body.data;
    expect(lead.updates).toHaveLength(0);
    expect(JSON.stringify(lead)).not.toContain('Secret and open work');
    expect(JSON.stringify(lead)).not.toContain(hidden.key);
  });

  it('shows only the issues the reader may open when the update links open ones', async () => {
    const w = await world();
    const a = await annsIssue(w);
    const b = await annsIssue(w);
    await save(w, w.ann.client, { done: 'Work', issueIds: [a.id, b.id] });
    const lead = (await w.lead.client.get(feed(w)).expect(200)).body.data;
    expect(lead.updates[0].issues.map((i: { id: string }) => i.id).sort()).toEqual([a.id, b.id].sort());
  });
});
