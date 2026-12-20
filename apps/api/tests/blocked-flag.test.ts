import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import * as blockedLookup from '../src/modules/workflows/workflows.blocked';
import { hasOpenBlocker } from '../src/modules/workflows/workflows.hooks';
import {
  annsIssue,
  blockersUrl,
  makeIssue,
  privateProject,
  statusIds,
  toInProgress,
  world,
} from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;
type Row = { id: string; key: string; blocked: boolean };

const listUrl = (w: W, query = '') => `${w.base}/issues${query}`;
const rows = async (w: W, who: { get: (u: string) => any }, query = '') =>
  ((await who.get(listUrl(w, query)).expect(200)).body.data.items as Row[]);
const raise = (w: W, who: W['ann']['client'], issueId: string, extra: object = {}) =>
  who.post(blockersUrl(w, issueId), { reason: 'Waiting for the design', ...extra });

describe('the blocked flag on list and board data', () => {
  it('is true only while an open blocker exists, and is never stored', async () => {
    const w = await world();
    const held = await annsIssue(w, toInProgress);
    const free = await annsIssue(w, toInProgress);

    let list = await rows(w, w.owner, `?projectId=${w.web.id}`);
    expect(list.find((i) => i.id === held.id)!.blocked).toBe(false);

    const blocker = (await raise(w, w.bob.client, held.id).then((r) => r.body.data.blocker)) as {
      id: string;
    };
    list = await rows(w, w.owner, `?projectId=${w.web.id}`);
    expect(list.find((i) => i.id === held.id)!.blocked).toBe(true);
    expect(list.find((i) => i.id === free.id)!.blocked).toBe(false);

    // The detail answers the same.
    const detail = (await w.owner.get(`${w.base}/issues/${held.id}`).expect(200)).body.data.issue;
    expect(detail.blocked).toBe(true);

    // Resolving clears it at once. Nothing on the issue row changed in between.
    await w.ann.client
      .post(blockersUrl(w, held.id, `/${blocker.id}/resolve`), { note: 'Design arrived' })
      .expect(200);
    list = await rows(w, w.owner, `?projectId=${w.web.id}`);
    expect(list.find((i) => i.id === held.id)!.blocked).toBe(false);
  });

  it('is exactly what the workflow hook says, for every issue on the page', async () => {
    const w = await world();
    const a = await annsIssue(w, toInProgress);
    const b = await annsIssue(w, toInProgress);
    await annsIssue(w, toInProgress);
    await raise(w, w.bob.client, a.id).then((r) => expect(r.status).toBe(201));
    const second = (await raise(w, w.bob.client, b.id)).body.data.blocker.id as string;
    await w.ann.client
      .post(blockersUrl(w, b.id, `/${second}/resolve`), { note: 'Done' })
      .expect(200);
    for (const i of await rows(w, w.owner, `?projectId=${w.web.id}`)) {
      expect(i.blocked, i.key).toBe(await hasOpenBlocker(w.org.id, i.id, prisma));
    }
  });

  it('is one lookup for the whole page, not one per issue', async () => {
    const w = await world();
    for (let n = 0; n < 6; n += 1) await annsIssue(w, toInProgress);
    const spy = vi.spyOn(blockedLookup, 'openBlockerIssueIds');
    const list = await rows(w, w.owner, `?projectId=${w.web.id}&pageSize=50`);
    expect(list).toHaveLength(6);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![1]).toHaveLength(6);
    spy.mockRestore();
  });

  it('shows nothing about an issue in a private project to someone who cannot open it', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const hidden = await makeIssue(w, secret.id, { assigneeId: w.ann.membershipId });
    await raise(w, w.ann.client, hidden.id).then((r) => expect(r.status).toBe(201));

    // The member sees it blocked; the owner too.
    expect((await rows(w, w.ann.client, `?projectId=${secret.id}`))[0]!.blocked).toBe(true);
    expect((await rows(w, w.owner, `?projectId=${secret.id}`))[0]!.blocked).toBe(true);

    // Bob is not a member: the issue is not in his list, by project or workspace-wide, and
    // the board data (the same list) says nothing either.
    expect(await rows(w, w.bob.client, `?projectId=${secret.id}`)).toEqual([]);
    const everything = await rows(w, w.bob.client, '?pageSize=50');
    expect(everything.map((i) => i.id)).not.toContain(hidden.id);
    expect((await w.bob.client.get(`${w.base}/issues/${hidden.id}`)).status).toBe(404);
  });

  it('keeps the transition rules: a blocked issue still cannot move forward', async () => {
    const w = await world();
    const held = await annsIssue(w, toInProgress);
    await raise(w, w.bob.client, held.id).then((r) => expect(r.status).toBe(201));
    const ids = await statusIds(w);
    const res = await w.owner.post(`${w.base}/issues/${held.id}/transition`, {
      statusId: ids.in_review,
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ISSUE_BLOCKED');
    // The server's reason names the issue and says what to do.
    expect(res.body.message).toContain(held.key);
    expect(res.body.message).toMatch(/blocked/i);
  });
});
