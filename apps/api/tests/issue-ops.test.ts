import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { purgeTrashedIssues } from '../src/jobs/cleanup';
import { prisma } from '../src/lib/prisma';
import { activityActions, addMember, createOrg, resetDatabase, resetKeepingUsers, signedInClient, openRules } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  return { owner, org, manager, employee, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (orgId: string) => `/organizations/${orgId}`;
const issuesUrl = (s: S, rest = '') => `${base(s.org.id)}/issues${rest}`;

type Issue = {
  id: string;
  key: string;
  number: number;
  title: string;
  priority: string;
  dueDate: string | null;
  project: { id: string; key: string };
  status: { id: string; category: string };
  assignee: { id: string } | null;
  labels: { id: string }[];
  parentId: string | null;
  mergedInto: { key: string } | null;
  customValues: Record<string, { value: unknown }>;
  access: { canMove: boolean; canMerge: boolean; canEdit: boolean };
};
type BulkResult = {
  summary: { done: number; refused: number; failed: number };
  results: { issueId: string; key: string | null; outcome: string; code?: string }[];
};

async function project(s: S, key: string, extra: object = {}) {
  const res = await s.owner
    .post(`${base(s.org.id)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string; key: string };
}
async function issue(s: S, projectId: string, extra: object = {}, who = s.owner) {
  const res = await who.post(issuesUrl(s), { projectId, title: 'An issue', ...extra }).expect(201);
  return res.body.data.issue as Issue;
}
const fetchIssue = async (s: S, ref: string) =>
  (await s.owner.get(issuesUrl(s, `/${ref}`)).expect(200)).body.data.issue as Issue;
async function meta(s: S) {
  await openRules(s.org.id);
  const m = (await s.owner.get(issuesUrl(s, '/meta')).expect(200)).body.data;
  return {
    done: m.statuses.find((x: { category: string }) => x.category === 'done') as { id: string },
    inProgress: m.statuses.find((x: { category: string }) => x.category === 'in_progress') as {
      id: string;
    },
    epic: m.types.find((t: { name: string }) => t.name === 'Epic') as { id: string },
  };
}
async function bulk(s: S, who: S['owner'], body: object) {
  const res = await who.post(issuesUrl(s, '/bulk'), body);
  return res;
}

describe('bulk actions', () => {
  it('changes status, priority, labels, due date and assignee, with a result per issue', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const a = await issue(s, p.id);
    const b = await issue(s, p.id);
    const m = await meta(s);
    const ids = [a.id, b.id];

    let res = await bulk(s, s.owner, {
      action: 'status',
      issueIds: ids,
      statusId: m.inProgress.id,
    });
    expect(res.status).toBe(200);
    expect((res.body.data as BulkResult).summary).toEqual({ done: 2, refused: 0, failed: 0 });
    expect((await fetchIssue(s, a.id)).status.id).toBe(m.inProgress.id);

    res = await bulk(s, s.owner, { action: 'priority', issueIds: ids, priority: 'urgent' });
    expect((res.body.data as BulkResult).summary.done).toBe(2);
    expect((await fetchIssue(s, b.id)).priority).toBe('urgent');

    res = await bulk(s, s.owner, { action: 'due_date', issueIds: ids, dueDate: '2027-01-15' });
    expect((await fetchIssue(s, a.id)).dueDate).toBe('2027-01-15');
    await bulk(s, s.owner, { action: 'due_date', issueIds: ids, dueDate: null });
    expect((await fetchIssue(s, a.id)).dueDate).toBeNull();

    res = await bulk(s, s.owner, {
      action: 'assignee',
      issueIds: ids,
      assigneeId: s.employee.membershipId,
    });
    expect((res.body.data as BulkResult).summary.done).toBe(2);
    expect((await fetchIssue(s, a.id)).assignee?.id).toBe(s.employee.membershipId);
    res = await bulk(s, s.owner, { action: 'assignee', issueIds: ids, assigneeId: null });
    expect((await fetchIssue(s, a.id)).assignee).toBeNull();
  });

  it('adds, removes and sets labels', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const a = await issue(s, p.id);
    const l1 = await prisma.label.create({
      data: { organizationId: s.org.id, name: 'one', color: '#112233' },
    });
    const l2 = await prisma.label.create({
      data: { organizationId: s.org.id, name: 'two', color: '#112233' },
    });
    await bulk(s, s.owner, {
      action: 'labels',
      issueIds: [a.id],
      mode: 'add',
      labelIds: [l1.id, l2.id],
    });
    expect((await fetchIssue(s, a.id)).labels).toHaveLength(2);
    await bulk(s, s.owner, {
      action: 'labels',
      issueIds: [a.id],
      mode: 'remove',
      labelIds: [l1.id],
    });
    expect((await fetchIssue(s, a.id)).labels.map((l) => l.id)).toEqual([l2.id]);
    await bulk(s, s.owner, { action: 'labels', issueIds: [a.id], mode: 'set', labelIds: [l1.id] });
    expect((await fetchIssue(s, a.id)).labels.map((l) => l.id)).toEqual([l1.id]);
    // A label from another workspace is refused for the issue, not applied.
    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Other Co');
    const foreign = await prisma.label.create({
      data: { organizationId: otherOrg.id, name: 'foreign', color: '#112233' },
    });
    const res = await bulk(s, s.owner, {
      action: 'labels',
      issueIds: [a.id],
      mode: 'add',
      labelIds: [foreign.id],
    });
    expect((res.body.data as BulkResult).summary.refused).toBe(1);
  });

  it('checks permission per issue and reports each one', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const mine = await issue(s, p.id, {}, s.employee.client);
    const notMine = await issue(s, p.id);
    const res = await bulk(s, s.employee.client, {
      action: 'priority',
      issueIds: [mine.id, notMine.id],
      priority: 'high',
    });
    expect(res.status).toBe(200);
    const data = res.body.data as BulkResult;
    expect(data.summary).toEqual({ done: 1, refused: 1, failed: 0 });
    expect(data.results.find((r) => r.issueId === notMine.id)).toMatchObject({
      outcome: 'refused',
      code: 'FORBIDDEN',
    });
    expect((await fetchIssue(s, notMine.id)).priority).not.toBe('high');
    expect((await fetchIssue(s, mine.id)).priority).toBe('high');
  });

  it('refuses viewers outright and caps the batch at 200', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const a = await issue(s, p.id);
    expect(
      (await bulk(s, s.viewer.client, { action: 'priority', issueIds: [a.id], priority: 'high' }))
        .status,
    ).toBe(403);
    const many = Array.from({ length: 201 }, () => '3f1f4b3a-1c3d-4c8f-9a3e-0a0a0a0a0a0a');
    expect((await bulk(s, s.owner, { action: 'delete', issueIds: many })).status).toBe(422);
    expect((await bulk(s, s.owner, { action: 'delete', issueIds: [] })).status).toBe(422);
  });

  it('hides private-project and foreign issues without saying they exist', async () => {
    const s = await setup();
    const priv = await project(s, 'PRV', { visibility: 'private' });
    const secret = await issue(s, priv.id);
    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Other Co');
    const op = (
      await other.post(`${base(otherOrg.id)}/projects`, { key: 'OTH', name: 'Other' }).expect(201)
    ).body.data.project as { id: string };
    const foreign = (
      await other.post(`${base(otherOrg.id)}/issues`, { projectId: op.id, title: 'Foreign issue' }).expect(201)
    ).body.data.issue as Issue;

    const res = await bulk(s, s.employee.client, {
      action: 'delete',
      issueIds: [secret.id, foreign.id],
    });
    const data = res.body.data as BulkResult;
    expect(data.summary.refused).toBe(2);
    for (const r of data.results) {
      expect(r).toMatchObject({ key: null, outcome: 'refused', code: 'ISSUE_NOT_FOUND' });
    }
    expect(await prisma.issue.count({ where: { deletedAt: { not: null } } })).toBe(0);
  });

  it('applies the transition rules to each issue', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const m = await meta(s);
    const parent = await issue(s, p.id);
    await issue(s, p.id, { parentId: parent.id });
    const free = await issue(s, p.id);
    const res = await bulk(s, s.owner, {
      action: 'status',
      issueIds: [parent.id, free.id],
      statusId: m.done.id,
    });
    const data = res.body.data as BulkResult;
    expect(data.results.find((r) => r.issueId === parent.id)).toMatchObject({
      outcome: 'refused',
      code: 'OPEN_CHILDREN',
    });
    expect(data.results.find((r) => r.issueId === free.id)?.outcome).toBe('done');
  });

  it('moves and deletes in bulk', async () => {
    const s = await setup();
    const a = await project(s, 'AAA');
    const b = await project(s, 'BBB');
    const i1 = await issue(s, a.id);
    const i2 = await issue(s, a.id);
    let res = await bulk(s, s.owner, { action: 'move', issueIds: [i1.id, i2.id], projectId: b.id });
    expect((res.body.data as BulkResult).summary.done).toBe(2);
    expect((await fetchIssue(s, i1.id)).project.id).toBe(b.id);
    res = await bulk(s, s.owner, { action: 'delete', issueIds: [i1.id, i2.id] });
    expect((res.body.data as BulkResult).summary.done).toBe(2);
    expect(await prisma.issue.count({ where: { deletedAt: { not: null } } })).toBe(2);
  });
});

describe('clone', () => {
  it('copies fields, labels and custom values under a new number', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const label = await prisma.label.create({
      data: { organizationId: s.org.id, name: 'one', color: '#112233' },
    });
    const field = (
      await s.owner
        .post(`${base(s.org.id)}/custom-fields`, { name: 'Customer', type: 'text' })
        .expect(201)
    ).body.data.field as { id: string };
    const orig = await issue(s, p.id, {
      title: 'Original',
      priority: 'high',
      assigneeId: s.employee.membershipId,
      labelIds: [label.id],
      customFields: { [field.id]: 'Globex' },
    });
    const res = await s.owner.post(issuesUrl(s, `/${orig.id}/clone`), {}).expect(201);
    const copy = res.body.data.issue as Issue;
    expect(copy.id).not.toBe(orig.id);
    expect(copy.number).toBeGreaterThan(orig.number);
    expect(copy).toMatchObject({ title: 'Original', priority: 'high', assignee: null });
    expect(copy.labels.map((l) => l.id)).toEqual([label.id]);
    expect(copy.customValues[field.id]!.value).toBe('Globex');
    expect(copy.status.category).not.toBe('done');
    expect(await activityActions(s.org.id)).toContain('issue.cloned');
  });

  it('can include children, and keeps the originals untouched', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const m = await meta(s);
    const epic = await issue(s, p.id, { typeId: m.epic.id, title: 'Epic' });
    const story = await issue(s, p.id, { parentId: epic.id, title: 'Story' });
    await issue(s, p.id, { parentId: story.id, title: 'Sub' });
    const res = await s.owner
      .post(issuesUrl(s, `/${epic.id}/clone`), { includeChildren: true, title: 'Epic 2' })
      .expect(201);
    const copy = res.body.data.issue as Issue;
    const kids = (await s.owner.get(issuesUrl(s, `?parentId=${copy.id}`)).expect(200)).body.data
      .items;
    expect(kids).toHaveLength(1);
    expect(kids[0].id).not.toBe(story.id);
    expect(await prisma.issue.count({ where: { organizationId: s.org.id } })).toBe(6);
    const plain = (await s.owner.post(issuesUrl(s, `/${epic.id}/clone`), {}).expect(201)).body.data
      .issue as Issue;
    expect(
      (await s.owner.get(issuesUrl(s, `?parentId=${plain.id}`)).expect(200)).body.data.items,
    ).toHaveLength(0);
  });

  it('is refused for viewers', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const a = await issue(s, p.id);
    expect((await s.viewer.client.post(issuesUrl(s, `/${a.id}/clone`), {})).status).toBe(403);
  });
});

describe('move', () => {
  it('gives a new key, keeps the row, and lets the old key find it', async () => {
    const s = await setup();
    const a = await project(s, 'AAA');
    const b = await project(s, 'BBB');
    const i = await issue(s, a.id, { title: 'Travel' });
    const before = i.key;
    const res = await s.owner.post(issuesUrl(s, `/${i.id}/move`), { projectId: b.id }).expect(200);
    const moved = res.body.data.issue as Issue;
    expect(moved.id).toBe(i.id);
    expect(moved.key).toBe('BBB-1');
    expect(moved.project.key).toBe('BBB');
    // The old key redirects: it answers with the same issue under its new key.
    const old = await fetchIssue(s, before);
    expect(old.id).toBe(i.id);
    expect(old.key).toBe('BBB-1');
    expect(await prisma.issueKeyAlias.count({ where: { issueId: i.id } })).toBe(1);
    expect(await activityActions(s.org.id)).toContain('issue.moved');
  });

  it('moves the subtree, and refuses to move a child alone', async () => {
    const s = await setup();
    const a = await project(s, 'AAA');
    const b = await project(s, 'BBB');
    const m = await meta(s);
    const epic = await issue(s, a.id, { typeId: m.epic.id });
    const kid = await issue(s, a.id, { parentId: epic.id });
    const refused = await s.owner.post(issuesUrl(s, `/${kid.id}/move`), { projectId: b.id });
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('MOVE_CHILD');
    await s.owner.post(issuesUrl(s, `/${epic.id}/move`), { projectId: b.id }).expect(200);
    const movedKid = await fetchIssue(s, kid.id);
    expect(movedKid.project.key).toBe('BBB');
    expect(movedKid.parentId).toBe(epic.id);
    expect(await prisma.issueKeyAlias.count({ where: { organizationId: s.org.id } })).toBe(2);
  });

  it('refuses the same project, an archived or unseen target, and unseeing assignees', async () => {
    const s = await setup();
    const a = await project(s, 'AAA');
    const priv = await project(s, 'PRV', { visibility: 'private' });
    const i = await issue(s, a.id, { assigneeId: s.employee.membershipId });
    const same = await s.owner.post(issuesUrl(s, `/${i.id}/move`), { projectId: a.id });
    expect(same.body.code).toBe('SAME_PROJECT');
    const people = await s.owner.post(issuesUrl(s, `/${i.id}/move`), { projectId: priv.id });
    expect(people.status).toBe(422);
    expect(people.body.code).toBe('MOVE_PEOPLE_CANNOT_SEE_TARGET');
    // An employee who cannot see the private project gets 404 for it.
    const own = await issue(s, a.id, {}, s.employee.client);
    const hidden = await s.employee.client.post(issuesUrl(s, `/${own.id}/move`), {
      projectId: priv.id,
    });
    expect([403, 404]).toContain(hidden.status);
    expect(await prisma.issue.findUniqueOrThrow({ where: { id: i.id } })).toMatchObject({
      projectId: a.id,
    });
  });

  it('keeps old keys unique per workspace in the database', async () => {
    const s = await setup();
    const a = await project(s, 'AAA');
    const b = await project(s, 'BBB');
    const i = await issue(s, a.id);
    await s.owner.post(issuesUrl(s, `/${i.id}/move`), { projectId: b.id }).expect(200);
    const j = await issue(s, a.id);
    await expect(
      prisma.issueKeyAlias.create({
        data: { organizationId: s.org.id, issueId: j.id, projectKey: 'AAA', number: 1 },
      }),
    ).rejects.toThrow();
  });
});

describe('merge', () => {
  it('keeps the target, copies links, and makes the source read-only', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const src = await issue(s, p.id, { title: 'Dup' });
    const target = await issue(s, p.id, { title: 'Keep' });
    const blocker = await issue(s, p.id, { title: 'Blocker' });
    const blocked = await issue(s, p.id, { title: 'Blocked' });
    await s.owner
      .post(issuesUrl(s, `/${blocker.id}/links`), { issue: src.key, type: 'blocks' })
      .expect(201);
    await s.owner
      .post(issuesUrl(s, `/${src.id}/links`), { issue: blocked.key, type: 'blocks' })
      .expect(201);

    const res = await s.owner
      .post(issuesUrl(s, `/${src.id}/merge`), { into: target.key })
      .expect(200);
    const kept = res.body.data.issue as Issue & {
      links: { type: string; issue: { id: string } }[];
    };
    expect(kept.id).toBe(target.id);
    expect(kept.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'blocked_by',
          issue: expect.objectContaining({ id: blocker.id }),
        }),
        expect.objectContaining({
          type: 'blocks',
          issue: expect.objectContaining({ id: blocked.id }),
        }),
      ]),
    );

    const merged = await fetchIssue(s, src.id);
    expect(merged.mergedInto?.key).toBe(target.key);
    expect(merged.access.canEdit).toBe(false);
    const edit = await s.owner.patch(issuesUrl(s, `/${src.id}`), { title: 'Changed' });
    expect(edit.status).toBe(409);
    expect(edit.body.code).toBe('ISSUE_MERGED');
    // Gone from lists.
    const list = (await s.owner.get(issuesUrl(s)).expect(200)).body.data.items as Issue[];
    expect(list.map((i) => i.id)).not.toContain(src.id);
    expect(await activityActions(s.org.id)).toContain('issue.merged');
  });

  it('refuses merging into itself, across projects, or an issue with children', async () => {
    const s = await setup();
    const a = await project(s, 'AAA');
    const b = await project(s, 'BBB');
    const x = await issue(s, a.id);
    const y = await issue(s, b.id);
    const parent = await issue(s, a.id);
    await issue(s, a.id, { parentId: parent.id });
    expect((await s.owner.post(issuesUrl(s, `/${x.id}/merge`), { into: x.key })).body.code).toBe(
      'MERGE_INTO_SELF',
    );
    expect((await s.owner.post(issuesUrl(s, `/${x.id}/merge`), { into: y.key })).body.code).toBe(
      'MERGE_OTHER_PROJECT',
    );
    expect(
      (await s.owner.post(issuesUrl(s, `/${parent.id}/merge`), { into: x.key })).body.code,
    ).toBe('MERGE_HAS_CHILDREN');
  });

  it('does not copy links to issues the caller cannot see, or merge into a hidden issue', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const priv = await project(s, 'PRV', { visibility: 'private' });
    const hidden = await issue(s, priv.id);
    const src = await issue(s, p.id, {}, s.employee.client);
    const target = await issue(s, p.id, {}, s.employee.client);
    await s.owner
      .post(issuesUrl(s, `/${src.id}/links`), { issue: hidden.key, type: 'relates' })
      .expect(201);
    await s.employee.client
      .post(issuesUrl(s, `/${src.id}/merge`), { into: target.key })
      .expect(200);
    const rows = await prisma.issueRelationship.count({
      where: { OR: [{ sourceId: target.id }, { targetId: target.id }] },
    });
    expect(rows).toBe(0);
    const res = await s.employee.client.post(issuesUrl(s, `/${target.id}/merge`), {
      into: hidden.key,
    });
    expect(res.status).toBe(422);
  });
});

describe('trash', () => {
  it('moves an issue and its children to the trash and restores them as they were', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const m = await meta(s);
    const epic = await issue(s, p.id, { typeId: m.epic.id });
    const kid = await issue(s, p.id, { parentId: epic.id });
    const other = await issue(s, p.id);
    await s.owner
      .post(issuesUrl(s, `/${kid.id}/links`), { issue: other.key, type: 'relates' })
      .expect(201);

    await s.owner.delete(issuesUrl(s, `/${epic.id}`)).expect(200);
    expect((await s.owner.get(issuesUrl(s, `/${epic.id}`))).status).toBe(404);
    expect((await s.owner.get(issuesUrl(s, `/${kid.id}`))).status).toBe(404);

    const trash = (await s.owner.get(issuesUrl(s, '/trash')).expect(200)).body.data;
    expect(trash.items).toHaveLength(1);
    expect(trash.items[0]).toMatchObject({
      id: epic.id,
      childCount: 1,
      daysLeft: 30,
      canRestore: true,
    });
    expect(trash.items[0].deletedBy.name).toBe('Olive Owner');

    const restored = (await s.owner.post(issuesUrl(s, `/trash/${epic.id}/restore`)).expect(200))
      .body.data.issue as Issue;
    expect(restored).toMatchObject({ id: epic.id, number: epic.number, key: epic.key });
    const back = await fetchIssue(s, kid.id);
    expect(back.number).toBe(kid.number);
    const withLinks = (await s.owner.get(issuesUrl(s, `/${kid.id}`)).expect(200)).body.data
      .issue as {
      links: unknown[];
    };
    expect(withLinks.links).toHaveLength(1);
    expect(await activityActions(s.org.id)).toContain('issue.restored');
    expect((await s.owner.get(issuesUrl(s, '/trash')).expect(200)).body.data.items).toHaveLength(0);
  });

  it('does not restore a child while its parent is in the trash', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const parent = await issue(s, p.id);
    const kid = await issue(s, p.id, { parentId: parent.id });
    await s.owner.delete(issuesUrl(s, `/${kid.id}`)).expect(200);
    await s.owner.delete(issuesUrl(s, `/${parent.id}`)).expect(200);
    const res = await s.owner.post(issuesUrl(s, `/trash/${kid.id}/restore`));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PARENT_IN_TRASH');
    await s.owner.post(issuesUrl(s, `/trash/${parent.id}/restore`)).expect(200);
    // The child that was deleted earlier stays in the trash until restored on its own.
    expect((await s.owner.get(issuesUrl(s, `/${kid.id}`))).status).toBe(404);
    await s.owner.post(issuesUrl(s, `/trash/${kid.id}/restore`)).expect(200);
  });

  it('follows the restore permission: owner all, manager project, employee own, viewer none', async () => {
    const s = await setup();
    const p = await project(s, 'WEB', { managerId: s.manager.membershipId });
    const q = await project(s, 'QAQ');
    const mine = await issue(s, p.id, {}, s.employee.client);
    const theirs = await issue(s, p.id);
    const elsewhere = await issue(s, q.id);
    for (const i of [mine, theirs, elsewhere])
      await s.owner.delete(issuesUrl(s, `/${i.id}`)).expect(200);

    expect((await s.viewer.client.get(issuesUrl(s, '/trash'))).status).toBe(403);
    const ids = async (c: S['owner']) =>
      ((await c.get(issuesUrl(s, '/trash')).expect(200)).body.data.items as { id: string }[]).map(
        (i) => i.id,
      );
    expect((await ids(s.owner)).sort()).toEqual([mine.id, theirs.id, elsewhere.id].sort());
    expect((await ids(s.manager.client)).sort()).toEqual([mine.id, theirs.id].sort());
    expect(await ids(s.employee.client)).toEqual([mine.id]);
    expect((await s.employee.client.post(issuesUrl(s, `/trash/${theirs.id}/restore`))).status).toBe(
      404,
    );
    expect(
      (await s.manager.client.post(issuesUrl(s, `/trash/${elsewhere.id}/restore`))).status,
    ).toBe(404);
    await s.employee.client.post(issuesUrl(s, `/trash/${mine.id}/restore`)).expect(200);
  });

  it('keeps private projects hidden from the trash', async () => {
    const s = await setup();
    const priv = await project(s, 'PRV', { visibility: 'private' });
    const secret = await issue(s, priv.id, {}, s.owner);
    await s.owner.delete(issuesUrl(s, `/${secret.id}`)).expect(200);
    expect(
      (await s.employee.client.get(issuesUrl(s, '/trash')).expect(200)).body.data.items,
    ).toHaveLength(0);
    expect((await s.employee.client.post(issuesUrl(s, `/trash/${secret.id}/restore`))).status).toBe(
      404,
    );
  });

  it('purges after 30 days and not before', async () => {
    const s = await setup();
    const p = await project(s, 'WEB');
    const old = await issue(s, p.id);
    const kid = await issue(s, p.id, { parentId: old.id });
    const recent = await issue(s, p.id);
    await s.owner.delete(issuesUrl(s, `/${old.id}`)).expect(200);
    await s.owner.delete(issuesUrl(s, `/${recent.id}`)).expect(200);
    const day = 24 * 60 * 60 * 1000;
    await prisma.issue.updateMany({
      where: { id: { in: [old.id, kid.id] } },
      data: { deletedAt: new Date(Date.now() - 31 * day) },
    });
    await prisma.issue.update({
      where: { id: recent.id },
      data: { deletedAt: new Date(Date.now() - 29 * day) },
    });
    const result = await purgeTrashedIssues();
    expect(result.issues).toBe(2);
    expect(await prisma.issue.count({ where: { id: { in: [old.id, kid.id] } } })).toBe(0);
    expect(await prisma.issue.count({ where: { id: recent.id } })).toBe(1);
    expect(await activityActions(s.org.id)).toContain('issue.purged');
  });
});
