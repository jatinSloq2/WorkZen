import { beforeEach, describe, expect, it } from 'vitest';
import { blockersUrl, makeIssue, privateProject, world } from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;
type Hit = { id: string; key: string; title: string };

/** The request the issue picker sends: the issue list's own search, a few results. */
const pick = async (w: W, who: W['ann']['client'], q: string) =>
  (await who.get(`${w.base}/issues?q=${encodeURIComponent(q)}&pageSize=8`).expect(200)).body.data
    .items as Hit[];

describe('the issue pickers only offer issues the person may open', () => {
  it('never offers an issue of a private project to a non-member, by title or by key', async () => {
    const w = await world();
    const secret = await privateProject(w); // owner, admins and Ann can open it
    const hidden = await makeIssue(w, secret.id, { title: 'Zebra launch plan' });
    const open = await makeIssue(w, w.web.id, { title: 'Zebra stripes in the footer' });

    // A member and an admin find both.
    expect((await pick(w, w.ann.client, 'Zebra')).map((i) => i.id).sort()).toEqual(
      [hidden.id, open.id].sort(),
    );
    expect((await pick(w, w.admin.client, hidden.key)).map((i) => i.id)).toEqual([hidden.id]);

    // Bob, Dan and a viewer only ever see the open one, by title...
    for (const who of [w.bob.client, w.dan.client, w.viewer.client]) {
      const ids = (await pick(w, who, 'Zebra')).map((i) => i.id);
      expect(ids).not.toContain(hidden.id);
    }
    // ...and typing the private issue's key finds nothing, so a key cannot be probed.
    for (const who of [w.bob.client, w.dan.client]) {
      expect(await pick(w, who, hidden.key)).toEqual([]);
      expect(await pick(w, who, hidden.key.toLowerCase())).toEqual([]);
      // The "type a key and press Enter" shortcut opens the issue, so it is refused the same way.
      expect((await who.get(`${w.base}/issues/${hidden.key}`)).status).toBe(404);
    }
  });

  it('refuses a private issue as the blocking issue for someone who cannot open it', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const hidden = await makeIssue(w, secret.id, { title: 'Hidden work' });
    const mine = await makeIssue(w, w.web.id, { assigneeId: w.bob.membershipId });
    const res = await w.bob.client.post(blockersUrl(w, mine.id), {
      reason: 'Waiting',
      blockingIssueId: hidden.id,
    });
    expect(res.status).toBe(422);
  });

  it('does not offer an issue of another workspace', async () => {
    const w = await world();
    const theirs = await w.other
      .post(`/organizations/${w.otherOrg.id}/projects`, { key: 'OTH', name: 'Other' })
      .expect(201);
    await w.other
      .post(`/organizations/${w.otherOrg.id}/issues`, {
        projectId: theirs.body.data.project.id,
        title: 'Zebra elsewhere',
      })
      .expect(201);
    expect(await pick(w, w.owner, 'Zebra')).toEqual([]);
    expect((await w.owner.get(`${w.base}/issues/OTH-1`)).status).toBe(404);
  });

  it('still finds a moved issue by its old key, for the key shortcut', async () => {
    const w = await world();
    const ops = (
      await w.owner.post(`${w.base}/projects`, { key: 'OPS', name: 'Operations' }).expect(201)
    ).body.data.project as { id: string };
    const issue = await makeIssue(w, w.web.id, { title: 'Moving house' });
    const oldKey = issue.key;
    await w.owner.post(`${w.base}/issues/${issue.id}/move`, { projectId: ops.id }).expect(200);
    const found = (await w.owner.get(`${w.base}/issues/${oldKey}`).expect(200)).body.data.issue;
    expect(found.id).toBe(issue.id);
    expect(found.key).toBe('OPS-1');
  });
});
